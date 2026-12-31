package chats

import (
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/orgs"
)

// MaxReaders is the most readers a message names besides its poster.
const MaxReaders = 50

// ErrNotReader is a message for some people alone that names one who isn't there, or who doesn't read what its chat
// belongs to: the same for both, so that naming someone tells nothing of who there is.
var ErrNotReader = &orgs.ValidationError{Field: "readerIDs", Code: "readers.not_reader",
	Message: "a message is for people and agents who read what its chat belongs to"}

// draft is a message about to be posted: what it says and to whom, and the task it asks an agent for, nil for none.
type draft struct {
	content MessageContent
	task    *agents.Task
}

// drafted checks that v may post content in the subject's chat, asking agentID unless it is uuid.Nil, and answers the
// message to post: of thread, which holds the message it answers (Store.ThreadAnswered), or the first of a new one when
// it is nil, whose lines anchored says it is on.
func (s *Service) drafted(ctx context.Context, v Viewer, subj Subject, thread *Thread, anchored bool, content MessageContent, agentID uuid.UUID) (draft, error) {
	var answered *Message
	if thread != nil {
		anchored = thread.Anchor != nil || thread.ReviewID != nil
		if len(thread.Messages) > 0 {
			answered = &thread.Messages[0]
		}
	}
	var err error
	if content.ReaderIDs, err = s.readers(ctx, v, subj, content.ReaderIDs, answered, anchored); err != nil {
		return draft{}, err
	}
	if content.MentionedIDs, err = s.mentionedIDs(ctx, subj, content.Body); err != nil {
		return draft{}, err
	}
	d := draft{content: content}
	if d.task, err = s.asking(ctx, v, subj, agentID, content); err != nil {
		return draft{}, err
	}
	return d, s.card(ctx, v, subj, content.ArtifactID)
}

// readers answers who alone reads a message v posts in the subject's chat, v among them, or none for everyone who reads
// the subject (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/activity.mdx, "Who reads a
// message"). namedIDs are those the message names: without any, it is for the readers of the message it answers, and a
// task asked in a message for some posts for those of that message. They are among the readers of what it answers, so
// that whoever reads a message reads all above it. A review comment's thread and a private conversation are for all who
// read them.
func (s *Service) readers(ctx context.Context, v Viewer, subj Subject, namedIDs []uuid.UUID, answered *Message, ofReview bool) ([]uuid.UUID, error) {
	taskReaderIDs := askedForReaders(ctx, v)
	switch {
	case subj.Private() && namedIDs == nil, ofReview && namedIDs == nil && taskReaderIDs == nil:
		return nil, nil
	case subj.Private():
		return nil, refusedReaders("readers.not_allowed", "a private conversation's messages are for its owner alone already")
	case ofReview:
		return nil, refusedReaders("readers.not_allowed", "a review comment, and every reply to one, is for everyone who reads the branch")
	}
	answeredIDs, named := answered.readerIDs(), namedIDs != nil
	if !named {
		if taskReaderIDs == nil {
			return answeredIDs, nil
		}
		namedIDs = taskReaderIDs
	}
	readerIDs := uniqueIDs(append(slices.Clone(namedIDs), v.ID))
	switch {
	case named && len(readerIDs) > MaxReaders+1: // its poster is one
		return nil, refusedReaders("readers.too_many", fmt.Sprintf("a message names at most %d readers", MaxReaders))
	case named && len(readerIDs) == 1:
		return nil, refusedReaders("readers.alone", "name someone else to read the message, or leave its readers out")
	case answeredIDs != nil && !within(readerIDs, answeredIDs), taskReaderIDs != nil && !within(readerIDs, taskReaderIDs):
		return nil, refusedReaders("readers.wider", "a reply is for readers of the message it answers, and a task's messages for those of the message that asked for it")
	}
	if seenBy := auth.ReaderIDs(ctx); len(seenBy) == 0 || !within(seenBy, readerIDs) {
		return nil, refusedReaders("readers.unseen", "someone who sees what is posted here isn't among the message's readers: a run's logs and a task's transcript show it to all who read them")
	}
	for _, id := range readerIDs {
		if id == v.ID || slices.Contains(answeredIDs, id) || slices.Contains(taskReaderIDs, id) {
			continue
		}
		if err := s.readsSubject(ctx, id, subj); err != nil {
			return nil, err
		}
	}
	return readerIDs, nil
}

// askedForReaders are the readers of the message that asked for the task v works, when it was for some alone; none
// for anyone else.
func askedForReaders(ctx context.Context, v Viewer) []uuid.UUID {
	if g, ok := auth.TaskOf(ctx, v.ID); ok && !g.Private && len(g.ReaderIDs) > 0 {
		return g.ReaderIDs
	}
	return nil
}

// readsSubject answers ErrNotReader for a principal who doesn't read the subject, or reads it only as a visitor: nobody
// signed in, or someone who reads what is public there and holds nothing of their own, reads nothing for some alone.
func (s *Service) readsSubject(ctx context.Context, principalID uuid.UUID, subj Subject) error {
	if principalID == uuid.Nil || principalID == auth.AnonymousID {
		return ErrNotReader
	}
	r, scopeID := rulesOf(subj)
	permissions, err := s.permissions(ctx, principalID, r, scopeID, subj)
	if err != nil {
		return fmt.Errorf("reading whether %s reads the chat: %w", principalID, err)
	}
	if !slices.Contains(permissions, r.view) || !slices.Contains(permissions, r.read) {
		return ErrNotReader
	}
	visits, err := s.visits(ctx, principalID, subj, r.scope, scopeID)
	if err != nil {
		return fmt.Errorf("reading whether %s visits the chat: %w", principalID, err)
	}
	if visits {
		return ErrNotReader
	}
	return nil
}

// visits reports whether principalID would read the subject, whose rules hold at scopeID, as a visitor, who reads no
// message for some: on an issue, for whoever visits the organization, and in a repository, for whoever visits it, as
// repos.Service.Visiting has it.
func (s *Service) visits(ctx context.Context, principalID uuid.UUID, subj Subject, scope auth.Scope, scopeID uuid.UUID) (bool, error) {
	if subj.OfIssue() {
		return s.authz.Outsider(ctx, principalID, subj.OrgID) //nolint:wrapcheck // its caller says whose reads it asks of
	}
	own, err := s.authz.Own(ctx, principalID, scope, scopeID)
	if err != nil || len(own) > 0 {
		return false, err //nolint:wrapcheck // its caller says whose reads it asks of
	}
	own, err = s.authz.Own(ctx, principalID, auth.ScopeOrganization, subj.OrgID)
	return len(own) == 0, err //nolint:wrapcheck // its caller says whose reads it asks of
}

// readerIDs are the principals who alone read the message; nil for a message for everyone, and for no message.
func (m *Message) readerIDs() []uuid.UUID {
	if m == nil || m.ReadersMessageID == uuid.Nil {
		return nil
	}
	ids := make([]uuid.UUID, len(m.Readers))
	for i, p := range m.Readers {
		ids[i] = p.ID
	}
	return ids
}

// uniqueIDs is ids without those named twice, in their order.
func uniqueIDs(ids []uuid.UUID) []uuid.UUID {
	seen := make(map[uuid.UUID]bool, len(ids))
	return slices.DeleteFunc(slices.Clone(ids), func(id uuid.UUID) bool {
		isRepeated := seen[id]
		seen[id] = true
		return isRepeated
	})
}

// within reports whether every one of ids is among others.
func within(ids, others []uuid.UUID) bool {
	return !slices.ContainsFunc(ids, func(id uuid.UUID) bool { return !slices.Contains(others, id) })
}

// refusedReaders is the refusal of the readers a message names.
func refusedReaders(code, message string) error {
	return &orgs.ValidationError{Field: "readerIDs", Code: code, Message: message}
}
