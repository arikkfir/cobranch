package issuestest

import (
	"context"
	"slices"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/artifacts"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/chats/chatstest"
	"cobranch.dev/internal/services/issues"
)

// Comments is the chats' store as an issue's drive posts through it (issues.Comments): Issues' issues are Store's.
type Comments struct {
	*chatstest.Store
	Issues *Store
}

// Issue finds one of the organization's issues by number, and makes it one of the chats' store's.
func (c Comments) Issue(ctx context.Context, orgID uuid.UUID, number int) (chats.Subject, error) {
	issue, err := c.Issues.Get(ctx, orgID, number)
	if err != nil {
		return chats.Subject{}, err
	}
	return c.SetIssue(chats.Subject{OrgID: orgID, IssueID: issue.ID, Number: number, IssueIdentifier: issue.Identifier(),
		IssueRepoID: repoOf(issue.Repository), OrgSlug: issue.OrgSlug}), nil
}

// StartDrive records the drive of an issue just assigned to its agent.
func (s *Store) StartDrive(_ context.Context, _ uuid.UUID, d issues.Drive) error {
	if s.Fail != nil {
		return s.Fail
	}
	s.Drives = append(s.Drives, d)
	return nil
}

// driveOf finds the issue's newest drive where its newest task leaves it, as the database keeps it; nil for none.
func (s *Store) driveOf(issueID uuid.UUID) *issues.Drive {
	var d *issues.Drive
	for i := range s.Drives {
		if s.Drives[i].IssueID == issueID {
			d = &s.Drives[i]
		}
	}
	if d == nil || s.Tasks == nil {
		return d
	}
	var newest agents.Task
	for _, t := range s.Tasks.KeptTasks() {
		if t.DriveID != d.ID {
			continue
		}
		newest = t
		if t.ThreadID != uuid.Nil {
			d.ThreadID = t.ThreadID
		}
	}
	if newest.ID == uuid.Nil {
		return d
	}
	d.TaskID, d.Task = newest.ID, &issues.Task{Number: newest.Number, State: newest.State, RepoID: newest.RepoID}
	if state, needs := d.AfterTask(newest.Kind, newest.State); state != d.State || needs != d.Needs {
		d.State, d.Needs = state, needs
		d.Version++
	}
	return d
}

// Questions finds what the agents of the issues of issueIDs last wrote, in Store's Asked, by issue.
func (s *Store) Questions(_ context.Context, _ uuid.UUID, issueIDs []uuid.UUID) (map[uuid.UUID]string, error) {
	if s.Fail != nil {
		return nil, s.Fail
	}
	questions := map[uuid.UUID]string{}
	for _, id := range issueIDs {
		questions[id] = s.Asked[id]
	}
	return questions, nil
}

// Drive finds the issue's newest drive.
func (s *Store) Drive(_ context.Context, issueID uuid.UUID) (issues.Drive, error) {
	d := s.driveOf(issueID)
	if d == nil {
		return issues.Drive{}, issues.ErrDriveNotFound
	}
	out := *d
	out.Plans = slices.Clone(d.Plans)
	if d.Notes != nil {
		notes := *d.Notes
		notes.Attached = s.place(issueID, notes.ArtifactID) >= 0
		out.Notes = &notes
	}
	return out, nil
}

// IsPlan reports whether the message of id is a plan of one of the drives.
func (s *Store) IsPlan(id uuid.UUID) bool {
	return slices.ContainsFunc(s.Drives, func(d issues.Drive) bool {
		return slices.ContainsFunc(d.Plans, func(p issues.Plan) bool { return p.MessageID == id })
	})
}

// IsLivePlanReply reports whether a person answered a plan of one of the live drives with the message of id.
func (s *Store) IsLivePlanReply(id uuid.UUID) bool {
	return slices.ContainsFunc(s.Drives, func(d issues.Drive) bool {
		return d.State != issues.DriveEnded && slices.ContainsFunc(d.Plans, func(p issues.Plan) bool { return p.ReplyID == id })
	})
}

// summaryOf is the issue's live drive as its issue shows it; nil for none.
func (s *Store) summaryOf(issueID uuid.UUID) *issues.DriveSummary {
	d := s.driveOf(issueID)
	if d == nil || d.State == issues.DriveEnded {
		return nil
	}
	out := &issues.DriveSummary{State: d.State, Needs: d.Needs, Paused: d.PausedAt != nil, Version: d.Version}
	if p := d.NewestPlan(); p != nil && p.State == issues.PlanWaiting {
		out.WaitingPlanNumber = p.Number
	}
	return out
}

// HoldIssue finds the issue: the store serves one test at a time.
func (s *Store) HoldIssue(_ context.Context, issueID uuid.UUID) error {
	if _, ok := s.byID(issueID); !ok {
		return issues.ErrNotFound
	}
	return nil
}

// EndAutoMerges records that the agent's auto-merges on the issue's branches went off.
func (s *Store) EndAutoMerges(_ context.Context, _, issueID uuid.UUID) error {
	s.AutoMergesEnded = append(s.AutoMergesEnded, issueID)
	return nil
}

// SaveDrive records c for actor over the drive at the version c read.
func (s *Store) SaveDrive(ctx context.Context, actor uuid.UUID, c issues.DriveChange) error {
	d := s.driveOf(c.Drive.IssueID)
	switch {
	case s.Fail != nil:
		return s.Fail
	case d == nil, d.ID != c.Drive.ID, d.Version != c.Drive.Version, d.State == issues.DriveEnded:
		return issues.ErrDriveChanged
	}
	if c.StopReason != "" {
		s.stopTasks(ctx, actor, d.ID)
	}
	d.State, d.Needs, d.PausedAt, d.PausedBy = c.Drive.State, c.Drive.Needs, c.Drive.PausedAt, c.Drive.PausedBy
	d.Version++
	event := issues.EventDrive{AgentName: d.Agent.DisplayName, Needs: d.Needs}
	if c.Plan != nil {
		event.PlanNumber = c.Plan.Number
		s.savePlan(actor, d, *c.Plan)
	}
	s.event(actor, d.IssueID, string(c.Event), nil)
	events := s.Events[d.IssueID]
	events[len(events)-1].Drive = &event
	return nil
}

// SaveNotes writes page as the notes of d, over the artifact that holds them, or as a new one on the issue.
func (s *Store) SaveNotes(ctx context.Context, actor uuid.UUID, issue issues.Issue, d issues.Drive, page artifacts.NewArtifact, limit int64) error {
	kept := s.driveOf(issue.ID)
	switch {
	case s.Fail != nil:
		return s.Fail
	case kept == nil, kept.ID != d.ID, kept.Version != d.Version, kept.State == issues.DriveEnded:
		return issues.ErrDriveChanged
	}
	notes := issues.Notes{ArtifactID: page.Artifact.ID, Head: 1, Body: page.First.Body, TaskNumber: kept.Task.Number}
	var err error
	if kept.Notes == nil {
		err = s.AddFile(ctx, actor, issue, page, limit, true)
	} else {
		notes.ArtifactID, notes.Head = kept.Notes.ArtifactID, kept.Notes.Head+1
		if s.place(issue.ID, notes.ArtifactID) < 0 {
			err = s.Attach(ctx, actor, issue, notes.ArtifactID, true)
		}
	}
	if err != nil {
		return err
	}
	kept.Notes = &notes
	kept.Version++
	s.happen()
	return nil
}

// happen runs Meanwhile, once.
func (s *Store) happen() {
	if meanwhile := s.Meanwhile; meanwhile != nil {
		s.Meanwhile = nil
		meanwhile()
	}
}

// savePlan records p, a new plan of d or actor's answer to the one that waits.
func (s *Store) savePlan(actor uuid.UUID, d *issues.Drive, p issues.Plan) {
	d.Plans = slices.Clone(d.Plans)
	if p.State == issues.PlanWaiting {
		if waiting := d.NewestPlan(); waiting != nil && waiting.State == issues.PlanWaiting {
			waiting.State = issues.PlanReplaced
		}
		p.PostedAt, d.ThreadID = time.Now(), p.ThreadID
		d.Plans = append(d.Plans, p)
		return
	}
	now := time.Now()
	p.AnsweredBy, p.AnsweredAt = &issues.Principal{ID: actor, DisplayName: s.Orgs.Names[actor]}, &now
	*d.Plan(p.Number) = p
}

// stopTasks cancels the drive's active tasks.
func (s *Store) stopTasks(ctx context.Context, actor, driveID uuid.UUID) {
	if s.Tasks == nil {
		return
	}
	for _, t := range s.Tasks.KeptTasks() {
		if t.DriveID == driveID && t.State.Active() {
			_, _ = s.Tasks.Cancel(ctx, actor, t.OrgID, t.Number, agents.AnyVersion) // it is active, and any version of it goes
		}
	}
}

// endDrive ends the issue's live drive for reason, if it has one.
func (s *Store) endDrive(ctx context.Context, actor, issueID uuid.UUID, reason issues.EndReason) {
	d := s.driveOf(issueID)
	if d == nil || d.State == issues.DriveEnded {
		return
	}
	s.AutoMergesEnded = append(s.AutoMergesEnded, issueID)
	s.stopTasks(ctx, actor, d.ID)
	now := time.Now()
	d.State, d.Needs, d.PausedAt, d.PausedBy, d.EndedAt, d.EndReason = issues.DriveEnded, "", nil, nil, &now, reason
	d.Version++
	if p := d.NewestPlan(); p != nil && p.State == issues.PlanWaiting {
		p.State = issues.PlanClosed
	}
}

// DefaultHead answers what Heads says.
func (s *Store) DefaultHead(_ context.Context, repoID uuid.UUID) (string, error) {
	return s.Heads[repoID], nil
}
