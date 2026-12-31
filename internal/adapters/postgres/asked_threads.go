package postgres

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/repos"
)

// AskedThreads lists the threads, in every organization, of the conversations about organizations and repositories that
// asked an agent (chats.Store).
func (s *ChatStore) AskedThreads(ctx context.Context) ([]chats.AskedThread, error) {
	rows, err := s.db.Everywhere(maintenance).AskedThreads(ctx)
	if err != nil {
		return nil, fmt.Errorf("listing the threads that asked an agent: %w", err)
	}
	threads := make([]chats.AskedThread, len(rows))
	for i, row := range rows {
		subj := chats.Subject{ConversationID: row.ConversationID, OrgID: row.OrgID, OwnerID: row.OwnerID}
		if row.RepoID != nil {
			subj.RepoID = *row.RepoID
		}
		threads[i] = chats.AskedThread{ID: row.ThreadID, Conversation: subj, AgentID: row.AgentID}
	}
	return threads, nil
}

// MoveAskedThread moves a thread with its events to its owner's conversation with its agent, which it makes when they
// have none, and answers whether it did: not once the thread left its conversation, while a task works in it, or once
// the agent is gone (chats.Store). It holds both chats, as every change to one does, in the order of their IDs, so that
// two moves never wait on each other.
func (s *ChatStore) MoveAskedThread(ctx context.Context, t chats.AskedThread) (bool, error) {
	from, to := t.Conversation, t.AgentConversation()
	err := s.db.In(from.OrgID).Transact(ctx, "moving the thread", uuid.Nil, func(ctx context.Context, q *queries.Queries) error {
		subjects := []chats.Subject{from, to}
		slices.SortFunc(subjects, func(a, b chats.Subject) int { return strings.Compare(a.ID().String(), b.ID().String()) })
		for _, subj := range subjects {
			if err := q.LockChat(ctx, subj.ID().String()); err != nil {
				return fmt.Errorf("locking the chat of conversation %s: %w", subj.ID(), err)
			}
		}
		if err := holdConversation(ctx, q, to); err != nil {
			return err
		}
		movedCount, err := q.MoveAskedThread(ctx, &to.ConversationID, t.ID, &from.ConversationID)
		if err != nil {
			return fmt.Errorf("changing its conversation: %w", err)
		}
		if movedCount == 0 {
			return fmt.Errorf("%w: the thread stays", repos.ErrNotFound) // which leaves no empty conversation behind
		}
		if err := q.MoveChatEvents(ctx, to.ConversationID, from.ConversationID, t.ID.String()); err != nil {
			return fmt.Errorf("moving its events: %w", err)
		}
		for _, subj := range subjects {
			if err := q.NotifyChat(ctx, subj.ID().String()); err != nil {
				return fmt.Errorf("notifying the followers of conversation %s: %w", subj.ID(), err)
			}
		}
		return nil
	})
	if errors.Is(err, repos.ErrNotFound) {
		return false, nil
	}
	return err == nil, err
}
