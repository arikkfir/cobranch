package timeline_test

import (
	"context"
	"errors"
	"maps"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/chats/chatstest"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
	"cobranch.dev/internal/services/timeline"
)

var now = time.Date(2026, 12, 30, 9, 0, 0, 0, time.UTC)

// fake is a timeline of one subject and what its entries name: the store, and the services that show them.
type fake struct {
	mu      sync.Mutex
	records []timeline.Record
	changes []timeline.Change
	late    []timeline.Record // written after the entries were counted, and before those that may be hidden were read
	horizon int64
	query   timeline.Query
	readErr error
	threads map[uuid.UUID]chats.Thread
	reviews map[uuid.UUID]code.Review
	related map[uuid.UUID]issues.RelatedIssue
	events  map[uuid.UUID]issues.Event
}

func newFake() *fake {
	return &fake{horizon: 100, threads: map[uuid.UUID]chats.Thread{}, reviews: map[uuid.UUID]code.Review{}, related: map[uuid.UUID]issues.RelatedIssue{},
		events: map[uuid.UUID]issues.Event{}}
}

func (f *fake) Horizon(context.Context, uuid.UUID) (int64, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.horizon, nil
}

func (f *fake) Records(_ context.Context, _ chats.Subject, q timeline.Query, before timeline.Place, limit int) ([]timeline.Record, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.query = q
	var out []timeline.Record
	for _, r := range f.records {
		if r.At.Before(before.At) && len(out) < limit {
			out = append(out, r)
		}
	}
	return out, nil
}

// Counts counts the records as the store does: every one, those of q's types, and who started the threads.
func (f *fake) Counts(_ context.Context, _ chats.Subject, q timeline.Query) (timeline.Counts, []timeline.Record, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	counts := timeline.Counts{Types: map[timeline.Type]int64{}}
	var selective []timeline.Record
	for _, r := range f.records {
		counts.Types[r.Type]++
		if len(q.Types) == 0 || slices.Contains(q.Types, r.Type) {
			counts.KeptCount++
		}
		if r.ThreadID != uuid.Nil {
			counts.Authors = append(counts.Authors, timeline.AuthorCount{Author: *r.Actor, EntryCount: 1})
		} else {
			selective = append(selective, r)
		}
	}
	return counts, append(selective, f.late...), nil
}

func (f *fake) Changes(_ context.Context, _ chats.Subject, after timeline.Position, limit int) ([]timeline.Change, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []timeline.Change
	for _, c := range f.changes {
		if c.Position.TransactionID > after.TransactionID && len(out) < limit {
			out = append(out, c)
		}
	}
	return out, nil
}

func (f *fake) Current(_ context.Context, _ timeline.Viewer, subj chats.Subject) (chats.Subject, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return subj, f.readErr
}

func (f *fake) ThreadsByID(_ context.Context, _ timeline.Viewer, _ chats.Subject, ids []uuid.UUID) (map[uuid.UUID]chats.Thread, error) {
	return named(f.threads, ids), nil
}

func (f *fake) ReviewsByID(_ context.Context, _ timeline.Viewer, _ uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]code.Review, error) {
	return named(f.reviews, ids), nil
}

func (f *fake) RelatedIssues(_ context.Context, _ timeline.Viewer, _ uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]issues.RelatedIssue, error) {
	return named(f.related, ids), nil
}

func (f *fake) VisibleEvents(_ context.Context, _ timeline.Viewer, _ uuid.UUID, _ int, events []issues.Event) ([]issues.Event, error) {
	var out []issues.Event
	for _, e := range events {
		if visible, found := f.events[e.ID]; found {
			out = append(out, visible)
		}
	}
	return out, nil
}

// named are those of things that ids name.
func named[T any](things map[uuid.UUID]T, ids []uuid.UUID) map[uuid.UUID]T {
	out := map[uuid.UUID]T{}
	for _, id := range ids {
		if thing, found := things[id]; found {
			out[id] = thing
		}
	}
	return out
}

// add puts r on the timeline, minutes after its first entry, and answers its ID.
func (f *fake) add(minutes int, r timeline.Record) uuid.UUID {
	r.ID, r.At = uuid.Must(uuid.NewV7()), now.Add(time.Duration(minutes)*time.Minute)
	f.records = slices.Insert(f.records, 0, r)
	return r.ID
}

// push is the record of a push that brought a branch to sha.
func push(sha string) timeline.Record {
	return timeline.Record{Entry: timeline.Entry{Type: timeline.TypeAction, Event: &timeline.Event{Kind: "branch.pushed", SHA: sha}}}
}

// change has the push that brought the branch to sha recorded by the transaction transactionID.
func (f *fake) change(transactionID int64, sha string, settled bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	r := push(sha)
	r.ID, r.At = uuid.Must(uuid.NewV7()), now
	f.changes = append(f.changes, timeline.Change{Record: r, Position: timeline.Position{TransactionID: transactionID, ID: r.ID}, Settled: settled})
}

// settle ends every transaction that runs.
func (f *fake) settle() {
	f.mu.Lock()
	defer f.mu.Unlock()
	for i := range f.changes {
		f.changes[i].Settled = true
	}
}

func (f *fake) refuse(err error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.readErr = err
}

func (f *fake) service() *timeline.Service { return timeline.NewService(f, f, f, f) }

var branch = chats.Subject{OrgID: uuid.New(), RepoID: uuid.New(), BranchID: uuid.New()}

// shas are the commits of the entries' pushes, in order.
func shas(entries []timeline.Entry) string {
	var out []string
	for _, e := range entries {
		out = append(out, e.Event.SHA)
	}
	return strings.Join(out, " ")
}

func updateSHAs(updates []timeline.Update) string {
	var out []timeline.Entry
	for _, u := range updates {
		out = append(out, u.Entry)
	}
	return shas(out)
}

func TestPagesReadOn(t *testing.T) {
	t.Parallel()
	f := newFake()
	for i := range 5 {
		f.add(i, push(strconv.Itoa(i)))
	}
	q := timeline.Query{Limit: 2, Types: []timeline.Type{timeline.TypeAction}, Authors: []uuid.UUID{uuid.New()}, OpenOnly: true}
	var pages []string
	for {
		page, err := f.service().Page(t.Context(), timeline.Viewer{}, branch, q)
		if err != nil {
			t.Fatal(err)
		}
		pages = append(pages, shas(page.Entries))
		if len(f.query.Types) != 1 || len(f.query.Authors) != 1 || !f.query.OpenOnly {
			t.Errorf("the store read %+v, want the page's filters", f.query)
		}
		if page.NextCursor == "" {
			break
		}
		q.Cursor = page.NextCursor
	}
	if want := []string{"4 3", "2 1", "0"}; !slices.Equal(pages, want) {
		t.Errorf("pages = %q, want %q", pages, want)
	}
}

func TestPageShowsWhatItsViewerSees(t *testing.T) {
	t.Parallel()
	f := newFake()
	thread, review, issue := uuid.New(), uuid.New(), uuid.New()
	f.threads[thread], f.reviews[review], f.related[issue] = chats.Thread{ID: thread}, code.Review{ID: review}, issues.RelatedIssue{ID: issue, Title: "Sign in"}
	linked := func(id uuid.UUID) timeline.Record {
		return timeline.Record{Entry: timeline.Entry{Type: timeline.TypeChange,
			Event: &timeline.Event{Kind: "issue.branch_linked", Link: &timeline.Link{Issue: issues.RelatedIssue{ID: id}}}}}
	}
	event := func(kind string, task *issues.EventTask) uuid.UUID {
		id := uuid.New()
		f.records = append(f.records, timeline.Record{Entry: timeline.Entry{ID: id, At: now.Add(-time.Hour), Type: timeline.TypeAction,
			Event: &timeline.Event{Kind: kind, Issue: &issues.Event{ID: id, Kind: kind, Task: task}}}})
		return id
	}
	wantIDs := []uuid.UUID{f.add(0, timeline.Record{Entry: timeline.Entry{Type: timeline.TypeMessage}, ThreadID: thread})}
	f.add(1, timeline.Record{Entry: timeline.Entry{Type: timeline.TypeMessage}, ThreadID: uuid.New()}) // gone
	wantIDs = append(wantIDs, f.add(2, timeline.Record{Entry: timeline.Entry{Type: timeline.TypeReview}, ReviewID: review}))
	f.add(3, timeline.Record{Entry: timeline.Entry{Type: timeline.TypeReview}, ReviewID: uuid.New()}) // gone
	wantIDs = append(wantIDs, f.add(4, linked(issue)))
	f.add(5, linked(uuid.New())) // of an issue the viewer doesn't read
	slices.Reverse(wantIDs)
	created, hidden := event("issue.created", nil), event("issue.changed", nil)
	f.events[created] = issues.Event{ID: created, Kind: "issue.created"}
	gone := event("issue.task_started", nil)
	f.events[gone] = issues.Event{ID: gone, Kind: "issue.task_started"}
	started := event("issue.task_started", &issues.EventTask{Number: 7})
	f.events[started] = issues.Event{ID: started, Kind: "issue.task_started", Task: &issues.EventTask{Number: 7}}
	wantIDs = append(wantIDs, created, started)

	page, err := f.service().Page(t.Context(), timeline.Viewer{}, branch, timeline.Query{Limit: 100})
	if err != nil {
		t.Fatal(err)
	}
	var ids []uuid.UUID
	for _, e := range page.Entries {
		ids = append(ids, e.ID)
	}
	if !slices.Equal(ids, wantIDs) || slices.Contains(ids, hidden) {
		t.Fatalf("entries = %v, want %v, without what is gone or hidden", ids, wantIDs)
	}
	if e := page.Entries; e[0].Event.Link.Issue.Title != "Sign in" || e[1].Review == nil || e[2].Thread == nil || e[4].Event.Issue.Task.Number != 7 {
		t.Errorf("entries = %+v, want the issue, the review, the thread and the task they name", e)
	}
	if f.records[0].Event.Link.Issue.Title != "" {
		t.Error("showing the entries changed the store's records")
	}
}

// TestCountsGiveNothingAway checks that a page counts only what its viewer sees, with the authors of the reviews among
// those of the messages, and that it counts nothing unless asked.
func TestCountsGiveNothingAway(t *testing.T) {
	t.Parallel()
	f := newFake()
	ada, ben, review, issue := &code.Principal{ID: uuid.New(), DisplayName: "ada"}, &code.Principal{ID: uuid.New(), DisplayName: "Ben"}, uuid.New(), uuid.New()
	f.reviews[review], f.related[issue] = code.Review{ID: review}, issues.RelatedIssue{ID: issue}
	for i, r := range []timeline.Record{
		{Entry: timeline.Entry{Type: timeline.TypeMessage, Actor: ben}, ThreadID: uuid.New()},
		{Entry: timeline.Entry{Type: timeline.TypeReview, Actor: ada}, ReviewID: review},
		{Entry: timeline.Entry{Type: timeline.TypeReview, Actor: ada}, ReviewID: uuid.New()},                                                         // hidden
		{Entry: timeline.Entry{Type: timeline.TypeChange, Event: &timeline.Event{Link: &timeline.Link{Issue: issues.RelatedIssue{ID: uuid.New()}}}}}, // hidden
	} {
		f.add(i, r)
	}
	for _, tt := range []struct {
		name     string
		types    []timeline.Type
		wantKept int64
	}{
		{"everything", nil, 2},
		{"reviews", []timeline.Type{timeline.TypeReview}, 1},
		{"changes", []timeline.Type{timeline.TypeChange}, 0},
	} {
		page, err := f.service().Page(t.Context(), timeline.Viewer{}, branch, timeline.Query{Limit: 1, Types: tt.types, Counted: true})
		if err != nil {
			t.Fatal(err)
		}
		wantAuthors := []timeline.AuthorCount{{Author: *ada, EntryCount: 1}, {Author: *ben, EntryCount: 1}}
		if c := page.Counts; !maps.Equal(c.Types, map[timeline.Type]int64{timeline.TypeMessage: 1, timeline.TypeReview: 1}) || c.KeptCount != tt.wantKept ||
			!slices.Equal(c.Authors, wantAuthors) {
			t.Errorf("%s: counts = %+v, want a message of Ben's and a review of Ada's, and %d kept", tt.name, c, tt.wantKept)
		}
	}
	if page, err := f.service().Page(t.Context(), timeline.Viewer{}, branch, timeline.Query{Limit: 1}); err != nil || page.Counts != nil {
		t.Errorf("a page that asks for no counts has %+v, %v", page.Counts, err)
	}
}

// TestCountsNeverFallBelowZero checks the counts beside a hidden entry that was written while they were read.
func TestCountsNeverFallBelowZero(t *testing.T) {
	t.Parallel()
	f := newFake()
	f.late = []timeline.Record{{Entry: timeline.Entry{ID: uuid.New(), Type: timeline.TypeReview}, ReviewID: uuid.New()}}
	page, err := f.service().Page(t.Context(), timeline.Viewer{}, branch, timeline.Query{Limit: 1, Counted: true})
	if err != nil {
		t.Fatal(err)
	}
	if c := page.Counts; len(c.Types) != 0 || c.KeptCount != 0 {
		t.Errorf("counts = %+v, want none", c)
	}
}

func TestRefusals(t *testing.T) {
	t.Parallel()
	f := newFake()
	page := func(q timeline.Query) error {
		_, err := f.service().Page(t.Context(), timeline.Viewer{}, branch, q)
		return err //nolint:wrapcheck // the case checks it as it is
	}
	updates := func(cursor string) error {
		_, err := f.service().Updates(t.Context(), timeline.Viewer{}, branch, cursor, 0)
		return err //nolint:wrapcheck // the case checks it as it is
	}
	f.horizon = 200
	later, err := f.service().Page(t.Context(), timeline.Viewer{}, branch, timeline.Query{Limit: 1})
	if err != nil {
		t.Fatal(err)
	}
	f.horizon = 100
	for _, tt := range []struct {
		name     string
		err      error
		wantCode string
	}{
		{"no entries", page(timeline.Query{}), "limit.invalid"},
		{"too many entries", page(timeline.Query{Limit: timeline.MaxPage + 1}), "limit.invalid"},
		{"no such type", page(timeline.Query{Limit: 1, Types: []timeline.Type{"reply"}}), "type.invalid"},
		{"too many authors", page(timeline.Query{Limit: 1, Authors: make([]uuid.UUID, timeline.MaxAuthors+1)}), "authors.invalid"},
		{"no page's cursor", page(timeline.Query{Limit: 1, Cursor: "nope"}), "cursor.invalid"},
		{"no updates' cursor", updates(""), "cursor.invalid"},
		{"a cursor of what is yet to come", updates(later.UpdatesCursor), "cursor.invalid"},
	} {
		if invalid, ok := errors.AsType[*orgs.ValidationError](tt.err); !ok || invalid.Code != tt.wantCode {
			t.Errorf("%s: %v, want %s", tt.name, tt.err, tt.wantCode)
		}
	}
	conversation := chats.Subject{OrgID: branch.OrgID, ConversationID: uuid.New(), OwnerID: uuid.New()}
	if _, err := f.service().Page(t.Context(), timeline.Viewer{}, conversation, timeline.Query{Limit: 1}); !errors.Is(err, repos.ErrNotFound) {
		t.Errorf("a private conversation's: %v, want %v", err, repos.ErrNotFound)
	}
	f.refuse(repos.ErrNotFound)
	if err := page(timeline.Query{Limit: 1}); !errors.Is(err, repos.ErrNotFound) {
		t.Errorf("a page for whoever doesn't read the branch: %v, want %v", err, repos.ErrNotFound)
	}
}

// updatesCursor is where the timeline's updates stand now, as a page says it.
func updatesCursor(t *testing.T, s *timeline.Service) string {
	t.Helper()
	page, err := s.Page(t.Context(), timeline.Viewer{}, branch, timeline.Query{Limit: 1})
	if err != nil {
		t.Fatal(err)
	}
	return page.UpdatesCursor
}

func TestUpdatesReadOn(t *testing.T) {
	t.Parallel()
	f := newFake()
	s := f.service()
	cursor := updatesCursor(t, s)
	for _, step := range []struct {
		name   string
		before func()
		want   string
	}{
		{"nothing yet", func() {}, ""},
		{"what an ended transaction changed", func() { f.change(100, "a", true); f.horizon = 101 }, "a"},
		{"only what is settled", func() { f.change(102, "b", true); f.change(104, "c", false); f.horizon = 103 }, "b"},
		{"the rest once it is", func() { f.settle(); f.horizon = 105 }, "c"},
		{"each once", func() {}, ""},
	} {
		step.before()
		updates, err := s.Updates(t.Context(), timeline.Viewer{}, branch, cursor, 0)
		if err != nil {
			t.Fatalf("%s: %v", step.name, err)
		}
		if got := updateSHAs(updates.Updates); got != step.want {
			t.Errorf("%s = %q, want %q", step.name, got, step.want)
		}
		cursor = updates.Cursor
	}
}

func TestUpdatesWait(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name string
		wait time.Duration
		// change makes the change that the read waits for, once it waits.
		change func(f *fake, n *chatstest.Notifier)
		want   string
	}{
		{"for a change that wakes it", 10 * time.Second, func(f *fake, n *chatstest.Notifier) {
			f.change(99, "a", true)
			n.Wake(branch.ID())
		}, "a"},
		{"for an older transaction to end, which wakes nobody", 10 * time.Second, func(f *fake, n *chatstest.Notifier) {
			f.change(99, "a", false)
			n.Wake(branch.ID())
			time.Sleep(50 * time.Millisecond)
			f.settle()
		}, "a"},
		{"no longer than asked", 50 * time.Millisecond, func(*fake, *chatstest.Notifier) {}, ""},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f, notifier := newFake(), &chatstest.Notifier{}
			f.horizon = 99
			s := f.service().WithNotifier(notifier)
			cursor := updatesCursor(t, s)
			go func() {
				for notifier.Watching(branch.ID()) == 0 && t.Context().Err() == nil {
					time.Sleep(time.Millisecond)
				}
				tt.change(f, notifier)
			}()
			updates, err := s.Updates(t.Context(), timeline.Viewer{}, branch, cursor, tt.wait)
			if got := updateSHAs(updates.Updates); err != nil || got != tt.want || updates.Cursor == "" {
				t.Errorf("updates = %q, %v; want %q", got, err, tt.want)
			}
			if notifier.Watching(branch.ID()) != 0 {
				t.Error("the read still watches the branch")
			}
		})
	}
}

func TestFollow(t *testing.T) {
	t.Parallel()
	f, notifier := newFake(), &chatstest.Notifier{}
	s := f.service().WithNotifier(notifier)
	f.change(99, "a", true)
	f.horizon = 99
	cursor := updatesCursor(t, s)
	updates, err := s.Follow(t.Context(), timeline.Viewer{}, branch, cursor)
	if err != nil {
		t.Fatal(err)
	}
	next := func() (string, bool) {
		select {
		case u, open := <-updates:
			if !open {
				return "", false
			}
			return u.Entry.Event.SHA, true
		case <-time.After(10 * time.Second):
			t.Fatal("no update came")
			return "", false
		}
	}
	if sha, _ := next(); sha != "a" {
		t.Errorf("first update = %q, want a", sha)
	}
	f.change(101, "b", true)
	notifier.Wake(branch.ID())
	if sha, _ := next(); sha != "b" {
		t.Errorf("second update = %q, want b", sha)
	}
	f.refuse(repos.ErrNotFound)
	notifier.Wake(branch.ID())
	if sha, open := next(); open {
		t.Errorf("update %q came, want the end once the viewer no longer reads the branch", sha)
	}
	if _, err := s.Follow(t.Context(), timeline.Viewer{}, branch, cursor); !errors.Is(err, repos.ErrNotFound) {
		t.Errorf("following what the viewer doesn't read: %v, want %v", err, repos.ErrNotFound)
	}
}
