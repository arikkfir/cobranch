package postgres

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/artifacts"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/issues"
)

// StartDrive records the drive of an issue just assigned to its agent, for actor (issues.DriveStore).
func (s *IssueStore) StartDrive(ctx context.Context, actor uuid.UUID, d issues.Drive) error {
	return s.db.In(d.OrgID).Transact(ctx, "starting the drive", actor, func(ctx context.Context, q *queries.Queries) error {
		if err := q.InsertDrive(ctx, queries.InsertDriveParams{ID: d.ID, OrgID: d.OrgID, IssueID: d.IssueID, AgentID: d.Agent.ID, AssignedBy: principalID(d.AssignedBy)}); err != nil {
			return fmt.Errorf("inserting the drive: %w", err)
		}
		return nil
	})
}

// Drive finds the issue's newest drive with its plans, or issues.ErrDriveNotFound (issues.DriveStore).
func (s *IssueStore) Drive(ctx context.Context, issueID uuid.UUID) (issues.Drive, error) {
	scope := s.db.Of(Issues, issueID)
	r, err := scope.IssueDrive(ctx, issues.MaxNotes+1, issueID)
	if errors.Is(err, pgx.ErrNoRows) {
		return issues.Drive{}, issues.ErrDriveNotFound
	}
	if err != nil {
		return issues.Drive{}, fmt.Errorf("finding the drive of issue %s: %w", issueID, err)
	}
	d := driveOf(r)
	plans, err := scope.DrivePlans(ctx, d.ID)
	if err != nil {
		return issues.Drive{}, fmt.Errorf("listing the plans of drive %s: %w", d.ID, err)
	}
	for _, p := range plans {
		d.Plans = append(d.Plans, planOf(p))
	}
	if newest := d.NewestPlan(); newest != nil && d.ThreadID == uuid.Nil { // its task named no thread, so its plan started one
		d.ThreadID = newest.ThreadID
	}
	return d, nil
}

// Questions finds what the agents of the issues of issueIDs that need an answer last wrote, by issue (issues.DriveStore).
func (s *IssueStore) Questions(ctx context.Context, orgID uuid.UUID, issueIDs []uuid.UUID) (map[uuid.UUID]string, error) {
	if len(issueIDs) == 0 {
		return nil, nil
	}
	rows, err := s.db.In(orgID).DriveQuestions(ctx, issues.MaxQuestion, issueIDs)
	if err != nil {
		return nil, fmt.Errorf("reading what the agents asked: %w", err)
	}
	questions := make(map[uuid.UUID]string, len(rows))
	for _, r := range rows {
		questions[r.IssueID] = r.Question
	}
	return questions, nil
}

// driveOf is the domain's view of a drive's row, without its plans.
func driveOf(r queries.IssueDriveRow) issues.Drive {
	d := r.Drive
	out := issues.Drive{ID: d.ID, OrgID: d.OrgID, IssueID: d.IssueID, State: issues.DriveState(d.State), Needs: issues.DriveNeed(orEmpty(d.Needs)),
		Agent:      issues.Principal{ID: d.AgentID, DisplayName: r.AgentName, Username: orEmpty(r.AgentUsername), IsAgent: true},
		AssignedBy: namedPrincipal(d.AssignedBy, r.AssignerName, r.AssignerUsername), PausedAt: d.PausedAt, PausedBy: namedPrincipal(d.PausedBy, r.PauserName, r.PauserUsername),
		EndedAt: d.EndedAt, EndReason: issues.EndReason(orEmpty(d.EndReason)), ThreadID: orNil(r.ThreadID), Spent: agents.USD(r.Spent), CreatedAt: d.CreatedAt, UpdatedAt: d.UpdatedAt, Version: d.Version}
	if r.TaskID != nil && r.TaskNumber != nil {
		out.TaskID, out.Task = *r.TaskID, &issues.Task{Number: *r.TaskNumber, State: agents.TaskState(orEmpty(r.TaskState)), RepoID: orNil(r.TaskRepoID)}
	}
	if d.NotesID != nil && r.NotesHead != nil {
		out.Notes = &issues.Notes{ArtifactID: *d.NotesID, Head: *r.NotesHead, Body: r.NotesBody, Attached: r.NotesAttached, TaskNumber: r.NotesTaskNumber}
	}
	return out
}

// namedPrincipal is the principal of id with its names; nil for none, and once it is gone.
func namedPrincipal(id *uuid.UUID, displayName, username *string) *issues.Principal {
	if id == nil || displayName == nil {
		return nil
	}
	return &issues.Principal{ID: *id, DisplayName: *displayName, Username: orEmpty(username)}
}

// planOf is the domain's view of a plan's row.
func planOf(r queries.DrivePlansRow) issues.Plan {
	p := issues.Plan{Number: int(r.Number), State: issues.PlanState(r.State), MessageID: r.MessageID, ThreadID: r.ThreadID, Body: r.Body, PostedAt: r.PostedAt,
		AnsweredBy: namedPrincipal(r.AnsweredBy, r.AnswererName, r.AnswererUsername), AnsweredAt: r.AnsweredAt, ReplyID: orNil(r.ReplyID), Request: r.Reply}
	if r.TaskNumber != nil {
		p.TaskNumber = *r.TaskNumber
	}
	return p
}

// HoldIssue holds the issue until the transaction of ctx ends, or answers issues.ErrNotFound (issues.DriveStore).
func (s *IssueStore) HoldIssue(ctx context.Context, issueID uuid.UUID) error {
	_, err := s.db.Of(Issues, issueID).LockDrivenIssue(ctx, issueID)
	if errors.Is(err, pgx.ErrNoRows) {
		return issues.ErrNotFound
	}
	if err != nil {
		return fmt.Errorf("holding issue %s: %w", issueID, err)
	}
	return nil
}

// EndAutoMerges turns off the auto-merges of the agent of the issue's live drive on the issue's live branches, for
// actor (issues.DriveStore).
func (s *IssueStore) EndAutoMerges(ctx context.Context, actor, issueID uuid.UUID) error {
	return s.db.Of(Issues, issueID).Transact(ctx, "turning the agent's auto-merges off", actor, func(ctx context.Context, q *queries.Queries) error {
		return endAgentAutoMerges(ctx, q, actor, issueID)
	})
}

// endAgentAutoMerges turns off the auto-merges that the agent of the issue's live drive holds on the issue's live
// branches, for actor. It locks the branches, by ID, so it runs before the issue's own lock.
func endAgentAutoMerges(ctx context.Context, q *queries.Queries, actor, issueID uuid.UUID) error {
	branches, err := q.LockAgentAutoMerges(ctx, issueID)
	if err != nil {
		return fmt.Errorf("finding the agent's auto-merges: %w", err)
	}
	for _, b := range branches {
		if err := endAutoMerge(ctx, q, b.OrgID, b.RepoID, b.ID, b.Name, actor,
			autoMergeEndedJSON{Reason: code.AutoMergeTurnedOff, At: time.Now(), By: &actor}); err != nil {
			return err
		}
	}
	return nil
}

// SaveDrive records c for actor: it cancels the drive's active task when c says why, writes the drive over the version
// it was read at, and then c's plan and event. issues.ErrDriveChanged when the drive is at another version now, or
// ended (issues.DriveStore).
func (s *IssueStore) SaveDrive(ctx context.Context, actor uuid.UUID, c issues.DriveChange) error {
	d := c.Drive
	return s.db.In(d.OrgID).Transact(ctx, "saving the drive", actor, func(ctx context.Context, q *queries.Queries) error {
		if c.StopReason != "" { // the tasks before the drive, as a task that moves locks them
			if err := cancelIssueTasks(ctx, q, d.OrgID, d.IssueID, actor, c.StopReason); err != nil {
				return err
			}
		}
		if err := updateDrive(ctx, q, queries.UpdateDriveParams{State: string(d.State), Needs: optional(string(d.Needs)), PausedAt: d.PausedAt,
			PausedBy: principalID(d.PausedBy), ID: d.ID, Version: d.Version}); err != nil {
			return err
		}
		if c.Plan != nil {
			if err := savePlan(ctx, q, actor, d, *c.Plan); err != nil {
				return err
			}
		}
		event := issues.EventDrive{AgentName: d.Agent.DisplayName, Needs: d.Needs}
		if c.Plan != nil {
			event.PlanNumber = c.Plan.Number
		}
		return driveEvent(ctx, q, actor, d.OrgID, d.IssueID, c.Event, event)
	})
}

// SaveNotes writes page as the notes of d, for actor: the next version of their artifact, or for a drive without one page
// itself. It puts it on the issue, open to its readers, unless it is there (issues.NotesStore).
func (s *IssueStore) SaveNotes(ctx context.Context, actor uuid.UUID, issue issues.Issue, d issues.Drive, page artifacts.NewArtifact, limit int64) error {
	return s.db.In(d.OrgID).Transact(ctx, "saving the agent's notes", actor, func(ctx context.Context, q *queries.Queries) error {
		artifactID := page.Artifact.ID
		if d.Notes != nil {
			artifactID = d.Notes.ArtifactID
			err := addArtifactVersion(ctx, q, actor, artifactID, artifacts.AnyVersion, page.First, page.Artifact.TaskID, limit)
			if errors.Is(err, artifacts.ErrNotFound) { // deleted since the drive was read, which no longer names it
				return issues.ErrDriveChanged
			}
			if err != nil {
				return err
			}
		} else if err := createArtifact(ctx, q, actor, page, limit); err != nil {
			return err
		}
		_, err := lockIssueArtifact(ctx, q, issue.ID, artifactID, 0)
		if errors.Is(err, issues.ErrArtifactNotFound) { // new, or a person took it off
			err = attachArtifact(ctx, q, actor, issue, artifactID, true)
		}
		if err != nil {
			return err
		}
		updatedCount, err := q.SetDriveNotes(ctx, &artifactID, d.ID, d.Version)
		if err != nil {
			return fmt.Errorf("naming the notes of drive %s: %w", d.ID, err)
		}
		if updatedCount == 0 {
			return issues.ErrDriveChanged
		}
		return nil
	})
}

// updateDrive writes where a live drive stands: issues.ErrDriveChanged when it isn't at p's version, or ended.
func updateDrive(ctx context.Context, q *queries.Queries, p queries.UpdateDriveParams) error {
	updatedCount, err := q.UpdateDrive(ctx, p)
	if err != nil {
		return fmt.Errorf("writing drive %s: %w", p.ID, err)
	}
	if updatedCount == 0 {
		return issues.ErrDriveChanged
	}
	return nil
}

// savePlan records plan p of drive d: a new one that waits, in place of the one that waited, or actor's answer to the
// one that waits.
func savePlan(ctx context.Context, q *queries.Queries, actor uuid.UUID, d issues.Drive, p issues.Plan) error {
	number := int32(p.Number) //nolint:gosec // one more than the drive's last
	if p.State == issues.PlanWaiting {
		if err := q.CloseWaitingPlan(ctx, string(issues.PlanReplaced), d.ID); err != nil {
			return fmt.Errorf("replacing the plan that waited: %w", err)
		}
		if err := q.InsertDrivePlan(ctx, queries.InsertDrivePlanParams{DriveID: d.ID, Number: number, OrgID: d.OrgID, MessageID: p.MessageID, TaskID: idOrNil(d.TaskID)}); err != nil {
			return fmt.Errorf("inserting plan %d: %w", p.Number, err)
		}
		return nil
	}
	answeredCount, err := q.AnswerDrivePlan(ctx, queries.AnswerDrivePlanParams{State: string(p.State), AnsweredBy: &actor, ReplyID: idOrNil(p.ReplyID), DriveID: d.ID, Number: number})
	if err != nil {
		return fmt.Errorf("answering plan %d: %w", p.Number, err)
	}
	if answeredCount == 0 {
		return issues.ErrDriveChanged
	}
	return nil
}

// driveEvent appends event kind of the issue's drive, as actor, with what e names.
func driveEvent(ctx context.Context, q *queries.Queries, actor, orgID, issueID uuid.UUID, kind issues.EventKind, e issues.EventDrive) error {
	details := map[string]any{"agent": e.AgentName}
	if e.Needs != "" {
		details["needs"] = e.Needs
	}
	if e.PlanNumber != 0 {
		details["plan"] = e.PlanNumber
	}
	return issueEvent(ctx, q, orgID, actor, string(kind), issueID, details)
}

// cancelIssueTasks cancels, for actor and for reason, the active tasks that the issue's assignment gave its agent.
func cancelIssueTasks(ctx context.Context, q *queries.Queries, orgID, issueID, actor uuid.UUID, reason string) error {
	cancelled, err := q.CancelIssueTasks(ctx, &actor, reason, &issueID)
	if err != nil {
		return fmt.Errorf("cancelling the agent's task: %w", err)
	}
	for _, t := range cancelled {
		if err := orgEvent(ctx, q, &orgID, actor, "task.cancelled", t.ID, map[string]any{"number": t.Number}); err != nil {
			return err
		}
	}
	return nil
}

// driveEnd is why a change of an issue ends its drive; empty when it doesn't.
func driveEnd(issue issues.Issue, changes []issues.Change) issues.EndReason {
	changed := func(field string) bool {
		return slices.ContainsFunc(changes, func(c issues.Change) bool { return c.Field == field })
	}
	switch {
	case changed("assignee"):
		return issues.EndReassigned
	case changed("status") && issue.Status.Closed():
		return issues.EndIssueClosed
	}
	return ""
}

// endDrive ends the work of the issue's agent, for actor: its active task is cancelled, its live drive ends for reason
// and the plan that waits is closed. Nothing happens to an issue no agent works on. It runs under the issue's lock. The
// agent's auto-merges went off before it (endAgentAutoMerges).
func endDrive(ctx context.Context, q *queries.Queries, orgID, issueID, actor uuid.UUID, reason issues.EndReason) error {
	stopReason := "The issue closed."
	if reason == issues.EndReassigned {
		stopReason = "The issue is assigned to the agent no longer."
	}
	if err := cancelIssueTasks(ctx, q, orgID, issueID, actor, stopReason); err != nil {
		return err
	}
	driveID, err := q.EndDrive(ctx, string(reason), issueID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("ending the drive of issue %s: %w", issueID, err)
	}
	if err := q.CloseWaitingPlan(ctx, string(issues.PlanClosed), driveID); err != nil {
		return fmt.Errorf("closing the plan that waited: %w", err)
	}
	return nil
}

// followTask has the live drive that the task works in stand where the task's move to state leaves it, for actor, who
// moved it; nothing for a task of no drive. The caller holds the task's row, which it locked before the drive's.
func followTask(ctx context.Context, q *queries.Queries, actor, taskID uuid.UUID, state agents.TaskState) error {
	r, err := q.LockTaskDrive(ctx, taskID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("locking the task's drive: %w", err)
	}
	d := issues.Drive{State: issues.DriveState(r.State), Needs: issues.DriveNeed(orEmpty(r.Needs)), PausedAt: r.PausedAt}
	next, needs := d.AfterTask(r.TaskKind, state)
	if next == d.State && needs == d.Needs {
		return nil
	}
	if err := updateDrive(ctx, q, queries.UpdateDriveParams{State: string(next), Needs: optional(string(needs)), PausedAt: r.PausedAt, PausedBy: r.PausedBy,
		ID: r.ID, Version: r.Version}); err != nil {
		return err
	}
	if next != issues.DriveNeedsYou {
		return nil
	}
	return driveEvent(ctx, q, actor, r.OrgID, r.IssueID, issues.EventDriveNeedsYou, issues.EventDrive{AgentName: r.AgentName, Needs: needs})
}

// DefaultHead answers the head of the repository's default branch; empty for a repository without one
// (issues.DriveStore).
func (s *IssueStore) DefaultHead(ctx context.Context, repoID uuid.UUID) (string, error) {
	head, err := s.db.Of(Repositories, repoID).BranchHead(ctx, repoID, git.DefaultBranch)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("finding the head of %s: %w", git.DefaultBranch, err)
	}
	return head, nil
}

// agentWorkReader reads the work of the agents issues are assigned to: a scope of the store's, or a transaction's
// queries.
type agentWorkReader interface {
	IssueTasks(ctx context.Context, issueIDs []uuid.UUID) ([]queries.IssueTasksRow, error)
	IssueDrives(ctx context.Context, issueIDs []uuid.UUID) ([]queries.IssueDrivesRow, error)
}

// issueWorkReader reads the work on issues: a scope, or a transaction's queries.
type issueWorkReader interface {
	agentWorkReader
	stopsReader
}

// withWork sets the work on each of list: what an agent does on it, and how far each branch linked to it got on its way
// to live.
func withWork(ctx context.Context, q issueWorkReader, list []issues.Issue) error {
	if err := withAgentWork(ctx, q, list); err != nil {
		return err
	}
	var ids []uuid.UUID
	for _, issue := range list {
		for _, b := range issue.Branches {
			ids = append(ids, b.ID)
		}
	}
	slices.SortFunc(ids, func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
	stops, err := branchStopsOf(ctx, q, slices.Compact(ids)) // a branch may be linked to several of them
	if err != nil {
		return err
	}
	for _, issue := range list {
		for i := range issue.Branches {
			issue.Branches[i].Stops = stops[issue.Branches[i].ID]
		}
	}
	return nil
}

// withAgentWork sets on each of list whose assignee is an agent the newest task it gave the agent on it and its live
// drive, for a member: a visitor reads no agent's work, which their role may not read at all, so their issues show none.
func withAgentWork(ctx context.Context, q agentWorkReader, list []issues.Issue) error {
	ids := make([]uuid.UUID, 0, len(list))
	at := make(map[uuid.UUID]int, len(list))
	for i := range list {
		list[i].Task, list[i].Drive = nil, nil
		if a := list[i].Assignee; a != nil && a.IsAgent {
			ids, at[list[i].ID] = append(ids, list[i].ID), i
		}
	}
	if auth.Visiting(ctx) || len(ids) == 0 {
		return nil
	}
	tasks, err := q.IssueTasks(ctx, ids)
	if err != nil {
		return fmt.Errorf("reading the issues' tasks: %w", err)
	}
	for _, r := range tasks {
		list[at[r.IssueID]].Task = &issues.Task{Number: r.Number, State: agents.TaskState(r.State), RepoID: orNil(r.RepoID)}
	}
	drives, err := q.IssueDrives(ctx, ids)
	if err != nil {
		return fmt.Errorf("reading the issues' drives: %w", err)
	}
	for _, r := range drives {
		list[at[r.IssueID]].Drive = &issues.DriveSummary{State: issues.DriveState(r.State), Needs: issues.DriveNeed(orEmpty(r.Needs)), Paused: r.Paused,
			WaitingPlanNumber: int(r.WaitingPlan), Version: r.Version}
	}
	return nil
}
