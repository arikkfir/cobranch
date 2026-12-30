package timeline

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
)

// taskStarted is the kind of the event of an agent's start on an issue.
const taskStarted = "issue.task_started"

// show is the subject's entries of records by their IDs, with their threads, reviews and issues as v sees them. It
// leaves out those v may not see, and those of what is gone.
func (s *Service) show(ctx context.Context, v Viewer, subj chats.Subject, records []Record) (map[uuid.UUID]Entry, error) {
	entries := make(map[uuid.UUID]Entry, len(records))
	for _, r := range records {
		entries[r.ID] = r.Entry
	}
	err := complete(records, entries, func(r Record) uuid.UUID { return r.ThreadID },
		func(ids []uuid.UUID) (map[uuid.UUID]chats.Thread, error) {
			return s.chats.ThreadsByID(ctx, v, subj, ids)
		},
		func(e *Entry, t chats.Thread) { e.Thread = &t })
	if err != nil {
		return nil, fmt.Errorf("reading the entries' threads: %w", err)
	}
	err = complete(records, entries, func(r Record) uuid.UUID { return r.ReviewID },
		func(ids []uuid.UUID) (map[uuid.UUID]code.Review, error) {
			return s.reviews.ReviewsByID(ctx, v, subj.RepoID, ids)
		},
		func(e *Entry, r code.Review) { e.Review = &r })
	if err != nil {
		return nil, fmt.Errorf("reading the entries' reviews: %w", err)
	}
	err = complete(records, entries, func(r Record) uuid.UUID {
		if r.Event == nil || r.Event.Link == nil {
			return uuid.Nil
		}
		return r.Event.Link.Issue.ID
	}, func(ids []uuid.UUID) (map[uuid.UUID]issues.RelatedIssue, error) {
		return s.issues.RelatedIssues(ctx, v, subj.OrgID, ids)
	}, func(e *Entry, i issues.RelatedIssue) {
		event, link := *e.Event, *e.Event.Link
		link.Issue = i
		event.Link = &link
		e.Event = &event
	})
	if err != nil {
		return nil, fmt.Errorf("reading the issues the entries name: %w", err)
	}
	return entries, s.showIssueEvents(ctx, v, subj, records, entries)
}

// complete sets on each of entries whose record names a thing by idOf, uuid.Nil for none, that thing as read answers
// it, and removes the entries whose things it doesn't answer.
func complete[T any](records []Record, entries map[uuid.UUID]Entry, idOf func(Record) uuid.UUID, read func(ids []uuid.UUID) (map[uuid.UUID]T, error),
	set func(*Entry, T)) error {
	var ids []uuid.UUID
	for _, r := range records {
		if id := idOf(r); id != uuid.Nil {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	found, err := read(ids)
	if err != nil {
		return err
	}
	for _, r := range records {
		id := idOf(r)
		if id == uuid.Nil {
			continue
		}
		thing, visible := found[id]
		if !visible {
			delete(entries, r.ID)
			continue
		}
		e := entries[r.ID]
		set(&e, thing)
		entries[r.ID] = e
	}
	return nil
}

// showIssueEvents has the events among an issue's entries say what v may see of them, and removes those v may not see,
// and the starts of tasks that are gone.
func (s *Service) showIssueEvents(ctx context.Context, v Viewer, subj chats.Subject, records []Record, entries map[uuid.UUID]Entry) error {
	var events []issues.Event
	for _, r := range records {
		if r.Event != nil && r.Event.Issue != nil {
			delete(entries, r.ID)
			if r.Event.Kind != taskStarted || r.Event.Issue.Task != nil {
				events = append(events, *r.Event.Issue)
			}
		}
	}
	if len(events) == 0 {
		return nil
	}
	events, err := s.issues.VisibleEvents(ctx, v, subj.OrgID, subj.Number, events)
	if err != nil {
		return fmt.Errorf("reading the issue's events: %w", err)
	}
	visible := make(map[uuid.UUID]issues.Event, len(events))
	for _, e := range events {
		visible[e.ID] = e
	}
	for _, r := range records {
		if e, found := visible[r.ID]; found {
			r.Event = &Event{Kind: e.Kind, Issue: &e}
			entries[r.ID] = r.Entry
		}
	}
	return nil
}
