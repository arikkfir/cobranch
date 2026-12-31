package chats

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"
)

// AskedThread is a thread of a person's conversation about their organization or one of its repositories in which they
// asked an agent.
type AskedThread struct {
	ID uuid.UUID
	// Conversation is the conversation the thread is in, without the names of what it is about.
	Conversation Subject
	// AgentID is the agent asked first in the thread, of those the organization still has.
	AgentID uuid.UUID
}

// AgentConversation is the owner's conversation with the agent the thread asked, without the agent's name.
func (t AskedThread) AgentConversation() Subject {
	from := t.Conversation
	return Subject{OrgID: from.OrgID, OwnerID: from.OwnerID, AgentID: t.AgentID, ConversationID: ConversationID(from.OwnerID, from.OrgID, uuid.Nil, t.AgentID)}
}

// MoveAskedThreads moves each thread of the conversations about organizations and repositories in which its owner asked
// an agent into their conversation with that agent, in every organization, and answers how many it moved. The hourly
// maintenance run calls it, so a thread whose task works meanwhile moves once the task has ended, or waits for an answer
// without a pod. It is Cobranch's own work, but it moves a thread only while its owner reads both conversations: the
// repository's takes repo.read, and the agent's org.read. A thread that fails doesn't stop the others, but the call
// fails.
func (s *Service) MoveAskedThreads(ctx context.Context) (int, error) {
	ctx, span := tracer.Start(ctx, "chats.Service.MoveAskedThreads")
	defer span.End()
	threads, err := s.store.AskedThreads(ctx)
	if err != nil {
		return 0, recordFailure(span, "listing the threads that asked an agent", err)
	}
	movedCount, errs := 0, []error(nil)
	for _, t := range threads {
		moved, err := s.moveAskedThread(ctx, t)
		if err != nil {
			errs = append(errs, fmt.Errorf("moving thread %s to its agent's conversation: %w", t.ID, err))
		}
		if moved {
			movedCount++
		}
	}
	span.SetAttributes(attribute.Int("cobranch.chats.asked_threads", len(threads)), attribute.Int("cobranch.chats.moved_threads", movedCount))
	return movedCount, recordFailure(span, "moving the threads that asked an agent", errors.Join(errs...))
}

// moveAskedThread moves t unless its owner doesn't read one of the two conversations, and answers whether it did.
func (s *Service) moveAskedThread(ctx context.Context, t AskedThread) (bool, error) {
	for _, subj := range []Subject{t.Conversation, t.AgentConversation()} {
		r, scopeID := rulesOf(subj)
		permissions, err := s.permissions(ctx, subj.OwnerID, r, scopeID, subj)
		if err != nil {
			return false, err
		}
		if !slices.Contains(permissions, r.read) {
			return false, nil
		}
	}
	moved, err := s.store.MoveAskedThread(ctx, t)
	if err != nil {
		return false, fmt.Errorf("moving it in the store: %w", err)
	}
	return moved, nil
}
