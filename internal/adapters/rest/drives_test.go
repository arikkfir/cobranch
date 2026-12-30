package rest

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
)

// scoutEnds is a viewer once Scout's task of number ended in state.
func scoutEnds(number int64, state agents.TaskState, viewer func(f *orgFixture) *auth.Authentication) func(f *orgFixture) *auth.Authentication {
	return func(f *orgFixture) *auth.Authentication {
		f.agentStore.SetState(f.acme.ID, number, state)
		return viewer(f)
	}
}

// TestDriveAPI has Max assign ACME-1 to Scout, who plans, and direct Scout's work until the issue is assigned away.
func TestDriveAPI(t *testing.T) {
	t.Parallel()
	f := newOrgFixture(t)
	withIssues(maxim)(f)
	const drive = "/drive"
	post := func(name string, viewer func(f *orgFixture) *auth.Authentication, path, body string, status int, code string, want ...string) chatStep {
		return chatStep{name: name, viewer: viewer, method: http.MethodPost, path: drive + path, body: body, wantStatus: status, wantCode: code, want: want}
	}
	steps := []chatStep{
		{name: "an issue no agent was assigned", viewer: maxim, method: http.MethodGet, path: drive, wantStatus: 404, wantCode: "drive.not_found"},
		post("nor one to plan", agentOnTask(1), "/plans", `{"body":"I fix it."}`, 403, "auth.forbidden"),
		{name: "Max assigns Scout", viewer: maxim, method: http.MethodPatch, body: `{"assigneeID":"` + f.scout.ID.String() + `"}`, ifMatch: "*", wantStatus: 200,
			want: []string{`"drive":{"paused":false,"state":"planning"}`}},
		{name: "Scout plans", viewer: maxim, method: http.MethodGet, path: drive, wantStatus: 200, wantTag: `"1-`,
			want: []string{`"state":"planning"`, `"plans":[]`, `"spentUSD":"0.00"`, `"task":{"number":4,"state":"queued"}`, `"assignedBy":{"displayName":"Max"`, `"agent":{"displayName":"Scout"`}},
		{name: "which Max holds", viewer: maxim, method: http.MethodGet, path: drive + "?waitSeconds=1", ifNoneMatch: "{tag}", wantStatus: 304, wantTag: `"1-`},
		{name: "until the task moves on", viewer: scoutEnds(4, agents.TaskRunning, maxim), method: http.MethodGet, path: drive, ifNoneMatch: "{tag}", wantStatus: 200,
			wantTag: `"1-`, newTag: true, want: []string{`"state":"running"`}},
		{name: "a stranger finds no issue", viewer: nia, method: http.MethodGet, path: drive, wantStatus: 404, wantCode: "organization.not_found"},

		post("Max plans nothing for Scout", maxim, "/plans", `{"body":"I fix it."}`, 403, "auth.forbidden"),
		post("nor does another of Scout's tasks", agentOnTask(1), "/plans", `{"body":"I fix it."}`, 403, "auth.forbidden"),
		post("an empty plan", agentOnTask(4), "/plans", `{"body":" "}`, 400, "body.empty"),
		{name: "Scout posts its plan", viewer: agentOnTask(4), method: http.MethodPost, path: drive + "/plans", body: `{"body":"I fix it."}`, wantStatus: 201, wantTag: `"2-`,
			want:       []string{`"state":"needs_you"`, `"needs":"approval"`, `"messageID":"{message}"`, `"threadID":"{thread}"`, `"number":1`, `"state":"waiting"`, `"body":"I fix it."`, `"taskNumber":4`},
			wantHeader: map[string]string{"Location": "/v1/orgs/acme/issues/1/chat/threads/{thread}/messages/{message}"}},
		{name: "the same one again", viewer: agentOnTask(4), method: http.MethodPost, path: drive + "/plans", body: `{"body":"I fix it."}`, wantStatus: 201, wantTag: `"2-`},
		{name: "the issue needs a person", viewer: maxim, method: http.MethodGet, wantStatus: 200, want: []string{`"drive":{"needs":"approval","paused":false,"state":"needs_you","waitingPlan":1}`}},
		{name: "the plan stays as it was read", viewer: agentOnTask(4), method: http.MethodPatch, path: "/chat/threads/{thread}/messages/{message}", body: `{"body":"I drop the table."}`,
			ifMatch: "*", wantStatus: 409, wantCode: "message.plan"},

		post("Scout approves nothing", agentOnTask(4), "/plans/1/approve", "", 403, "auth.forbidden"),
		post("no such plan", maxim, "/plans/7/approve", "", 404, "plan.not_found"),
		post("a request that says nothing", maxim, "/plans/1/request-changes", `{"body":""}`, 400, "body.empty"),
		post("Max asks for changes", scoutEnds(4, agents.TaskSucceeded, maxim), "/plans/1/request-changes", `{"body":"Test it too."}`, 200, "",
			`"state":"planning"`, `"state":"changes_asked"`, `"request":"Test it too."`, `"answeredBy":{"displayName":"Max"`, `"task":{"number":5,"state":"queued"}`),
		post("Scout plans again", agentOnTask(5), "/plans", `{"body":"I fix it, and test it."}`, 201, "", `"number":2`, `"state":"needs_you"`),
		post("the first plan was answered", maxim, "/plans/1/approve", "", 409, "plan.answered"),

		post("nothing to resume", maxim, "/resume", "", 409, "drive.runs"),
		post("Max pauses Scout", maxim, "/pause", "", 200, "", `"pausedAt":"`, `"pausedBy":{"displayName":"Max"`, `"state":"needs_you"`),
		post("who is paused", maxim, "/pause", "", 409, "drive.paused"),
		post("answers longer than a comment", maxim, "/plans/2/approve", `{"body":"`+strings.Repeat("x", 20001)+`"}`, 400, "body.too_long"),
		post("and approves meanwhile, which starts nothing", maxim, "/plans/2/approve", `{"body":"Option B."}`, 200, "", `"state":"working"`, `"state":"approved"`,
			`"answers":"Option B."`, `"task":{"number":5,`),
		post("until Max resumes", maxim, "/resume", "", 200, "", `"state":"working"`, `"task":{"number":6,"state":"queued"}`),
		{name: "the activity tells it", viewer: maxim, method: http.MethodGet, path: "/activity", wantStatus: 200, want: []string{
			`"drive":{"agentName":"Scout","needs":"approval","plan":1}`, `"kind":"issue.drive_needs_you"`, `"kind":"issue.drive_changes_asked"`, `"drive":{"agentName":"Scout","plan":2}`,
			`"kind":"issue.drive_approved"`, `"kind":"issue.drive_paused"`, `"kind":"issue.drive_resumed"`}},

		{name: "Max takes the issue away", viewer: maxim, method: http.MethodPatch, body: `{"assigneeID":null}`, ifMatch: "*", wantStatus: 200},
		{name: "which ends Scout's work", viewer: maxim, method: http.MethodGet, path: drive, wantStatus: 200,
			want: []string{`"state":"ended"`, `"endReason":"reassigned"`, `"endedAt":"`, `"task":{"number":6,"state":"cancelled"}`}},
		post("for good", maxim, "/pause", "", 409, "drive.ended"),
	}
	var ids chatIDs
	for _, s := range steps {
		s.run(t, f, "/v1/orgs/acme/issues/1", &ids)
	}
}

// TestPlanReplyAPI has Max answer Scout's plan of ACME-1, and then change his mind: his words stay while Scout works.
func TestPlanReplyAPI(t *testing.T) {
	t.Parallel()
	f := newOrgFixture(t)
	withScoutsIssue(maxim)(f)
	const issue = "/v1/orgs/acme/issues/1"
	if rec := f.call(agentOnTask(4)(f), http.MethodPost, issue+"/drive/plans", `{"body":"I fix it."}`); rec.Code != http.StatusCreated {
		t.Fatalf("Scout's plan: %d, %s", rec.Code, rec.Body)
	}
	var drive struct {
		Plans []struct{ ThreadID, ReplyID string }
	}
	rec := f.call(&f.max, http.MethodPost, issue+"/drive/plans/1/approve", `{"body":"Option B."}`)
	if err := json.Unmarshal(rec.Body.Bytes(), &drive); err != nil || len(drive.Plans) != 1 || drive.Plans[0].ReplyID == "" {
		t.Fatalf("Max's answers: %d, %s, %v", rec.Code, rec.Body, err)
	}
	ids := chatIDs{thread: drive.Plans[0].ThreadID, message: drive.Plans[0].ReplyID}
	const reply = "/chat/threads/{thread}/messages/{message}"
	for _, s := range []chatStep{
		{name: "nobody edits them", viewer: maxim, method: http.MethodPatch, path: reply, body: `{"body":"Option A."}`, ifMatch: "*", wantStatus: 409, wantCode: "message.plan_reply"},
		{name: "or deletes them", viewer: maxim, method: http.MethodDelete, path: reply, ifMatch: "*", wantStatus: 409, wantCode: "message.plan_reply"},
		{name: "Max takes the issue away", viewer: maxim, method: http.MethodPatch, body: `{"assigneeID":null}`, ifMatch: "*", wantStatus: 200},
		{name: "and edits them", viewer: maxim, method: http.MethodPatch, path: reply, body: `{"body":"Option A."}`, ifMatch: "*", wantStatus: 200},
		{name: "and deletes them", viewer: maxim, method: http.MethodDelete, path: reply, ifMatch: "*", wantStatus: 204},
	} {
		s.run(t, f, issue, &ids)
	}
}

// TestIssueNotesAPI has Scout write its notes on ACME-1, which Max reads on the issue.
func TestIssueNotesAPI(t *testing.T) {
	t.Parallel()
	f := newOrgFixture(t)
	withScoutsIssue(maxim)(f)
	const issue = "/v1/orgs/acme/issues/1"
	for _, refused := range []struct {
		name   string
		viewer func(f *orgFixture) *auth.Authentication
		body   string
		status int
		code   string
	}{
		{"a person writes none", maxim, `{"body":"I moved it."}`, http.StatusForbidden, "auth.forbidden"},
		{"nor does another of Scout's tasks", agentOnTask(1), `{"body":"I moved it."}`, http.StatusForbidden, "auth.forbidden"},
		{"notes that say nothing", agentOnTask(4), `{"body":" "}`, http.StatusBadRequest, "body.empty"},
		{"more than a page", agentOnTask(4), `{"body":"` + strings.Repeat("x", 7001) + `"}`, http.StatusBadRequest, "notes.too_long"},
	} {
		if rec := f.call(refused.viewer(f), http.MethodPost, issue+"/drive/notes", refused.body); rec.Code != refused.status || !strings.Contains(rec.Body.String(), `"code":"`+refused.code+`"`) {
			t.Errorf("%s: %d, %s; want %d, %s", refused.name, rec.Code, rec.Body, refused.status, refused.code)
		}
	}
	rec := f.call(agentOnTask(4)(f), http.MethodPost, issue+"/drive/notes", `{"body":"I moved it."}`)
	version := rec.Header().Get("Location")
	artifact, _ := strings.CutSuffix(version, "/versions/1")
	id := artifact[strings.LastIndex(artifact, "/")+1:]
	if rec.Code != http.StatusCreated || !strings.HasPrefix(rec.Header().Get("ETag"), `"2-`) || artifact == version ||
		!strings.Contains(rec.Body.String(), `"notes":{"artifactID":"`+id+`","taskNumber":4}`) {
		t.Fatalf("Scout's notes: %d at %q, %s", rec.Code, version, rec.Body)
	}
	if rec := f.call(&f.max, http.MethodGet, issue+"/artifacts", ""); !strings.Contains(rec.Body.String(), `"id":"`+id+`"`) || !strings.Contains(rec.Body.String(), `"title":"Scout's notes on ACME-1"`) {
		t.Errorf("the issue's artifacts: %d, %s; want the notes", rec.Code, rec.Body)
	}
}

// TestDriveFilterAPI finds the issues whose agents wait for a person, and groups the issues by where their agents stand.
func TestDriveFilterAPI(t *testing.T) {
	t.Parallel()
	const list = "/v1/orgs/acme/issues"
	planned := func(f *orgFixture) *auth.Authentication {
		withScoutsIssue(maxim)(f)
		if rec := f.call(agentOnTask(4)(f), http.MethodPost, list+"/1/drive/plans", `{"body":"I fix it."}`); rec.Code != http.StatusCreated {
			panic(rec.Body.String())
		}
		return &f.max
	}
	agent := func(test string) func(*orgFixture) string {
		return fixed(list + "?" + filtered(`{"conditions":[{"property":"agent",`+test+`}]}`))
	}
	runOrgCases(t, []orgCase{
		{name: "those that need a person", viewer: planned, method: http.MethodGet, path: agent(`"operator":"is","values":["needs_you"]`), wantStatus: 200,
			check: issuesListed("ACME-1")},
		{name: "those no agent works on", viewer: planned, method: http.MethodGet, path: agent(`"operator":"is_not_set"`), wantStatus: 200,
			check: issuesListed("ACME-3", "ACME-2")},
		{name: "a state no agent stands in", viewer: planned, method: http.MethodGet, path: agent(`"operator":"is","values":["ended"]`), wantStatus: 400, wantCode: "filter.invalid"},
		{name: "in groups", viewer: planned, method: http.MethodGet, path: fixed(list + "?groupBy=agent&sort=agent"), wantStatus: 200, check: issuesListed("ACME-1", "ACME-3", "ACME-2")},
	})
}
