package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/db/migrations"
	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/artifacts"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/overview"
	"cobranch.dev/internal/services/taskrunner"
)

// driveFixture is issueTaskFixture with the services over its stores, as the API servers build them.
type driveFixture struct {
	*issueTaskFixture
	issues *issues.Service
	agents *agents.Service
	// person is Olivia, who may assign Scout, as a viewer.
	person issues.Viewer
}

func newDriveFixture(t *testing.T) *driveFixture {
	t.Helper()
	f := &driveFixture{issueTaskFixture: newIssueTaskFixture(t)}
	authorizer := auth.NewAuthorizer(NewOrgStore(f.pool))
	f.agents = agents.NewService(f.a, authorizer)
	f.issues = issues.NewService(f.is, nil, authorizer).WithAgents(f.agents, f.a, f.s).WithNotifier(ListenChanges(t.Context(), f.pool)).
		WithFiles(artifacts.NewService(NewArtifactStore(f.pool), authorizer, nil))
	f.person = issues.Viewer{Principal: auth.Principal{ID: f.olivia, Kind: auth.KindUser, DisplayName: "Olivia"}}
	return f
}

// working is Scout, and the context of a request with the token of its task of number.
func (f *driveFixture) working(t *testing.T, number int64) (context.Context, issues.Viewer) {
	t.Helper()
	task, err := f.a.Task(context.Background(), f.acme.ID, number)
	if err != nil {
		t.Fatal(err)
	}
	scout := auth.User{Principal: auth.Principal{ID: f.scout.ID, Kind: auth.KindAgent, DisplayName: "Scout"}}
	return auth.WithViewer(context.Background(), auth.Authentication{User: scout, Credential: auth.Credential{Kind: auth.CredentialTaskToken,
		PrincipalID: f.scout.ID, Task: auth.TaskGrant{ID: task.ID, OrgID: f.acme.ID, AssignerID: f.olivia}}}), scout
}

// starts has the controller mark Scout's task of number running.
func (f *driveFixture) starts(t *testing.T, number int64) {
	t.Helper()
	ctx := context.Background()
	task, err := f.a.Task(ctx, f.acme.ID, number)
	if err != nil {
		t.Fatal(err)
	}
	if marked, err := NewTaskPodStore(f.pool).MarkRunning(ctx, task.ID); err != nil || !marked {
		t.Fatalf("starting task %d = %t, %v", number, marked, err)
	}
}

// moves appends the entry of seq that moves Scout's task of number to state.
func (f *driveFixture) moves(t *testing.T, number int64, seq int, state agents.TaskState) {
	t.Helper()
	ctx, scout := f.working(t, number)
	body, err := json.Marshal(agents.StateChange{State: state, Summary: "Moved.", Reason: "Because."})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := f.agents.Append(ctx, scout, f.acme.ID, number, agents.Entry{Seq: seq, Kind: agents.EntryState, Body: body}); err != nil {
		t.Fatalf("task %d to %s: %v", number, state, err)
	}
}

// spends records a call of each of Scout's tasks that costByNumber names, which cost that much.
func (f *driveFixture) spends(t *testing.T, costByNumber map[int64]int64) {
	t.Helper()
	for number, cost := range costByNumber {
		exec(context.Background(), t, f.pool, `INSERT INTO task_spend (task_id, id, org_id, agent_id, provider, model, input_tokens, output_tokens, cost)
			SELECT id, $3, org_id, agent_id, 'anthropic', 'test-model', 1, 1, $4 FROM agent_tasks WHERE org_id = $1 AND number = $2`, f.acme.ID, number, uuid.New(), cost)
	}
}

// assignScout files an issue of website's and assigns it to Scout.
func (f *driveFixture) assignScout(t *testing.T) issues.Issue {
	t.Helper()
	issue, err := f.issues.Create(context.Background(), f.person, f.acme.ID, issues.Input{Title: "Fix the login", RepositoryID: f.website.ID, AssigneeID: f.scout.ID})
	if err != nil {
		t.Fatal(err)
	}
	return issue
}

// plans posts body as the plan of ACME-1 by Scout's task of number.
func (f *driveFixture) plans(t *testing.T, number int64, body string) issues.Drive {
	t.Helper()
	ctx, scout := f.working(t, number)
	d, posted, err := f.issues.PostPlan(ctx, scout, f.acme.ID, 1, body)
	if err != nil || !posted {
		t.Fatalf("PostPlan by task %d = %t, %v", number, posted, err)
	}
	return d
}

// stands fails t unless ACME-1's drive is in state with needs and its newest task is the one of number in taskState, as
// the drive and the issue both say.
func (f *driveFixture) stands(t *testing.T, state issues.DriveState, needs issues.DriveNeed, number int64, taskState agents.TaskState) issues.Drive {
	t.Helper()
	ctx := context.Background()
	d, err := f.issues.Drive(ctx, f.person, f.acme.ID, 1)
	if err != nil || d.State != state || d.Needs != needs || d.Task == nil || d.Task.Number != number || d.Task.State != taskState {
		t.Fatalf("the drive is %s, needs %q, with task %+v, %v; want %s, %q and task %d %s", d.State, d.Needs, d.Task, err, state, needs, number, taskState)
	}
	issue, err := f.is.Get(ctx, f.acme.ID, 1)
	switch s := issue.Drive; {
	case err != nil:
		t.Fatal(err)
	case state == issues.DriveEnded && s != nil:
		t.Fatalf("the issue shows an ended drive: %+v", s)
	case state != issues.DriveEnded && (s == nil || s.State != state || s.Needs != needs || s.Version != d.Version || s.Paused != (d.PausedAt != nil)):
		t.Fatalf("the issue shows drive %+v, want %s and %q at %d", s, state, needs, d.Version)
	}
	return d
}

// found lists the numbers of Acme's issues whose property agent is value.
func (f *driveFixture) found(t *testing.T, value string) []int {
	t.Helper()
	filter := issues.Filter{Match: issues.MatchAll, Conditions: []issues.Condition{{Property: issues.PropertyAgent, Operator: issues.OperatorIs, Values: []string{value}}}}
	page, err := f.issues.List(context.Background(), f.person, f.acme.ID, issues.ListRequest{Filter: &filter, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	var numbers []int
	for _, i := range page.Issues {
		numbers = append(numbers, i.Number)
	}
	return numbers
}

// TestDrive has Scout plan an issue, get asked for changes, plan again, get its yes, work, sleep, and stop once the
// issue closes, as the database keeps it.
func TestDrive(t *testing.T) {
	t.Parallel()
	f := newDriveFixture(t)
	ctx := context.Background()
	f.assignScout(t)
	f.stands(t, issues.DrivePlanning, "", 1, agents.TaskQueued)
	if task, err := f.a.Task(ctx, f.acme.ID, 1); err != nil || task.Kind != issues.KindPlanTask || task.SHA != f.shaD || task.Branch != "" || task.DriveID == uuid.Nil {
		t.Errorf("the first task = %+v, %v; want one that plans at main's head", task, err)
	}
	f.starts(t, 1)

	d := f.plans(t, 1, "I fix it.")
	plan := f.checkFirstPlan(t, d)
	f.moves(t, 1, 1, agents.TaskSucceeded)
	f.stands(t, issues.DriveNeedsYou, issues.NeedsApproval, 1, agents.TaskSucceeded)
	if got := f.found(t, "needs_you"); !slices.Equal(got, []int{1}) {
		t.Errorf("issues that need a person = %v, want ACME-1", got)
	}

	if _, err := f.issues.RequestPlanChanges(ctx, f.person, f.acme.ID, 1, 1, "Test it too."); err != nil {
		t.Fatal(err)
	}
	d = f.stands(t, issues.DrivePlanning, "", 2, agents.TaskQueued)
	if p := d.Plans[0]; p.State != issues.PlanChangesAsked || p.Reply != "Test it too." || p.ReplyID == uuid.Nil || p.AnsweredBy == nil || p.AnsweredBy.ID != f.olivia || p.AnsweredAt == nil {
		t.Errorf("the answered plan = %+v", p)
	}
	f.starts(t, 2)
	f.plans(t, 2, "I fix it, and test it.")
	// The yes can come before the planning task ended, which it then cancels.
	if _, err := f.issues.ApprovePlan(ctx, f.person, f.acme.ID, 1, 2, "Option B."); err != nil {
		t.Fatal(err)
	}
	d = f.stands(t, issues.DriveWorking, "", 3, agents.TaskQueued)
	if p := d.Plans[1]; p.State != issues.PlanApproved || p.Reply != "Option B." || p.ReplyID == uuid.Nil {
		t.Errorf("the approved plan = %+v; want its answers", p)
	}
	f.checkReplies(t, d, chats.ErrPlanReply)
	for number, want := range map[int64]agents.TaskState{2: agents.TaskCancelled, 3: agents.TaskQueued} {
		if task, err := f.a.Task(ctx, f.acme.ID, number); err != nil || task.State != want || task.DriveID != d.ID || task.ThreadID != plan.ThreadID {
			t.Errorf("task %d = %+v, %v; want %s in the plan's thread", number, task, err, want)
		}
	}
	f.starts(t, 3)
	f.spends(t, map[int64]int64{1: 1_250_000, 2: 0, 3: 1_850_000})
	f.moves(t, 3, 1, agents.TaskSucceeded)
	if d := f.stands(t, issues.DriveAsleep, "", 3, agents.TaskSucceeded); d.Spent != 3_100_000 {
		t.Errorf("the drive spent %s, want what each of its tasks did, 3.10", d.Spent)
	}

	issue, err := f.is.Get(ctx, f.acme.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.issues.Update(ctx, f.person, f.acme.ID, 1, issues.Patch{Version: issue.Version, Status: new(issues.StatusCanceled)}); err != nil {
		t.Fatal(err)
	}
	d = f.stands(t, issues.DriveEnded, "", 3, agents.TaskSucceeded)
	if d.EndReason != issues.EndIssueClosed || d.EndedAt == nil {
		t.Errorf("the drive ended for %q at %v", d.EndReason, d.EndedAt)
	}
	f.checkReplies(t, d, nil)
	f.checkRecord(t)
}

// checkReplies edits and deletes what Olivia answered each plan of d with, the drive of ACME-1, and fails t unless each
// answers want.
func (f *driveFixture) checkReplies(t *testing.T, d issues.Drive, want error) {
	t.Helper()
	ctx := context.Background()
	subj, err := f.s.Issue(ctx, f.acme.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range d.Plans {
		if _, err := f.s.Edit(ctx, f.olivia, subj, p.ReplyID, -1, "Drop the table.", nil); !errors.Is(err, want) {
			t.Errorf("editing the reply to plan %d = %v, want %v", p.Number, err, want)
		}
		if err := f.s.Delete(ctx, f.olivia, subj, p.ReplyID, -1); !errors.Is(err, want) {
			t.Errorf("deleting the reply to plan %d = %v, want %v", p.Number, err, want)
		}
	}
}

// checkFirstPlan checks the first plan of d, the drive of ACME-1, and its message, which nobody edits, and answers it.
func (f *driveFixture) checkFirstPlan(t *testing.T, d issues.Drive) issues.Plan {
	t.Helper()
	ctx := context.Background()
	plan := d.NewestPlan()
	if plan == nil || plan.Number != 1 || plan.State != issues.PlanWaiting || plan.Body != "I fix it." || plan.TaskNumber != 1 || plan.ThreadID == uuid.Nil || d.ThreadID != plan.ThreadID {
		t.Fatalf("the plan = %+v in thread %s", plan, d.ThreadID)
	}
	subj, err := f.s.Issue(ctx, f.acme.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	if m, err := f.s.Message(ctx, subj, plan.MessageID); err != nil || m.Body != "I fix it." || m.Author == nil || m.Author.ID != f.scout.ID {
		t.Errorf("the plan's message = %+v, %v; want Scout's", m, err)
	}
	if _, err := f.s.Edit(ctx, f.scout.ID, subj, plan.MessageID, -1, "I drop the table.", nil); !errors.Is(err, chats.ErrPlan) {
		t.Errorf("editing the plan = %v, want %v", err, chats.ErrPlan)
	}
	return *plan
}

// checkRecord checks what TestDrive left in the issue's activity, for the webhooks and in the audit log.
func (f *driveFixture) checkRecord(t *testing.T) {
	t.Helper()
	ctx := context.Background()
	issue, err := f.is.Get(ctx, f.acme.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	events := issueEvents(t, f.pool, f.acme.ID, issue.ID)
	var told []issues.EventDrive
	for _, e := range events {
		if e.Drive != nil {
			told = append(told, *e.Drive)
		}
	}
	want := []issues.EventDrive{{AgentName: "Scout", Needs: issues.NeedsApproval, PlanNumber: 1}, {AgentName: "Scout", PlanNumber: 1},
		{AgentName: "Scout", Needs: issues.NeedsApproval, PlanNumber: 2}, {AgentName: "Scout", PlanNumber: 2}}
	if !slices.Equal(told, want) {
		t.Errorf("the activity tells of %+v, want %+v", told, want)
	}
	var actions []string
	if err := f.pool.QueryRow(ctx, "SELECT array_agg(event ->> 'action' ORDER BY id) FROM recent_events WHERE kind = 'issue.changed' AND event ->> 'action' LIKE 'drive%'").
		Scan(&actions); err != nil || !slices.Equal(actions, []string{"drive_needs_you", "drive_changes_asked", "drive_needs_you", "drive_approved"}) {
		t.Errorf("the webhooks' events say %v, %v", actions, err)
	}
	if n := count(t, f.pool, "SELECT count(*) FROM audit_log WHERE table_name IN ('drives', 'drive_plans') AND principal_id IS NULL"); n != 0 {
		t.Errorf("%d audit rows name nobody", n)
	}
}

// TestDriveFollowsItsTask checks where a drive stands once its task asks, fails or is cancelled, and that a new
// assignment starts another drive.
func TestDriveFollowsItsTask(t *testing.T) {
	t.Parallel()
	f := newDriveFixture(t)
	ctx := context.Background()
	f.assignScout(t)
	drives, err := f.issues.FollowDrive(t.Context(), f.person, f.acme.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	if d := <-drives; d.State != issues.DrivePlanning {
		t.Fatalf("followed drive = %+v", d)
	}
	f.starts(t, 1)
	f.moves(t, 1, 1, agents.TaskWaiting)
	f.stands(t, issues.DriveNeedsYou, issues.NeedsAnswer, 1, agents.TaskWaiting)
	for timeout := time.After(10 * time.Second); ; {
		select {
		case d := <-drives:
			if d.Needs != issues.NeedsAnswer {
				continue
			}
		case <-timeout:
			t.Fatal("the drive's follower wasn't told that it needs an answer")
		}
		break
	}
	f.moves(t, 1, 2, agents.TaskRunning)
	f.stands(t, issues.DrivePlanning, "", 1, agents.TaskRunning)
	f.moves(t, 1, 3, agents.TaskFailed)
	f.stands(t, issues.DriveNeedsYou, issues.NeedsResume, 1, agents.TaskFailed)
	if _, err := f.issues.ResumeDrive(ctx, f.person, f.acme.ID, 1); err != nil {
		t.Fatal(err)
	}
	f.stands(t, issues.DrivePlanning, "", 2, agents.TaskQueued)
	if _, err := f.a.Cancel(ctx, f.olivia, f.acme.ID, 2, agents.AnyVersion); err != nil {
		t.Fatal(err)
	}
	f.stands(t, issues.DriveNeedsYou, issues.NeedsResume, 2, agents.TaskCancelled)

	first := f.stands(t, issues.DriveNeedsYou, issues.NeedsResume, 2, agents.TaskCancelled)
	for _, assigneeID := range []uuid.UUID{uuid.Nil, f.scout.ID} {
		if _, err := f.issues.Update(ctx, f.person, f.acme.ID, 1, issues.Patch{AssigneeID: &assigneeID}); err != nil {
			t.Fatal(err)
		}
		if assigneeID == uuid.Nil {
			f.stands(t, issues.DriveEnded, "", 2, agents.TaskCancelled)
		}
	}
	if d := f.stands(t, issues.DrivePlanning, "", 3, agents.TaskQueued); d.ID == first.ID || d.Version != 1 {
		t.Errorf("assigned again, the drive = %s at %d, want a new one", d.ID, d.Version)
	}
}

// TestDriveAfterReopening checks that an issue closed and opened again starts another drive only once its agent, whom it
// still names, is assigned again.
func TestDriveAfterReopening(t *testing.T) {
	t.Parallel()
	f := newDriveFixture(t)
	f.assignScout(t)
	update := func(p issues.Patch) {
		t.Helper()
		if _, err := f.issues.Update(context.Background(), f.person, f.acme.ID, 1, p); err != nil {
			t.Fatal(err)
		}
	}
	for _, status := range []issues.Status{issues.StatusCanceled, issues.StatusTodo} {
		update(issues.Patch{Status: &status})
	}
	d, err := f.issues.Drive(context.Background(), f.person, f.acme.ID, 1)
	if err != nil || d.State != issues.DriveEnded || d.EndReason != issues.EndIssueClosed {
		t.Fatalf("once open again, the drive = %s for %q, %v; want it ended with the issue", d.State, d.EndReason, err)
	}
	update(issues.Patch{AssigneeID: &f.scout.ID})
	again := f.stands(t, issues.DrivePlanning, "", 2, agents.TaskQueued)
	if again.ID == d.ID {
		t.Error("assigned again, the ended drive goes on; want another")
	}
	update(issues.Patch{AssigneeID: &f.scout.ID})
	f.stands(t, issues.DrivePlanning, "", 2, agents.TaskQueued)
}

// TestDriveEndsAutoMerges checks that a pause turns off the auto-merges that the drive's agent holds on the issue's
// branches, and no other.
func TestDriveEndsAutoMerges(t *testing.T) {
	t.Parallel()
	f := newDriveFixture(t)
	ctx := context.Background()
	f.assignScout(t)
	for branch, linked := range map[string]bool{"feature": true, "stray": false} {
		if _, _, err := f.c.EnableAutoMerge(ctx, code.MergeHolder{Principal: auth.Principal{ID: f.scout.ID, DisplayName: "Scout"}}, f.website.ID, branch, 0, ""); err != nil {
			t.Fatal(err)
		}
		if !linked {
			continue
		}
		if _, err := f.issues.Link(ctx, f.person, f.acme.ID, f.website.ID, branch, 1, issues.VerbFixes); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := f.issues.PauseDrive(ctx, f.person, f.acme.ID, 1); err != nil {
		t.Fatal(err)
	}
	if d := f.stands(t, issues.DrivePlanning, "", 1, agents.TaskCancelled); d.PausedAt == nil || d.PausedBy == nil || d.PausedBy.ID != f.olivia {
		t.Errorf("the paused drive = %+v", d)
	}
	if got := f.found(t, issues.AgentPaused); !slices.Equal(got, []int{1}) {
		t.Errorf("issues whose agent is paused = %v, want ACME-1", got)
	}
	for branch, on := range map[string]bool{"feature": false, "stray": true} {
		if am, err := f.c.AutoMergeOf(ctx, f.website.ID, branch); err != nil || (am != nil) != on {
			t.Errorf("the auto-merge of %s = %+v, %v; want on %t", branch, am, err, on)
		}
	}
}

// TestDriveTokens checks that the token of a task that plans never pushes, in a repository with no commit too, and that
// the one of a task that works does.
func TestDriveTokens(t *testing.T) {
	t.Parallel()
	f := newDriveFixture(t)
	ctx := context.Background()
	store, authorizer := NewAuthStore(f.pool), auth.NewAuthorizer(NewOrgStore(f.pool))
	pushes := func(number int64) bool {
		t.Helper()
		task, err := f.a.Task(ctx, f.acme.ID, number)
		if err != nil {
			t.Fatal(err)
		}
		hash := auth.Hash(auth.NewSecret(auth.PrefixTaskToken))
		if err := store.CreateTaskToken(ctx, task.ID, hash, time.Now().Add(time.Hour)); err != nil {
			t.Fatal(err)
		}
		credential, scout, err := store.TaskToken(ctx, hash)
		if err != nil {
			t.Fatal(err)
		}
		held, err := authorizer.Holds(auth.WithViewer(ctx, auth.Authentication{User: scout, Credential: credential}), scout.ID, auth.ScopeRepository, f.website.ID)
		if err != nil || !slices.Contains(held, "repo.read") {
			t.Fatalf("task %d holds %v, %v; want it to read", number, held, err)
		}
		return slices.Contains(held, "repo.push")
	}
	f.assignScout(t)
	if pushes(1) {
		t.Error("the task that plans may push")
	}
	if _, err := f.pool.Exec(ctx, "UPDATE agent_tasks SET sha = NULL WHERE number = 1"); err != nil {
		t.Fatal(err)
	}
	if pushes(1) {
		t.Error("the task that plans in a repository with no commit may push")
	}
	f.starts(t, 1)
	f.plans(t, 1, "I fix it.")
	if _, err := f.issues.ApprovePlan(ctx, f.person, f.acme.ID, 1, 1, ""); err != nil {
		t.Fatal(err)
	}
	if !pushes(2) {
		t.Error("the task that works may not push")
	}
}

// TestDriveRaces has people answer a plan, pause and take the issue away at once, while its task ends: one answer
// counts, and none waits on another for ever.
func TestDriveRaces(t *testing.T) {
	t.Parallel()
	f := newDriveFixture(t)
	ctx := context.Background()
	issue := f.assignScout(t)
	f.starts(t, 1)
	f.plans(t, 1, "I fix it.")
	approve := func() (issues.Drive, error) { return f.issues.ApprovePlan(ctx, f.person, f.acme.ID, 1, 1, "") }
	answers := []func() (issues.Drive, error){approve, approve, func() (issues.Drive, error) {
		return f.issues.RequestPlanChanges(ctx, f.person, f.acme.ID, 1, 1, "Test it.")
	}}
	errs := make([]error, len(answers))
	var wg sync.WaitGroup
	for i, answer := range answers {
		wg.Go(func() { _, errs[i] = answer() })
	}
	wg.Go(func() {
		workingCtx, scout := f.working(t, 1)
		// It ends, unless an answer cancelled it first.
		_, _, err := f.agents.Append(workingCtx, scout, f.acme.ID, 1, agents.Entry{Seq: 1, Kind: agents.EntryState, Body: json.RawMessage(`{"state":"succeeded","summary":"Planned."}`)})
		if err != nil && !errors.Is(err, agents.ErrTransition) && !errors.Is(err, agents.ErrEnded) {
			t.Errorf("ending the task: %v", err)
		}
	})
	wg.Wait()
	answeredCount := 0
	for i, err := range errs {
		switch {
		case err == nil:
			answeredCount++
		case !errors.Is(err, issues.ErrPlanAnswered) && !errors.Is(err, issues.ErrDriveChanged):
			t.Errorf("answer %d = %v", i, err)
		}
	}
	d, err := f.is.Drive(ctx, issue.ID)
	if err != nil || answeredCount != 1 || d.Task == nil || d.Task.Number != 2 || d.Plans[0].AnsweredBy == nil {
		t.Errorf("%d answers counted, and the drive = %+v, %v; want one, with task 2", answeredCount, d, err)
	}
}

func TestDrivesMigration(t *testing.T) {
	t.Parallel()
	f := newDriveFixture(t)
	ctx := context.Background()
	f.assignScout(t)
	f.starts(t, 1)
	f.plans(t, 1, "I fix it.")
	view, err := f.issues.CreateView(ctx, f.person, f.acme.ID, issues.ViewInput{Name: "Waiting", Definition: issues.Definition{
		Filter:  issues.Filter{Match: issues.MatchAll, Conditions: []issues.Condition{{Property: issues.PropertyAgent, Operator: issues.OperatorIs, Values: []string{"needs_you"}}, {Property: issues.PropertyStatus, Operator: issues.OperatorIs, Values: []string{"todo"}}}},
		GroupBy: []issues.Property{issues.PropertyAgent}, Properties: []issues.Property{issues.PropertyAgent, issues.PropertyStatus}}})
	if err != nil {
		t.Fatal(err)
	}
	f.assigned(t, "Look around", false, uuid.Nil)
	// Down past the migration forgets the drives, their planning tasks and events, and the views' property; the plan
	// stays a message.
	schema := newSchema(t, f.pool, migrations.FS, migrations.Go...)
	if _, err := schema.provider.DownTo(ctx, 188); err != nil {
		t.Fatal(err)
	}
	for query, want := range map[string]int{
		"SELECT count(*) FROM agent_tasks":                                                   1,
		"SELECT count(*) FROM events WHERE kind LIKE 'issue.drive%'":                         0,
		"SELECT count(*) FROM chat_messages WHERE body = 'I fix it.'":                        1,
		"SELECT count(*) FROM issue_views WHERE definition::text LIKE '%\"agent\"%'":         0,
		"SELECT jsonb_array_length(definition -> 'filter' -> 'conditions') FROM issue_views": 1,
	} {
		if n := count(t, f.pool, query); n != want {
			t.Errorf("%s = %d after rolling back, want %d", query, n, want)
		}
	}
	if _, err := schema.provider.Up(ctx); err != nil {
		t.Fatal(err)
	}
	if got, err := f.issues.View(ctx, f.person, f.acme.ID, view.ID.String()); err != nil || !slices.Equal(got.Definition.Properties, []issues.Property{issues.PropertyStatus}) {
		t.Errorf("the view, up again = %+v, %v", got, err)
	}
}

// notes has Scout's task of number write body as its notes on ACME-1, as version head of their artifact.
func (f *driveFixture) notes(t *testing.T, number int64, body string, head int32) issues.Notes {
	t.Helper()
	ctx, scout := f.working(t, number)
	d, err := f.issues.WriteNotes(ctx, scout, f.acme.ID, 1, body)
	if err != nil || d.Notes == nil || d.Notes.Body != body || d.Notes.Head != head || d.Notes.TaskNumber != number {
		t.Fatalf("WriteNotes by task %d = %+v, %v; want version %d", number, d.Notes, err, head)
	}
	return *d.Notes
}

// TestDriveNotes has Scout's tasks write their notes on ACME-1, one after another, which Olivia changes and takes off the
// issue in between, and deletes at last.
func TestDriveNotes(t *testing.T) {
	t.Parallel()
	f := newDriveFixture(t)
	ctx := context.Background()
	issue := f.assignScout(t)
	f.starts(t, 1)
	first := f.notes(t, 1, "I look around.", 1)
	listed, err := f.issues.Artifacts(ctx, f.person, f.acme.ID, 1)
	if err != nil || len(listed) != 1 || listed[0].ID != first.ArtifactID || listed[0].Title != "Scout's notes on ACME-1" || !listed[0].OpenToReaders {
		t.Fatalf("the issue's artifacts = %+v, %v; want the notes, open to its readers", listed, err)
	}
	f.plans(t, 1, "I fix it.")
	if _, err := f.issues.ApprovePlan(ctx, f.person, f.acme.ID, 1, 1, ""); err != nil {
		t.Fatal(err)
	}
	f.starts(t, 2)
	if again := f.notes(t, 2, "I fixed it.", 2); again.ArtifactID != first.ArtifactID {
		t.Errorf("the second task's notes are artifact %s, want the first one's, %s", again.ArtifactID, first.ArtifactID)
	}

	store := NewArtifactStore(f.pool)
	if _, err := store.AddVersion(ctx, f.olivia, first.ArtifactID, artifacts.AnyVersion, artifacts.VersionInput{ID: v7(), MediaType: artifacts.MediaMarkdown, Body: "Test it too."}, uuid.Nil, 0); err != nil {
		t.Fatal(err)
	}
	if d, err := f.is.Drive(ctx, issue.ID); err != nil || d.Notes == nil || d.Notes.Body != "Test it too." || d.Notes.TaskNumber != 2 {
		t.Errorf("the notes Olivia changed = %+v, %v; want what they say now", d.Notes, err)
	}
	if err := f.issues.Detach(ctx, f.person, f.acme.ID, 1, first.ArtifactID, 0); err != nil {
		t.Fatal(err)
	}
	f.notes(t, 2, "Test it too.", 4) // the page as it is, which the issue no longer shows
	if listed, err := f.issues.Artifacts(ctx, f.person, f.acme.ID, 1); err != nil || len(listed) != 1 || listed[0].ID != first.ArtifactID || !listed[0].OpenToReaders {
		t.Errorf("the issue's artifacts, after the notes were taken off and written again = %+v, %v; want them back", listed, err)
	}
	if _, err := store.AddVersion(ctx, f.olivia, first.ArtifactID, artifacts.AnyVersion, artifacts.VersionInput{ID: v7(), MediaType: artifacts.MediaMarkdown, Body: strings.Repeat("é", 3*issues.MaxNotes)}, uuid.Nil, 0); err != nil {
		t.Fatal(err)
	}
	if d, err := f.is.Drive(ctx, issue.ID); err != nil || d.Notes.Body != strings.Repeat("é", issues.MaxNotes+1) {
		t.Errorf("notes that Olivia made three pages long = %d bytes, %v; want the first page and a character", len(d.Notes.Body), err)
	}

	if err := store.Delete(ctx, f.olivia, first.ArtifactID, artifacts.AnyVersion); err != nil {
		t.Fatal(err)
	}
	if d, err := f.is.Drive(ctx, issue.ID); err != nil || d.Notes != nil {
		t.Errorf("the notes, deleted = %+v, %v; want none", d.Notes, err)
	}
	if anew := f.notes(t, 2, "I tested it.", 1); anew.ArtifactID == first.ArtifactID {
		t.Error("the notes are the artifact that Olivia deleted")
	}
}

// TestSaveNotesMeanwhile checks that notes written over a drive that changed meanwhile leave nothing behind.
func TestSaveNotesMeanwhile(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name string
		// noted is whether the drive has notes, and change what happened after it was read.
		noted  bool
		change func(t *testing.T, f *driveFixture, read issues.Drive)
	}{
		{name: "paused", change: func(t *testing.T, f *driveFixture, _ issues.Drive) {
			if _, err := f.issues.PauseDrive(context.Background(), f.person, f.acme.ID, 1); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "ended", noted: true, change: func(t *testing.T, f *driveFixture, _ issues.Drive) {
			if _, err := f.issues.Update(context.Background(), f.person, f.acme.ID, 1, issues.Patch{Status: new(issues.StatusCanceled)}); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "with its notes deleted", noted: true, change: func(t *testing.T, f *driveFixture, read issues.Drive) {
			if err := NewArtifactStore(f.pool).Delete(context.Background(), f.olivia, read.Notes.ArtifactID, artifacts.AnyVersion); err != nil {
				t.Fatal(err)
			}
		}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newDriveFixture(t)
			ctx := context.Background()
			issue := f.assignScout(t)
			f.starts(t, 1)
			if tt.noted {
				f.notes(t, 1, "I look around.", 1)
			}
			d, err := f.is.Drive(ctx, issue.ID)
			if err != nil {
				t.Fatal(err)
			}
			tt.change(t, f, d)
			before := count(t, f.pool, "SELECT count(*) FROM artifact_versions")
			id := v7()
			page := artifacts.NewArtifact{Artifact: artifacts.Artifact{ID: id, OrgID: f.acme.ID, Owner: artifacts.Principal{ID: f.scout.ID}, Title: "Scout's notes on ACME-1",
				Kind: artifacts.KindDocument, RepositoryAccess: artifacts.ReachNone, OrganizationAccess: artifacts.ReachNone},
				First: artifacts.VersionInput{ID: id, MediaType: artifacts.MediaMarkdown, Body: "I fixed it."}}
			if err := f.is.SaveNotes(ctx, f.scout.ID, issue, d, page, 0); !errors.Is(err, issues.ErrDriveChanged) {
				t.Errorf("SaveNotes() = %v, want %v", err, issues.ErrDriveChanged)
			}
			if after := count(t, f.pool, "SELECT count(*) FROM artifact_versions"); after != before {
				t.Errorf("refused notes left %d versions, want %d", after, before)
			}
		})
	}
}

// TestDriveWorkspace follows what the controller and the harness know of the workspace that a drive's tasks share: which
// drive and task came before, the task its branch is named after, and that its volume stays for as long as the drive
// goes on, or a time after.
func TestDriveWorkspace(t *testing.T) {
	t.Parallel()
	f := newDriveFixture(t)
	ctx := context.Background()
	pods, stray := NewTaskPodStore(f.pool), uuid.New()
	f.assignScout(t)
	// claims claims the drive's task of number, whose earlier one is earlierID, and checks what its harness starts from.
	claims := func(number, branchTaskNumber int64, earlierID uuid.UUID) taskrunner.Task {
		t.Helper()
		claimed, ok, err := pods.Claim(ctx, time.Now().Add(time.Minute))
		if err != nil || !ok || claimed.Number != number || claimed.DriveID == uuid.Nil || claimed.EarlierTaskID != earlierID {
			t.Fatalf("Claim() = %+v, %t, %v; want task %d of the drive, after task %s", claimed, ok, err, number, earlierID)
		}
		want := agents.WorkDrive{ID: claimed.DriveID, BranchTaskNumber: branchTaskNumber}
		if w, err := f.a.TaskByID(ctx, claimed.ID); err != nil || w.Drive == nil || *w.Drive != want {
			t.Errorf("TaskByID() of task %d = drive %+v, %v; want %+v", number, w.Drive, err, want)
		}
		if marked, err := pods.MarkRunning(ctx, claimed.ID); err != nil || !marked {
			t.Fatalf("starting task %d = %t, %v", number, marked, err)
		}
		return claimed
	}
	first := claims(1, 0, uuid.Nil)
	if again, err := pods.Task(ctx, first.ID); err != nil || again.DriveID != first.DriveID {
		t.Errorf("Task() = %+v, %v; want it on the drive's volume again", again, err)
	}
	// keeps checks which of the drive's volume and its first task's the sweep keeps, of drives that ended after a time.
	keeps := func(when string, endedAfter time.Time, want ...uuid.UUID) {
		t.Helper()
		if kept, err := pods.KeptVolumes(ctx, []uuid.UUID{first.DriveID, first.ID, stray}, endedAfter); err != nil || !slices.Equal(kept, want) {
			t.Errorf("KeptVolumes() %s = %v, %v; want %v", when, kept, err, want)
		}
	}
	keeps("while the first task runs", time.Now(), first.DriveID, first.ID)
	f.plans(t, 1, "I fix it.")
	f.moves(t, 1, 1, agents.TaskSucceeded)
	keeps("while the plan waits", time.Now(), first.DriveID)
	if _, err := f.issues.ApprovePlan(ctx, f.person, f.acme.ID, 1, 1, ""); err != nil {
		t.Fatal(err)
	}
	second := claims(2, 2, first.ID)
	f.moves(t, 2, 1, agents.TaskFailed)
	if _, err := f.issues.ResumeDrive(ctx, f.person, f.acme.ID, 1); err != nil {
		t.Fatal(err)
	}
	claims(3, 2, second.ID)
	if _, err := f.issues.Update(ctx, f.person, f.acme.ID, 1, issues.Patch{Status: new(issues.StatusCanceled)}); err != nil {
		t.Fatal(err)
	}
	keeps("just after the drive ended", time.Now().Add(-time.Minute), first.DriveID)
	keeps("long after the drive ended", time.Now().Add(time.Minute))
}

// TestToday checks what Today reads of agents and of those who answer them: the question of an agent that waits for an
// answer, and what a person did that others waited for, each once.
func TestToday(t *testing.T) {
	t.Parallel()
	f := newDriveFixture(t)
	ctx, store, began := context.Background(), NewOverviewStore(f.pool), time.Now().Add(-time.Minute)
	issue := f.assignScout(t)
	asked := func(when, want string) {
		t.Helper()
		if got, err := f.is.Questions(ctx, f.acme.ID, []uuid.UUID{issue.ID, uuid.New()}); err != nil || got[issue.ID] != want || (want == "" && len(got) != 0) {
			t.Errorf("Questions() %s = %.40q, %v; want %.40q", when, got, err, want)
		}
	}
	answered := func(when string, principalID uuid.UUID, since time.Time, want overview.Answered) {
		t.Helper()
		if got, err := store.Answered(ctx, f.acme.ID, principalID, since); err != nil || got != want {
			t.Errorf("Answered() %s = %+v, %v; want %+v", when, got, err, want)
		}
	}
	f.starts(t, 1)
	asked("before the agent wrote", "")
	subj, err := f.s.Issue(ctx, f.acme.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	task, err := f.a.Task(ctx, f.acme.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	question := strings.Repeat("é", issues.MaxQuestion)
	thread, _, err := f.s.StartThread(ctx, chats.Poster{ID: f.scout.ID, TaskID: task.ID}, subj, v7(), v7(), nil, chats.MessageContent{Body: question + "?"})
	if err != nil {
		t.Fatal(err)
	}
	asked("while the agent works", "")
	f.moves(t, 1, 1, agents.TaskWaiting)
	asked("once it waits", question)
	for _, body := range []string{"The new one.", "And soon."} { // the second answers nobody
		if _, _, err := f.s.Post(ctx, chats.Poster{ID: f.olivia}, subj, thread.ID, v7(), chats.MessageContent{Body: body}); err != nil {
			t.Fatal(err)
		}
	}
	answered("after an answer to a question", f.olivia, began, overview.Answered{QuestionCount: 1})
	exec(ctx, t, f.pool, "UPDATE chat_messages SET body = '', deleted_at = now(), deleted_by = $2 WHERE thread_id = $1 AND author_id = $2", thread.ID, f.olivia)
	answered("once the answer is deleted", f.olivia, began, overview.Answered{})
	if _, _, err := f.s.Post(ctx, chats.Poster{ID: f.olivia}, subj, thread.ID, v7(), chats.MessageContent{Body: "The old one."}); err != nil {
		t.Fatal(err)
	}
	answered("after another answer in its place", f.olivia, began, overview.Answered{QuestionCount: 1})

	f.moves(t, 1, 2, agents.TaskRunning)
	f.plans(t, 1, "I fix it.")
	f.moves(t, 1, 3, agents.TaskSucceeded)
	asked("while its plan waits", "")
	if _, err := f.issues.RequestPlanChanges(ctx, f.person, f.acme.ID, 1, 1, "Test it too."); err != nil {
		t.Fatal(err)
	}
	if _, err := NewCodeStore(f.pool).SubmitReview(ctx, f.olivia, f.website.ID, shaC, code.ReviewInput{State: code.ReviewApproved}); err != nil {
		t.Fatal(err)
	}
	exec(ctx, t, f.pool, "UPDATE branches SET merged_head = head, merged_base = head, merged_by = $2, merged_at = now() WHERE repo_id = $1 AND name = 'feature'", f.website.ID, f.olivia)
	answered("after a plan, a review and a merge too", f.olivia, began, overview.Answered{ReviewCount: 1, PlanCount: 1, QuestionCount: 1, MergedBranchCount: 1})
	answered("since later", f.olivia, time.Now().Add(time.Minute), overview.Answered{})
	answered("of someone who did nothing", f.max, began, overview.Answered{})
}
