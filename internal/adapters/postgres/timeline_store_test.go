package postgres

import (
	"context"
	"fmt"
	"maps"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/timeline"
)

// recordWords are a record's type, and what its event says, in a line.
func recordWords(r timeline.Record) string {
	if r.Event == nil {
		return string(r.Type)
	}
	e, words := r.Event, []string{r.Event.Kind}
	add := func(format string, args ...any) {
		words = append(words, strings.TrimSpace(fmt.Sprintf(format, args...)))
	}
	if i := e.Issue; i != nil {
		for _, c := range i.Changes {
			add("%s=%s", c.Field, c.To)
		}
		if i.Branch != nil {
			add("%s of %s", i.Branch.Name, i.Branch.RepositorySlug)
		}
		if i.Task != nil {
			add("#%d", i.Task.Number)
		}
	}
	if e.SHA != "" {
		add("at %s", e.SHA[:1])
	}
	switch {
	case e.Link != nil:
		add("%s %s", e.Link.Origin, e.Link.Verb)
	case e.Push != nil:
		add("%d new from %.1s", e.Push.CommitCount, e.Push.PreviousSHA)
	case e.AutoMerge != nil:
		add("%s %s", e.AutoMerge.Action, e.AutoMerge.Reason)
	case e.Run != nil:
		add("#%d %s", e.Run.Number, e.Run.State)
	case e.Check != nil:
		add("%s %s", e.Check.Name, e.Check.Status)
	case e.Delivery != nil:
		add("#%d %s by %s to %s %s", e.Delivery.Number, e.Delivery.Kind, e.Delivery.Trigger, e.Delivery.Branch, e.Delivery.State)
	case e.Root != nil:
		add("%s %s", e.Root.Name, e.Root.State)
	case !e.RetryAt.IsZero():
		add("later")
	}
	for _, text := range append([]string{e.ArchiveCause, e.ArchivedName}, e.BrokenRequirements...) {
		add("%s", text)
	}
	return strings.Join(slices.DeleteFunc(words, func(w string) bool { return w == "" }), " ")
}

func wordsOf(records []timeline.Record) []string {
	var words []string
	for _, r := range records {
		words = append(words, recordWords(r))
	}
	return words
}

// subjects are the fixture's issue, its branch, main, the preview's branch, now restored, main's delivery and the
// preview's.
func (f *timelineFixture) subjects(t *testing.T) map[string]chats.Subject {
	t.Helper()
	ctx, subjects := context.Background(), map[string]chats.Subject{}
	var err error
	keep := func(name string, subj chats.Subject, readErr error) {
		subjects[name] = subj
		if readErr != nil && err == nil {
			err = fmt.Errorf("%s: %w", name, readErr)
		}
	}
	issue, readErr := f.s.Issue(ctx, f.acme.ID, f.issue.Number)
	keep("issue", issue, readErr)
	branch, readErr := f.s.ArchivedBranch(ctx, f.website.ID, f.branchID)
	keep("branch", branch, readErr)
	main, readErr := f.s.Subject(ctx, f.website.ID, "main")
	keep("main", main, readErr)
	preview, readErr := f.s.Subject(ctx, f.website.ID, "feature/pay")
	keep("preview", preview, readErr)
	delivery, readErr := f.s.Delivery(ctx, f.website.ID, 1)
	keep("delivery", delivery, readErr)
	previewed, readErr := f.s.Delivery(ctx, f.website.ID, 3)
	keep("previewed", previewed, readErr)
	if err != nil {
		t.Fatal(err)
	}
	return subjects
}

// TestTimelineStoreRecords checks what a page of a timeline holds, of each kind of event and by each filter, and that
// pages read on where the one before ended.
func TestTimelineStoreRecords(t *testing.T) {
	t.Parallel()
	f := newTimelineFixture(t)
	f.live(t)
	f.livePreview(t)
	f.liveBranches(t)
	s, ctx, subjects := NewTimelineStore(f.pool), context.Background(), f.subjects(t)
	for _, tt := range []struct {
		name, subject string
		query         timeline.Query
		want          []string
	}{
		{"an issue's", "issue", timeline.Query{}, []string{
			"issue.task_started #1", "issue.changed status=merged", "issue.changed status=in_review",
			"issue.changed status=in_progress", "issue.branch_linked acme-1-login of website", "issue.created",
		}},
		{"a branch's", "branch", timeline.Query{}, []string{
			"branch.archived at b push", "branch.merged at b", "branch.description_changed",
			"message", "review_comment", "review",
			"check.ended at b design failed", "run.ended at b #2 succeeded", "issue.branch_linked name fixes",
			"branch.pushed at b 1 new from",
		}},
		{"main's", "main", timeline.Query{}, []string{
			"run.ended at a #1 cancelled", "branch.pushed at b 0 new from a", "branch.bypassed main merges through its merge queue: add your branch to the queue instead",
			"delivery.ended at a #1 deliver by push to main failed", "delivery.started at a #1 deliver by push to main", "branch.pushed at a 1 new from",
		}},
		{"a restored branch's", "preview", timeline.Query{}, []string{
			"delivery.ended #4 teardown by push to feature/pay cancelled", "branch.restored at c feature/pay", "delivery.ended at c #3 deliver by push to feature/pay cancelled",
			"run.ended at c #4 cancelled", "branch.archived at c push", "auto_merge.changed at c off archived",
			"auto_merge.changed on", "branch.conflicted at c", "branch.pushed at c 1 new from",
		}},
		{"a delivery's", "delivery", timeline.Query{}, []string{
			"delivery.retry_due later", "delivery.ended at a #1 deliver by push to main failed", "delivery.started at a #1 deliver by push to main",
			"delivery.queued at a #1 deliver by push to main",
		}},
		{"a delivery's that waited", "previewed", timeline.Query{}, []string{
			"delivery.ended at c #3 deliver by push to feature/pay cancelled", "delivery.root_ended deploy succeeded", "delivery.approved",
			"delivery.queued at c #3 deliver by push to feature/pay",
		}},
		{"changes", "branch", timeline.Query{Types: []timeline.Type{timeline.TypeChange}}, []string{
			"branch.description_changed", "issue.branch_linked name fixes",
		}},
		{"messages and reviews", "branch", timeline.Query{Types: []timeline.Type{timeline.TypeMessage, timeline.TypeReview}}, []string{"message", "review"}},
		{"what Olivia wrote", "branch", timeline.Query{Authors: []uuid.UUID{f.olivia}}, []string{"review_comment", "review"}},
		{"what Max or Nia wrote", "branch", timeline.Query{Authors: []uuid.UUID{f.max, f.nia}}, []string{"message"}},
		{"the messages Olivia wrote", "branch", timeline.Query{Types: []timeline.Type{timeline.TypeMessage}, Authors: []uuid.UUID{f.olivia}}, nil},
		{"open review comments", "branch", timeline.Query{Types: []timeline.Type{timeline.TypeReviewComment}, OpenOnly: true}, []string{"review_comment"}},
	} {
		got, err := s.Records(ctx, subjects[tt.subject], tt.query, timeline.Newest, 100)
		if words := wordsOf(got); err != nil || !slices.Equal(words, tt.want) {
			t.Errorf("%s = %q, %v; want %q", tt.name, words, err, tt.want)
		}
	}
}

// TestTimelineStoreCounts checks how many entries a timeline has of each type, how many of them each filter keeps, who wrote
// in its threads, and which entries it lists as those that not everyone may see.
func TestTimelineStoreCounts(t *testing.T) {
	t.Parallel()
	f := newTimelineFixture(t)
	f.live(t)
	s, ctx, branch := NewTimelineStore(f.pool), context.Background(), chats.Subject{OrgID: f.acme.ID, RepoID: f.website.ID, BranchID: f.branchID}
	for _, tt := range []struct {
		name     string
		query    timeline.Query
		wantKept int64
	}{
		{"a branch's", timeline.Query{}, 10},
		{"changes", timeline.Query{Types: []timeline.Type{timeline.TypeChange}}, 2},
		{"what Olivia wrote", timeline.Query{Authors: []uuid.UUID{f.olivia}}, 2},
		{"the messages Olivia wrote", timeline.Query{Types: []timeline.Type{timeline.TypeMessage}, Authors: []uuid.UUID{f.olivia}}, 0},
		{"open review comments", timeline.Query{Types: []timeline.Type{timeline.TypeReviewComment}, OpenOnly: true}, 1},
	} {
		counts, selective, err := s.Counts(ctx, branch, tt.query)
		if err != nil {
			t.Fatal(err)
		}
		want := map[timeline.Type]int64{timeline.TypeAction: 5, timeline.TypeChange: 2, timeline.TypeMessage: 1, timeline.TypeReviewComment: 1, timeline.TypeReview: 1}
		if !maps.Equal(counts.Types, want) || counts.OpenCommentCount != 1 || counts.KeptCount != tt.wantKept {
			t.Errorf("%s = %+v, want %v, an open comment, and %d kept", tt.name, counts, want, tt.wantKept)
		}
		slices.SortFunc(selective, func(a, b timeline.Record) int { return strings.Compare(recordWords(a), recordWords(b)) })
		if words := wordsOf(selective); !slices.Equal(words, []string{"issue.branch_linked name fixes", "review"}) {
			t.Errorf("%s lists %q as what not everyone sees, want the link to the issue and the review", tt.name, words)
		}
		threadCounts := map[uuid.UUID]int64{}
		for _, a := range counts.Authors {
			threadCounts[a.Author.ID] = a.EntryCount
		}
		if threadCounts[f.olivia] != 1 {
			t.Errorf("%s: authors = %+v, want one thread of Olivia's", tt.name, counts.Authors)
		}
	}
}

// TestTimelineStorePages checks that pages of a timeline read on, one entry at a time, to the same entries, and that
// resolving a review comment leaves it out of the open ones alone.
func TestTimelineStorePages(t *testing.T) {
	t.Parallel()
	f := newTimelineFixture(t)
	f.live(t)
	s, ctx, branch := NewTimelineStore(f.pool), context.Background(), chats.Subject{OrgID: f.acme.ID, RepoID: f.website.ID, BranchID: f.branchID}
	all, err := s.Records(ctx, branch, timeline.Query{}, timeline.Newest, 100)
	if err != nil {
		t.Fatal(err)
	}
	var paged []timeline.Record
	for before := timeline.Newest; len(paged) <= len(all); {
		page, err := s.Records(ctx, branch, timeline.Query{}, before, 1)
		if err != nil {
			t.Fatal(err)
		}
		if len(page) == 0 {
			break
		}
		paged, before = append(paged, page...), timeline.Place{At: page[0].At, ID: page[0].ID}
	}
	if got, want := wordsOf(paged), wordsOf(all); len(want) < 10 || !slices.Equal(got, want) {
		t.Errorf("pages of one entry = %q, want %q", got, want)
	}
	comment := all[slices.IndexFunc(all, func(r timeline.Record) bool { return r.Type == timeline.TypeReviewComment })]
	if _, err := f.s.Resolve(ctx, f.max, branch, comment.ThreadID, chats.AnyVersion, true); err != nil {
		t.Fatal(err)
	}
	for openOnly, wantCount := range map[bool]int{false: len(all), true: len(all) - 1} {
		if got, err := s.Records(ctx, branch, timeline.Query{OpenOnly: openOnly}, timeline.Newest, 100); err != nil || len(got) != wantCount {
			t.Errorf("with the comment resolved, OpenOnly %t lists %d entries, %v; want %d", openOnly, len(got), err, wantCount)
		}
	}
}

// TestTimelineStoreVisitors checks that a visitor reads a public branch's entries but for its auto-merge's.
func TestTimelineStoreVisitors(t *testing.T) {
	t.Parallel()
	f := newTimelineFixture(t)
	f.live(t)
	f.livePreview(t)
	openToVisitors(t, f.gitFixture)
	preview, err := f.s.Subject(context.Background(), f.website.ID, "feature/pay")
	if err != nil {
		t.Fatal(err)
	}
	s := NewTimelineStore(f.pool)
	members, err := s.Records(context.Background(), preview, timeline.Query{}, timeline.Newest, 100)
	if err != nil {
		t.Fatal(err)
	}
	visitors, err := s.Records(auth.AsVisitor(context.Background()), preview, timeline.Query{}, timeline.Newest, 100)
	if err != nil {
		t.Fatal(err)
	}
	isAutoMerge := func(words string) bool { return strings.HasPrefix(words, "auto_merge.changed") }
	want := slices.DeleteFunc(wordsOf(members), isAutoMerge)
	if got := wordsOf(visitors); len(want) == len(members) || len(want) == 0 || !slices.Equal(got, want) {
		t.Errorf("a visitor reads %q, want %q", got, want)
	}
}

// TestTimelineStoreChanges checks that whatever changes a timeline's entry puts it after every change before it, and
// that a change stays unsettled while an older transaction runs.
func TestTimelineStoreChanges(t *testing.T) {
	t.Parallel()
	f := newTimelineFixture(t)
	f.live(t)
	s, ctx, branch := NewTimelineStore(f.pool), context.Background(), chats.Subject{OrgID: f.acme.ID, RepoID: f.website.ID, BranchID: f.branchID}
	all, err := s.Changes(ctx, branch, timeline.Position{}, 100)
	if err != nil || len(all) != 10 {
		t.Fatalf("the branch's changes are %d, %v; want its 10 entries", len(all), err)
	}
	position := all[len(all)-1].Position
	thread, reply, version := v7(), v7(), int64(0)
	for _, step := range []struct {
		name string
		do   func() error
		want []string
	}{
		{"nothing", func() error { return nil }, nil},
		{"a thread", func() error {
			_, _, err := f.s.StartThread(ctx, chats.Poster{ID: f.olivia}, branch, thread, v7(), nil, chats.MessageContent{Body: "Late?"})
			return err
		}, []string{"message"}},
		{"a reply", func() error {
			m, _, err := f.s.Post(ctx, chats.Poster{ID: f.max}, branch, thread, reply, chats.MessageContent{Body: "Soon"})
			version = m.Version
			return err
		}, []string{"message"}},
		{"an edit", func() error {
			m, err := f.s.Edit(ctx, f.max, branch, reply, version, "Very soon", nil)
			version = m.Version
			return err
		}, []string{"message"}},
		{"a resolve", func() error {
			_, err := f.s.Resolve(ctx, f.max, branch, thread, chats.AnyVersion, true)
			return err
		}, []string{"message"}},
		{"a deletion", func() error { return f.s.Delete(ctx, f.max, branch, reply, version) }, []string{"message"}},
		{"a review", func() error {
			_, err := f.c.SubmitReview(ctx, f.olivia, f.website.ID, shaB, code.ReviewInput{State: code.ReviewApproved})
			return err
		}, nil},
	} {
		if err := step.do(); err != nil {
			t.Fatalf("%s: %v", step.name, err)
		}
		changes, err := s.Changes(ctx, branch, position, 100)
		var got []string
		for _, c := range changes {
			got, position = append(got, recordWords(c.Record)), c.Position
		}
		if err != nil || !slices.Equal(got, step.want) {
			t.Errorf("%s changed %q, %v; want %q", step.name, got, err, step.want)
		}
	}
	f.checkUnsettled(t, s, branch, position)
}

// checkUnsettled checks that a message posted while an older transaction runs is unsettled until that one ends.
func (f *timelineFixture) checkUnsettled(t *testing.T, s *TimelineStore, branch chats.Subject, position timeline.Position) {
	t.Helper()
	ctx := context.Background()
	older, err := f.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = older.Rollback(ctx) }() // rolled back below already
	if _, err := older.Exec(ctx, "SELECT pg_current_xact_id()"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := f.s.StartThread(ctx, chats.Poster{ID: f.olivia}, branch, v7(), v7(), nil, chats.MessageContent{Body: "Now?"}); err != nil {
		t.Fatal(err)
	}
	isSettled := func() bool {
		t.Helper()
		changes, err := s.Changes(ctx, branch, position, 100)
		if err != nil || len(changes) != 1 {
			t.Fatalf("the changes are %+v, %v; want one", changes, err)
		}
		return changes[0].Settled
	}
	if isSettled() {
		t.Error("the change is settled while an older transaction runs")
	}
	if err := older.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	// The other tests' transactions run on the same server.
	for deadline := time.Now().Add(30 * time.Second); !isSettled(); time.Sleep(20 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the change isn't settled, though no older transaction runs")
		}
	}
	changes, err := s.Changes(ctx, branch, position, 100)
	if err != nil {
		t.Fatal(err)
	}
	if horizon, err := s.Horizon(ctx, f.acme.ID); err != nil || horizon <= changes[0].Position.TransactionID {
		t.Errorf("the horizon = %d, %v; want it past the settled change's %d", horizon, err, changes[0].Position.TransactionID)
	}
}
