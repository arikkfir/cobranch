package rest

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/chatsapi"
	"cobranch.dev/internal/adapters/stacktest"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
	"cobranch.dev/internal/services/timeline"
)

// timelineFake answers every read alike, and keeps what the last one asked for.
type timelineFake struct {
	page    timeline.Page
	updates timeline.Updates
	err     error

	subj  chats.Subject
	query timeline.Query
	after string
	wait  time.Duration
}

func (f *timelineFake) Page(_ context.Context, _ timeline.Viewer, subj chats.Subject, q timeline.Query) (timeline.Page, error) {
	f.subj, f.query = subj, q
	return f.page, f.err
}

func (f *timelineFake) Updates(_ context.Context, _ timeline.Viewer, subj chats.Subject, after string, wait time.Duration) (timeline.Updates, error) {
	f.subj, f.after, f.wait = subj, after, wait
	return f.updates, f.err
}

func TestTimelines(t *testing.T) {
	t.Parallel()
	f := newOrgFixture(t)
	fake := &timelineFake{
		page:    timeline.Page{Entries: []timeline.Entry{{ID: uuid.New(), Type: timeline.TypeMessage, At: now}}, NextCursor: "older", UpdatesCursor: "now"},
		updates: timeline.Updates{Updates: []timeline.Update{{Cursor: "one", Entry: timeline.Entry{ID: uuid.New(), Type: timeline.TypeReview, At: now}}}, Cursor: "two"},
	}
	f.timeline = fake
	live, err := f.chatStore.Subject(t.Context(), f.website.ID, "feature/login")
	if err != nil {
		t.Fatal(err)
	}
	archived := f.chatStore.SetBranch(chats.Subject{OrgID: f.acme.ID, RepoID: f.website.ID, Branch: "old", Head: shaOf("a"), OrgSlug: "acme", RepoSlug: "website"})
	f.chatStore.Archive(archived.BranchID)
	author := uuid.New()
	filters := "types=message&types=review&authors=" + author.String() + "&open=true&limit=5"
	for _, tt := range []struct {
		name, path string
		of         func(chats.Subject) bool
	}{
		{"an issue's", "/v1/orgs/acme/issues/7", func(s chats.Subject) bool { return s.OfIssue() && s.Number == 7 }},
		{"a branch's", "/v1/orgs/acme/repos/website/branches/feature%2Flogin", func(s chats.Subject) bool { return s.BranchID == live.BranchID }},
		{"an archived branch's", "/v1/orgs/acme/repos/website/archived-branches/" + archived.BranchID.String(),
			func(s chats.Subject) bool { return s.BranchID == archived.BranchID && s.Archived }},
		{"a delivery's", "/v1/orgs/acme/repos/website/deliveries/1", func(s chats.Subject) bool { return s.DeliveryID != uuid.Nil && s.Number == 1 }},
	} {
		t.Run(tt.name, func(t *testing.T) {
			rec := f.call(&f.olivia, http.MethodGet, tt.path+"/timeline?"+filters+"&cursor=newer", "")
			checkEntry(t, rec, "message", "now")
			q := fake.query
			if !tt.of(fake.subj) || !slices.Equal(q.Types, []timeline.Type{timeline.TypeMessage, timeline.TypeReview}) || !slices.Equal(q.Authors, []uuid.UUID{author}) ||
				!q.OpenOnly || q.Limit != 5 || q.Cursor != "newer" {
				t.Errorf("read %+v of %+v, want what the request asks", q, fake.subj)
			}
			checkNextPage(t, rec.Header().Get("Link"), filters+"&cursor=older")
			rec = f.call(&f.olivia, http.MethodGet, tt.path+"/timeline/updates?updatesCursor=now&waitSeconds=3", "")
			checkEntry(t, rec, "review", "two")
			if !tt.of(fake.subj) || fake.after != "now" || fake.wait != 3*time.Second {
				t.Errorf("read the updates after %q of %+v for %s, want what the request asks", fake.after, fake.subj, fake.wait)
			}
		})
	}
}

// TestTimelineCounts checks that a page counts the activity's entries when asked, and says none otherwise.
func TestTimelineCounts(t *testing.T) {
	t.Parallel()
	f := newOrgFixture(t)
	author := uuid.New()
	fake := &timelineFake{page: timeline.Page{Counts: &timeline.Counts{Types: map[timeline.Type]int64{timeline.TypeReview: 1, timeline.TypeAction: 5}, KeptCount: 3,
		Authors: []timeline.AuthorCount{{Author: code.Principal{ID: author, DisplayName: "Ada"}, EntryCount: 2}}}}}
	f.timeline = fake
	rec := f.call(&f.olivia, http.MethodGet, "/v1/orgs/acme/issues/7/timeline?counts=true", "")
	var body struct{ Counts chatsapi.TimelineCounts }
	decodeInto(t, rec, &body)
	want := []chatsapi.TimelineTypeCount{{Type: "action", EntryCount: 5}, {Type: "review", EntryCount: 1}}
	if c := body.Counts; !fake.query.Counted || !slices.Equal(c.Types, want) || c.KeptCount != 3 || len(c.Authors) != 1 || c.Authors[0].Author.Id != author || c.Authors[0].EntryCount != 2 {
		t.Errorf("counts = %s, want the service's, by type", rec.Body)
	}
	fake.page.Counts = nil
	if rec := f.call(&f.olivia, http.MethodGet, "/v1/orgs/acme/issues/7/timeline", ""); fake.query.Counted || strings.Contains(rec.Body.String(), "counts") {
		t.Errorf("a page that asks for no counts = %s", rec.Body)
	}
}

// checkEntry checks that rec answers one entry, of type wantType, and wantCursor as where the updates stand.
func checkEntry(t *testing.T, rec *httptest.ResponseRecorder, wantType, wantCursor string) {
	t.Helper()
	var body struct {
		Entries       []chatsapi.TimelineEntry
		UpdatesCursor string
	}
	decodeInto(t, rec, &body)
	if len(body.Entries) != 1 || string(body.Entries[0].Type) != wantType || body.UpdatesCursor != wantCursor {
		t.Errorf("answer = %s, want a %s, and updates after %q", rec.Body, wantType, wantCursor)
	}
}

// checkNextPage checks that link names the next page by the query want, in any order.
func checkNextPage(t *testing.T, link, want string) {
	t.Helper()
	query, ok := strings.CutSuffix(strings.TrimPrefix(link, "<?"), `>; rel="next"`)
	got, err := url.ParseQuery(query)
	wanted, wantErr := url.ParseQuery(want)
	if !ok || err != nil || wantErr != nil || got.Encode() != wanted.Encode() {
		t.Errorf("Link = %s, want the next page's, %s", link, want)
	}
}

func TestTimelineRefusals(t *testing.T) {
	t.Parallel()
	const issue, feature = "/v1/orgs/acme/issues/7/timeline", "/v1/orgs/acme/repos/website/branches/feature%2Flogin/timeline"
	for _, tt := range []struct {
		name, path string
		err        error
		wantStatus int
		wantCode   string
	}{
		{"a last page links none", issue, nil, http.StatusOK, ""},
		{"what the service refuses", issue + "?cursor=nope", &orgs.ValidationError{Field: "cursor", Code: "cursor.invalid"}, http.StatusBadRequest, "cursor.invalid"},
		{"what the viewer doesn't read", feature, repos.ErrNotFound, http.StatusNotFound, "branch.not_found"},
		{"a wait too long", feature + "/updates?updatesCursor=a&waitSeconds=16", nil, http.StatusBadRequest, "wait.invalid"},
		{"no such issue", "/v1/orgs/acme/issues/8/timeline", nil, http.StatusNotFound, "issue.not_found"},
		{"no such delivery", "/v1/orgs/acme/repos/website/deliveries/2/timeline/updates?updatesCursor=a", nil, http.StatusNotFound, "delivery.not_found"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newOrgFixture(t)
			f.timeline = &timelineFake{err: tt.err}
			rec := f.call(&f.olivia, http.MethodGet, tt.path, "")
			if rec.Code != tt.wantStatus || rec.Header().Get("Link") != "" {
				t.Fatalf("status = %d, Link = %q, want %d and none: %s", rec.Code, rec.Header().Get("Link"), tt.wantStatus, rec.Body)
			}
			checkBody(t, rec, "", tt.wantCode)
		})
	}
}

// timelineEventCase is an event of an activity and the JSON the API shows of it, its keys sorted.
type timelineEventCase struct {
	name  string
	event timeline.Event
	want  string
}

// TestTimelineEvents checks what the API shows of each part an event has, and that it leaves out those it hasn't.
func TestTimelineEvents(t *testing.T) {
	t.Parallel()
	id := uuid.MustParse("00000000-0000-7000-8000-000000000001")
	const idText = `"00000000-0000-7000-8000-000000000001"`
	checkTimelineEvents(t, []timelineEventCase{
		{"a kind alone", timeline.Event{Kind: "delivery.approved"}, `{"kind":"delivery.approved"}`},
		{"a link", timeline.Event{Kind: "issue.branch_linked", Link: &timeline.Link{Issue: issues.RelatedIssue{ID: id, Key: "ACME", Number: 7, Title: "Sign in", Status: "todo", RepositoryID: id},
			Origin: "name", Verb: "fixes"}},
			`{"issueLink":{"issue":{"identifier":"ACME-7","number":7,"status":"todo","title":"Sign in"},"origin":"name","verb":"fixes"},"kind":"issue.branch_linked"}`},
		{"a push", timeline.Event{Kind: "branch.pushed", SHA: "b", Push: &timeline.Push{PreviousSHA: "a", CommitCount: 2}},
			`{"kind":"branch.pushed","push":{"commitCount":2,"previousSHA":"a"},"sha":"b"}`},
		{"an archiving", timeline.Event{Kind: "branch.archived", ArchiveCause: "merged"}, `{"archiveCause":"merged","kind":"branch.archived"}`},
		{"a restoring", timeline.Event{Kind: "branch.restored", ArchivedName: "old"}, `{"archivedName":"old","kind":"branch.restored"}`},
		{"a bypass", timeline.Event{Kind: "branch.bypassed", BrokenRequirements: []string{"a review"}}, `{"brokenRequirements":["a review"],"kind":"branch.bypassed"}`},
		{"auto-merge", timeline.Event{Kind: "auto_merge.changed", AutoMerge: &timeline.AutoMerge{Action: "off", Reason: "ejected", Message: "A conflict"}},
			`{"autoMerge":{"action":"off","message":"A conflict","reason":"ejected"},"kind":"auto_merge.changed"}`},
		{"a run", timeline.Event{Kind: "run.ended", Run: &timeline.Run{ID: id, Number: 3, State: "failed"}},
			`{"kind":"run.ended","run":{"id":` + idText + `,"number":3,"state":"failed"}}`},
		{"a check", timeline.Event{Kind: "check.ended", Check: &timeline.Check{ID: id, Status: "successful"}},
			`{"check":{"id":` + idText + `,"status":"successful"},"kind":"check.ended"}`},
		{"a delivery", timeline.Event{Kind: "delivery.started", Delivery: &timeline.Delivery{ID: id, Number: 4, Kind: "deliver", Trigger: "push", EnvironmentID: id, Branch: "main"}},
			`{"delivery":{"branch":"main","dryRun":false,"environmentID":` + idText + `,"id":` + idText + `,"kind":"deliver","number":4,"trigger":"push"},"kind":"delivery.started"}`},
		{"a root", timeline.Event{Kind: "delivery.root_ended", Root: &timeline.Root{ID: id, Name: "deploy", State: "succeeded"}},
			`{"kind":"delivery.root_ended","root":{"id":` + idText + `,"name":"deploy","state":"succeeded"}}`},
		{"a retry", timeline.Event{Kind: "delivery.retry_due", RetryAt: time.Date(2026, 12, 30, 12, 0, 0, 0, time.UTC)}, `{"kind":"delivery.retry_due","retryAt":"2026-12-30T12:00:00Z"}`},
	})
	e := timelineEntry(timeline.Entry{Thread: &chats.Thread{ID: id}, Review: &code.Review{ID: id}})
	if e.Event != nil || e.Thread == nil || e.Thread.Id != id || e.Review == nil || e.Review.Id != id || e.Actor != nil || e.App != nil {
		t.Errorf("entry = %+v, want its thread and its review alone", e)
	}
}

// TestTimelineIssueEvents checks the same of each part an event of an issue has.
func TestTimelineIssueEvents(t *testing.T) {
	t.Parallel()
	id := uuid.MustParse("00000000-0000-7000-8000-000000000001")
	checkTimelineEvents(t, []timelineEventCase{
		{"an issue's", timeline.Event{Kind: "issue.changed", Issue: &issues.Event{StatusOrigin: issues.StatusOriginHand, Changes: []issues.Change{{Field: "title", From: "A", To: "B"}}}},
			`{"changes":[{"field":"title","from":"A","to":"B"}],"kind":"issue.changed","statusOrigin":"hand"}`},
		{"a move by a branch", timeline.Event{Kind: "issue.changed", Issue: &issues.Event{StatusOrigin: issues.StatusOriginBranches,
			Cause: &issues.EventCause{RepositorySlug: "website", Branch: "acme-1-login", Event: issues.BranchReviewed}}},
			`{"cause":{"branch":"acme-1-login","event":"reviewed","repository":"website"},"kind":"issue.changed","statusOrigin":"branches"}`},
		{"a move by a branch the viewer doesn't read", timeline.Event{Kind: "issue.changed", Issue: &issues.Event{Cause: &issues.EventCause{Event: issues.BranchMerged}}},
			`{"cause":{"event":"merged"},"kind":"issue.changed"}`},
		{"an epic's move by an issue", timeline.Event{Kind: "issue.changed", Issue: &issues.Event{StatusOrigin: issues.StatusOriginIssues,
			Cause: &issues.EventCause{Issue: &issues.RelatedIssue{Key: "ACME", Number: 5}, Event: "joined"}}},
			`{"cause":{"event":"joined","issue":"ACME-5"},"kind":"issue.changed","statusOrigin":"issues"}`},
		{"an issue's branch", timeline.Event{Kind: "issue.branch_linked", Issue: &issues.Event{Branch: &issues.EventBranch{RepositorySlug: "website", Name: "login",
			Origin: issues.LinkOriginHand, Verb: issues.VerbFixes, PreviousVerb: issues.VerbPartOf}}},
			`{"branch":{"name":"login","origin":"hand","previousVerb":"part-of","repository":"website","verb":"fixes"},"kind":"issue.branch_linked"}`},
		{"an issue's task", timeline.Event{Kind: "issue.task_started", Issue: &issues.Event{Task: &issues.EventTask{Number: 318, Branch: "login"}}},
			`{"kind":"issue.task_started","task":{"branch":"login","number":318}}`},
		{"an issue's relation", timeline.Event{Kind: "issue.relation_added", Issue: &issues.Event{Relation: &issues.EventRelation{Kind: issues.RelationBlockedBy,
			Issue: issues.RelatedIssue{Key: "ACME", Number: 1}}}},
			`{"kind":"issue.relation_added","relation":{"deleted":false,"identifier":"ACME-1","kind":"blocked_by","number":1}}`},
		{"an issue's artifact", timeline.Event{Kind: "issue.artifact_added", Issue: &issues.Event{Artifact: &issues.EventArtifact{ID: id, Title: "Plan"}}},
			`{"artifact":{"id":"00000000-0000-7000-8000-000000000001","title":"Plan"},"kind":"issue.artifact_added"}`},
		{"an issue's drive", timeline.Event{Kind: "issue.drive_needs_you", Issue: &issues.Event{Drive: &issues.EventDrive{AgentName: "Scout", Needs: issues.NeedsApproval, PlanNumber: 1}}},
			`{"drive":{"agentName":"Scout","needs":"approval","plan":1},"kind":"issue.drive_needs_you"}`},
	})
}

// checkTimelineEvents checks what the API shows of each case's event.
func checkTimelineEvents(t *testing.T, tests []timelineEventCase) {
	t.Helper()
	for _, tt := range tests {
		got, err := json.Marshal(timelineEntry(timeline.Entry{Event: &tt.event}).Event)
		if err != nil {
			t.Fatal(err)
		}
		var sorted map[string]any
		if err := json.Unmarshal(got, &sorted); err != nil {
			t.Fatal(err)
		}
		if got, err = json.Marshal(sorted); err != nil || string(got) != tt.want {
			t.Errorf("%s = %s, %v; want %s", tt.name, got, err, tt.want)
		}
	}
}

// TestVisitorsReadTimelines checks what a visitor reads of activities through the API: those of website's branches,
// live and archived, of its deliveries and of its issues, with their updates, but none of what isn't public, nor any
// event of an auto-merge, nor the root of a delivery, which a member reads.
func TestVisitorsReadTimelines(t *testing.T) {
	t.Parallel()
	s := newLeakStack(t)
	thread, _ := s.BranchThread(t, stacktest.Website, "feature")
	s.Exec(t, `INSERT INTO events (actor_id, kind, subject_id, org_id, details)
		SELECT $1, 'auto_merge.changed', repo_id, org_id, jsonb_build_object('branchID', id, 'branch', name, 'action', 'on', 'method', 'merge') FROM branches WHERE repo_id = $2 AND name = 'feature'`, stacktest.Olivia, stacktest.Website)
	feature, delivery := websitePath+"/branches/feature/timeline", websitePath+"/deliveries/1/timeline"
	updates := func(caller, path string) string {
		var page struct{ UpdatesCursor string }
		decodeInto(t, s.call(caller, http.MethodGet, path), &page)
		return path + "/updates?updatesCursor=" + page.UpdatesCursor
	}
	hiddenUpdates := "/updates?updatesCursor=" + strings.TrimPrefix(updates("max", feature), feature+"/updates?updatesCursor=")
	s.check(t, []leak{
		read(feature), read(websitePath + "/archived-branches/" + s.archived.Old.String() + "/timeline"), read(delivery), read("/v1/orgs/acme/issues/2/timeline"),
		read(updates("max", feature)), read(updates("max", delivery)), read(updates("max", "/v1/orgs/acme/issues/2/timeline")),
		hidden(handbookPath + "/branches/main/timeline"), hidden(handbookPath + "/branches/main/timeline" + hiddenUpdates), hidden(handbookPath + "/deliveries/1/timeline"),
		hidden("/v1/orgs/acme/issues/4/timeline"), hidden("/v1/orgs/acme/issues/6/timeline"), hidden("/v1/orgs/acme/issues/4/timeline" + hiddenUpdates),
		hidden("/v1/orgs/globex/issues/1/timeline"),
	})
	for caller, visits := range map[string]bool{"anyone": true, "nia": true, "max": false} {
		var page struct{ Entries []chatsapi.TimelineEntry }
		decodeInto(t, s.call(caller, http.MethodGet, feature+"?limit=100"), &page)
		var kinds []string
		for _, e := range page.Entries {
			if e.Event != nil {
				kinds = append(kinds, e.Event.Kind)
			}
			if e.Thread != nil && (e.Thread.Id != thread || e.Thread.Messages == nil || ((*e.Thread.Messages)[0].AskedTaskID == nil) != visits) {
				t.Errorf("%s: thread %+v, want the branch's, with the task it asks for unless they visit: %t", caller, e.Thread, visits)
			}
		}
		if !slices.Contains(kinds, "branch.pushed") || slices.Contains(kinds, "auto_merge.changed") == visits {
			t.Errorf("%s: events %q, want the push, and the auto-merge's unless they visit: %t", caller, kinds, visits)
		}
	}
}
