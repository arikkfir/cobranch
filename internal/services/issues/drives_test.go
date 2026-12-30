package issues_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/artifacts"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/orgs/orgstest"
)

// thePlan is what Builder means to do.
const thePlan = "I push branch `acme-1-login`, and test it."

// builderViewer is Builder as its task tokens sign it in.
func (f *agentFixture) builderViewer() issues.Viewer {
	return issues.Viewer{Principal: auth.Principal{ID: f.builder.ID, Kind: auth.KindAgent, DisplayName: "Builder"}}
}

// working is the context of a request with the token of Builder's task of number.
func (f *agentFixture) working(t *testing.T, number int64) context.Context {
	t.Helper()
	task := f.task(t, number)
	return auth.WithViewer(context.Background(), auth.Authentication{User: auth.User{Principal: f.builderViewer().Principal},
		Credential: auth.Credential{Kind: auth.CredentialTaskToken, PrincipalID: f.builder.ID, Task: auth.TaskGrant{ID: task.ID, AssignerID: f.max.ID}}})
}

// assigned is an issue of website's that Max assigned to Builder, whose planning task, task 1, runs.
func (f *agentFixture) assigned(t *testing.T) issues.Issue {
	t.Helper()
	issue := f.create(t, f.max, issues.Input{Title: "Fix the login", Description: "It fails.", AssigneeID: f.builder.ID})
	f.tasks.SetState(f.acme.ID, 1, agents.TaskRunning)
	return issue
}

// planned is an issue as assigned answers it, whose agent posted thePlan and finished its task.
func (f *agentFixture) planned(t *testing.T) issues.Issue {
	t.Helper()
	issue := f.assigned(t)
	f.plan(t, issue)
	return issue
}

// plan has the issue's agent post thePlan and finish its task, task 1.
func (f *agentFixture) plan(t *testing.T, issue issues.Issue) {
	t.Helper()
	if _, posted, err := f.service.PostPlan(f.working(t, 1), f.builderViewer(), f.acme.ID, issue.Number, thePlan); err != nil || !posted {
		t.Fatalf("PostPlan = %t, %v", posted, err)
	}
	f.tasks.SetState(f.acme.ID, 1, agents.TaskSucceeded)
}

// drive is the issue's drive as Max reads it.
func (f *agentFixture) drive(t *testing.T, issue issues.Issue) issues.Drive {
	t.Helper()
	d, err := f.service.Drive(context.Background(), f.max, f.acme.ID, issue.Number)
	if err != nil {
		t.Fatalf("Drive: %v", err)
	}
	return d
}

// stands fails t unless the drive is in state with needs, and its newest task is the one of number in taskState.
func stands(t *testing.T, d issues.Drive, state issues.DriveState, needs issues.DriveNeed, number int64, taskState agents.TaskState) {
	t.Helper()
	if d.State != state || d.Needs != needs || d.Task == nil || d.Task.Number != number || d.Task.State != taskState {
		t.Fatalf("the drive is %s, needs %q, with task %+v; want %s, %q and task %d %s", d.State, d.Needs, d.Task, state, needs, number, taskState)
	}
}

// happened lists the kinds of the issue's events, but for its creation.
func (f *agentFixture) happened(issue issues.Issue) []string {
	var kinds []string
	for _, e := range f.store.Events[issue.ID] {
		if e.Kind != "issue.created" {
			kinds = append(kinds, e.Kind)
		}
	}
	return kinds
}

func TestDriveFromAssignmentToWork(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	issue := f.assigned(t)
	if issue.Drive == nil || issue.Drive.State != issues.DrivePlanning || issue.Drive.AgentState() != "planning" {
		t.Fatalf("the assigned issue's drive = %+v; want one that plans", issue.Drive)
	}
	stands(t, f.drive(t, issue), issues.DrivePlanning, "", 1, agents.TaskRunning)

	d, posted, err := f.service.PostPlan(f.working(t, 1), f.builderViewer(), f.acme.ID, issue.Number, thePlan)
	if err != nil || !posted {
		t.Fatalf("PostPlan = %t, %v", posted, err)
	}
	stands(t, d, issues.DriveNeedsYou, issues.NeedsApproval, 1, agents.TaskRunning)
	if len(d.Plans) != 1 || d.Plans[0].State != issues.PlanWaiting || d.Plans[0].Body != thePlan || d.Plans[0].TaskNumber != 1 {
		t.Fatalf("the plans = %+v; want plan 1, which waits", d.Plans)
	}
	f.tasks.SetState(f.acme.ID, 1, agents.TaskSucceeded)
	if read, _ := f.service.Get(context.Background(), f.max, f.acme.ID, issue.Number); read.Drive == nil || read.Drive.WaitingPlanNumber != 1 || read.Drive.State != issues.DriveNeedsYou {
		t.Fatalf("the issue's drive once its task ended = %+v; want one that waits for plan 1's yes", read.Drive)
	}
	subj, err := f.chats.Issue(context.Background(), f.acme.ID, issue.Number)
	if err != nil {
		t.Fatal(err)
	}
	if m, err := f.chats.Message(context.Background(), subj, d.Plans[0].MessageID); err != nil || m.Body != thePlan || m.ThreadID != d.Plans[0].ThreadID {
		t.Fatalf("the plan's message = %+v, %v; want the plan, in its thread", m, err)
	}

	d, err = f.service.ApprovePlan(context.Background(), f.olivia, f.acme.ID, issue.Number, 1, "")
	if err != nil {
		t.Fatalf("ApprovePlan: %v", err)
	}
	stands(t, d, issues.DriveWorking, "", 2, agents.TaskQueued)
	if p := d.Plans[0]; p.State != issues.PlanApproved || p.AnsweredBy == nil || p.AnsweredBy.ID != f.olivia.ID || p.AnsweredAt == nil {
		t.Errorf("the approved plan = %+v; want Olivia's yes", p)
	}
	work := f.task(t, 2)
	if work.Kind != issues.KindTask || work.Title != "ACME-1 Fix the login" || work.SHA != "" || work.AssignedBy.ID != f.max.ID || work.ThreadID != d.Plans[0].ThreadID ||
		work.DriveID != d.ID || !strings.HasPrefix(work.Instructions, "Your plan 1 for issue ACME-1 was approved.") || !strings.Contains(work.Instructions, thePlan) {
		t.Errorf("the working task = %+v; want plan 1's work, within Max's permissions, in the plan's thread", work)
	}
	f.tasks.SetState(f.acme.ID, 2, agents.TaskSucceeded)
	stands(t, f.drive(t, issue), issues.DriveAsleep, "", 2, agents.TaskSucceeded)
	if got, want := f.happened(issue), []string{"issue.drive_needs_you", "issue.drive_approved"}; !slices.Equal(got, want) {
		t.Errorf("the activity = %q; want %q", got, want)
	}
}

// TestOwnTask checks that only the newest task of an issue's agent posts its plan or writes its notes, while the drive
// goes on.
func TestOwnTask(t *testing.T) {
	t.Parallel()
	do := map[string]func(ctx context.Context, f *agentFixture, v issues.Viewer, number int, body string) (issues.Drive, error){
		"post a plan": func(ctx context.Context, f *agentFixture, v issues.Viewer, number int, body string) (d issues.Drive, err error) {
			d, _, err = f.service.PostPlan(ctx, v, f.acme.ID, number, body)
			return d, err //nolint:wrapcheck // the error under test
		},
		"write notes": func(ctx context.Context, f *agentFixture, v issues.Viewer, number int, body string) (issues.Drive, error) {
			return f.service.WriteNotes(ctx, v, f.acme.ID, number, body)
		},
	}
	tests := []struct {
		name string
		// as makes the request: with the token of a task, or without one. The issue's own task makes it without as.
		as   func(t *testing.T, f *agentFixture, issue issues.Issue) (context.Context, issues.Viewer)
		body string
		want error
	}{
		{name: "its own task", body: thePlan},
		{name: "its own task, with nothing to say", body: " ", want: &orgs.ValidationError{}},
		{name: "a person", body: thePlan, want: auth.ErrForbidden, as: func(_ *testing.T, f *agentFixture, _ issues.Issue) (context.Context, issues.Viewer) {
			return context.Background(), f.max
		}},
		{name: "the agent outside its task", body: thePlan, want: auth.ErrForbidden, as: func(_ *testing.T, f *agentFixture, _ issues.Issue) (context.Context, issues.Viewer) {
			return context.Background(), f.builderViewer()
		}},
		{name: "another of the agent's tasks", body: thePlan, want: auth.ErrForbidden, as: func(t *testing.T, f *agentFixture, _ issues.Issue) (context.Context, issues.Viewer) {
			f.create(t, f.max, issues.Input{Title: "Another", AssigneeID: f.builder.ID})
			return f.working(t, 2), f.builderViewer()
		}},
		{name: "once paused", body: thePlan, want: issues.ErrDrivePaused, as: func(t *testing.T, f *agentFixture, issue issues.Issue) (context.Context, issues.Viewer) {
			f.pause(t, issue)
			return f.working(t, 1), f.builderViewer()
		}},
		{name: "once the issue is someone else's", body: thePlan, want: issues.ErrDriveEnded, as: func(t *testing.T, f *agentFixture, issue issues.Issue) (context.Context, issues.Viewer) {
			f.update(t, issue, issues.Patch{AssigneeID: &f.max.ID})
			return f.working(t, 1), f.builderViewer()
		}},
	}
	for action, call := range do {
		for _, tt := range tests {
			t.Run(action+" by "+tt.name, func(t *testing.T) {
				t.Parallel()
				f := newAgentFixture(t)
				issue := f.assigned(t)
				ctx, v := f.working(t, 1), f.builderViewer()
				if tt.as != nil {
					ctx, v = tt.as(t, f, issue)
				}
				_, err := call(ctx, f, v, issue.Number, tt.body)
				failed(t, action, err, tt.want)
				if d := f.drive(t, issue); tt.want != nil && (len(d.Plans) > 0 || d.Notes != nil) {
					t.Errorf("a refused call left plans %+v and notes %+v", d.Plans, d.Notes)
				}
			})
		}
	}
}

// update has Max change issue as p says.
func (f *agentFixture) update(t *testing.T, issue issues.Issue, p issues.Patch) issues.Issue {
	t.Helper()
	out, err := f.service.Update(context.Background(), f.max, f.acme.ID, issue.Number, p)
	if err != nil {
		t.Fatalf("Update: %v", err)
	}
	return out
}

func TestPostPlanAgain(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	issue := f.assigned(t)
	ctx, v := f.working(t, 1), f.builderViewer()
	for _, step := range []struct {
		body   string
		posted bool
		states []issues.PlanState
	}{
		{thePlan, true, []issues.PlanState{issues.PlanWaiting}},
		{thePlan, false, []issues.PlanState{issues.PlanWaiting}},
		{"Another plan.", true, []issues.PlanState{issues.PlanReplaced, issues.PlanWaiting}},
	} {
		d, posted, err := f.service.PostPlan(ctx, v, f.acme.ID, issue.Number, step.body)
		if err != nil || posted != step.posted {
			t.Fatalf("PostPlan(%q) = %t, %v; want %t", step.body, posted, err, step.posted)
		}
		var states []issues.PlanState
		for _, p := range d.Plans {
			states = append(states, p.State)
		}
		if !slices.Equal(states, step.states) {
			t.Errorf("PostPlan(%q) left plans %q; want %q", step.body, states, step.states)
		}
	}
	if d := f.drive(t, issue); d.Plans[0].ThreadID != d.Plans[1].ThreadID {
		t.Error("the second plan started a thread of its own; want it in the first one's")
	}
}

func TestRequestPlanChanges(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	issue := f.planned(t)
	if _, err := f.service.RequestPlanChanges(context.Background(), f.olivia, f.acme.ID, issue.Number, 1, ""); err == nil {
		t.Fatal("asking for no changes in particular passed")
	}
	d, err := f.service.RequestPlanChanges(context.Background(), f.olivia, f.acme.ID, issue.Number, 1, "Keep the old session.")
	if err != nil {
		t.Fatalf("RequestPlanChanges: %v", err)
	}
	stands(t, d, issues.DrivePlanning, "", 2, agents.TaskQueued)
	p := d.Plans[0]
	if p.State != issues.PlanChangesAsked || p.Reply != "Keep the old session." || p.AnsweredBy.ID != f.olivia.ID {
		t.Errorf("the plan = %+v; want Olivia's changes", p)
	}
	f.replied(t, issue, p)
	again := f.task(t, 2)
	if again.Kind != issues.KindPlanTask || again.SHA != websiteHead || !strings.Contains(again.Instructions, "Keep the old session.") || !strings.Contains(again.Instructions, thePlan) {
		t.Errorf("the next task = %+v; want one that plans again, from plan 1 and the changes", again)
	}
	f.tasks.SetState(f.acme.ID, 2, agents.TaskRunning)
	d, _, err = f.service.PostPlan(f.working(t, 2), f.builderViewer(), f.acme.ID, issue.Number, "Plan 2 keeps it.")
	if err != nil {
		t.Fatalf("posting plan 2: %v", err)
	}
	if p := d.NewestPlan(); p.Number != 2 || p.State != issues.PlanWaiting || d.Needs != issues.NeedsApproval {
		t.Errorf("the newest plan = %+v; want plan 2, which waits", p)
	}
	if _, err := f.service.ApprovePlan(context.Background(), f.max, f.acme.ID, issue.Number, 1, ""); !errors.Is(err, issues.ErrPlanAnswered) {
		t.Errorf("approving plan 1 = %v; want %v", err, issues.ErrPlanAnswered)
	}
}

// TestApprovePlanWithAnswers has Olivia answer the plan's questions with her yes: the next task, and the one after a
// pause, get the answers with the plan.
func TestApprovePlanWithAnswers(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name, body, reply string
		toldCount         int
	}{
		{name: "none"},
		{name: "blank ones", body: " \n"},
		{name: "answers", body: " Option B.\n", reply: "Option B.", toldCount: 2},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newAgentFixture(t)
			issue := f.planned(t)
			d, err := f.service.ApprovePlan(context.Background(), f.olivia, f.acme.ID, issue.Number, 1, tt.body)
			if err != nil {
				t.Fatalf("ApprovePlan: %v", err)
			}
			stands(t, d, issues.DriveWorking, "", 2, agents.TaskQueued)
			p := d.Plans[0]
			if p.State != issues.PlanApproved || p.Reply != tt.reply || (p.ReplyID == uuid.Nil) != (tt.reply == "") {
				t.Errorf("the plan = %+v; want it approved with %q", p, tt.reply)
			}
			f.pause(t, issue)
			if _, err := f.service.ResumeDrive(context.Background(), f.max, f.acme.ID, issue.Number); err != nil {
				t.Fatalf("ResumeDrive: %v", err)
			}
			told := f.task(t, 2).Instructions + f.task(t, 3).Instructions
			if strings.Count(told, thePlan) != 2 || strings.Count(told, "## The answers to your plan\n\n"+tt.reply) != tt.toldCount {
				t.Errorf("tasks 2 and 3 are told %q; want the plan, and its answers %d times", told, tt.toldCount)
			}
			if tt.reply != "" {
				f.replied(t, issue, p)
			}
		})
	}
}

func TestApprovePlanWithTooLongAnswers(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	issue := f.planned(t)
	_, err := f.service.ApprovePlan(context.Background(), f.olivia, f.acme.ID, issue.Number, 1, strings.Repeat("a", chats.MaxBody+1))
	failed(t, "ApprovePlan", err, &orgs.ValidationError{})
	stands(t, f.drive(t, issue), issues.DriveNeedsYou, issues.NeedsApproval, 1, agents.TaskSucceeded)
}

// replied fails the test unless the reply to p, one of issue's plans, is posted in the plan's thread.
func (f *agentFixture) replied(t *testing.T, issue issues.Issue, p issues.Plan) {
	t.Helper()
	subj, err := f.chats.Issue(context.Background(), f.acme.ID, issue.Number)
	if err != nil {
		t.Fatalf("the issue's chat: %v", err)
	}
	if m, err := f.chats.Message(context.Background(), subj, p.ReplyID); err != nil || m.ThreadID != p.ThreadID || m.Body != p.Reply {
		t.Errorf("the reply = %+v, %v; want %q in the plan's thread", m, err, p.Reply)
	}
}

func TestDirectADrive(t *testing.T) {
	t.Parallel()
	do := map[string]func(f *agentFixture, v issues.Viewer, number int) (issues.Drive, error){
		"approve": func(f *agentFixture, v issues.Viewer, number int) (issues.Drive, error) {
			return f.service.ApprovePlan(context.Background(), v, f.acme.ID, number, 1, "")
		},
		"request changes": func(f *agentFixture, v issues.Viewer, number int) (issues.Drive, error) {
			return f.service.RequestPlanChanges(context.Background(), v, f.acme.ID, number, 1, "Change it.")
		},
		"pause": func(f *agentFixture, v issues.Viewer, number int) (issues.Drive, error) {
			return f.service.PauseDrive(context.Background(), v, f.acme.ID, number)
		},
		"resume": func(f *agentFixture, v issues.Viewer, number int) (issues.Drive, error) {
			return f.service.ResumeDrive(context.Background(), v, f.acme.ID, number)
		},
	}
	who := []struct {
		name string
		v    func(f *agentFixture) issues.Viewer
		want error
	}{
		{name: "a member", v: func(f *agentFixture) issues.Viewer { return f.max }},
		{name: "a member without agents.assign", v: func(f *agentFixture) issues.Viewer { return f.tara }, want: auth.ErrForbidden},
		{name: "a member who can't write issues", v: func(f *agentFixture) issues.Viewer { return f.gwen }, want: auth.ErrForbidden},
		{name: "someone else", v: func(f *agentFixture) issues.Viewer { return f.nia }, want: orgs.ErrNotFound},
		{name: "the agent itself", v: (*agentFixture).builderViewer, want: auth.ErrForbidden},
	}
	for action, call := range do {
		for _, tt := range who {
			t.Run(action+" by "+tt.name, func(t *testing.T) {
				t.Parallel()
				f := newAgentFixture(t)
				issue := f.planned(t)
				if action == "resume" {
					f.pause(t, issue)
				}
				before := f.drive(t, issue)
				_, err := call(f, tt.v(f), issue.Number)
				if failed(t, action, err, tt.want) {
					if after := f.drive(t, issue); after.Version != before.Version {
						t.Errorf("a refused call changed the drive to %+v", after)
					}
				}
			})
		}
	}
}

// pause has Olivia pause the drive of issue, and answers it.
func (f *agentFixture) pause(t *testing.T, issue issues.Issue) issues.Drive {
	t.Helper()
	d, err := f.service.PauseDrive(context.Background(), f.olivia, f.acme.ID, issue.Number)
	if err != nil {
		t.Fatalf("PauseDrive: %v", err)
	}
	return d
}

func TestPauseAndResume(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name string
		// before brings the drive of the issue, assigned, to where it is paused.
		before func(f *agentFixture, t *testing.T) issues.Issue
		paused issues.DriveState
		// tasks is how many tasks the drive has once resumed, and state where it stands then.
		tasks int
		state issues.DriveState
	}{
		{name: "while it plans", before: (*agentFixture).assigned, paused: issues.DrivePlanning, tasks: 2, state: issues.DrivePlanning},
		{name: "while its plan waits", before: (*agentFixture).planned, paused: issues.DriveNeedsYou, tasks: 1, state: issues.DriveNeedsYou},
		{name: "while it works", before: (*agentFixture).approved, paused: issues.DriveWorking, tasks: 3, state: issues.DriveWorking},
		{name: "asleep", before: func(f *agentFixture, t *testing.T) issues.Issue {
			issue := f.approved(t)
			f.tasks.SetState(f.acme.ID, 2, agents.TaskSucceeded)
			return issue
		}, paused: issues.DriveAsleep, tasks: 2, state: issues.DriveAsleep},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newAgentFixture(t)
			issue := tt.before(f, t)
			ctx := context.Background()
			if _, err := f.service.ResumeDrive(ctx, f.max, f.acme.ID, issue.Number); !errors.Is(err, issues.ErrDriveRuns) {
				t.Errorf("resuming one that runs = %v; want %v", err, issues.ErrDriveRuns)
			}
			f.checkPaused(t, issue, f.pause(t, issue), tt.paused)
			d, err := f.service.ResumeDrive(ctx, f.max, f.acme.ID, issue.Number)
			if err != nil {
				t.Fatalf("ResumeDrive: %v", err)
			}
			if tasks := f.tasks.KeptTasks(); d.State != tt.state || d.PausedAt != nil || len(tasks) != tt.tasks {
				t.Errorf("resumed = %s, paused at %v, with %d tasks; want %s with %d", d.State, d.PausedAt, len(tasks), tt.state, tt.tasks)
			}
		})
	}
}

// checkPaused checks that d, the drive of issue, is paused in state, and what pausing it did.
func (f *agentFixture) checkPaused(t *testing.T, issue issues.Issue, d issues.Drive, state issues.DriveState) {
	t.Helper()
	ctx := context.Background()
	if d.State != state || d.PausedAt == nil || d.PausedBy.ID != f.olivia.ID || d.Task.State.Active() {
		t.Errorf("paused = %s at %v by %+v, task %s; want %s by Olivia and no task that runs", d.State, d.PausedAt, d.PausedBy, d.Task.State, state)
	}
	if !slices.Equal(f.store.AutoMergesEnded, []uuid.UUID{issue.ID}) {
		t.Errorf("auto-merges off on %v; want the issue's", f.store.AutoMergesEnded)
	}
	if read, _ := f.service.Get(ctx, f.max, f.acme.ID, issue.Number); read.Drive.AgentState() != issues.AgentPaused {
		t.Errorf("the issue says %s; want paused", read.Drive.AgentState())
	}
	if _, err := f.service.PauseDrive(ctx, f.max, f.acme.ID, issue.Number); !errors.Is(err, issues.ErrDrivePaused) {
		t.Errorf("pausing it again = %v; want %v", err, issues.ErrDrivePaused)
	}
}

// approved is an issue as planned answers it, whose plan Max approved and whose next task, task 2, runs.
func (f *agentFixture) approved(t *testing.T) issues.Issue {
	t.Helper()
	issue := f.planned(t)
	f.approve(t, issue)
	return issue
}

// approve has Max approve the issue's first plan, and its next task, task 2, run.
func (f *agentFixture) approve(t *testing.T, issue issues.Issue) {
	t.Helper()
	if _, err := f.service.ApprovePlan(context.Background(), f.max, f.acme.ID, issue.Number, 1, ""); err != nil {
		t.Fatalf("ApprovePlan: %v", err)
	}
	f.tasks.SetState(f.acme.ID, 2, agents.TaskRunning)
}

func TestAnswerWhilePaused(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	issue := f.planned(t)
	ctx := context.Background()
	if _, err := f.service.PauseDrive(ctx, f.max, f.acme.ID, issue.Number); err != nil {
		t.Fatal(err)
	}
	d, err := f.service.ApprovePlan(ctx, f.max, f.acme.ID, issue.Number, 1, "")
	if err != nil || d.State != issues.DriveWorking || len(f.tasks.KeptTasks()) != 1 {
		t.Fatalf("approving while paused = %s with %d tasks, %v; want Working with the first alone", d.State, len(f.tasks.KeptTasks()), err)
	}
	if d, err = f.service.ResumeDrive(ctx, f.max, f.acme.ID, issue.Number); err != nil {
		t.Fatal(err)
	}
	stands(t, d, issues.DriveWorking, "", 2, agents.TaskQueued)
}

func TestWorkSaysWhatAnEarlierTaskLeft(t *testing.T) {
	t.Parallel()
	resume := func(f *agentFixture, t *testing.T, issue issues.Issue) {
		t.Helper()
		if _, err := f.service.ResumeDrive(context.Background(), f.max, f.acme.ID, issue.Number); err != nil {
			t.Fatalf("ResumeDrive: %v", err)
		}
	}
	tests := []struct {
		name string
		// before brings the drive of the issue to where its task of number works.
		before func(f *agentFixture, t *testing.T)
		number int64
		want   bool
	}{
		{"the first to work", func(f *agentFixture, t *testing.T) { f.approved(t) }, 2, false},
		{"the first to work, on a plan approved while paused", func(f *agentFixture, t *testing.T) {
			issue := f.planned(t)
			f.pause(t, issue)
			if _, err := f.service.ApprovePlan(context.Background(), f.max, f.acme.ID, issue.Number, 1, ""); err != nil {
				t.Fatalf("ApprovePlan: %v", err)
			}
			resume(f, t, issue)
		}, 2, false},
		{"resumed after a pause", func(f *agentFixture, t *testing.T) {
			issue := f.approved(t)
			f.pause(t, issue)
			resume(f, t, issue)
		}, 3, true},
		{"on a new plan that the work asked for", func(f *agentFixture, t *testing.T) {
			issue := f.approved(t)
			if _, _, err := f.service.PostPlan(f.working(t, 2), f.builderViewer(), f.acme.ID, issue.Number, "Two branches."); err != nil {
				t.Fatalf("PostPlan: %v", err)
			}
			if _, err := f.service.ApprovePlan(context.Background(), f.max, f.acme.ID, issue.Number, 2, ""); err != nil {
				t.Fatalf("ApprovePlan: %v", err)
			}
		}, 3, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newAgentFixture(t)
			tt.before(f, t)
			task := f.task(t, tt.number)
			if got := strings.Contains(task.Instructions, "An earlier task of yours began this work"); task.Kind != issues.KindTask || got != tt.want {
				t.Errorf("task %d, of kind %s, says an earlier one began its work: %t; want %t", tt.number, task.Kind, got, tt.want)
			}
		})
	}
}

// notes has the issue's agent write body as its notes, by its task of number, and answers the drive.
func (f *agentFixture) notes(t *testing.T, issue issues.Issue, number int64, body string) issues.Drive {
	t.Helper()
	d, err := f.service.WriteNotes(f.working(t, number), f.builderViewer(), f.acme.ID, issue.Number, body)
	if err != nil || d.Notes == nil {
		t.Fatalf("WriteNotes by task %d = %+v, %v", number, d.Notes, err)
	}
	return d
}

func TestWriteNotes(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	issue := f.approved(t)
	ctx := context.Background()
	const first = "I moved the login. The tests are next."
	d := f.notes(t, issue, 2, first)
	written, err := f.service.Artifacts(ctx, f.max, f.acme.ID, issue.Number)
	if err != nil || len(written) != 1 || written[0].ID != d.Notes.ArtifactID || written[0].Title != "Builder's notes on ACME-1" ||
		written[0].Kind != artifacts.KindDocument || !written[0].OpenToReaders {
		t.Fatalf("the issue's artifacts = %+v, %v; want the notes, open to its readers", written, err)
	}
	if again := f.notes(t, issue, 2, first); again.Version != d.Version || again.Notes.Head != 1 {
		t.Errorf("the same notes again = version %d of the drive with %+v; want nothing changed", again.Version, again.Notes)
	}
	if err := f.service.Detach(ctx, f.max, f.acme.ID, issue.Number, d.Notes.ArtifactID, 0); err != nil {
		t.Fatal(err)
	}
	if again := f.notes(t, issue, 2, first); again.Notes.Head != 2 || !again.Notes.Attached {
		t.Errorf("the same notes, taken off the issue = %+v; want them back on it", again.Notes)
	}

	f.pause(t, issue)
	if _, err := f.service.ResumeDrive(ctx, f.max, f.acme.ID, issue.Number); err != nil {
		t.Fatal(err)
	}
	if task := f.task(t, 3); !strings.Contains(task.Instructions, "## Your notes\n\n"+first+"\n\n## The issue's description") {
		t.Errorf("the next task is told %q; want the notes in it", task.Instructions)
	}
	f.tasks.SetState(f.acme.ID, 3, agents.TaskRunning)
	if next := f.notes(t, issue, 3, first); next.Notes.ArtifactID != d.Notes.ArtifactID || next.Notes.Head != 3 || next.Notes.TaskNumber != 3 {
		t.Errorf("the next task's notes = %+v; want the next version of the same artifact", next.Notes)
	}
	for _, length := range []int{issues.MaxNotes + 1, 4 * issues.MaxNotes} { // the second is longer than a message too
		var verr *orgs.ValidationError
		if _, err := f.service.WriteNotes(f.working(t, 3), f.builderViewer(), f.acme.ID, issue.Number, strings.Repeat("é", length)); !errors.As(err, &verr) || verr.Code != "notes.too_long" {
			t.Errorf("notes of %d characters = %v; want notes.too_long", length, err)
		}
	}
	f.notes(t, issue, 3, strings.Repeat("é", issues.MaxNotes))
}

// TestPlanAgainAfterWork has the task that works post a second plan, whose changes the next task reads with its notes:
// texts as long as a comment and a page may be, cut to what a task's instructions hold.
func TestPlanAgainAfterWork(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	issue := f.approved(t)
	page := strings.Repeat("é", issues.MaxNotes)
	f.notes(t, issue, 2, page)
	if _, _, err := f.service.PostPlan(f.working(t, 2), f.builderViewer(), f.acme.ID, issue.Number, strings.Repeat("p", chats.MaxBody)); err != nil {
		t.Fatal(err)
	}
	f.tasks.SetState(f.acme.ID, 2, agents.TaskSucceeded)
	if _, err := f.service.RequestPlanChanges(context.Background(), f.max, f.acme.ID, issue.Number, 2, strings.Repeat("c", chats.MaxBody)); err != nil {
		t.Fatal(err)
	}
	task := f.task(t, 3)
	if n := utf8.RuneCountInString(task.Instructions); task.Kind != issues.KindPlanTask || n > agents.MaxInstructions ||
		!strings.Contains(task.Instructions, "## Your notes\n\n"+page+"\n\n## The issue's description\n\nIt fails.") {
		t.Errorf("the next task, %q, is told %d characters, want the notes and the description among at most %d", task.Kind, n, agents.MaxInstructions)
	}
}

// TestDriveReplacedMeanwhile has Max assign the issue anew between a write of the first drive's task and its answer.
func TestDriveReplacedMeanwhile(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name  string
		write func(ctx context.Context, f *agentFixture, number int) error
	}{
		{"a plan", func(ctx context.Context, f *agentFixture, number int) error {
			_, _, err := f.service.PostPlan(ctx, f.builderViewer(), f.acme.ID, number, thePlan)
			return err //nolint:wrapcheck // the error under test
		}},
		{"notes", func(ctx context.Context, f *agentFixture, number int) error {
			_, err := f.service.WriteNotes(ctx, f.builderViewer(), f.acme.ID, number, "I look around.")
			return err //nolint:wrapcheck // the error under test
		}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newAgentFixture(t)
			issue := f.assigned(t)
			ctx := f.working(t, 1)
			f.store.Meanwhile = func() {
				f.update(t, issue, issues.Patch{AssigneeID: &uuid.Nil})
				f.update(t, issue, issues.Patch{AssigneeID: &f.builder.ID})
			}
			if err := tt.write(ctx, f, issue.Number); !errors.Is(err, issues.ErrDriveChanged) {
				t.Errorf("writing it = %v, want %v", err, issues.ErrDriveChanged)
			}
		})
	}
}

func TestResumeAfterAFailure(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name  string
		ended agents.TaskState
	}{{"it failed", agents.TaskFailed}, {"it was cancelled", agents.TaskCancelled}, {"it posted no plan", agents.TaskSucceeded}} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newAgentFixture(t)
			issue := f.assigned(t)
			f.tasks.SetState(f.acme.ID, 1, tt.ended)
			stands(t, f.drive(t, issue), issues.DriveNeedsYou, issues.NeedsResume, 1, tt.ended)
			d, err := f.service.ResumeDrive(context.Background(), f.max, f.acme.ID, issue.Number)
			if err != nil {
				t.Fatalf("ResumeDrive: %v", err)
			}
			stands(t, d, issues.DrivePlanning, "", 2, agents.TaskQueued)
		})
	}
}

func TestDriveEnds(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name  string
		patch func(f *agentFixture) issues.Patch
		want  issues.EndReason
	}{
		{"assigned to someone else", func(f *agentFixture) issues.Patch { return issues.Patch{AssigneeID: &f.max.ID} }, issues.EndReassigned},
		{"assigned to nobody", func(*agentFixture) issues.Patch { return issues.Patch{AssigneeID: &uuid.Nil} }, issues.EndReassigned},
		{"closed", func(*agentFixture) issues.Patch {
			done := issues.StatusCanceled
			return issues.Patch{Status: &done}
		}, issues.EndIssueClosed},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newAgentFixture(t)
			issue := f.planned(t)
			if got := f.update(t, issue, tt.patch(f)); got.Drive != nil {
				t.Errorf("the issue still shows drive %+v", got.Drive)
			}
			d := f.drive(t, issue)
			if d.State != issues.DriveEnded || d.EndReason != tt.want || d.EndedAt == nil || d.Plans[0].State != issues.PlanClosed {
				t.Fatalf("the drive = %s for %q, its plan %s; want it ended for %q, its plan closed", d.State, d.EndReason, d.Plans[0].State, tt.want)
			}
			ctx := context.Background()
			for call, act := range map[string]func() (issues.Drive, error){
				"ApprovePlan": func() (issues.Drive, error) { return f.service.ApprovePlan(ctx, f.max, f.acme.ID, issue.Number, 1, "") },
				"PauseDrive":  func() (issues.Drive, error) { return f.service.PauseDrive(ctx, f.max, f.acme.ID, issue.Number) },
				"ResumeDrive": func() (issues.Drive, error) { return f.service.ResumeDrive(ctx, f.max, f.acme.ID, issue.Number) },
			} {
				if _, err := act(); !errors.Is(err, issues.ErrDriveEnded) {
					t.Errorf("%s once it ended = %v; want %v", call, err, issues.ErrDriveEnded)
				}
			}
			open := issues.StatusTodo
			f.update(t, issue, issues.Patch{Status: &open})
			if n := len(f.tasks.KeptTasks()); n != 1 {
				t.Errorf("reopening the issue left %d tasks; want no new one", n)
			}
		})
	}
}

func TestAssignTheSameAgentAgain(t *testing.T) {
	t.Parallel()
	status := func(s issues.Status) issues.Patch { return issues.Patch{Status: &s} }
	title := "Fix the sign-in"
	tests := []struct {
		name string
		// before happens to the assigned issue, before the patch.
		before func(t *testing.T, f *agentFixture, issue issues.Issue)
		patch  func(f *agentFixture) issues.Patch
		// started reports whether the patch starts the agent again, with another task.
		started bool
	}{
		{name: "once closed and open again", started: true, before: func(t *testing.T, f *agentFixture, issue issues.Issue) {
			f.update(t, issue, status(issues.StatusCanceled))
			f.update(t, issue, status(issues.StatusTodo))
		}},
		{name: "as it opens again", started: true, before: func(t *testing.T, f *agentFixture, issue issues.Issue) {
			f.update(t, issue, status(issues.StatusCanceled))
		}, patch: func(f *agentFixture) issues.Patch {
			todo := issues.StatusTodo
			return issues.Patch{Status: &todo, AssigneeID: &f.builder.ID}
		}},
		{name: "while it is closed", before: func(t *testing.T, f *agentFixture, issue issues.Issue) {
			f.update(t, issue, status(issues.StatusCanceled))
		}},
		{name: "another change, once open again", before: func(t *testing.T, f *agentFixture, issue issues.Issue) {
			f.update(t, issue, status(issues.StatusCanceled))
			f.update(t, issue, status(issues.StatusTodo))
		}, patch: func(*agentFixture) issues.Patch { return issues.Patch{Title: &title} }},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newAgentFixture(t)
			issue := f.assigned(t)
			if tt.before != nil {
				tt.before(t, f, issue)
			}
			patch := issues.Patch{AssigneeID: &f.builder.ID}
			if tt.patch != nil {
				patch = tt.patch(f)
			}
			got := f.update(t, issue, patch)
			if n := len(f.tasks.KeptTasks()); (n == 2) != tt.started {
				t.Fatalf("the agent has %d tasks; want another: %t", n, tt.started)
			}
			if !tt.started {
				return
			}
			if got.Drive == nil || got.Drive.State != issues.DrivePlanning || f.task(t, 2).Kind != issues.KindPlanTask {
				t.Errorf("the issue's drive = %+v, its task %+v; want one that plans", got.Drive, f.task(t, 2))
			}
			stands(t, f.drive(t, issue), issues.DrivePlanning, "", 2, agents.TaskQueued)
		})
	}
}

func TestAssignTheAgentAtWorkAgain(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name string
		// before brings the drive of the issue, assigned, to where the issue is assigned to its agent again.
		before func(t *testing.T, f *agentFixture, issue issues.Issue)
	}{
		{"while it plans", func(*testing.T, *agentFixture, issues.Issue) {}},
		{"while it waits for a resume", func(_ *testing.T, f *agentFixture, _ issues.Issue) { f.tasks.SetState(f.acme.ID, 1, agents.TaskFailed) }},
		{"while it waits for a yes", func(t *testing.T, f *agentFixture, issue issues.Issue) { f.plan(t, issue) }},
		{"while it sleeps", func(t *testing.T, f *agentFixture, issue issues.Issue) {
			f.plan(t, issue)
			f.approve(t, issue)
			f.tasks.SetState(f.acme.ID, 2, agents.TaskSucceeded)
			stands(t, f.drive(t, issue), issues.DriveAsleep, "", 2, agents.TaskSucceeded)
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newAgentFixture(t)
			issue := f.assigned(t)
			tt.before(t, f, issue)
			want := f.drive(t, issue)
			taskCount := len(f.tasks.KeptTasks())
			f.update(t, issue, issues.Patch{AssigneeID: &f.builder.ID})
			if got := f.drive(t, issue); got.ID != want.ID || got.State != want.State || len(f.tasks.KeptTasks()) != taskCount {
				t.Errorf("the drive is %s, %s, after %d tasks; want %s, %s still, after %d", got.ID, got.State, len(f.tasks.KeptTasks()), want.ID, want.State, taskCount)
			}
		})
	}
}

// revoke takes role at a scope from a principal.
func (f *agentFixture) revoke(principalID, roleID uuid.UUID, scope auth.Scope, scopeID uuid.UUID) {
	revoked := orgstest.Grant{Principal: principalID, Role: roleID, Scope: scope, ScopeID: scopeID}
	f.orgs.Grants = slices.DeleteFunc(f.orgs.Grants, func(g orgstest.Grant) bool { return g == revoked })
}

func TestApproveOnceTheAssignerIsGone(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name string
		gone func(f *agentFixture)
	}{
		{"deleted", func(f *agentFixture) { f.store.Drives[0].AssignedBy = nil }},
		{"without the repository", func(f *agentFixture) { f.revoke(f.max.ID, auth.RoleDeveloper, auth.ScopeRepository, f.website.ID) }},
		{"out of the organization", func(f *agentFixture) { f.revoke(f.max.ID, auth.RoleMember, auth.ScopeOrganization, f.acme.ID) }},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newAgentFixture(t)
			issue := f.planned(t)
			tt.gone(f)
			if _, err := f.service.ApprovePlan(context.Background(), f.olivia, f.acme.ID, issue.Number, 1, ""); !errors.Is(err, issues.ErrAssignerGone) {
				t.Fatalf("ApprovePlan = %v; want %v", err, issues.ErrAssignerGone)
			}
			d, err := f.service.Drive(context.Background(), f.olivia, f.acme.ID, issue.Number)
			if err != nil || d.Plans[0].State != issues.PlanWaiting {
				t.Errorf("the plan = %+v, %v; want it to wait still", d.Plans, err)
			}
		})
	}
}

func TestApproveADeletedPlan(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	issue := f.planned(t)
	f.store.Drives[0].Plans[0].Body = "" // as the database reads it once its message was deleted
	ctx := context.Background()
	if _, err := f.service.ApprovePlan(ctx, f.max, f.acme.ID, issue.Number, 1, ""); !errors.Is(err, issues.ErrPlanDeleted) {
		t.Errorf("approving it = %v; want %v", err, issues.ErrPlanDeleted)
	}
	if _, err := f.service.ApprovePlan(ctx, f.max, f.acme.ID, issue.Number, 2, ""); !errors.Is(err, issues.ErrPlanNotFound) {
		t.Errorf("approving a plan it never posted = %v; want %v", err, issues.ErrPlanNotFound)
	}
	approved := issues.Drive{Plans: []issues.Plan{{Number: 1, State: issues.PlanApproved}}}
	if got := approved.Phase(); got != issues.DrivePlanning {
		t.Errorf("a task after an approved plan's message was deleted is %s; want it to plan again", got)
	}
	if d, err := f.service.RequestPlanChanges(ctx, f.max, f.acme.ID, issue.Number, 1, "Post it again."); err != nil || d.State != issues.DrivePlanning {
		t.Errorf("asking for another = %s, %v; want it to plan again", d.State, err)
	}
}

func TestDriveShownTo(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	secret := f.create(t, f.olivia, issues.Input{Title: "Secret work", AssigneeID: f.builder.ID, RepositoryID: f.secret.ID})
	nobodys, website := f.create(t, f.max, issues.Input{Title: "Nobody's"}), f.create(t, f.max, issues.Input{Title: "Open", AssigneeID: f.builder.ID})
	f.orgs.AllowPublicAccess(true)
	f.orgs.Grant(auth.AnonymousID, auth.RoleVisitor, auth.ScopeOrganization, f.acme.ID)
	f.orgs.Grant(auth.AnonymousID, auth.RolePublicReader, auth.ScopeRepository, f.website.ID)
	for _, tt := range []struct {
		name   string
		ctx    context.Context
		v      issues.Viewer
		number int
		want   error
		// tasked is whether the drive shows its task.
		tasked bool
	}{
		{name: "who reads the repository", ctx: context.Background(), v: f.olivia, number: secret.Number, tasked: true},
		{name: "who reads the issue alone", ctx: context.Background(), v: f.tom, number: secret.Number},
		{name: "who doesn't read the issue", ctx: context.Background(), v: f.max, number: secret.Number, want: issues.ErrNotFound},
		{name: "an issue no agent works on", ctx: context.Background(), v: f.max, number: nobodys.Number, want: issues.ErrDriveNotFound},
		{name: "a visitor", ctx: auth.AsVisitor(context.Background()), v: issues.Viewer{Principal: auth.Anonymous}, number: website.Number, want: issues.ErrDriveNotFound},
	} {
		t.Run(tt.name, func(t *testing.T) {
			d, err := f.service.Drive(tt.ctx, tt.v, f.acme.ID, tt.number)
			if failed(t, "Drive", err, tt.want) {
				return
			}
			if (d.Task != nil) != tt.tasked || d.Agent.ID != f.builder.ID {
				t.Errorf("Drive = %+v; want Builder's, with its task: %t", d, tt.tasked)
			}
		})
	}
}

func TestAssignAnAgentThatCannotComment(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	f.revoke(f.builder.ID, auth.RoleDeveloper, auth.ScopeRepository, f.website.ID)
	f.orgs.Grant(f.builder.ID, auth.RoleReader, auth.ScopeRepository, f.website.ID)
	issue := f.create(t, f.max, issues.Input{Title: "Fix"})
	_, err := f.service.Update(context.Background(), f.max, f.acme.ID, issue.Number, issues.Patch{AssigneeID: &f.builder.ID})
	failed(t, "Update", err, &orgs.ValidationError{Code: "assignee.readonly"})
	f.leftAsItWas(t, issue.Number)
}

func TestAssignAnEpicToAnAgent(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	epic := f.create(t, f.max, issues.Input{Title: "Sign-in", Kind: issues.KindEpic, AssigneeID: f.builder.ID})
	if epic.Drive != nil || len(f.tasks.KeptTasks()) != 0 {
		t.Errorf("an epic's agent got drive %+v and %d tasks; want neither", epic.Drive, len(f.tasks.KeptTasks()))
	}
}

func TestAfterTask(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name  string
		drive issues.Drive
		kind  string
		to    agents.TaskState
		state issues.DriveState
		needs issues.DriveNeed
	}{
		{"a plan's task asks", issues.Drive{State: issues.DrivePlanning}, issues.KindPlanTask, agents.TaskWaiting, issues.DriveNeedsYou, issues.NeedsAnswer},
		{"and gets its answer", issues.Drive{State: issues.DriveNeedsYou, Needs: issues.NeedsAnswer}, issues.KindPlanTask, agents.TaskRunning, issues.DrivePlanning, ""},
		{"work asks", issues.Drive{State: issues.DriveWorking}, issues.KindTask, agents.TaskWaiting, issues.DriveNeedsYou, issues.NeedsAnswer},
		{"and gets its answer", issues.Drive{State: issues.DriveNeedsYou, Needs: issues.NeedsAnswer}, issues.KindTask, agents.TaskRunning, issues.DriveWorking, ""},
		{"work ends", issues.Drive{State: issues.DriveWorking}, issues.KindTask, agents.TaskSucceeded, issues.DriveAsleep, ""},
		{"work fails", issues.Drive{State: issues.DriveWorking}, issues.KindTask, agents.TaskFailed, issues.DriveNeedsYou, issues.NeedsResume},
		{"a plan waits", issues.Drive{State: issues.DriveNeedsYou, Needs: issues.NeedsApproval}, issues.KindPlanTask, agents.TaskFailed, issues.DriveNeedsYou, issues.NeedsApproval},
		{"it is paused", issues.Drive{State: issues.DriveWorking, PausedAt: &now}, issues.KindTask, agents.TaskCancelled, issues.DriveWorking, ""},
		{"it ended", issues.Drive{State: issues.DriveEnded}, issues.KindTask, agents.TaskCancelled, issues.DriveEnded, ""},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			if state, needs := tt.drive.AfterTask(tt.kind, tt.to); state != tt.state || needs != tt.needs {
				t.Errorf("AfterTask(%s, %s) = %s, %q; want %s, %q", tt.kind, tt.to, state, needs, tt.state, tt.needs)
			}
		})
	}
}
