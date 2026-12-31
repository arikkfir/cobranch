package postgres

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/db/migrations"
	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/issues"
)

// issueTaskFixture is agentFixture with the issues' store.
type issueTaskFixture struct {
	*agentFixture
	is *IssueStore
}

func newIssueTaskFixture(t *testing.T) *issueTaskFixture {
	t.Helper()
	f := &issueTaskFixture{agentFixture: newAgentFixture(t)}
	f.is = NewIssueStore(f.pool)
	return f
}

// handOver records issue as write answers it, then gives Scout its task, in one of the issues store's transactions.
func (f *issueTaskFixture) handOver(ctx context.Context, write func(ctx context.Context) (issues.Issue, error), kind string) (issues.Issue, error) {
	var out issues.Issue
	err := f.is.Transact(ctx, f.max, func(ctx context.Context) error {
		var err error
		if out, err = write(ctx); err != nil {
			return err
		}
		_, err = f.a.Assign(ctx, f.max, agents.Task{ID: v7(), OrgID: f.acme.ID, Agent: agents.Principal{ID: f.scout.ID}, Kind: kind,
			AssignedBy: &agents.Principal{ID: f.max}, Title: "ACME-1 Fix", RepoID: f.website.ID, IssueID: out.ID})
		return err
	})
	return out, err
}

func TestIssueStoreAgentAssignee(t *testing.T) {
	t.Parallel()
	f := newIssueTaskFixture(t)
	ctx := context.Background()
	if p, err := f.is.Assignee(ctx, f.acme.ID, f.scout.ID); err != nil || !p.IsAgent || p.DisplayName != "Scout" {
		t.Errorf("Assignee(Scout) = %+v, %v; want the agent", p, err)
	}
	if _, err := f.is.Assignee(ctx, uuid.New(), f.scout.ID); !errors.Is(err, issues.ErrNotFound) {
		t.Errorf("Assignee(Scout) in another organization = %v, want %v", err, issues.ErrNotFound)
	}
}

func TestIssueStoreAgentTask(t *testing.T) {
	t.Parallel()
	f := newIssueTaskFixture(t)
	ctx := context.Background()
	issue := issues.Issue{ID: v7(), OrgID: f.acme.ID, Repository: &issues.Repository{ID: f.website.ID}, Kind: issues.KindIssue, Title: "Fix", Status: issues.StatusTodo, Assignee: &issues.Principal{ID: f.scout.ID},
		CreatedBy: &issues.Principal{ID: f.max}, CreatedAt: now, UpdatedAt: now, Version: 1}
	if _, err := f.handOver(ctx, func(ctx context.Context) (issues.Issue, error) { return f.is.Create(ctx, f.max, issue) }, issues.KindTask); err != nil {
		t.Fatal(err)
	}
	got, err := f.is.Get(ctx, f.acme.ID, 1)
	if err != nil || got.Assignee == nil || !got.Assignee.IsAgent || got.Task == nil || *got.Task != (issues.Task{Number: 1, State: agents.TaskQueued, RepoID: f.website.ID}) {
		t.Fatalf("Get() = assignee %+v, task %+v, %v; want Scout and task 1", got.Assignee, got.Task, err)
	}
	task, err := f.a.Task(ctx, f.acme.ID, 1)
	if err != nil || task.IssueID != issue.ID || task.Kind != issues.KindTask {
		t.Errorf("the task = %+v, %v; want of kind issue, naming the issue", task, err)
	}
	if w, err := f.a.TaskByID(ctx, task.ID); err != nil || w.IssueKey != "ACME" || w.IssueNumber != 1 {
		t.Errorf("TaskByID() = issue %s-%d, %v; want ACME-1", w.IssueKey, w.IssueNumber, err)
	}
	if list, _, err := f.is.List(ctx, f.acme.ID, issues.Query{Limit: 10}); err != nil || len(list) != 1 || list[0].Task == nil {
		t.Errorf("List() = %+v, %v; want the issue with its task", list, err)
	}

	// A task its kind refuses rolls the change of the issue back with it.
	next := got
	next.Title = "Fix it all"
	_, err = f.handOver(ctx, func(ctx context.Context) (issues.Issue, error) {
		return f.is.Update(ctx, f.max, next, got.Version, []issues.Change{{Field: "title", From: got.Title, To: next.Title}})
	}, "nonexistent")
	if err == nil {
		t.Fatal("a task of no kind was recorded")
	}
	if read, err := f.is.Get(ctx, f.acme.ID, 1); err != nil || read.Title != "Fix" || read.Version != got.Version {
		t.Errorf("Get() after a refused task = %q at %d, %v; want it as it was", read.Title, read.Version, err)
	}

	// Another assignee shows no task; the issue's deletion leaves its task, naming no issue.
	next = got
	next.Assignee = &issues.Principal{ID: f.max}
	if _, err := f.is.Update(ctx, f.max, next, got.Version, []issues.Change{{Field: "assignee", ToID: f.max}}); err != nil {
		t.Fatal(err)
	}
	read, err := f.is.Get(ctx, f.acme.ID, 1)
	if err != nil || read.Task != nil {
		t.Fatalf("Get() assigned to Max = task %+v, %v; want none", read.Task, err)
	}
	if err := f.is.Delete(ctx, f.olivia, read, read.Version); err != nil {
		t.Fatal(err)
	}
	if task, err := f.a.Task(ctx, f.acme.ID, 1); err != nil || task.IssueID != uuid.Nil {
		t.Errorf("the deleted issue's task = %+v, %v; want it, naming no issue", task, err)
	}
}

// TestTasksOfAnIssue has Scout work on ACME-1 twice, with a question in its chat between them, then on ACME-2: each task
// names its issue and which of the issue's tasks it is, and an issue's tasks are listed alone.
func TestTasksOfAnIssue(t *testing.T) {
	t.Parallel()
	f := newIssueTaskFixture(t)
	ctx := context.Background()
	issueIDs := map[int]uuid.UUID{1: v7(), 2: v7()}
	for number := 1; number <= 2; number++ {
		issue := issues.Issue{ID: issueIDs[number], OrgID: f.acme.ID, Repository: &issues.Repository{ID: f.website.ID}, Kind: issues.KindIssue, Title: fmt.Sprintf("Fix %d", number),
			Status: issues.StatusTodo, CreatedBy: &issues.Principal{ID: f.max}, CreatedAt: now, UpdatedAt: now, Version: 1}
		if _, err := f.is.Create(ctx, f.max, issue); err != nil {
			t.Fatal(err)
		}
	}
	threadID := v7()
	exec(ctx, t, f.pool, "INSERT INTO chat_threads (id, org_id, issue_id, created_by) VALUES ($1, $2, $3, $4)", threadID, f.acme.ID, issueIDs[1], f.max)
	for _, task := range []agents.Task{{Kind: agents.KindAssigned}, {IssueID: issueIDs[1], Kind: issues.KindTask}, {ThreadID: threadID, Kind: chats.KindIssueTask},
		{IssueID: issueIDs[1], ThreadID: threadID, Kind: issues.KindTask}, {IssueID: issueIDs[2], Kind: issues.KindTask}} {
		task.ID, task.OrgID, task.Agent, task.AssignedBy, task.Title = v7(), f.acme.ID, agents.Principal{ID: f.scout.ID}, &agents.Principal{ID: f.max}, "Work"
		if _, err := f.a.Assign(ctx, f.max, task); err != nil {
			t.Fatal(err)
		}
	}
	want := map[int64]*agents.TaskIssue{1: nil, 2: {Number: 1, Identifier: "ACME-1", Title: "Fix 1", TaskIndex: 1}, 3: {Number: 1, Identifier: "ACME-1", Title: "Fix 1", TaskIndex: 2},
		4: {Number: 1, Identifier: "ACME-1", Title: "Fix 1", TaskIndex: 3}, 5: {Number: 2, Identifier: "ACME-2", Title: "Fix 2", TaskIndex: 1}}
	for number, wantIssue := range want {
		if task, err := f.a.Task(ctx, f.acme.ID, number); err != nil || !reflect.DeepEqual(task.Issue, wantIssue) {
			t.Errorf("task %d is about %+v, %v; want %+v", number, task.Issue, err, wantIssue)
		}
	}
	all := agents.ReadableTasks{RepoIDs: []uuid.UUID{f.website.ID}}
	noIssues := agents.ReadableTasks{RepoIDs: all.RepoIDs, IssueKinds: []string{issues.KindTask, chats.KindIssueTask}}
	tests := []struct {
		name     string
		filter   agents.TaskFilter
		readable agents.ReadableTasks
		want     []int64
	}{
		{name: "ACME-1's", filter: agents.TaskFilter{IssueID: issueIDs[1]}, readable: all, want: []int64{4, 3, 2}},
		{name: "ACME-1's before the last", filter: agents.TaskFilter{IssueID: issueIDs[1], Before: 4}, readable: all, want: []int64{3, 2}},
		{name: "ACME-2's", filter: agents.TaskFilter{IssueID: issueIDs[2]}, readable: all, want: []int64{5}},
		{name: "those of an issue the viewer doesn't read", filter: agents.TaskFilter{IssueID: issueIDs[1]}, readable: noIssues},
		{name: "no issue's", filter: agents.TaskFilter{IssueID: uuid.New()}, readable: all},
	}
	for _, tt := range tests {
		list, err := f.a.Tasks(ctx, f.acme.ID, tt.filter, tt.readable, 10)
		if err != nil {
			t.Fatal(err)
		}
		var numbers []int64
		for _, task := range list {
			numbers = append(numbers, task.Number)
			if !reflect.DeepEqual(task.Issue, want[task.Number]) {
				t.Errorf("%s: task %d is about %+v, want %+v", tt.name, task.Number, task.Issue, want[task.Number])
			}
		}
		if !slices.Equal(numbers, tt.want) {
			t.Errorf("%s: Tasks() = %v, want %v", tt.name, numbers, tt.want)
		}
	}
}

// TestTasksOfAnIssueForSome has Max ask Scout twice on ACME-1 for himself and Nia, in a thread for everyone and in one of
// their own, before a task of the issue that everyone sees: to Olivia, who reads the issue, that one is the issue's first,
// and the others have their place among the organization's tasks, but none among the issue's.
func TestTasksOfAnIssueForSome(t *testing.T) {
	t.Parallel()
	f := newIssueTaskFixture(t)
	ctx := context.Background()
	issue := issues.Issue{ID: v7(), OrgID: f.acme.ID, Repository: &issues.Repository{ID: f.website.ID}, Kind: issues.KindIssue, Title: "Fix", Status: issues.StatusTodo,
		CreatedBy: &issues.Principal{ID: f.max}, CreatedAt: now, UpdatedAt: now, Version: 1}
	if _, err := f.is.Create(ctx, f.max, issue); err != nil {
		t.Fatal(err)
	}
	subj, err := f.s.Issue(ctx, f.acme.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	for _, thread := range []uuid.UUID{f.everyones(t, subj), uuid.Nil} {
		hidden := f.chatTask(true)
		hidden.Kind = chats.KindIssueTask
		f.whisper(t, subj, thread, &hidden, f.max, f.nia, f.scout.ID)
	}
	open := f.chatTask(false)
	open.Kind, open.IssueID = issues.KindTask, issue.ID
	if _, err := f.a.Assign(ctx, f.max, open); err != nil {
		t.Fatal(err)
	}
	readable := agents.ReadableTasks{RepoIDs: []uuid.UUID{f.website.ID}, IssueKinds: []string{issues.KindTask, chats.KindIssueTask}, IssueScopeIDs: []uuid.UUID{f.website.ID}}
	for _, tt := range []struct {
		name       string
		reader     uuid.UUID
		taskIndex  int64
		ofTheIssue int
		hidden     int
	}{
		{name: "Max", reader: f.max, taskIndex: 3, ofTheIssue: 3},
		{name: "Olivia", reader: f.olivia, taskIndex: 1, ofTheIssue: 1, hidden: 2},
	} {
		all, err := f.a.Tasks(asReader(tt.reader), f.acme.ID, agents.TaskFilter{}, readable, 10)
		if err != nil || len(all) != 3 || all[0].Issue == nil || all[0].Issue.TaskIndex != tt.taskIndex {
			t.Fatalf("Tasks() for %s = %+v, %v; want 3, the newest the issue's number %d", tt.name, all, err, tt.taskIndex)
		}
		hidden := 0
		for _, task := range all {
			if task.HiddenFrom(tt.reader) {
				hidden++
			}
		}
		of, err := f.a.Tasks(asReader(tt.reader), f.acme.ID, agents.TaskFilter{IssueID: issue.ID}, readable, 10)
		if err != nil || len(of) != tt.ofTheIssue || hidden != tt.hidden {
			t.Errorf("Tasks(the issue's) for %s = %+v, %v, with %d hidden of all; want %d and %d", tt.name, of, err, hidden, tt.ofTheIssue, tt.hidden)
		}
		if one, err := f.a.Task(asReader(tt.reader), f.acme.ID, all[0].Number); err != nil || one.Issue.TaskIndex != tt.taskIndex {
			t.Errorf("Task() for %s = %+v, %v; want the issue's number %d", tt.name, one.Issue, err, tt.taskIndex)
		}
	}
}

// TestIssueTaskRepository checks that a task is read with the repository its issue belongs to now, whatever repository it
// works in, and listed for whoever reads that repository's issues.
func TestIssueTaskRepository(t *testing.T) {
	t.Parallel()
	f := newIssueTaskFixture(t)
	ctx := context.Background()
	issue := issues.Issue{ID: v7(), OrgID: f.acme.ID, Kind: issues.KindIssue, Title: "Fix", Status: issues.StatusTodo, Repository: &issues.Repository{ID: f.website.ID},
		Assignee: &issues.Principal{ID: f.scout.ID}, CreatedBy: &issues.Principal{ID: f.max}, CreatedAt: now, UpdatedAt: now, Version: 1}
	if _, err := f.handOver(ctx, func(ctx context.Context) (issues.Issue, error) { return f.is.Create(ctx, f.max, issue) }, issues.KindTask); err != nil {
		t.Fatal(err)
	}
	got, err := f.is.Get(ctx, f.acme.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	check := func(when string, readRepoID, otherRepoID uuid.UUID) {
		t.Helper()
		if task, err := f.a.Task(ctx, f.acme.ID, 1); err != nil || task.RepoID != f.website.ID || task.IssueRepoID != readRepoID {
			t.Errorf("%s, Task() = %+v, %v; want it in website, its issue in %s", when, task, err, readRepoID)
		}
		for repoID, want := range map[uuid.UUID]int{readRepoID: 1, otherRepoID: 0} {
			list, err := f.a.Tasks(ctx, f.acme.ID, agents.TaskFilter{}, agents.ReadableTasks{RepoIDs: []uuid.UUID{f.website.ID},
				IssueKinds: []string{issues.KindTask}, IssueScopeIDs: []uuid.UUID{repoID}}, 10)
			if err != nil || len(list) != want {
				t.Errorf("%s, Tasks() for a reader of the issues of %s = %+v, %v; want %d", when, repoID, list, err, want)
			}
		}
	}
	check("filed in website", f.website.ID, f.secret.ID)
	moved := got
	moved.Repository = &issues.Repository{ID: f.secret.ID}
	if _, err := f.is.Update(ctx, f.max, moved, got.Version, []issues.Change{{Field: "repository", From: "website", To: "secret"}}); err != nil {
		t.Fatal(err)
	}
	check("moved to secret", f.secret.ID, f.website.ID)
}

func TestIssueTasksMigration(t *testing.T) {
	t.Parallel()
	f := newIssueTaskFixture(t)
	ctx := context.Background()
	issue := issues.Issue{ID: v7(), OrgID: f.acme.ID, Repository: &issues.Repository{ID: f.website.ID}, Kind: issues.KindIssue, Title: "Fix", Status: issues.StatusTodo, Assignee: &issues.Principal{ID: f.scout.ID},
		CreatedBy: &issues.Principal{ID: f.max}, CreatedAt: now, UpdatedAt: now, Version: 1}
	if _, err := f.handOver(ctx, func(ctx context.Context) (issues.Issue, error) { return f.is.Create(ctx, f.max, issue) }, issues.KindTask); err != nil {
		t.Fatal(err)
	}
	f.assigned(t, "Look around", false, uuid.Nil)
	// Down past the migration forgets the issues' tasks and keeps the others; up again takes them anew.
	schema := newSchema(t, f.pool, migrations.FS, migrations.Go...)
	if _, err := schema.provider.DownTo(ctx, 35); err != nil {
		t.Fatal(err)
	}
	if n := count(t, f.pool, "SELECT count(*) FROM agent_tasks"); n != 1 {
		t.Errorf("%d tasks after rolling back, want the one that names no issue", n)
	}
	if _, err := schema.provider.Up(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := f.handOver(ctx, func(ctx context.Context) (issues.Issue, error) { return f.is.Get(ctx, f.acme.ID, 1) }, issues.KindTask); err != nil {
		t.Errorf("a task of an issue after the migration ran again: %v", err)
	}
}
