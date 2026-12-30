package graphql

import (
	"context"
	"encoding/json"
	"testing"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
)

// oncePlanned is a viewer once Scout's task of number posted body as the plan of ACME-1, through its tools, and ended.
func oncePlanned(number int64, body string, viewer func(f *orgFixture) *auth.Authentication) func(f *orgFixture) *auth.Authentication {
	return func(f *orgFixture) *auth.Authentication {
		scout := agentOnTask(number)(f)
		if _, posted, err := f.issues.PostPlan(auth.WithViewer(context.Background(), *scout), scout.User, f.acme.ID, 1, body); err != nil || !posted {
			panic(err)
		}
		f.agentStore.SetState(f.acme.ID, number, agents.TaskSucceeded)
		return viewer(f)
	}
}

// onceNoted is a viewer once Scout's task of number wrote its notes on ACME-1.
func onceNoted(number int64, viewer func(f *orgFixture) *auth.Authentication) func(f *orgFixture) *auth.Authentication {
	return func(f *orgFixture) *auth.Authentication {
		scout := agentOnTask(number)(f)
		if _, err := f.issues.WriteNotes(auth.WithViewer(context.Background(), *scout), scout.User, f.acme.ID, 1, "I moved it."); err != nil {
			panic(err)
		}
		return viewer(f)
	}
}

// TestDrives has Max assign ACME-1 to Scout, who plans, and direct Scout's work until the issue is closed.
func TestDrives(t *testing.T) {
	t.Parallel()
	f := newOrgFixture()
	withIssues(maxim)(f)
	const drive = `{ organization(slug: "acme") { issueDrive(number: 1) { agent { displayName } assignedBy { displayName } state needs pausedBy { displayName } endReason task { number state } threadID plans { number state body taskNumber answeredBy { displayName } request } spentUSD version } } }`
	const notes = `{ organization(slug: "acme") { issueDrive(number: 1) { notes { artifactID taskNumber } } } }`
	direct := func(field, args, fields string) string {
		return `mutation { ` + field + `(organizationID: "{org}", number: 1` + args + `) { ` + fields + ` } }`
	}
	steps := []chatStep{
		{name: "an issue no agent was assigned", viewer: maxim, document: drive, want: []string{`"issueDrive":null`}},
		{name: "nor one to pause", viewer: maxim, document: direct("pauseIssueDrive", "", "id"), wantCode: notFound, wantReason: "drive.not_found"},
		{name: "Max assigns Scout", viewer: maxim, document: `mutation { updateIssue(organizationID: "{org}", number: 1, input: {assigneeID: "` + f.scout.ID.String() + `"}) { drive { state needs paused waitingPlan } } }`,
			want: []string{`"drive":{"state":"PLANNING","needs":null,"paused":false,"waitingPlan":null}`}},
		{name: "Scout plans", viewer: maxim, document: drive, want: []string{
			`"issueDrive":{"agent":{"displayName":"Scout"},"assignedBy":{"displayName":"Max"},"state":"PLANNING","needs":null,"pausedBy":null,"endReason":null,"task":{"number":4,"state":"QUEUED"},"threadID":null,"plans":[],"spentUSD":"0.00","version":1}`}},
		{name: "an outsider finds no organization", viewer: nia, document: drive, want: []string{`"organization":null`}},
		{name: "the plan needs a person", viewer: oncePlanned(4, "I fix it.", maxim), document: drive, want: []string{
			`"state":"NEEDS_YOU","needs":"APPROVAL"`, `"plans":[{"number":1,"state":"WAITING","body":"I fix it.","taskNumber":4,"answeredBy":null,"request":null}]`}},
		{name: "as the list says", viewer: maxim, document: `{ organization(slug: "acme") { issues(filter: {conditions: [{property: AGENT, operator: IS, values: ["needs_you"]}]}, groupBy: [AGENT]) { issues { identifier drive { state needs waitingPlan } } } } }`,
			want: []string{`"issues":[{"identifier":"ACME-1","drive":{"state":"NEEDS_YOU","needs":"APPROVAL","waitingPlan":1}}]`}},
		{name: "an agent approves nothing", viewer: agentOnTask(4), document: direct("approveIssuePlan", ", plan: 1", "id"), wantCode: forbidden},
		{name: "no such plan", viewer: maxim, document: direct("approveIssuePlan", ", plan: 7", "id"), wantCode: notFound, wantReason: "plan.not_found"},
		{name: "a request that says nothing", viewer: maxim, document: direct("requestIssuePlanChanges", `, plan: 1, body: " "`, "id"), wantCode: badUserInput, wantReason: "body.empty"},
		{name: "Max asks for changes", viewer: maxim, document: direct("requestIssuePlanChanges", `, plan: 1, body: "Test it too."`, "state needs task { number } plans { state request answeredBy { displayName } }"),
			want: []string{`"state":"PLANNING","needs":null,"task":{"number":5},"plans":[{"state":"CHANGES_ASKED","request":"Test it too.","answeredBy":{"displayName":"Max"}}]`}},
		{name: "nothing to resume", viewer: maxim, document: direct("resumeIssueDrive", "", "id"), wantCode: conflict, wantReason: "drive.runs"},
		{name: "Max approves the next plan", viewer: oncePlanned(5, "I fix it, and test it.", maxim), document: direct("approveIssuePlan", `, plan: 2, body: "Option B."`, "state task { number state } plans { state request answers }"),
			want: []string{`"state":"WORKING","task":{"number":6,"state":"QUEUED"},"plans":[{"state":"CHANGES_ASKED","request":"Test it too.","answers":null},{"state":"APPROVED","request":null,"answers":"Option B."}]`}},
		{name: "once", viewer: maxim, document: direct("approveIssuePlan", ", plan: 2", "id"), wantCode: conflict, wantReason: "plan.answered"},
		{name: "Scout wrote no notes", viewer: maxim, document: notes, want: []string{`"issueDrive":{"notes":null}`}},
		{name: "until it did", viewer: onceNoted(6, maxim), document: notes, want: []string{`"issueDrive":{"notes":{"artifactID":"`, `","taskNumber":6}}`}},
		{name: "Max pauses Scout", viewer: maxim, document: direct("pauseIssueDrive", "", "state pausedBy { displayName } task { state }"),
			want: []string{`"state":"WORKING","pausedBy":{"displayName":"Max"},"task":{"state":"CANCELLED"}`}},
		{name: "who is paused", viewer: maxim, document: direct("pauseIssueDrive", "", "id"), wantCode: conflict, wantReason: "drive.paused"},
		{name: "and resumes Scout", viewer: maxim, document: direct("resumeIssueDrive", "", "state pausedAt task { number state }"),
			want: []string{`"state":"WORKING","pausedAt":null,"task":{"number":7,"state":"QUEUED"}`}},
		{name: "the activity tells it", viewer: maxim, document: `{ organization(slug: "acme") { issue(number: 1) { activity { kind drive { agentName needs plan } } } } }`, want: []string{
			`{"kind":"issue.drive_needs_you","drive":{"agentName":"Scout","needs":"APPROVAL","plan":1}}`, `{"kind":"issue.drive_approved","drive":{"agentName":"Scout","needs":null,"plan":2}}`}},
		{name: "Max closes the issue", viewer: maxim, document: `mutation { updateIssue(organizationID: "{org}", number: 1, input: {status: CANCELED}) { drive { state } } }`, want: []string{`"drive":null`}},
		{name: "which ends Scout's work", viewer: maxim, document: drive, want: []string{`"state":"ENDED"`, `"endReason":"ISSUE_CLOSED","task":{"number":7,"state":"CANCELLED"}`}},
		{name: "for good", viewer: maxim, document: direct("resumeIssueDrive", "", "id"), wantCode: conflict, wantReason: "drive.ended"},
	}
	var ids chatIDs
	for _, s := range steps {
		s.run(t, f, &ids)
	}
}

// TestPlanReply has Max change his mind about what he answered Scout's plan with: his words stay while Scout works.
func TestPlanReply(t *testing.T) {
	t.Parallel()
	f := newOrgFixture()
	withIssues(maxim)(f)
	f.query(&f.max, `mutation { updateIssue(organizationID: "`+f.acme.ID.String()+`", number: 1, input: {assigneeID: "`+f.scout.ID.String()+`"}) { id } }`)
	oncePlanned(4, "I fix it.", maxim)(f)
	body := f.query(&f.max, `mutation { approveIssuePlan(organizationID: "`+f.acme.ID.String()+`", number: 1, plan: 1, body: "Option B.") { plans { threadID replyID } } }`)
	var answered struct {
		Data struct {
			ApproveIssuePlan struct {
				Plans []struct{ ThreadID, ReplyID string }
			}
		}
	}
	if err := json.Unmarshal([]byte(body), &answered); err != nil || len(answered.Data.ApproveIssuePlan.Plans) != 1 {
		t.Fatalf("Max's answers: %s, %v", body, err)
	}
	plan := answered.Data.ApproveIssuePlan.Plans[0]
	ids := chatIDs{thread: plan.ThreadID, message: plan.ReplyID}
	const reply = `(organizationID: "{org}", number: 1, threadID: "{thread}", messageID: "{message}"`
	for _, s := range []chatStep{
		{name: "nobody edits them", viewer: maxim, document: `mutation { editIssueChatMessage` + reply + `, body: "Option A.") { id } }`, wantCode: conflict, wantReason: "message.plan_reply"},
		{name: "or deletes them", viewer: maxim, document: `mutation { deleteIssueChatMessage` + reply + `) }`, wantCode: conflict, wantReason: "message.plan_reply"},
	} {
		s.run(t, f, &ids)
	}
}
