package issues

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
)

// The kinds of the tasks a drive gives its agent: KindPlanTask plans, and its token pushes nothing whatever its agent
// may do; KindTask does what the approved plan says.
const (
	KindPlanTask = agents.KindPlan
	KindTask     = "issue"
)

// Agents is the agents service, as the issues hand one of theirs to an agent: Prepare checks that the viewer may
// assign the agent the task and answers it, to record, and Guard shows tasks of a kind only to viewers who read the
// issues they are about.
type Agents interface {
	Prepare(ctx context.Context, v Viewer, orgID, agentID uuid.UUID, in agents.TaskInput) (agents.Task, error)
	Guard(kind string)
}

// Tasks is the agents' store, as the issues record the tasks they give agents: called with the context of the
// issues store's Transact, it records the task in that transaction.
type Tasks interface {
	Assign(ctx context.Context, actor uuid.UUID, t agents.Task) (agents.Task, error)
}

// WithAgents has the service hand issues to agents through a and t, whose plans are messages it posts through c, and
// answers it. Without them, an issue assigned to an agent starts no drive. A task of an issue carries its title and
// description, so a shows it only to viewers who read the issue.
func (s *Service) WithAgents(a Agents, t Tasks, c Comments) *Service {
	a.Guard(KindPlanTask)
	a.Guard(KindTask)
	s.agents, s.tasks, s.comments = a, t, c
	return s
}

// save records next through write, and answers it as kept. When write assigns next (assigned) to an agent that may work
// on it (workable), that starts the agent's drive with a task that plans, which takes agents.assign. The drive commits
// with the issue, or neither does. The store ends the drive that the change of an assignee or of a status ends.
func (s *Service) save(ctx context.Context, v Viewer, next Issue, assigned bool, write func(ctx context.Context) (Issue, error)) (Issue, error) {
	if !assigned || !s.workable(next) {
		return write(ctx)
	}
	drive, task, err := s.handOver(ctx, v, next)
	if err != nil {
		return Issue{}, err
	}
	var out Issue
	err = s.store.Transact(ctx, v.ID, func(ctx context.Context) error {
		if out, err = write(ctx); err != nil {
			return err
		}
		out, err = s.start(ctx, v, out, drive, task)
		return err
	})
	if err != nil {
		return Issue{}, fmt.Errorf("saving the issue with its agent's drive: %w", err)
	}
	return out, nil
}

// workable reports whether issue is an agent's to work on: assigned to one, open and not an epic, which no
// agent works on yet.
func (s *Service) workable(issue Issue) bool {
	return s.agents != nil && issue.Assignee != nil && issue.Assignee.IsAgent && issue.Kind != KindEpic && !issue.Status.Closed()
}

// idle reports whether the agent issue is assigned to does nothing about it: the issue closed since and opened again,
// or was assigned before agents wrote plans.
func (s *Service) idle(issue Issue) bool {
	return s.workable(issue) && issue.Drive == nil && (issue.Task == nil || !issue.Task.State.Active())
}

// begins reports whether handing issue to whom it is assigned to moves it to In progress: an agent starts on it then,
// long before it pushes a branch that would move the issue. A status that says more than Backlog or Todo stays.
func (s *Service) begins(issue Issue) bool {
	return s.workable(issue) && (issue.Status == StatusBacklog || issue.Status == StatusTodo)
}

// handOver checks that v may hand next to the agent it is assigned to, and answers the agent's drive and its first
// task, to record.
func (s *Service) handOver(ctx context.Context, v Viewer, next Issue) (Drive, agents.Task, error) {
	if err := s.readsFor(ctx, v, next); err != nil {
		return Drive{}, agents.Task{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Drive{}, agents.Task{}, fmt.Errorf("making the drive's ID: %w", err)
	}
	d := Drive{ID: id, OrgID: next.OrgID, IssueID: next.ID, Agent: *next.Assignee, AssignedBy: &Principal{ID: v.ID, DisplayName: v.DisplayName, Username: v.Username},
		State: DrivePlanning, Version: 1}
	task, err := s.driveTask(ctx, v, next, d)
	if err != nil {
		return Drive{}, agents.Task{}, fmt.Errorf("assigning the agent: %w", err)
	}
	if err := s.checkAgentComments(ctx, next); err != nil {
		return Drive{}, agents.Task{}, err
	}
	return d, task, nil
}

// checkAgentComments refuses to hand issue to an agent that may not post in its chat, where its plan goes, with a
// *orgs.ValidationError.
func (s *Service) checkAgentComments(ctx context.Context, issue Issue) error {
	writes, err := s.assigneeHolds(ctx, issue, PermWrite)
	if err != nil {
		return err
	}
	if !writes {
		return &orgs.ValidationError{Field: "assigneeID", Code: "assignee.readonly",
			Message: fmt.Sprintf("%s reads this issue but can't comment on it, so it couldn't post its plan: give it a role with %s on the issue's repository", issue.Assignee.DisplayName, PermWrite)}
	}
	return nil
}

// start records d, the drive of the issue out just written, and task, its first, with ctx's transaction, and answers
// the issue with both.
func (s *Service) start(ctx context.Context, v Viewer, out Issue, d Drive, task agents.Task) (Issue, error) {
	if err := s.store.StartDrive(ctx, v.ID, d); err != nil {
		return Issue{}, fmt.Errorf("starting the agent's drive: %w", err)
	}
	task.Title, task.Instructions = taskTitle(out, task.Kind), instructions(out, d) // which name its number
	recorded, err := s.tasks.Assign(ctx, v.ID, task)
	if err != nil {
		return Issue{}, fmt.Errorf("giving the agent its task: %w", err)
	}
	out.Task = &Task{Number: recorded.Number, State: recorded.State, RepoID: recorded.RepoID}
	out.Drive = &DriveSummary{State: d.State, Version: d.Version}
	return out, nil
}

// readsFor refuses to hand issue to an agent unless v reads the repository it is about, where the agent's task works
// within v's permissions.
func (s *Service) readsFor(ctx context.Context, v Viewer, issue Issue) error {
	switch reads, err := s.readsRepository(ctx, v, issue.Repository.ID); {
	case err != nil:
		return err
	case !reads:
		return &orgs.ValidationError{Field: "assigneeID", Code: "assignee.invalid",
			Message: "an agent works in the issue's repository, within your permissions, and you don't read it"}
	}
	return nil
}

// readsRepository reports whether v reads the repository.
func (s *Service) readsRepository(ctx context.Context, v Viewer, repoID uuid.UUID) (bool, error) {
	permissions, err := s.authz.Holds(ctx, v.ID, auth.ScopeRepository, repoID)
	if err != nil {
		return false, fmt.Errorf("reading the viewer's permissions on the repository: %w", err)
	}
	return slices.Contains(permissions, repos.PermRead), nil
}

// driveTask is the next task of d, the drive of issue, for v, whose permissions cap it, to record: one that plans, at
// the head of the repository's default branch, or one that does what the approved plan says.
func (s *Service) driveTask(ctx context.Context, v Viewer, issue Issue, d Drive) (agents.Task, error) {
	kind := KindTask
	if d.Phase() == DrivePlanning {
		kind = KindPlanTask
	}
	task, err := s.agents.Prepare(ctx, v, issue.OrgID, d.Agent.ID,
		agents.TaskInput{Title: taskTitle(issue, kind), Instructions: instructions(issue, d), RepoID: issue.Repository.ID})
	if err != nil {
		return agents.Task{}, fmt.Errorf("preparing the agent's task: %w", err)
	}
	task.Kind, task.IssueID, task.DriveID, task.ThreadID = kind, issue.ID, d.ID, d.ThreadID
	if kind == KindPlanTask {
		if task.SHA, err = s.store.DefaultHead(ctx, issue.Repository.ID); err != nil {
			return agents.Task{}, fmt.Errorf("finding what the agent plans at: %w", err)
		}
	}
	return task, nil
}

// taskTitle is the title of the task of kind that an issue gives its agent: its identifier and title, cut to what a
// task's title holds, after Plan for one that plans.
func taskTitle(issue Issue, kind string) string {
	title := issue.Identifier() + " " + issue.Title
	if kind == KindPlanTask {
		title = "Plan " + title
	}
	return cut(title, agents.MaxTitle)
}

// cut is s cut to its first n characters, its trailing spaces trimmed.
func cut(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return strings.TrimRight(string([]rune(s)[:n]), " \t\n")
}
