package issues

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/chats"
)

// DriveState is where a drive stands.
type DriveState string

// The states. A pause is none of them: the drive keeps the state it was paused in.
const (
	// DrivePlanning is an agent that writes its plan, and pushes nothing.
	DrivePlanning DriveState = "planning"
	// DriveNeedsYou is a drive that waits for a person, for what its Needs says.
	DriveNeedsYou DriveState = "needs_you"
	// DriveWorking is an agent that does what its approved plan says.
	DriveWorking DriveState = "working"
	// DriveAsleep is an agent with nothing left to do now, which no task works for.
	DriveAsleep DriveState = "asleep"
	// DriveEnded is a drive whose issue closed or left the agent. It never starts again.
	DriveEnded DriveState = "ended"
)

// DriveNeed is what a drive in DriveNeedsYou waits for a person to do.
type DriveNeed string

// The needs.
const (
	// NeedsApproval is a plan that waits for a yes, or for the changes a person wants.
	NeedsApproval DriveNeed = "approval"
	// NeedsAnswer is a task that asked a question in its thread and waits for the answer.
	NeedsAnswer DriveNeed = "answer"
	// NeedsResume is a task that ended before its work did: it failed, was cancelled, or planned and posted no plan.
	NeedsResume DriveNeed = "resume"
)

// EndReason is why a drive ended.
type EndReason string

// The reasons.
const (
	EndReassigned  EndReason = "reassigned"
	EndIssueClosed EndReason = "issue_closed"
)

// PlanState is what became of a drive's plan.
type PlanState string

// The states of a plan. A drive has one that waits at most, its newest.
const (
	PlanWaiting      PlanState = "waiting"
	PlanApproved     PlanState = "approved"
	PlanChangesAsked PlanState = "changes_asked"
	// PlanReplaced is a plan its agent posted a newer one over before anyone answered it.
	PlanReplaced PlanState = "replaced"
	// PlanClosed is a plan nobody had answered when its drive ended.
	PlanClosed PlanState = "closed"
)

// Plan is one version of what an agent means to do about an issue. It is a message of the issue's chat, which holds
// what it says; a person answers it with an action of its own, never by what a comment says.
type Plan struct {
	// Number counts the drive's plans from 1.
	Number int
	State  PlanState
	// MessageID and ThreadID name its message and the thread it is in. Body is what it says, empty once the message was
	// deleted.
	MessageID uuid.UUID
	ThreadID  uuid.UUID
	Body      string
	// TaskNumber is the task that wrote it; 0 once the task is gone.
	TaskNumber int64
	PostedAt   time.Time
	// AnsweredBy and AnsweredAt say who approved it or asked for changes, and when; nil while nobody has, and AnsweredBy
	// once they are gone.
	AnsweredBy *Principal
	AnsweredAt *time.Time
	// ReplyID is the message whoever answered it wrote with their answer, and Reply what it says: the changes they ask
	// for, or, with a yes, their answers to its questions; uuid.Nil and empty for none.
	ReplyID uuid.UUID
	Reply   string
}

// Drive is one agent's work on one issue, from its assignment until the issue closes or leaves the agent. Its tasks do
// the work, one at a time. An issue has one live drive at most.
type Drive struct {
	ID      uuid.UUID
	OrgID   uuid.UUID
	IssueID uuid.UUID
	Agent   Principal
	// AssignedBy is who assigned the issue to the agent, the assigner of each of its tasks; nil once they are gone.
	AssignedBy *Principal
	State      DriveState
	// Needs is what it waits for a person to do in DriveNeedsYou; empty in any other state.
	Needs DriveNeed
	// PausedAt is when a person paused it, and PausedBy who, nil once they are gone. No task of it runs while it is
	// paused, whatever its state. Both are nil while it isn't.
	PausedAt *time.Time
	PausedBy *Principal
	// EndedAt and EndReason say when and why it ended; nil and empty while it is live.
	EndedAt   *time.Time
	EndReason EndReason
	// Task is its newest task; nil for none, and for a viewer who doesn't read the repository the task works in. TaskID is
	// the task's ID, for the agent that works it.
	Task   *Task
	TaskID uuid.UUID
	// ThreadID is the thread its plans and its tasks talk in; uuid.Nil until one does.
	ThreadID uuid.UUID
	// Plans are its plans, the first first.
	Plans []Plan
	// Notes are what its agent last wrote of its work; nil until it did, and once their artifact was deleted.
	Notes *Notes
	// Spent is what the calls of all of its tasks cost, those the viewer doesn't read too: the organization's money.
	Spent     agents.USD
	CreatedAt time.Time
	UpdatedAt time.Time
	// Version counts its changes from 1: it is its ETag.
	Version int64
}

// DriveSummary is an issue's live drive as the issue and its lists show it.
type DriveSummary struct {
	State  DriveState
	Needs  DriveNeed
	Paused bool
	// WaitingPlanNumber is the plan that waits for an answer; 0 for none.
	WaitingPlanNumber int
	Version           int64
}

// AgentPaused is what property agent answers for a drive that is paused, whatever its state.
const AgentPaused = "paused"

// AgentStates lists the values of property agent, those that ask something of a person first.
var AgentStates = []string{string(DriveNeedsYou), string(DrivePlanning), string(DriveWorking), string(DriveAsleep), AgentPaused}

// AgentState is d as property agent shows it: one of AgentStates.
func (d DriveSummary) AgentState() string {
	if d.Paused {
		return AgentPaused
	}
	return string(d.State)
}

// NewestPlan is the drive's newest plan; nil for none.
func (d Drive) NewestPlan() *Plan {
	if len(d.Plans) == 0 {
		return nil
	}
	return &d.Plans[len(d.Plans)-1]
}

// Plan is the drive's plan of number; nil for none.
func (d Drive) Plan(number int) *Plan {
	if n := slices.IndexFunc(d.Plans, func(p Plan) bool { return p.Number == number }); n >= 0 {
		return &d.Plans[n]
	}
	return nil
}

// Phase is what a task of the drive does next: work once its newest plan is approved, and plan until then, or again once
// that plan's message was deleted.
func (d Drive) Phase() DriveState {
	if p := d.NewestPlan(); p != nil && p.State == PlanApproved && p.Body != "" {
		return DriveWorking
	}
	return DrivePlanning
}

// Worked reports whether a task of the drive began the work its newest plan was approved for, or the work of an approved
// plan before it.
func (d Drive) Worked() bool {
	for i, p := range d.Plans {
		if p.State == PlanApproved && (i < len(d.Plans)-1 || d.Task != nil && d.Task.Number > p.TaskNumber) {
			return true
		}
	}
	return false
}

// AfterTask is where the drive stands, and what it needs, once its task of kind moved to state. A drive that ended, is
// paused or waits for its plan's answer stays as it is, whatever its task does.
func (d Drive) AfterTask(kind string, state agents.TaskState) (DriveState, DriveNeed) {
	phase := DriveWorking
	if kind == KindPlanTask {
		phase = DrivePlanning
	}
	switch {
	case d.State == DriveEnded || d.PausedAt != nil || d.Needs == NeedsApproval:
		return d.State, d.Needs
	case state == agents.TaskWaiting:
		return DriveNeedsYou, NeedsAnswer
	case state.Active():
		return phase, ""
	case state == agents.TaskSucceeded && phase == DriveWorking:
		return DriveAsleep, ""
	}
	return DriveNeedsYou, NeedsResume
}

// The errors of drives; an adapter maps each to its status.
var (
	// ErrDriveNotFound is an issue no agent was ever assigned, or whose agents' work the viewer doesn't see.
	ErrDriveNotFound = errors.New("no agent works on the issue")
	// ErrDriveEnded is a change of a drive that ended.
	ErrDriveEnded = errors.New("the agent's work on the issue ended: assign the issue again to start over")
	// ErrDriveChanged is a change of a drive that another change came before.
	ErrDriveChanged = errors.New("the agent's work on the issue changed meanwhile: read it again")
	// ErrDrivePaused is a pause of a drive that is paused.
	ErrDrivePaused = errors.New("the agent is paused")
	// ErrDriveRuns is a resumption of a drive that is neither paused nor stopped.
	ErrDriveRuns = errors.New("the agent isn't paused, and nothing stopped it")
	// ErrAssignerGone is a drive whose assigner is gone or may no longer assign its agent, so none of its tasks could do
	// anything.
	ErrAssignerGone = errors.New("whoever assigned the issue to the agent may no longer do so: assign the issue again")
	// ErrPlanNotFound is a plan the drive doesn't have.
	ErrPlanNotFound = errors.New("the agent posted no such plan")
	// ErrPlanAnswered is an answer to a plan that no longer waits for one.
	ErrPlanAnswered = errors.New("the plan no longer waits for an answer")
	// ErrPlanDeleted is an approval of a plan whose message was deleted, so nobody can read what it approves.
	ErrPlanDeleted = errors.New("the plan's message was deleted: ask for another plan")
)

// driveErrs are the errors a change of a drive answers.
var driveErrs = []error{ErrDriveNotFound, ErrDriveEnded, ErrDriveChanged, ErrDrivePaused, ErrDriveRuns, ErrAssignerGone, ErrPlanNotFound,
	ErrPlanAnswered, ErrPlanDeleted}

// ofDrive reports whether err is one of driveErrs.
func ofDrive(err error) bool {
	return slices.ContainsFunc(driveErrs, func(e error) bool { return errors.Is(err, e) })
}

// EventKind is what happened to a drive, as its issue's activity records it.
type EventKind string

// The events of a drive.
const (
	EventDriveNeedsYou     EventKind = "issue.drive_needs_you"
	EventDriveApproved     EventKind = "issue.drive_approved"
	EventDriveChangesAsked EventKind = "issue.drive_changes_asked"
	EventDrivePaused       EventKind = "issue.drive_paused"
	EventDriveResumed      EventKind = "issue.drive_resumed"
)

// EventDrive is what an event of a drive names: its agent, by the name it had then, what the drive needs and the plan it
// is about, empty and 0 for none.
type EventDrive struct {
	AgentName  string
	Needs      DriveNeed
	PlanNumber int
}

// DriveChange is a change of a drive, for DriveStore.SaveDrive.
type DriveChange struct {
	// Drive is the drive as the change leaves it, but for its version, which is the one it was read at.
	Drive Drive
	// Plan is the plan the change posts, in PlanWaiting, or answers, in the state its answer gave it; nil for neither.
	Plan *Plan
	// StopReason is why the change cancels the drive's active task; empty to leave the task be.
	StopReason string
	// Event is what the issue's activity says happened, with the drive's agent and needs and Plan's number.
	Event EventKind
}

// MaxQuestion is the most characters of an agent's question that Waiting answers.
const MaxQuestion = 1000

// DriveStore is what the database keeps of drives. An issue that closes or changes its assignee ends its live drive, by
// whichever write of Store's it does: the drive's active task is cancelled, the plan that waits is closed, and the
// auto-merges its agent holds on the issue's branches are turned off, all with that write.
type DriveStore interface {
	// StartDrive records the drive of an issue just assigned to its agent, for actor.
	StartDrive(ctx context.Context, actor uuid.UUID, d Drive) error
	// Drive finds the issue's newest drive, one that ended too, or ErrDriveNotFound.
	Drive(ctx context.Context, issueID uuid.UUID) (Drive, error)
	// Questions finds the first MaxQuestion characters of what the agents of those of the organization's issues of
	// issueIDs whose drives need an answer last wrote in their threads, by issue.
	Questions(ctx context.Context, orgID uuid.UUID, issueIDs []uuid.UUID) (map[uuid.UUID]string, error)
	// HoldIssue holds the issue against another change of it or of its drive until the transaction of ctx ends, or answers
	// ErrNotFound. Messages posted to its chat don't wait for it.
	HoldIssue(ctx context.Context, issueID uuid.UUID) error
	// EndAutoMerges turns off the auto-merges that the agent of the issue's live drive holds on the issue's live branches,
	// for actor. Within a transaction it comes before HoldIssue, as every change locks branches before issues.
	EndAutoMerges(ctx context.Context, actor, issueID uuid.UUID) error
	// SaveDrive records c for actor, within the transaction that holds the issue. It answers ErrDriveChanged when the
	// drive is at another version now, or ended.
	SaveDrive(ctx context.Context, actor uuid.UUID, c DriveChange) error
	// DefaultHead answers the head of a repository's default branch; empty for a repository without one.
	DefaultHead(ctx context.Context, repoID uuid.UUID) (string, error)
	NotesStore
}

// Comments is the chats' store, as a drive's plans, and the changes people want of them, are messages of its issue's
// chat: called with the context of the issues store's Transact, it posts them in that transaction.
type Comments interface {
	Issue(ctx context.Context, orgID uuid.UUID, number int) (chats.Subject, error)
	StartThread(ctx context.Context, by chats.Poster, subj chats.Subject, id, messageID uuid.UUID, anchor *chats.Anchor, content chats.MessageContent) (chats.Thread, bool, error)
	Post(ctx context.Context, by chats.Poster, subj chats.Subject, threadID, id uuid.UUID, content chats.MessageContent) (chats.Message, bool, error)
}
