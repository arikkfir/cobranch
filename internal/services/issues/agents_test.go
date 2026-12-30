package issues_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/agents/agentstest"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats/chatstest"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/issues/issuestest"
	"cobranch.dev/internal/services/orgs"
)

// websiteHead is the head of website's default branch.
const websiteHead = "0123456789abcdef0123456789abcdef01234567"

// agentFixture is the issues fixture with an agent, Builder, which the service hands issues to, and Tara, a member
// whose role writes issues but assigns no agents.
type agentFixture struct {
	*fixture
	tasks   *agentstest.Store
	chats   *chatstest.Store
	builder agents.Agent
	tara    issues.Viewer
}

func newAgentFixture(t *testing.T) *agentFixture {
	t.Helper()
	f := &agentFixture{fixture: newFixture(t), tasks: agentstest.NewStore()}
	f.builder = f.tasks.AddAgent(agents.Agent{OrgID: f.acme.ID, Name: "Builder"})
	f.orgs.AddUser(f.builder.ID, "Builder")
	f.store.Agents[f.builder.ID] = f.acme.ID
	f.orgs.Grant(f.builder.ID, auth.RoleGuest, auth.ScopeOrganization, f.acme.ID)
	f.orgs.Grant(f.builder.ID, auth.RoleDeveloper, auth.ScopeRepository, f.website.ID)
	f.orgs.Grant(f.builder.ID, auth.RoleDeveloper, auth.ScopeRepository, f.secret.ID)
	f.tasks.Repos[f.website.ID] = agentstest.Repository{Org: f.acme.ID, Slug: "website"}
	f.tasks.Repos[f.secret.ID] = agentstest.Repository{Org: f.acme.ID, Slug: "secret"}
	for _, v := range []issues.Viewer{f.olivia, f.max} {
		f.tasks.Names[v.ID] = v.DisplayName
	}
	tracker := orgs.Role{ID: uuid.New(), OrgID: f.acme.ID, Name: "Tracker", Permissions: []string{"org.view", "org.read", "issues.read", "issues.write"}}
	f.orgs.RoleList = append(f.orgs.RoleList, tracker)
	f.tara = user("Tara")
	f.orgs.AddUser(f.tara.ID, "Tara")
	f.orgs.AddMember(f.acme.ID, f.tara.ID, tracker.ID)
	f.orgs.Grant(f.tara.ID, auth.RoleReader, auth.ScopeRepository, f.website.ID)
	f.chats = chatstest.NewStore()
	f.store.Heads = map[uuid.UUID]string{f.website.ID: websiteHead}
	f.service.WithAgents(agents.NewService(f.tasks, auth.NewAuthorizer(f.orgs)), f.tasks, issuestest.Comments{Store: f.chats, Issues: f.store}).WithFiles(&storing{})
	f.store.Tasks = f.tasks
	return f
}

// task is the organization's task of number, as the agents' store keeps it.
func (f *agentFixture) task(t *testing.T, number int64) agents.Task {
	t.Helper()
	task, err := f.tasks.Task(context.Background(), f.acme.ID, number)
	if err != nil {
		t.Fatalf("task %d: %v", number, err)
	}
	return task
}

func TestCreateAssignedToAnAgent(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	got := f.create(t, f.max, issues.Input{Title: "Fix the login", Description: "It **fails**.", AssigneeID: f.builder.ID, RepositoryID: f.website.ID})
	if got.Assignee == nil || !got.Assignee.IsAgent || got.Task == nil || got.Task.Number != 1 || got.Task.State != agents.TaskQueued ||
		got.Status != issues.StatusInProgress {
		t.Fatalf("Create = assignee %+v, task %+v, status %s; want Builder and task 1, queued, in progress", got.Assignee, got.Task, got.Status)
	}
	task := f.task(t, 1)
	want := agents.Task{Kind: issues.KindPlanTask, IssueID: got.ID, Title: "Plan ACME-1 Fix the login", RepoID: f.website.ID, SHA: websiteHead}
	if task.Kind != want.Kind || task.IssueID != want.IssueID || task.Title != want.Title || task.SHA != want.SHA ||
		!strings.HasPrefix(task.Instructions, "Issue ACME-1 is assigned to you.") || !strings.HasSuffix(task.Instructions, "\n\nIt **fails**.") ||
		task.RepoID != want.RepoID || task.Agent.ID != f.builder.ID || task.AssignedBy == nil || task.AssignedBy.ID != f.max.ID {
		t.Errorf("task = %+v; want %+v by Max", task, want)
	}
	read, err := f.service.Get(context.Background(), f.max, f.acme.ID, got.Number)
	if err != nil || read.Task == nil || read.Task.Number != 1 {
		t.Errorf("Get = %+v, %v; want task 1", read.Task, err)
	}
	read, err = f.service.Get(context.Background(), f.olivia, f.acme.ID, got.Number)
	if err != nil || read.Task == nil {
		t.Errorf("Get by the Owner = %+v, %v; want task 1", read.Task, err)
	}
}

// leftAsItWas fails t unless the issue of number is assigned to nobody and no agent has a task.
func (f *agentFixture) leftAsItWas(t *testing.T, number int) {
	t.Helper()
	if _, err := f.tasks.Task(context.Background(), f.acme.ID, 1); !errors.Is(err, orgs.ErrNotFound) {
		t.Errorf("a refused assignment left a task: %v", err)
	}
	if read, _ := f.service.Get(context.Background(), f.olivia, f.acme.ID, number); read.Assignee != nil {
		t.Errorf("a refused assignment assigned %+v", read.Assignee)
	}
}

func TestAssignAnAgent(t *testing.T) {
	t.Parallel()
	long := strings.Repeat("a", agents.MaxInstructions+10)
	tests := []struct {
		name string
		v    func(*agentFixture) issues.Viewer
		in   func(*agentFixture) issues.Input
		want error
		// title and instructions are the task's, when it gets one.
		title, instructions string
	}{
		{name: "a member", v: func(f *agentFixture) issues.Viewer { return f.max },
			in: func(*agentFixture) issues.Input { return issues.Input{Title: "Fix"} }, title: "Plan ACME-1 Fix"},
		{name: "a long title and description", v: func(f *agentFixture) issues.Viewer { return f.max },
			in: func(*agentFixture) issues.Input {
				return issues.Input{Title: strings.Repeat("t", issues.MaxTitle), Description: long}
			},
			title: "Plan ACME-1 " + strings.Repeat("t", agents.MaxTitle-len("Plan ACME-1 ")), instructions: "…it goes on: read the rest on the issue, in its description, its comments or its artifacts."},
		{name: "without agents.assign", v: func(f *agentFixture) issues.Viewer { return f.tara },
			in: func(*agentFixture) issues.Input { return issues.Input{Title: "Fix"} }, want: auth.ErrForbidden},
		{name: "a repository the assigner doesn't read", v: func(f *agentFixture) issues.Viewer { return f.tom },
			in: func(f *agentFixture) issues.Input { return issues.Input{Title: "Fix", RepositoryID: f.secret.ID} }, want: &orgs.ValidationError{}},
		{name: "the Owner, in any repository", v: func(f *agentFixture) issues.Viewer { return f.olivia },
			in: func(f *agentFixture) issues.Input { return issues.Input{Title: "Fix", RepositoryID: f.secret.ID} }, title: "Plan ACME-1 Fix"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newAgentFixture(t)
			created := f.create(t, f.olivia, tt.in(f))
			id := f.builder.ID
			got, err := f.service.Update(context.Background(), tt.v(f), f.acme.ID, created.Number, issues.Patch{AssigneeID: &id})
			if failed(t, "Update", err, tt.want) {
				f.leftAsItWas(t, created.Number)
				return
			}
			if got.Task == nil || got.Task.Number != 1 {
				t.Fatalf("Update task = %+v; want task 1", got.Task)
			}
			task := f.task(t, 1)
			if task.Title != tt.title || (tt.instructions != "" && !strings.HasSuffix(task.Instructions, tt.instructions)) ||
				len([]rune(task.Instructions)) > agents.MaxInstructions {
				t.Errorf("task = %q, %d characters of instructions; want %q ending %q", task.Title, len([]rune(task.Instructions)), tt.title, tt.instructions)
			}
		})
	}
}

// statusChanges are the changes of its status that the issue's activity says.
func (f *agentFixture) statusChanges(t *testing.T, issue issues.Issue) []issues.Change {
	t.Helper()
	events, err := f.service.Activity(context.Background(), f.max, f.acme.ID, issue.Number)
	if err != nil {
		t.Fatalf("Activity: %v", err)
	}
	var out []issues.Change
	for _, e := range events {
		for _, c := range e.Changes {
			if c.Field == "status" {
				out = append(out, c)
			}
		}
	}
	return out
}

// TestHandingOverStartsProgress moves an issue in Backlog or Todo to In progress as it is handed to an agent, whose work
// starts then, and leaves every other.
func TestHandingOverStartsProgress(t *testing.T) {
	t.Parallel()
	todo := issues.StatusTodo
	tests := []struct {
		name string
		// from is the issue's status before, and status the one the assignment sets, nil for none.
		from   issues.Status
		status *issues.Status
		// person is whether the issue is assigned to a person, not to the agent.
		person bool
		want   issues.Status
		// changes are the changes of status that its activity says.
		changes []issues.Change
	}{
		{name: "from Backlog", from: issues.StatusBacklog, want: issues.StatusInProgress, changes: []issues.Change{{Field: "status", From: "backlog", To: "in_progress"}}},
		{name: "from Todo", from: issues.StatusTodo, want: issues.StatusInProgress, changes: []issues.Change{{Field: "status", From: "todo", To: "in_progress"}}},
		{name: "as it opens again", from: issues.StatusCanceled, status: &todo, want: issues.StatusInProgress, changes: []issues.Change{{Field: "status", From: "canceled", To: "in_progress"}}},
		{name: "in progress, as a change says Todo", from: issues.StatusInProgress, status: &todo, want: issues.StatusInProgress},
		{name: "from Blocked", from: issues.StatusBlocked, want: issues.StatusBlocked},
		{name: "in review", from: issues.StatusInReview, want: issues.StatusInReview},
		{name: "while it is closed", from: issues.StatusDelivered, want: issues.StatusDelivered},
		{name: "to a person", from: issues.StatusBacklog, person: true, want: issues.StatusBacklog},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newAgentFixture(t)
			created := f.create(t, f.max, issues.Input{Title: "Fix", Status: tt.from, RepositoryID: f.website.ID})
			id := f.builder.ID
			if tt.person {
				id = f.olivia.ID
			}
			got := f.update(t, created, issues.Patch{AssigneeID: &id, Status: tt.status})
			if got.Status != tt.want || got.StatusOrigin != issues.StatusOriginHand {
				t.Errorf("status = %s by %s; want %s by hand", got.Status, got.StatusOrigin, tt.want)
			}
			if changes := f.statusChanges(t, created); !slices.Equal(changes, tt.changes) {
				t.Errorf("its activity says %+v; want %+v", changes, tt.changes)
			}
		})
	}
}

func TestReassignFromAnAgent(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	created := f.create(t, f.max, issues.Input{Title: "Fix", AssigneeID: f.builder.ID, RepositoryID: f.website.ID})
	olivia := f.olivia.ID
	got, err := f.service.Update(context.Background(), f.max, f.acme.ID, created.Number, issues.Patch{AssigneeID: &olivia})
	if err != nil || got.Task != nil {
		t.Fatalf("Update = task %+v, %v; want none", got.Task, err)
	}
	if task := f.task(t, 1); task.State != agents.TaskCancelled || task.CancelledBy == nil || task.CancelledBy.ID != f.max.ID {
		t.Errorf("the agent's task = %s by %+v; want cancelled by Max", task.State, task.CancelledBy)
	}
	builder := f.builder.ID
	if got, err = f.service.Update(context.Background(), f.max, f.acme.ID, created.Number, issues.Patch{AssigneeID: &builder}); err != nil || got.Task == nil || got.Task.Number != 2 {
		t.Fatalf("assigning it again = task %+v, %v; want task 2", got.Task, err)
	}
	f.tasks.SetState(f.acme.ID, 2, agents.TaskSucceeded)
	if got, err = f.service.Update(context.Background(), f.max, f.acme.ID, created.Number, issues.Patch{AssigneeID: &uuid.Nil}); err != nil || got.Assignee != nil {
		t.Fatalf("unassigning it after its task ended = %+v, %v", got.Assignee, err)
	}
	if task := f.task(t, 2); task.State != agents.TaskSucceeded {
		t.Errorf("an ended task = %s; want it as it ended", task.State)
	}
	done := issues.StatusDelivered
	if _, err = f.service.Update(context.Background(), f.max, f.acme.ID, created.Number, issues.Patch{AssigneeID: &builder, Status: &done}); err != nil {
		t.Fatal(err)
	}
	if got, err := f.tasks.Task(context.Background(), f.acme.ID, 3); err == nil {
		t.Errorf("closing the issue as it was assigned gave the agent task %+v; want none", got)
	}
}

func TestDeleteAnAgentsIssue(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	created := f.create(t, f.max, issues.Input{Title: "Fix", AssigneeID: f.builder.ID})
	if err := f.service.Delete(context.Background(), f.olivia, f.acme.ID, created.Number, created.Version); err != nil {
		t.Fatal(err)
	}
	if task := f.task(t, 1); task.State != agents.TaskCancelled {
		t.Errorf("the deleted issue's task = %s; want cancelled", task.State)
	}
}

func TestAgentTaskHidden(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	created := f.create(t, f.olivia, issues.Input{Title: "Secret work", AssigneeID: f.builder.ID, RepositoryID: f.secret.ID})
	if created.Task == nil {
		t.Fatal("Create gave the agent no task")
	}
	read, err := f.service.Get(context.Background(), f.tom, f.acme.ID, created.Number)
	if err != nil || read.Task != nil || read.Assignee == nil {
		t.Errorf("Get by a member who doesn't read the repository = %+v, task %+v, %v; want the assignee alone", read.Assignee, read.Task, err)
	}
}
