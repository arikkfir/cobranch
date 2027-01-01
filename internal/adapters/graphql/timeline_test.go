package graphql

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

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
	page   timeline.Page
	update timeline.Update
	err    error

	subj  chats.Subject
	query timeline.Query
}

func (f *timelineFake) Page(_ context.Context, _ timeline.Viewer, subj chats.Subject, q timeline.Query) (timeline.Page, error) {
	f.subj, f.query = subj, q
	return f.page, f.err
}

// Follow sends the fake's update, once, with the cursor it follows after.
func (f *timelineFake) Follow(_ context.Context, _ timeline.Viewer, subj chats.Subject, after string) (<-chan timeline.Update, error) {
	if f.err != nil {
		return nil, f.err
	}
	updates := make(chan timeline.Update, 1)
	u := f.update
	u.Entry.Event = &timeline.Event{Kind: string(subj.Kind()) + " after " + after}
	updates <- u
	close(updates)
	return updates, nil
}

func TestTimelines(t *testing.T) {
	f := newOrgFixture()
	withIssue(t, f)
	author := uuid.New()
	fake := &timelineFake{page: timeline.Page{Entries: []timeline.Entry{{ID: uuid.New(), Type: timeline.TypeReviewComment, At: now}}, NextCursor: "older", UpdatesCursor: "now"}}
	f.timeline = fake
	live, err := f.chatStore.Subject(t.Context(), f.website.ID, "feature/login")
	if err != nil {
		t.Fatal(err)
	}
	archived := f.chatStore.SetBranch(chats.Subject{OrgID: f.acme.ID, RepoID: f.website.ID, Branch: "old", Head: shaOf("a"), OrgSlug: "acme", RepoSlug: "website"})
	f.chatStore.Archive(archived.BranchID)
	filters := `types: [REVIEW_COMMENT], authors: ["` + author.String() + `"], open: true, first: 5, after: "newer") { entries { type at event { kind } } nextCursor updatesCursor }`
	for _, tt := range []struct {
		name, document string
		of             func(chats.Subject) bool
	}{
		{"an issue's", acme(`issue(number: 1) { timeline(` + filters + ` }`), func(s chats.Subject) bool { return s.OfIssue() && s.Number == 1 }},
		{"a branch's", website(`timeline(branch: "feature/login", ` + filters), func(s chats.Subject) bool { return s.BranchID == live.BranchID }},
		{"an archived branch's", website(`timeline(archivedBranchID: "` + archived.BranchID.String() + `", ` + filters), func(s chats.Subject) bool { return s.BranchID == archived.BranchID }},
		{"a delivery's", website(`timeline(deliveryNumber: 1, ` + filters), func(s chats.Subject) bool { return s.DeliveryID != uuid.Nil }},
	} {
		body := f.query(&f.olivia, tt.document)
		if !strings.Contains(body, `"entries":[{"type":"REVIEW_COMMENT","at":"`) || !strings.Contains(body, `"event":null}],"nextCursor":"older","updatesCursor":"now"`) {
			t.Errorf("%s = %s, want the page", tt.name, body)
		}
		q := fake.query
		if !tt.of(fake.subj) || !slices.Equal(q.Types, []timeline.Type{timeline.TypeReviewComment}) || !slices.Equal(q.Authors, []uuid.UUID{author}) ||
			!q.OpenOnly || q.Limit != 5 || q.Cursor != "newer" {
			t.Errorf("%s: read %+v of %+v, want what the query asks", tt.name, q, fake.subj)
		}
	}
}

// TestTimelineCounts checks that the entries are counted for whoever reads the counts alone.
func TestTimelineCounts(t *testing.T) {
	f := newOrgFixture()
	fake := &timelineFake{page: timeline.Page{Counts: &timeline.Counts{Types: map[timeline.Type]int64{timeline.TypeReview: 1, timeline.TypeAction: 5}, OpenCommentCount: 2, KeptCount: 3,
		Authors: []timeline.AuthorCount{{Author: code.Principal{ID: uuid.New(), DisplayName: "Ada"}, EntryCount: 2}}}}}
	f.timeline = fake
	body := f.query(&f.olivia, website(`timeline(branch: "feature/login") { counts { types { type entryCount } openCommentCount keptCount authors { author { displayName } entryCount } } }`))
	if want := `"counts":{"types":[{"type":"ACTION","entryCount":5},{"type":"REVIEW","entryCount":1}],"openCommentCount":2,"keptCount":3,"authors":[{"author":{"displayName":"Ada"},"entryCount":2}]}`; !fake.query.Counted || !strings.Contains(body, want) {
		t.Errorf("counts = %s, want %s", body, want)
	}
	if f.query(&f.olivia, website(`timeline(branch: "feature/login") { updatesCursor }`)); fake.query.Counted {
		t.Error("a page whose counts nobody reads counts the entries")
	}
}

func TestTimelineRefusals(t *testing.T) {
	const page = `{ updatesCursor }`
	failing := func(err error) func(f *orgFixture) {
		return func(f *orgFixture) { f.timeline = &timelineFake{err: err} }
	}
	runOrgCases(t, []orgCase{
		{name: "a last page names no next, of 30 entries at most", viewer: olivia, before: failing(nil),
			document: fixed(website(`timeline(branch: "feature/login") { nextCursor }`)), want: []string{`"timeline":{"nextCursor":null}`},
			check: func(t *testing.T, f *orgFixture, _ string) {
				if q := f.timeline.(*timelineFake).query; q.Limit != 30 || q.OpenOnly || q.Types != nil || q.Authors != nil {
					t.Errorf("read %+v, want the defaults", q)
				}
			}},
		{name: "named in no way", viewer: olivia, before: failing(nil), document: fixed(website(`timeline ` + page)), wantCode: badUserInput, wantReason: "subject.invalid"},
		{name: "named in two ways", viewer: olivia, before: failing(nil), document: fixed(website(`timeline(branch: "main", deliveryNumber: 1) ` + page)),
			wantCode: badUserInput, wantReason: "subject.invalid"},
		{name: "a branch that isn't there", viewer: olivia, before: failing(nil), document: fixed(website(`timeline(branch: "gone") ` + page)), want: []string{`"timeline":null`}},
		{name: "a delivery that isn't there", viewer: olivia, before: failing(nil), document: fixed(website(`timeline(deliveryNumber: 2) ` + page)), want: []string{`"timeline":null`}},
		{name: "an author that is no principal", viewer: olivia, before: failing(nil), document: fixed(website(`timeline(branch: "feature/login", authors: ["max"]) ` + page)),
			wantCode: badUserInput, wantReason: "authors.invalid"},
		{name: "what the service refuses", viewer: olivia, before: failing(&orgs.ValidationError{Field: "cursor", Code: "cursor.invalid"}),
			document: fixed(website(`timeline(branch: "feature/login", after: "nope") ` + page)), wantCode: badUserInput, wantReason: "cursor.invalid"},
	})
}

func TestTimelineSubscriptions(t *testing.T) {
	for _, tt := range []struct {
		name, subscription string
		err                error
		want               string
	}{
		{"a branch's", `timelineUpdates(repositoryID: "{repo}", branch: "feature/login", updatesCursor: "a")`, nil, `{"cursor":"b","entry":{"type":"ACTION","event":{"kind":"branch after a"}}}`},
		{"a delivery's", `timelineUpdates(repositoryID: "{repo}", deliveryNumber: 1, updatesCursor: "a")`, nil, `"kind":"delivery after a"`},
		{"an issue's", `issueTimelineUpdates(organizationID: "{org}", number: 1, updatesCursor: "a")`, nil, `"kind":"issue after a"`},
		{"named in no way", `timelineUpdates(repositoryID: "{repo}", updatesCursor: "a")`, nil, `subject.invalid`},
		{"a delivery that isn't there", `timelineUpdates(repositoryID: "{repo}", deliveryNumber: 2, updatesCursor: "a")`, nil, `NOT_FOUND`},
		{"what the viewer doesn't read", `issueTimelineUpdates(organizationID: "{org}", number: 1, updatesCursor: "a")`, repos.ErrNotFound, `issue.not_found`},
	} {
		t.Run(tt.name, func(t *testing.T) {
			f := newOrgFixture()
			f.timeline = &timelineFake{err: tt.err, update: timeline.Update{Cursor: "b", Entry: timeline.Entry{ID: uuid.New(), Type: timeline.TypeAction, At: now}}}
			c := openSubscription(t, f, &f.olivia, false)
			c.subscribe(`subscription { ` + strings.NewReplacer("{repo}", f.website.ID.String(), "{org}", f.acme.ID.String()).Replace(tt.subscription) + ` { cursor entry { type event { kind } } } }`)
			if m := c.read(); !strings.Contains(string(m.Payload), tt.want) {
				t.Errorf("first message = %s %s, want %s", m.Type, m.Payload, tt.want)
			}
		})
	}
}

// TestTimelineEvents checks what the API shows of each part an event has.
func TestTimelineEvents(t *testing.T) {
	id := uuid.MustParse("00000000-0000-7000-8000-000000000001")
	at := time.Date(2026, 12, 30, 12, 0, 0, 0, time.UTC)
	for _, tt := range []struct {
		name  string
		event timeline.Event
		want  []string
	}{
		{"an issue's", timeline.Event{Kind: "issue.changed", Issue: &issues.Event{StatusOrigin: issues.StatusOriginHand, Changes: []issues.Change{{Field: "title", From: "A", To: "B"}}}},
			[]string{`"field":"title"`, `"statusOrigin":"HAND"`}},
		{"a move by a branch", timeline.Event{Kind: "issue.changed", Issue: &issues.Event{Cause: &issues.EventCause{RepositorySlug: "website", Branch: "login", Event: issues.BranchReviewed}}},
			[]string{`"cause":{"repository":"website","branch":"login","event":"REVIEWED"}`}},
		{"an epic's move by an issue", timeline.Event{Kind: "issue.changed", Issue: &issues.Event{Cause: &issues.EventCause{Issue: &issues.RelatedIssue{Key: "ACME", Number: 5}, Event: "joined"}}},
			[]string{`"issue":"ACME-5","event":"JOINED"`}},
		{"an issue's branch", timeline.Event{Kind: "issue.branch_linked", Issue: &issues.Event{Branch: &issues.EventBranch{RepositorySlug: "website", Name: "login",
			Origin: issues.LinkOriginHand, Verb: issues.VerbFixes, PreviousVerb: issues.VerbPartOf}}},
			[]string{`"branch":{"repository":"website","name":"login","origin":"HAND","verb":"FIXES","previousVerb":"PART_OF"}`}},
		{"an issue's task", timeline.Event{Kind: "issue.task_started", Issue: &issues.Event{Task: &issues.EventTask{Number: 318, Branch: "login"}}}, []string{`"task":{"number":318,"branch":"login"}`}},
		{"an issue's relation", timeline.Event{Kind: "issue.relation_added", Issue: &issues.Event{Relation: &issues.EventRelation{Kind: issues.RelationBlockedBy,
			Issue: issues.RelatedIssue{Key: "ACME", Number: 1}}}}, []string{`"kind":"BLOCKED_BY"`, `"identifier":"ACME-1"`, `"deleted":false`}},
		{"an issue's artifact", timeline.Event{Kind: "issue.artifact_added", Issue: &issues.Event{Artifact: &issues.EventArtifact{ID: id, Title: "Plan"}}}, []string{`"title":"Plan"`}},
		{"an issue's drive", timeline.Event{Kind: "issue.drive_needs_you", Issue: &issues.Event{Drive: &issues.EventDrive{AgentName: "Scout", Needs: issues.NeedsApproval, PlanNumber: 1}}},
			[]string{`"drive":{"agentName":"Scout","needs":"APPROVAL","plan":1}`}},
		{"a link", timeline.Event{Kind: "issue.branch_linked", Link: &timeline.Link{Issue: issues.RelatedIssue{ID: id, Key: "ACME", Number: 7, Status: "todo"}, Origin: "name", Verb: "fixes"}},
			[]string{`"identifier":"ACME-7"`, `"origin":"NAME"`, `"verb":"FIXES"`}},
		{"a push", timeline.Event{Kind: "branch.pushed", SHA: "b", Push: &timeline.Push{PreviousSHA: "a", CommitCount: 2}}, []string{`"sha":"b"`, `"previousSHA":"a"`, `"commitCount":2`}},
		{"an archiving", timeline.Event{Kind: "branch.archived", ArchiveCause: "merged"}, []string{`"archiveCause":"MERGED"`}},
		{"a restoring", timeline.Event{Kind: "branch.restored", ArchivedName: "old"}, []string{`"archivedName":"old"`}},
		{"a bypass", timeline.Event{Kind: "branch.bypassed", BrokenRequirements: []string{"a review"}}, []string{`"brokenRequirements":["a review"]`}},
		{"auto-merge", timeline.Event{Kind: "auto_merge.changed", AutoMerge: &timeline.AutoMerge{Action: "taken_over", Method: "merge"}}, []string{`"action":"TAKEN_OVER"`, `"method":"MERGE"`}},
		{"a run", timeline.Event{Kind: "run.ended", Run: &timeline.Run{ID: id, Number: 3, State: "failed"}}, []string{`"number":3`, `"state":"FAILED"`}},
		{"a check", timeline.Event{Kind: "check.ended", Check: &timeline.Check{ID: id, Status: "successful"}}, []string{`"status":"SUCCESSFUL"`}},
		{"a delivery", timeline.Event{Kind: "delivery.started", Delivery: &timeline.Delivery{ID: id, Number: 4, Kind: "deliver", Trigger: "push", EnvironmentID: id, Branch: "main"}},
			[]string{`"kind":"DELIVER"`, `"trigger":"PUSH"`, `"branch":"main"`}},
		{"a root", timeline.Event{Kind: "delivery.root_ended", Root: &timeline.Root{ID: id, Name: "deploy", State: "succeeded", StartedAt: at}},
			[]string{`"name":"deploy"`, `"state":"SUCCEEDED"`, `"startedAt":"2026-12-30T12:00:00Z"`}},
		{"a retry", timeline.Event{Kind: "delivery.retry_due", RetryAt: at}, []string{`"retryAt":"2026-12-30T12:00:00Z"`}},
	} {
		got, err := json.Marshal(timelineEntry(timeline.Entry{Event: &tt.event}).Event)
		if err != nil {
			t.Fatal(err)
		}
		for _, want := range append(tt.want, `"kind":"`+tt.event.Kind+`"`) {
			if !strings.Contains(string(got), want) {
				t.Errorf("%s = %s, want %s in it", tt.name, got, want)
			}
		}
	}
	e := timelineEntry(timeline.Entry{Thread: &chats.Thread{ID: id}, Review: &code.Review{ID: id}})
	if e.Event != nil || e.Thread == nil || e.Review == nil || e.Actor != nil || e.App != nil {
		t.Errorf("entry = %+v, want its thread and its review alone", e)
	}
}

// TestVisitorsReadTimelines checks what a visitor reads of activities through the API: those of website's branches,
// live and archived, of its deliveries and of its issues, and follows them, but none of what isn't public.
func TestVisitorsReadTimelines(t *testing.T) {
	t.Parallel()
	s := newLeakStack(t)
	in := func(path ...string) []string { return append([]string{"organization"}, path...) }
	const entries = ` { entries { id type event { kind } } updatesCursor }`
	handbook := func(selection string) string { return acme(`repository(slug: "handbook") { ` + selection + ` }`) }
	feature := website(`timeline(branch: "feature")` + entries)
	reads := []read{
		{document: feature, path: in("repository", "timeline", "entries", "0", "id")},
		{document: website(`timeline(archivedBranchID: "` + s.archived.Old.String() + `")` + entries), path: in("repository", "timeline", "entries", "0", "id")},
		{document: website(`timeline(deliveryNumber: 1)` + entries), path: in("repository", "timeline", "entries", "0", "id")},
		{document: acme(`issue(number: 2) { timeline` + entries + ` }`), path: in("issue", "timeline", "entries", "0", "id")},
		{document: handbook(`timeline(branch: "main")` + entries), path: in("repository", "timeline"), hidden: true},
		{document: acme(`issue(number: 4) { timeline` + entries + ` }`), path: in("issue", "timeline"), hidden: true},
	}
	cursor, _ := lookup(s.query(t, "max", feature).Data, in("repository", "timeline", "updatesCursor")...).(string)
	if cursor == "" {
		t.Fatal("the feature's activity names no updatesCursor")
	}
	s.BranchThread(t, stacktest.Website, "feature")
	const update = `") { entry { type thread { messages { body askedTaskID } } } }`
	for _, caller := range []string{"anyone", "nia"} {
		s.checkReads(t, caller, reads)
		s.checkSubscription(t, caller, `timelineUpdates(repositoryID: `+websiteID+`, branch: "feature", updatesCursor: "`+cursor+update,
			`"thread":{"messages":[{"body":"Review it, please","askedTaskID":null}]}`)
		s.checkSubscription(t, caller, `timelineUpdates(repositoryID: "`+stacktest.Handbook.String()+`", branch: "main", updatesCursor: "`+cursor+update, `NOT_FOUND`)
		s.checkSubscription(t, caller, `issueTimelineUpdates(organizationID: `+acmeID+`, number: 4, updatesCursor: "`+cursor+update, `NOT_FOUND`)
	}
}
