package postgres

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/repos"
)

// conversationFixture is chatFixture with an agent of Acme's.
type conversationFixture struct {
	*chatFixture
	agent uuid.UUID
}

func newConversationFixture(t *testing.T) *conversationFixture {
	t.Helper()
	f := &conversationFixture{chatFixture: newChatFixture(t)}
	f.agent = v7()
	exec(context.Background(), t, f.pool, "INSERT INTO principals (id, kind, display_name, org_id) VALUES ($1, 'agent', 'Critic', $2)", f.agent, f.acme.ID)
	exec(context.Background(), t, f.pool, "INSERT INTO agents (principal_id, org_id, name) VALUES ($1, $2, 'Critic')", f.agent, f.acme.ID)
	return f
}

// conversation finds owner's conversation with the agent.
func (f *conversationFixture) conversation(t *testing.T, owner uuid.UUID) chats.Subject {
	t.Helper()
	subj, err := f.s.Conversation(context.Background(), owner, f.acme.ID, f.agent)
	if err != nil {
		t.Fatalf("Conversation() = %v", err)
	}
	return subj
}

func TestChatStoreConversation(t *testing.T) {
	t.Parallel()
	f := newConversationFixture(t)
	want := chats.Subject{OrgID: f.acme.ID, OrgSlug: f.acme.Slug, OwnerID: f.max, ConversationID: chats.ConversationID(f.max, f.acme.ID, f.agent),
		AgentID: f.agent, AgentName: "Critic"}
	if got := f.conversation(t, f.max); got != want {
		t.Errorf("Conversation() = %+v, want %+v", got, want)
	}
	for name, ids := range map[string][2]uuid.UUID{"no agent": {f.acme.ID, uuid.New()}, "a person as an agent": {f.acme.ID, f.max}, "no organization": {uuid.New(), f.agent}} {
		if _, err := f.s.Conversation(context.Background(), f.max, ids[0], ids[1]); !errors.Is(err, repos.ErrNotFound) {
			t.Errorf("Conversation(%s) = %v, want %v", name, err, repos.ErrNotFound)
		}
	}
}

func TestChatStoreConversationThreads(t *testing.T) {
	t.Parallel()
	f := newConversationFixture(t)
	maxs, nias := f.conversation(t, f.max), f.conversation(t, f.nia)
	if n := count(t, f.pool, "SELECT count(*) FROM conversations"); n != 0 {
		t.Fatalf("conversations before any thread = %d, want none", n)
	}
	if page, after, err := f.s.Threads(context.Background(), maxs, uuid.Nil, 10); err != nil || len(page) != 0 || after != 0 {
		t.Errorf("Threads() before any thread = %+v, %d, %v", page, after, err)
	}
	thread, reply := f.startConversation(t, maxs)
	f.checkApart(t, maxs, nias, thread, reply)
	f.checkRecords(t, maxs)
}

// startConversation starts two threads in Max's conversation maxs, the first of which makes it, and replies to the
// first; it answers the first thread and the reply.
func (f *conversationFixture) startConversation(t *testing.T, maxs chats.Subject) (uuid.UUID, uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	thread, created, err := f.s.StartThread(ctx, chats.Poster{ID: f.max}, maxs, v7(), v7(), nil, chats.MessageContent{Body: "Where does the push worker start?"})
	if err != nil || !created || len(thread.Messages) != 1 {
		t.Fatalf("StartThread() = %+v, %v, %v", thread, created, err)
	}
	if _, _, err := f.s.StartThread(ctx, chats.Poster{ID: f.max}, maxs, v7(), v7(), nil, chats.MessageContent{Body: "And another"}); err != nil {
		t.Fatal(err)
	}
	if n := count(t, f.pool, "SELECT count(*) FROM conversations WHERE id = $1 AND owner_id = $2 AND org_id = $3", maxs.ConversationID, f.max,
		f.acme.ID); n != 1 {
		t.Errorf("Max's conversation rows = %d, want 1, made by the first thread", n)
	}
	if n := count(t, f.pool, "SELECT count(*) FROM chat_threads WHERE conversation_id = $1 AND repo_id IS NULL AND branch_id IS NULL AND issue_id IS NULL",
		maxs.ConversationID); n != 2 {
		t.Errorf("the threads' rows name the conversation alone: %d rows, want 2", n)
	}
	reply := v7()
	if _, created, err := f.s.Post(ctx, chats.Poster{ID: f.max}, maxs, thread.ID, reply, chats.MessageContent{Body: "In cmd/cobranch"}); err != nil || !created {
		t.Fatalf("Post() = %v, %v", created, err)
	}
	if page, after, err := f.s.Threads(ctx, maxs, uuid.Nil, 10); err != nil || len(page) != 2 || after == 0 {
		t.Errorf("Threads(Max's) = %d threads, %d, %v; want 2", len(page), after, err)
	}
	return thread.ID, reply
}

// checkApart checks that Nia's conversation with the same agent, nias, and the branch's chat, are apart from Max's.
func (f *conversationFixture) checkApart(t *testing.T, maxs, nias chats.Subject, thread, reply uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	if page, after, err := f.s.Threads(ctx, nias, uuid.Nil, 10); err != nil || len(page) != 0 || after != 0 {
		t.Errorf("Threads(Nia's) = %+v, %d, %v; want none", page, after, err)
	}
	if _, err := f.s.Message(ctx, nias, reply); !errors.Is(err, repos.ErrNotFound) {
		t.Errorf("Message() through Nia's conversation = %v, want %v", err, repos.ErrNotFound)
	}
	if _, _, err := f.s.Post(ctx, chats.Poster{ID: f.nia}, nias, thread, v7(), chats.MessageContent{Body: "Hi"}); !errors.Is(err, repos.ErrNotFound) {
		t.Errorf("Post() to Max's thread through Nia's conversation = %v, want %v", err, repos.ErrNotFound)
	}
	if none, _, err := f.s.Threads(ctx, f.feature, uuid.Nil, 10); err != nil || len(none) != 0 {
		t.Errorf("Threads(feature) = %+v, %v; want none", none, err)
	}
	if _, err := f.s.Message(ctx, maxs, reply); err != nil {
		t.Errorf("Message() through Max's conversation = %v", err)
	}
}

// checkRecords checks the updates, events and audit rows of Max's conversation maxs, and that its threads point at no
// file.
func (f *conversationFixture) checkRecords(t *testing.T, maxs chats.Subject) {
	t.Helper()
	ctx := context.Background()
	updates, err := f.s.Updates(ctx, maxs, 0, 100)
	if err != nil || len(updates) != 3 || updates[0].Kind != chats.ThreadStarted || updates[2].Kind != chats.MessagePosted {
		t.Errorf("Updates() = %+v, %v; want two starts and a post", updates, err)
	}
	if n := count(t, f.pool, "SELECT count(*) FROM events WHERE kind LIKE 'chat.%' AND subject_id = $1 AND details->>'conversation' = $1::text",
		maxs.ConversationID); n != 3 {
		t.Errorf("the conversation's events = %d, want 3, naming it", n)
	}
	if n := count(t, f.pool, "SELECT count(*) FROM audit_log WHERE table_name = 'conversations' AND principal_id = $1", f.max); n != 1 {
		t.Errorf("the audit log's rows of the conversation = %d, want 1, naming Max", n)
	}
	// A conversation's thread points at no file, whatever asks the store.
	anchor := &chats.Anchor{SHA: shaC, Path: "src/main.go", StartLine: 1, EndLine: 1}
	if _, _, err := f.s.StartThread(ctx, chats.Poster{ID: f.max}, maxs, v7(), v7(), anchor, chats.MessageContent{Body: "Here"}); err == nil {
		t.Error("StartThread(anchored, in a conversation) started a thread")
	}
}

func TestChatStoreConversationGone(t *testing.T) {
	t.Parallel()
	f := newConversationFixture(t)
	ctx := context.Background()
	subj := f.conversation(t, f.max)
	thread, _, err := f.s.StartThread(ctx, chats.Poster{ID: f.max}, subj, v7(), v7(), nil, chats.MessageContent{Body: "Before"})
	if err != nil {
		t.Fatal(err)
	}
	exec(ctx, t, f.pool, "DELETE FROM agent_tasks WHERE agent_id = $1", f.agent)
	exec(ctx, t, f.pool, "DELETE FROM principals WHERE id = $1", f.agent)
	if n := count(t, f.pool, "SELECT count(*) FROM chat_threads WHERE conversation_id = $1", subj.ConversationID); n != 0 {
		t.Errorf("the conversation's threads once its agent is gone = %d, want none", n)
	}
	if _, _, err := f.s.Post(ctx, chats.Poster{ID: f.max}, subj, thread.ID, v7(), chats.MessageContent{Body: "After"}); !errors.Is(err, repos.ErrNotFound) {
		t.Errorf("Post() once its agent is gone = %v, want %v", err, repos.ErrNotFound)
	}
	if _, _, err := f.s.StartThread(ctx, chats.Poster{ID: f.max}, subj, v7(), v7(), nil, chats.MessageContent{Body: "After"}); !errors.Is(err, repos.ErrNotFound) {
		t.Errorf("StartThread() once its agent is gone = %v, want %v", err, repos.ErrNotFound)
	}
}
