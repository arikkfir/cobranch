package issues

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/orgs"
)

// onIssue are the attributes that name an issue on a span.
func onIssue(orgID uuid.UUID, number int) trace.SpanStartOption {
	return trace.WithAttributes(attribute.String("cobranch.organization.id", orgID.String()), attribute.Int("cobranch.issue.number", number))
}

// Drive finds the newest drive of one of the organization's issues, one that ended too, for v, who reads the issue. A
// visitor, who reads no agent's work, gets ErrDriveNotFound, as for an issue no agent was ever assigned.
func (s *Service) Drive(ctx context.Context, v Viewer, orgID uuid.UUID, number int) (Drive, error) {
	ctx, span := tracer.Start(ctx, "issues.Service.Drive", onIssue(orgID, number))
	defer span.End()
	issue, err := s.get(ctx, v, orgID, number)
	if err != nil {
		return Drive{}, recordFailure(span, "finding the issue's drive", err)
	}
	d, err := s.shownDrive(ctx, v, orgID, issue.ID)
	return d, recordFailure(span, "finding the issue's drive", err)
}

// shownDrive is the newest drive of the issue as v, who reads it, sees it: without its task unless v reads the
// repository the task works in.
func (s *Service) shownDrive(ctx context.Context, v Viewer, orgID, issueID uuid.UUID) (Drive, error) {
	if auth.Visiting(ctx) {
		return Drive{}, ErrDriveNotFound
	}
	d, err := s.store.Drive(ctx, issueID)
	if err != nil {
		return Drive{}, wrap("reading the drive", err)
	}
	if d.Task != nil && d.Task.RepoID != uuid.Nil {
		repoIDs, err := s.readable(ctx, v, orgID)
		if err != nil {
			return Drive{}, err
		}
		if !slices.Contains(repoIDs, d.Task.RepoID) {
			d.Task = nil
		}
	}
	return d, nil
}

// afterChange is drive d as v sees it once a change of it is saved, or ErrDriveChanged once another took its place.
func (s *Service) afterChange(ctx context.Context, v Viewer, d Drive) (Drive, error) {
	now, err := s.shownDrive(ctx, v, d.OrgID, d.IssueID)
	if err == nil && now.ID != d.ID {
		return Drive{}, ErrDriveChanged
	}
	return now, err
}

// PostPlan posts body as the next plan of the drive of one of the organization's issues, for v, the drive's agent, by
// its newest task alone, and answers the drive, which then waits for a person's answer, and whether it posted. It takes
// issues.write on the issue. The plan is a message of the issue's chat, in the thread the task talks in, or in one it
// starts, and replaces a plan that waits. Posting the plan that waits again changes nothing.
func (s *Service) PostPlan(ctx context.Context, v Viewer, orgID uuid.UUID, number int, body string) (Drive, bool, error) {
	ctx, span := tracer.Start(ctx, "issues.Service.PostPlan", onIssue(orgID, number))
	defer span.End()
	d, posted, err := s.postPlan(ctx, v, orgID, number, body)
	return d, posted, recordFailure(span, "posting the plan", err)
}

func (s *Service) postPlan(ctx context.Context, v Viewer, orgID uuid.UUID, number int, body string) (Drive, bool, error) {
	issue, d, err := s.ownDrive(ctx, v, orgID, number)
	if err != nil {
		return Drive{}, false, err
	}
	if err := chats.ValidateBody(body); err != nil {
		return Drive{}, false, err //nolint:wrapcheck // a validation error is the caller's answer as it is
	}
	newest := d.NewestPlan()
	if newest != nil && newest.State == PlanWaiting && newest.TaskNumber == d.Task.Number && newest.Body == body {
		return d, false, nil
	}
	plan := Plan{Number: 1, State: PlanWaiting, TaskNumber: d.Task.Number, Body: body}
	if newest != nil {
		plan.Number = newest.Number + 1
	}
	next := d
	next.State, next.Needs = DriveNeedsYou, NeedsApproval
	d, err = s.direct(ctx, v, issue, step{change: DriveChange{Drive: next, Plan: &plan, Event: EventDriveNeedsYou}, comment: body})
	return d, err == nil, err
}

// ApprovePlan approves the plan of number of the drive of one of the organization's issues, for v, a person, and
// answers the drive. It takes what directed says. Only the plan that waits can be approved, and only while its message
// is there. body, v's answers to the plan's questions, empty for none, is posted as v's reply in the plan's thread. A
// new task then does what the plan and the answers say, once the drive isn't paused.
func (s *Service) ApprovePlan(ctx context.Context, v Viewer, orgID uuid.UUID, number, planNumber int, body string) (Drive, error) {
	ctx, span := tracer.Start(ctx, "issues.Service.ApprovePlan", onIssue(orgID, number), trace.WithAttributes(attribute.Int("cobranch.plan.number", planNumber)))
	defer span.End()
	if body = strings.TrimSpace(body); body != "" {
		if err := chats.ValidateBody(body); err != nil {
			return Drive{}, recordFailure(span, "approving the plan", err)
		}
	}
	d, err := s.answer(ctx, v, orgID, number, planNumber, PlanApproved, body)
	return d, recordFailure(span, "approving the plan", err)
}

// RequestPlanChanges asks for changes to the plan of number of the drive of one of the organization's issues, in body,
// for v, a person, and answers the drive. It takes what directed says. body is posted as v's reply in the plan's
// thread. Only the plan that waits can be answered. A new task then plans again, once the drive isn't paused.
func (s *Service) RequestPlanChanges(ctx context.Context, v Viewer, orgID uuid.UUID, number, planNumber int, body string) (Drive, error) {
	ctx, span := tracer.Start(ctx, "issues.Service.RequestPlanChanges", onIssue(orgID, number), trace.WithAttributes(attribute.Int("cobranch.plan.number", planNumber)))
	defer span.End()
	if err := chats.ValidateBody(body); err != nil {
		return Drive{}, recordFailure(span, "asking for changes to the plan", err)
	}
	d, err := s.answer(ctx, v, orgID, number, planNumber, PlanChangesAsked, body)
	return d, recordFailure(span, "asking for changes to the plan", err)
}

// answer answers a drive's plan for v, which leaves it in state, PlanApproved or PlanChangesAsked, with what v wrote in
// reply, empty for nothing.
func (s *Service) answer(ctx context.Context, v Viewer, orgID uuid.UUID, number, planNumber int, state PlanState, reply string) (Drive, error) {
	issue, d, err := s.directed(ctx, v, orgID, number)
	if err != nil {
		return Drive{}, err
	}
	d.Plans = slices.Clone(d.Plans)
	plan := d.Plan(planNumber)
	switch {
	case plan == nil:
		return Drive{}, ErrPlanNotFound
	case plan.State != PlanWaiting:
		return Drive{}, ErrPlanAnswered
	case plan.Body == "" && state == PlanApproved:
		return Drive{}, ErrPlanDeleted
	}
	change := DriveChange{Plan: plan, Event: EventDriveApproved, StopReason: "Its plan was approved: another task works on it."}
	plan.State, plan.Reply = state, reply
	if state == PlanChangesAsked {
		change.Event, change.StopReason = EventDriveChangesAsked, "Changes to its plan were asked for: another task plans again."
	}
	d.State, d.Needs = d.Phase(), ""
	change.Drive = d
	next := step{change: change, comment: reply}
	if d.PausedAt == nil {
		if next.task, err = s.nextTask(ctx, issue, d); err != nil {
			return Drive{}, err
		}
	}
	return s.direct(ctx, v, issue, next)
}

// PauseDrive pauses the drive of one of the organization's issues for v, a person, and answers it. It takes what
// directed says. The drive's task is cancelled, the auto-merges its agent holds on the issue's branches are turned off,
// and no task of it starts until a person resumes it.
func (s *Service) PauseDrive(ctx context.Context, v Viewer, orgID uuid.UUID, number int) (Drive, error) {
	ctx, span := tracer.Start(ctx, "issues.Service.PauseDrive", onIssue(orgID, number))
	defer span.End()
	issue, d, err := s.directed(ctx, v, orgID, number)
	if err == nil && d.PausedAt != nil {
		err = ErrDrivePaused
	}
	if err != nil {
		return Drive{}, recordFailure(span, "pausing the agent", err)
	}
	now := s.now()
	d.PausedAt, d.PausedBy = &now, &Principal{ID: v.ID, DisplayName: v.DisplayName, Username: v.Username}
	d, err = s.direct(ctx, v, issue, step{autoMergesEnded: true,
		change: DriveChange{Drive: d, Event: EventDrivePaused, StopReason: "A person paused the agent's work on the issue."}})
	return d, recordFailure(span, "pausing the agent", err)
}

// ResumeDrive resumes the drive of one of the organization's issues for v, a person, and answers it: one that is
// paused, or one whose task ended before its work did. It takes what directed says. A new task goes on from where the
// drive stood, unless the drive is asleep or waits for its plan's answer. A drive that is neither is ErrDriveRuns.
func (s *Service) ResumeDrive(ctx context.Context, v Viewer, orgID uuid.UUID, number int) (Drive, error) {
	ctx, span := tracer.Start(ctx, "issues.Service.ResumeDrive", onIssue(orgID, number))
	defer span.End()
	issue, d, err := s.directed(ctx, v, orgID, number)
	if err == nil && d.PausedAt == nil && d.Needs != NeedsResume {
		err = ErrDriveRuns
	}
	if err != nil {
		return Drive{}, recordFailure(span, "resuming the agent", err)
	}
	d.PausedAt, d.PausedBy = nil, nil
	next := step{}
	if d.State != DriveAsleep && d.Needs != NeedsApproval {
		d.State, d.Needs = d.Phase(), ""
		if next.task, err = s.nextTask(ctx, issue, d); err != nil {
			return Drive{}, recordFailure(span, "resuming the agent", err)
		}
	}
	next.change = DriveChange{Drive: d, Event: EventDriveResumed}
	d, err = s.direct(ctx, v, issue, next)
	return d, recordFailure(span, "resuming the agent", err)
}

// directed finds the issue and its live drive for v, who means to direct its agent: a person who may assign the agent,
// with agents.assign at the organization, issues.write on the issue and reading its repository. An agent directs none.
func (s *Service) directed(ctx context.Context, v Viewer, orgID uuid.UUID, number int) (Issue, Drive, error) {
	if v.Kind == auth.KindAgent {
		return Issue{}, Drive{}, fmt.Errorf("%w: an agent directs no agent's work; a person does", auth.ErrForbidden)
	}
	issue, _, err := s.allowed(ctx, v, orgID, number, PermWrite)
	if err != nil {
		return Issue{}, Drive{}, err
	}
	if err := s.require(ctx, v, orgID, agents.PermAssign); err != nil {
		return Issue{}, Drive{}, err
	}
	reads, err := s.readsRepository(ctx, v, issue.Repository.ID)
	if err != nil {
		return Issue{}, Drive{}, err
	}
	if !reads {
		return Issue{}, Drive{}, fmt.Errorf("%w: directing an agent takes reading the repository it works in", auth.ErrForbidden)
	}
	d, err := s.store.Drive(ctx, issue.ID)
	switch {
	case err != nil:
		return Issue{}, Drive{}, wrap("reading the drive", err)
	case d.State == DriveEnded:
		return Issue{}, Drive{}, ErrDriveEnded
	}
	return issue, d, nil
}

// nextTask is driveTask for whoever assigned the issue to the drive's agent, whose permissions cap each of its tasks:
// ErrAssignerGone when they may no longer assign it.
func (s *Service) nextTask(ctx context.Context, issue Issue, d Drive) (*agents.Task, error) {
	if d.AssignedBy == nil {
		return nil, ErrAssignerGone
	}
	assigner := Viewer{Principal: auth.Principal{ID: d.AssignedBy.ID, DisplayName: d.AssignedBy.DisplayName, Username: d.AssignedBy.Username}}
	reads, err := s.readsRepository(ctx, assigner, issue.Repository.ID)
	if err != nil {
		return nil, err
	}
	if !reads {
		return nil, ErrAssignerGone
	}
	task, err := s.driveTask(ctx, assigner, issue, d)
	switch {
	case errors.Is(err, auth.ErrForbidden), errors.Is(err, orgs.ErrNotFound):
		return nil, ErrAssignerGone
	case err != nil:
		return nil, err
	}
	return &task, nil
}

// step is a change of a drive with what commits with it: the auto-merges it ends, the message it posts, which is its
// plan or what whoever answers one writes with it, empty for none, and the task it starts, nil for none.
type step struct {
	change          DriveChange
	autoMergesEnded bool
	comment         string
	task            *agents.Task
}

// direct makes the step next of the drive of issue for v, all of it or none, and answers the drive as v sees it then.
func (s *Service) direct(ctx context.Context, v Viewer, issue Issue, next step) (Drive, error) {
	var subj chats.Subject
	if next.comment != "" {
		var err error
		if subj, err = s.comments.Issue(ctx, issue.OrgID, issue.Number); err != nil {
			return Drive{}, fmt.Errorf("finding the issue's chat: %w", err)
		}
	}
	if err := s.store.Transact(ctx, v.ID, func(ctx context.Context) error { return s.take(ctx, v, issue.ID, subj, next) }); err != nil {
		return Drive{}, wrap("changing the drive", err)
	}
	return s.afterChange(ctx, v, next.change.Drive)
}

// take makes the step next of the drive of the issue of issueID for v, whose chat is subj, within the caller's
// transaction. The auto-merges lock branches, so they come before the issue, and the drive's row last.
func (s *Service) take(ctx context.Context, v Viewer, issueID uuid.UUID, subj chats.Subject, next step) error {
	if next.autoMergesEnded {
		if err := s.store.EndAutoMerges(ctx, v.ID, issueID); err != nil {
			return fmt.Errorf("turning the agent's auto-merges off: %w", err)
		}
	}
	if err := s.store.HoldIssue(ctx, issueID); err != nil {
		return wrap("holding the issue", err)
	}
	if next.comment != "" {
		if err := s.say(ctx, v, subj, &next); err != nil {
			return err
		}
	}
	if err := s.store.SaveDrive(ctx, v.ID, next.change); err != nil {
		return wrap("saving the drive", err)
	}
	if next.task != nil {
		if _, err := s.tasks.Assign(ctx, v.ID, *next.task); err != nil {
			return fmt.Errorf("giving the agent its task: %w", err)
		}
	}
	return nil
}

// say posts next's comment to the issue's chat for v, in the drive's thread or in one it starts, within the caller's
// transaction, and has the change's plan name it: as its message for a plan that is posted, and otherwise as its reply.
// The task next starts talks in that thread.
func (s *Service) say(ctx context.Context, v Viewer, subj chats.Subject, next *step) error {
	messageID, err := uuid.NewV7()
	if err != nil {
		return fmt.Errorf("making the message's ID: %w", err)
	}
	by := chats.Poster{ID: v.ID}
	by.TaskID, _ = auth.WorkingTask(ctx, v.ID)
	plan, content := next.change.Plan, chats.MessageContent{Body: next.comment}
	if plan.State == PlanWaiting {
		plan.MessageID, plan.ThreadID = messageID, next.change.Drive.ThreadID
	} else {
		plan.ReplyID = messageID
	}
	if plan.ThreadID == uuid.Nil {
		if plan.ThreadID, err = uuid.NewV7(); err != nil {
			return fmt.Errorf("making the thread's ID: %w", err)
		}
		if _, _, err := s.comments.StartThread(ctx, by, subj, plan.ThreadID, messageID, nil, content); err != nil {
			return fmt.Errorf("posting the plan: %w", err)
		}
	} else if _, _, err := s.comments.Post(ctx, by, subj, plan.ThreadID, messageID, content); err != nil {
		return fmt.Errorf("posting to the plan's thread: %w", err)
	}
	if next.task != nil {
		next.task.ThreadID = plan.ThreadID
	}
	return nil
}
