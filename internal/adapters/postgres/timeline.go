package postgres

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/timeline"
)

// TimelineStore is timeline.Store on PostgreSQL, over the entries that the schema's triggers write.
type TimelineStore struct {
	db     *DB
	issues *IssueStore
}

// NewTimelineStore returns the timelines' store on pool's database.
func NewTimelineStore(pool *pgxpool.Pool) *TimelineStore {
	return &TimelineStore{db: newDB(pool), issues: NewIssueStore(pool)}
}

var _ timeline.Store = (*TimelineStore)(nil)

// Horizon is the oldest transaction still running, or the next one (timeline.Store).
func (s *TimelineStore) Horizon(ctx context.Context, orgID uuid.UUID) (int64, error) {
	row, err := s.db.In(orgID).TransactionSnapshot(ctx)
	if err != nil {
		return 0, fmt.Errorf("reading the running transactions: %w", err)
	}
	return row.OldestRunningID, nil
}

// Records lists at most limit of the subject's entries that q's filters keep, newest first, from before place
// (timeline.Store).
func (s *TimelineStore) Records(ctx context.Context, subj chats.Subject, q timeline.Query, before timeline.Place, limit int) ([]timeline.Record, error) {
	types, authors := filtersOf(q)
	rows, err := s.db.In(subj.OrgID).TimelineEntries(ctx, queries.TimelineEntriesParams{IssueID: idOrNil(subj.IssueID), BranchID: idOrNil(subj.BranchID),
		DeliveryID: idOrNil(subj.DeliveryID), BeforeAt: before.At, BeforeID: before.ID, Types: types, Authors: authors, OpenOnly: q.OpenOnly,
		Lim: int32(limit)}) //nolint:gosec // a page is at most timeline.MaxPage + 1
	if err != nil {
		return nil, fmt.Errorf("listing the entries: %w", err)
	}
	return s.recordsOf(ctx, subj, rows)
}

// filtersOf are the types and the authors that q's filters keep, as the queries take them: none for all of them.
func filtersOf(q timeline.Query) ([]string, []uuid.UUID) {
	types := make([]string, len(q.Types))
	for i, t := range q.Types {
		types[i] = string(t)
	}
	return types, append([]uuid.UUID{}, q.Authors...)
}

// Counts counts the subject's entries, and lists those that not every reader of the subject may see (timeline.Store).
func (s *TimelineStore) Counts(ctx context.Context, subj chats.Subject, q timeline.Query) (timeline.Counts, []timeline.Record, error) {
	types, authors := filtersOf(q)
	issueID, branchID, deliveryID := idOrNil(subj.IssueID), idOrNil(subj.BranchID), idOrNil(subj.DeliveryID)
	rows, err := s.db.In(subj.OrgID).TimelineCounts(ctx, queries.TimelineCountsParams{IssueID: issueID, BranchID: branchID, DeliveryID: deliveryID, Types: types,
		Authors: authors, OpenOnly: q.OpenOnly})
	if err != nil {
		return timeline.Counts{}, nil, fmt.Errorf("counting the entries: %w", err)
	}
	counts := timeline.Counts{Types: make(map[timeline.Type]int64, len(rows))}
	for _, r := range rows {
		counts.Types[timeline.Type(r.Type)] = r.EntryCount
		counts.OpenCommentCount += r.OpenCommentCount
		counts.KeptCount += r.KeptCount
	}
	writers, err := s.db.In(subj.OrgID).TimelineAuthors(ctx, issueID, branchID, deliveryID)
	if err != nil {
		return timeline.Counts{}, nil, fmt.Errorf("counting what each author wrote: %w", err)
	}
	for _, w := range writers {
		counts.Authors = append(counts.Authors, timeline.AuthorCount{Author: code.Principal{ID: w.ID, DisplayName: w.DisplayName, Username: orEmpty(w.Username)}, EntryCount: w.ThreadCount})
	}
	selective, err := s.db.In(subj.OrgID).SelectiveTimelineEntries(ctx, issueID, branchID, deliveryID)
	if err != nil {
		return timeline.Counts{}, nil, fmt.Errorf("listing the entries that not everyone sees: %w", err)
	}
	entries := make([]queries.TimelineEntriesRow, len(selective))
	for i, r := range selective {
		entries[i] = queries.TimelineEntriesRow(r)
	}
	records, err := s.recordsOf(ctx, subj, entries)
	return counts, records, err
}

// Changes lists at most limit of the subject's entries that changed after a position, the settled ones first
// (timeline.Store).
func (s *TimelineStore) Changes(ctx context.Context, subj chats.Subject, after timeline.Position, limit int) ([]timeline.Change, error) {
	rows, err := s.db.In(subj.OrgID).ChangedTimelineEntries(ctx, queries.ChangedTimelineEntriesParams{IssueID: idOrNil(subj.IssueID),
		BranchID: idOrNil(subj.BranchID), DeliveryID: idOrNil(subj.DeliveryID), AfterTransactionID: after.TransactionID, AfterID: after.ID,
		Lim: int32(limit)}) //nolint:gosec // a read is at most timeline.MaxUpdates
	if err != nil {
		return nil, fmt.Errorf("listing the changed entries: %w", err)
	}
	entries := make([]queries.TimelineEntriesRow, len(rows))
	for i, r := range rows {
		entries[i] = queries.TimelineEntriesRow{ID: r.ID, Type: r.Type, At: r.At, ActorID: r.ActorID, ThreadID: r.ThreadID, ReviewID: r.ReviewID,
			Event: r.Event, ActorName: r.ActorName, ActorUsername: r.ActorUsername}
	}
	records, err := s.recordsOf(ctx, subj, entries)
	if err != nil {
		return nil, err
	}
	changes := make([]timeline.Change, len(rows))
	for i, r := range rows {
		changes[i] = timeline.Change{Record: records[i], Position: timeline.Position{TransactionID: r.TransactionID, ID: r.ID}, Settled: r.Settled}
	}
	return changes, nil
}

// recordsOf is the domain's view of the subject's entries, in their order, with the names of what their events are of.
func (s *TimelineStore) recordsOf(ctx context.Context, subj chats.Subject, rows []queries.TimelineEntriesRow) ([]timeline.Record, error) {
	records := make([]timeline.Record, len(rows))
	for i, r := range rows {
		records[i] = timeline.Record{Entry: timeline.Entry{ID: r.ID, Type: timeline.Type(r.Type), At: r.At, Actor: principalOf(r.ActorID, r.ActorName, r.ActorUsername)},
			ThreadID: orNil(r.ThreadID), ReviewID: orNil(r.ReviewID)}
	}
	if subj.Kind() == chats.KindIssue {
		return records, s.withIssueEvents(ctx, subj, rows, records)
	}
	var details eventNames
	for i, r := range rows {
		if r.Event == nil {
			continue
		}
		var e timelineEventJSON
		if err := json.Unmarshal(r.Event, &e); err != nil {
			return nil, fmt.Errorf("reading entry %s: %w", r.ID, err)
		}
		records[i].App = auth.OAuthClient{ID: e.ClientID, Name: e.ClientName}
		records[i].Event = e.event(&details)
	}
	return records, s.withNames(ctx, subj, details)
}

// withIssueEvents sets the events of an issue's records from their rows, each as the issue's activity has it, by its
// entry's ID.
func (s *TimelineStore) withIssueEvents(ctx context.Context, subj chats.Subject, rows []queries.TimelineEntriesRow, records []timeline.Record) error {
	var events []issues.Event
	var at []int
	starts := false
	for i, r := range rows {
		if r.Event == nil {
			continue
		}
		var app struct {
			Kind       string  `json:"kind"`
			ClientID   *string `json:"clientID"`
			ClientName *string `json:"clientName"`
		}
		if err := json.Unmarshal(r.Event, &app); err != nil {
			return fmt.Errorf("reading entry %s: %w", r.ID, err)
		}
		e, err := issueEventOf(queries.IssueEventsRow{ID: r.ID, Kind: app.Kind, At: r.At, Details: r.Event, ActorID: orNil(r.ActorID), ActorName: r.ActorName,
			ActorUsername: r.ActorUsername, ClientID: app.ClientID, ClientName: app.ClientName})
		if err != nil {
			return err
		}
		events, at = append(events, e), append(at, i)
		starts = starts || app.Kind == "issue.task_started"
	}
	if err := s.issues.withNamedIssues(ctx, subj.IssueID, events); err != nil {
		return err
	}
	if starts {
		if err := s.withTasks(ctx, subj, rows, events, at); err != nil {
			return err
		}
	}
	for i, e := range events {
		records[at[i]].App = e.App
		records[at[i]].Event = &timeline.Event{Kind: e.Kind, Issue: &e}
	}
	return nil
}

// withTasks sets the tasks of the issue.task_started among events, whose rows at names, but for those that are gone.
func (s *TimelineStore) withTasks(ctx context.Context, subj chats.Subject, rows []queries.TimelineEntriesRow, events []issues.Event, at []int) error {
	list, err := s.issues.taskStarts(ctx, subj.IssueID)
	if err != nil {
		return err
	}
	tasks := make(map[uuid.UUID]*issues.EventTask, len(list))
	for _, t := range list {
		tasks[t.ID] = &issues.EventTask{Number: t.Number, RepoID: orNil(t.RepoID), Branch: orEmpty(t.BranchName)}
	}
	for i, e := range events {
		if e.Kind != "issue.task_started" {
			continue
		}
		var start struct {
			TaskID uuid.UUID `json:"taskID"`
		}
		if err := json.Unmarshal(rows[at[i]].Event, &start); err != nil {
			return fmt.Errorf("reading entry %s: %w", e.ID, err)
		}
		events[i].Task = tasks[start.TaskID]
	}
	return nil
}

// eventNames are the checks and the deliveries of entries' events, whose names the entries don't hold.
type eventNames struct {
	checks     []*timeline.Check
	deliveries []*timeline.Delivery
}

// withNames names the checks, and the environments of the deliveries.
func (s *TimelineStore) withNames(ctx context.Context, subj chats.Subject, named eventNames) error {
	if len(named.checks) > 0 {
		rows, err := s.db.In(subj.OrgID).TimelineChecks(ctx, idsOf(named.checks, func(c *timeline.Check) uuid.UUID { return c.ID }))
		if err != nil {
			return fmt.Errorf("naming the checks: %w", err)
		}
		for _, c := range named.checks {
			if i := slices.IndexFunc(rows, func(r queries.TimelineChecksRow) bool { return r.ID == c.ID }); i >= 0 {
				c.Name = rows[i].Name
			}
		}
	}
	if len(named.deliveries) > 0 {
		rows, err := s.db.In(subj.OrgID).TimelineDeliveries(ctx, idsOf(named.deliveries, func(d *timeline.Delivery) uuid.UUID { return d.ID }))
		if err != nil {
			return fmt.Errorf("finding the deliveries' environments: %w", err)
		}
		for _, d := range named.deliveries {
			if i := slices.IndexFunc(rows, func(r queries.TimelineDeliveriesRow) bool { return r.ID == d.ID }); i >= 0 {
				d.EnvironmentID, d.Branch = rows[i].EnvironmentID, orEmpty(rows[i].Branch)
			}
		}
	}
	return nil
}

// timelineEventJSON is what an entry holds of an event of a branch or a delivery, as the schema's triggers write it.
type timelineEventJSON struct {
	Kind         string               `json:"kind"`
	ClientID     string               `json:"clientID"`
	ClientName   string               `json:"clientName"`
	Head         string               `json:"head"`
	PreviousHead string               `json:"previousHead"`
	CommitCount  int64                `json:"commitCount"`
	Cause        string               `json:"cause"`
	ArchivedName string               `json:"archivedName"`
	Broken       []string             `json:"broken"`
	Action       code.AutoMergeAction `json:"action"`
	Method       code.MergeMethod     `json:"method"`
	Reason       code.AutoMergeReason `json:"reason"`
	Message      string               `json:"message"`
	RunID        uuid.UUID            `json:"runID"`
	Number       int64                `json:"number"`
	State        string               `json:"state"`
	SHA          string               `json:"sha"`
	AnnotationID uuid.UUID            `json:"annotationID"`
	Status       string               `json:"status"`
	DeliveryID   uuid.UUID            `json:"deliveryID"`
	DeliveryKind code.DeliveryKind    `json:"deliveryKind"`
	Trigger      string               `json:"trigger"`
	DryRun       bool                 `json:"dryRun"`
	RootID       uuid.UUID            `json:"rootID"`
	Root         string               `json:"root"`
	StartedAt    time.Time            `json:"startedAt"`
	RetryAt      time.Time            `json:"retryAt"`
	IssueID      uuid.UUID            `json:"issueID"`
	By           issues.LinkOrigin    `json:"by"`
	Verb         issues.Verb          `json:"verb"`
	PreviousVerb issues.Verb          `json:"previousVerb"`
}

// event is the domain's view of e, whose check or delivery it adds to named.
func (e timelineEventJSON) event(named *eventNames) *timeline.Event {
	out := &timeline.Event{Kind: e.Kind, SHA: e.Head}
	switch {
	case e.Kind == "issue.branch_linked" || e.Kind == "issue.branch_unlinked":
		out.Link = &timeline.Link{Issue: issues.RelatedIssue{ID: e.IssueID}, Origin: e.By, Verb: e.Verb, PreviousVerb: e.PreviousVerb}
	case e.Kind == "branch.pushed":
		out.Push = &timeline.Push{PreviousSHA: e.PreviousHead, CommitCount: e.CommitCount}
	case e.Kind == "branch.archived":
		out.ArchiveCause = e.Cause
	case e.Kind == "branch.restored":
		out.ArchivedName = e.ArchivedName
	case e.Kind == "branch.bypassed":
		out.BrokenRequirements = e.Broken
	case e.Kind == "auto_merge.changed":
		out.AutoMerge = &timeline.AutoMerge{Action: e.Action, Method: e.Method, Reason: e.Reason, Message: e.Message}
	case e.Kind == "run.ended":
		out.SHA, out.Run = e.SHA, &timeline.Run{ID: e.RunID, Number: e.Number, State: e.State}
	case e.Kind == "check.ended":
		out.SHA, out.Check = e.SHA, &timeline.Check{ID: e.AnnotationID, Status: e.Status}
		named.checks = append(named.checks, out.Check)
	case e.Kind == "delivery.root_ended":
		out.Root = &timeline.Root{ID: e.RootID, Name: e.Root, State: e.State, StartedAt: e.StartedAt}
	case e.Kind == "delivery.retry_due":
		out.RetryAt = e.RetryAt
	case strings.HasPrefix(e.Kind, "delivery.") && e.DeliveryID != uuid.Nil:
		out.SHA = e.SHA
		out.Delivery = &timeline.Delivery{ID: e.DeliveryID, Number: e.Number, Kind: e.DeliveryKind, Trigger: e.Trigger, State: e.State, DryRun: e.DryRun}
		named.deliveries = append(named.deliveries, out.Delivery)
	}
	return out
}

// idsOf lists the ID that idOf answers of each of list.
func idsOf[T any](list []T, idOf func(T) uuid.UUID) []uuid.UUID {
	ids := make([]uuid.UUID, len(list))
	for i, item := range list {
		ids[i] = idOf(item)
	}
	return ids
}
