package timeline

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/live"
	"cobranch.dev/internal/services/repos"
)

var tracer = otel.Tracer("cobranch.dev/internal/services/timeline")

// Store keeps the timelines' entries.
type Store interface {
	// Horizon is the oldest transaction still running, or the next one: every change below it is settled.
	Horizon(ctx context.Context, orgID uuid.UUID) (int64, error)
	// Records lists at most limit of the subject's entries that q's filters keep, newest first, from before place.
	Records(ctx context.Context, subj chats.Subject, q Query, before Place, limit int) ([]Record, error)
	// Counts counts the subject's entries, and those that q's filters keep, with the authors of its threads alone, and
	// lists the entries among them that not every reader of the subject may see.
	Counts(ctx context.Context, subj chats.Subject, q Query) (Counts, []Record, error)
	// Changes lists at most limit of the subject's entries that changed after a position, in the order they did: the
	// settled ones, then the others.
	Changes(ctx context.Context, subj chats.Subject, after Position, limit int) ([]Change, error)
}

// Chats says who reads a timeline, whoever reads its subject's chat, and shows its threads.
type Chats interface {
	Current(ctx context.Context, v Viewer, subj chats.Subject) (chats.Subject, error)
	ThreadsByID(ctx context.Context, v Viewer, subj chats.Subject, ids []uuid.UUID) (map[uuid.UUID]chats.Thread, error)
}

// Issues shows what happened to an issue as v may see it, and the issues a branch's entries name.
type Issues interface {
	VisibleEvents(ctx context.Context, v Viewer, orgID uuid.UUID, number int, events []issues.Event) ([]issues.Event, error)
	RelatedIssues(ctx context.Context, v Viewer, orgID uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]issues.RelatedIssue, error)
}

// Reviews shows the reviews of a repository's commits.
type Reviews interface {
	ReviewsByID(ctx context.Context, v Viewer, repoID uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]code.Review, error)
}

// recheck is how soon a follower reads again after it saw a change that an older transaction, still running, may yet
// come before: nothing wakes it once that one ends without a change.
const recheck = time.Second

// Service reads the activity of the issues, branches and deliveries for whoever reads them: every read checks the
// viewer's access to the subject first, as the chats' service does, and leaves out the entries they may not see.
type Service struct {
	store    Store
	chats    Chats
	issues   Issues
	reviews  Reviews
	notifier live.Notifier
}

// NewService returns a Service over store, which shows entries through chats, issues and reviews.
func NewService(store Store, chatService Chats, issueService Issues, reviews Reviews) *Service {
	return &Service{store: store, chats: chatService, issues: issueService, reviews: reviews}
}

// WithNotifier has notifier wake those who follow a timeline when it may have changed, and answers the service.
// Without it, they read again once a minute.
func (s *Service) WithNotifier(notifier live.Notifier) *Service {
	s.notifier = notifier
	return s
}

// Page lists a page of the subject's activity, newest first, as q asks; it takes repo.read, or issues.read for an
// issue's. Private conversations have none (repos.ErrNotFound).
func (s *Service) Page(ctx context.Context, v Viewer, subj chats.Subject, q Query) (Page, error) {
	ctx, span := tracer.Start(ctx, "timeline.Service.Page", attributes(subj))
	defer span.End()
	before, err := q.place()
	if err != nil {
		return Page{}, err
	}
	page, err := s.page(ctx, v, subj, q, before)
	return page, recordFailure(span, "reading the activity", err)
}

// page reads the page of q from before place, as Page does.
func (s *Service) page(ctx context.Context, v Viewer, subj chats.Subject, q Query, before Place) (Page, error) {
	subj, err := s.current(ctx, v, subj)
	if err != nil {
		return Page{}, err
	}
	// Read before the entries, so that the updates after it hold every change the page may lack.
	horizon, err := s.store.Horizon(ctx, subj.OrgID)
	if err != nil {
		return Page{}, fmt.Errorf("reading where the updates stand: %w", err)
	}
	page := Page{UpdatesCursor: Position{TransactionID: horizon - 1, ID: uuid.Max}.cursor()}
	records, err := s.store.Records(ctx, subj, q, before, q.Limit+1)
	if err != nil {
		return Page{}, fmt.Errorf("listing the entries: %w", err)
	}
	if len(records) > q.Limit {
		records = records[:q.Limit]
		last := records[q.Limit-1]
		page.NextCursor = Place{At: last.At, ID: last.ID}.cursor()
	}
	entries, err := s.show(ctx, v, subj, records)
	if err != nil {
		return Page{}, err
	}
	page.Entries = make([]Entry, 0, len(entries))
	for _, r := range records {
		if e, visible := entries[r.ID]; visible {
			page.Entries = append(page.Entries, e)
		}
	}
	if q.Counted {
		page.Counts, err = s.counts(ctx, v, subj, q)
	}
	return page, err
}

// counts counts the subject's entries as v sees them, so that no count gives away an entry they may not see.
func (s *Service) counts(ctx context.Context, v Viewer, subj chats.Subject, q Query) (*Counts, error) {
	counts, selective, err := s.store.Counts(ctx, subj, q)
	if err != nil {
		return nil, fmt.Errorf("counting the entries: %w", err)
	}
	entries, err := s.show(ctx, v, subj, selective)
	if err != nil {
		return nil, err
	}
	for _, r := range selective {
		if _, visible := entries[r.ID]; !visible {
			counts.Types[r.Type]--
			if q.keeps(r.Type, r.Actor) {
				counts.KeptCount--
			}
			continue
		}
		if r.Type != TypeReview || r.Actor == nil {
			continue
		}
		i := slices.IndexFunc(counts.Authors, func(a AuthorCount) bool { return a.Author.ID == r.Actor.ID })
		if i < 0 {
			i, counts.Authors = len(counts.Authors), append(counts.Authors, AuthorCount{Author: *r.Actor})
		}
		counts.Authors[i].EntryCount++
	}
	// An entry written after the counts were read, and hidden, was never counted: it leaves no count below zero.
	counts.KeptCount = max(counts.KeptCount, 0)
	maps.DeleteFunc(counts.Types, func(_ Type, count int64) bool { return count <= 0 })
	slices.SortFunc(counts.Authors, func(a, b AuthorCount) int {
		return cmp.Or(strings.Compare(strings.ToLower(a.Author.DisplayName), strings.ToLower(b.Author.DisplayName)), strings.Compare(a.Author.ID.String(), b.Author.ID.String()))
	})
	return &counts, nil
}

// Updates lists at most MaxUpdates of the subject's entries that are new or changed since the cursor after, each once,
// as it is now, in the order of their last changes; it takes what Page does, checked at every read. With none yet, it
// waits up to wait for one, reading again whenever the timeline may have changed. A cursor this installation never
// answered is cursor.invalid.
func (s *Service) Updates(ctx context.Context, v Viewer, subj chats.Subject, after string, wait time.Duration) (Updates, error) {
	ctx, span := tracer.Start(ctx, "timeline.Service.Updates", attributes(subj))
	defer span.End()
	position, err := s.position(ctx, subj, after)
	if err != nil {
		return Updates{}, recordFailure(span, "reading the updates", err)
	}
	wake, stop := s.watch(subj)
	defer stop()
	timeout := time.NewTimer(max(wait, 0))
	defer timeout.Stop()
	ticker := time.NewTicker(live.Poll)
	defer ticker.Stop()
	for {
		read, err := s.changes(ctx, v, subj, position)
		if err != nil {
			return Updates{}, recordFailure(span, "reading the updates", err)
		}
		position = read.position
		if len(read.updates) > 0 || wait <= 0 {
			return Updates{Updates: read.updates, Cursor: position.cursor()}, nil
		}
		select {
		case <-ctx.Done():
			return Updates{}, recordFailure(span, "reading the updates", ctx.Err())
		case <-timeout.C:
			return Updates{Cursor: position.cursor()}, nil
		case <-wake:
		case <-ticker.C:
		case <-read.recheck():
		}
	}
}

// Follow sends the updates that Updates lists after the cursor after, one by one as they come, until ctx ends or the
// viewer no longer reads the subject, then closes the channel.
func (s *Service) Follow(ctx context.Context, v Viewer, subj chats.Subject, after string) (<-chan Update, error) {
	ctx, span := tracer.Start(ctx, "timeline.Service.Follow", attributes(subj))
	defer span.End()
	if _, err := s.current(ctx, v, subj); err != nil {
		return nil, recordFailure(span, "following the activity", err)
	}
	position, err := s.position(ctx, subj, after)
	if err != nil {
		return nil, recordFailure(span, "following the activity", err)
	}
	out := make(chan Update)
	go s.follow(ctx, v, subj, position, out)
	return out, nil
}

// follow sends the updates after position to out until ctx ends or a read fails, which it logs unless the viewer lost
// access, then closes out.
func (s *Service) follow(ctx context.Context, v Viewer, subj chats.Subject, position Position, out chan<- Update) {
	defer close(out)
	wake, stop := s.watch(subj)
	defer stop()
	ticker := time.NewTicker(live.Poll)
	defer ticker.Stop()
	for {
		read, err := s.changes(ctx, v, subj, position)
		if err != nil {
			if !errors.Is(err, repos.ErrNotFound) && !errors.Is(err, auth.ErrForbidden) && ctx.Err() == nil {
				slog.ErrorContext(ctx, "Following an activity failed", "subject", subj.ID(), "error", err)
			}
			return
		}
		position = read.position
		for _, u := range read.updates {
			select {
			case out <- u:
			case <-ctx.Done():
				return
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-wake:
		case <-ticker.C:
		case <-read.recheck():
		}
	}
}

// changesRead is a read of a timeline's changes: the updates the viewer sees, where the next read starts, and whether
// more changes were there already.
type changesRead struct {
	updates  []Update
	position Position
	pending  bool
}

// recheck receives soon when more changes were there already, and never otherwise.
func (r changesRead) recheck() <-chan time.Time {
	if !r.pending {
		return nil
	}
	return time.After(recheck)
}

// changes reads the subject's settled changes after position, for v, who is checked first.
func (s *Service) changes(ctx context.Context, v Viewer, subj chats.Subject, position Position) (changesRead, error) {
	subj, err := s.current(ctx, v, subj)
	if err != nil {
		return changesRead{}, err
	}
	changes, err := s.store.Changes(ctx, subj, position, MaxUpdates)
	if err != nil {
		return changesRead{}, fmt.Errorf("listing the changes: %w", err)
	}
	read := changesRead{position: position, pending: len(changes) == MaxUpdates}
	var records []Record
	for _, c := range changes {
		if !c.Settled {
			read.pending = true
			break
		}
		records, read.position = append(records, c.Record), c.Position
	}
	entries, err := s.show(ctx, v, subj, records)
	if err != nil {
		return changesRead{}, err
	}
	for _, c := range changes[:len(records)] {
		if e, visible := entries[c.ID]; visible {
			read.updates = append(read.updates, Update{Cursor: c.Position.cursor(), Entry: e})
		}
	}
	return read, nil
}

// position reads the updates' cursor after: cursor.invalid for one that names a change yet to come, which another
// database answered.
func (s *Service) position(ctx context.Context, subj chats.Subject, after string) (Position, error) {
	transactionID, id, err := decodeCursor("updatesCursor", after)
	if err != nil {
		return Position{}, err
	}
	horizon, err := s.store.Horizon(ctx, subj.OrgID)
	if err != nil {
		return Position{}, fmt.Errorf("reading where the updates stand: %w", err)
	}
	if transactionID >= horizon {
		return Position{}, invalidCursor("updatesCursor")
	}
	return Position{TransactionID: transactionID, ID: id}, nil
}

// current is the subject as it is now, for a v who reads its chat, and so its activity.
func (s *Service) current(ctx context.Context, v Viewer, subj chats.Subject) (chats.Subject, error) {
	if subj.Private() {
		return chats.Subject{}, repos.ErrNotFound
	}
	subj, err := s.chats.Current(ctx, v, subj)
	if err != nil {
		return chats.Subject{}, fmt.Errorf("reading what the activity is of: %w", err)
	}
	return subj, nil
}

// watch watches the subject through the notifier: a channel that never receives without one.
func (s *Service) watch(subj chats.Subject) (<-chan struct{}, func()) {
	if s.notifier == nil {
		return nil, func() {}
	}
	return s.notifier.Watch(subj.ID())
}

// attributes name the subject on an operation's span.
func attributes(subj chats.Subject) trace.SpanStartEventOption {
	return trace.WithAttributes(attribute.String("cobranch.organization.id", subj.OrgID.String()),
		attribute.String("cobranch.timeline.subject.kind", string(subj.Kind())), attribute.String("cobranch.timeline.subject.id", subj.ID().String()))
}

func recordFailure(span trace.Span, what string, err error) error {
	if err == nil {
		return nil
	}
	span.RecordError(err)
	span.SetStatus(codes.Error, what)
	return fmt.Errorf("%s: %w", what, err)
}
