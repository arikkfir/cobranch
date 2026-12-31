package migrations

import (
	"context"
	"database/sql"
	"fmt"

	"github.com/google/uuid"
)

// conversationNamespace is the namespace of the conversations' IDs, as internal/services/chats has it: copied, since a
// migration stays as it ran.
var conversationNamespace = uuid.MustParse("6b9a3f5e-2c4d-4e1a-9f0b-8d7c6e5a4b3c")

// askedThread is a thread of a person's conversation about an organization or a repository, in which they asked an agent.
type askedThread struct {
	threadID, orgID, ownerID, agentID uuid.UUID
}

// agentConversationID is the ID of the owner's conversation with the agent (chats.ConversationID).
func (t askedThread) agentConversationID() uuid.UUID {
	name := make([]byte, 0, 4*len(t.ownerID))
	for _, id := range []uuid.UUID{t.ownerID, t.orgID, uuid.Nil, t.agentID} {
		name = append(name, id[:]...)
	}
	return uuid.NewSHA1(conversationNamespace, name)
}

// moveAskedThreads moves each thread of a person's conversations about their organization and its repositories in which
// they asked an agent into their conversation with that agent, the first one asked, with its events: the Console keeps
// only those with an agent, and each thread goes on where its viewer finds it
// (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/conversations.mdx). It is written in Go for the
// ID of a conversation, a SHA-1 that PostgreSQL doesn't compute. A thread that asked no agent stays where it is, and so
// does one whose task has yet to end, since the task answers in the conversation it was asked in. Nothing moves back.
func moveAskedThreads(ctx context.Context, tx *sql.Tx) error {
	// Until the transaction ends, no server changes a thread that it moves.
	if _, err := tx.ExecContext(ctx, "LOCK TABLE chat_threads IN SHARE ROW EXCLUSIVE MODE"); err != nil {
		return fmt.Errorf("holding the threads: %w", err)
	}
	threads, err := askedThreads(ctx, tx)
	if err != nil {
		return err
	}
	for _, t := range threads {
		if err := moveAskedThread(ctx, tx, t); err != nil {
			return fmt.Errorf("moving thread %s to its agent's conversation: %w", t.threadID, err)
		}
	}
	return nil
}

// askedThreads lists the threads that moveAskedThreads moves, each with the agent that it asked first.
func askedThreads(ctx context.Context, tx *sql.Tx) ([]askedThread, error) {
	rows, err := tx.QueryContext(ctx, `
SELECT DISTINCT ON (th.id) th.id, c.org_id, c.owner_id, a.principal_id
FROM conversations c JOIN chat_threads th ON th.conversation_id = c.id JOIN chat_messages m ON m.thread_id = th.id
    JOIN agent_tasks t ON t.id = m.asked_task_id JOIN agents a ON a.principal_id = t.agent_id AND a.org_id = c.org_id
WHERE c.agent_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM agent_tasks active WHERE active.thread_id = th.id AND active.state IN ('queued', 'running', 'waiting'))
ORDER BY th.id, m.created_at, m.id`)
	if err != nil {
		return nil, fmt.Errorf("listing the threads that asked an agent: %w", err)
	}
	defer func() { _ = rows.Close() }() // rows.Err says what went wrong
	var threads []askedThread
	for rows.Next() {
		var t askedThread
		if err := rows.Scan(&t.threadID, &t.orgID, &t.ownerID, &t.agentID); err != nil {
			return nil, fmt.Errorf("reading a thread that asked an agent: %w", err)
		}
		threads = append(threads, t)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("listing the threads that asked an agent: %w", err)
	}
	return threads, nil
}

// moveAskedThread moves t to its owner's conversation with its agent, which it makes when they have none, and has the
// events of the thread name that conversation.
func moveAskedThread(ctx context.Context, tx *sql.Tx, t askedThread) error {
	conversationID := t.agentConversationID()
	if _, err := tx.ExecContext(ctx, "INSERT INTO conversations (id, org_id, owner_id, agent_id) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
		conversationID, t.orgID, t.ownerID, t.agentID); err != nil {
		return fmt.Errorf("making conversation %s: %w", conversationID, err)
	}
	if _, err := tx.ExecContext(ctx, `
UPDATE events e SET subject_id = $1, details = jsonb_set(e.details, '{conversation}', to_jsonb($1::uuid))
FROM chat_threads th
WHERE th.id = $2 AND e.subject_id = th.conversation_id AND e.kind LIKE 'chat.%' AND e.details ->> 'thread' = th.id::text`, conversationID, t.threadID); err != nil {
		return fmt.Errorf("moving its events: %w", err)
	}
	if _, err := tx.ExecContext(ctx, "UPDATE chat_threads SET conversation_id = $1 WHERE id = $2", conversationID, t.threadID); err != nil {
		return fmt.Errorf("moving it: %w", err)
	}
	return nil
}
