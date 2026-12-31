package postgres

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"cobranch.dev/internal/services/chats"
)

// askedThreadsData is an organization with a repository, its agents and people who talk to them.
type askedThreadsData struct {
	pool           *pgxpool.Pool
	store          *ChatStore
	orgID, repoID  uuid.UUID
	agents, owners map[string]uuid.UUID
	taskCount      int
}

// askedThreadCase is a thread of a conversation: asked are the agents its messages asked, in order, each empty for a
// message that asked none, state is that of the task of the last one, stoppedFor how long ago the task's pod was stopped,
// 0 for one that runs, isLeased whether its next pod is being started, and want the conversation that the thread ends up in.
type askedThreadCase struct {
	name       string
	asked      []string
	state      string
	stoppedFor time.Duration
	isLeased   bool
	owner      string
	repo       uuid.UUID
	want       uuid.UUID
}

// TestChatStoreAskedThreads checks that the store finds and moves each thread of a person's conversations about their
// organization and its repositories in which they asked an agent, with its events, and neither one that asked none, nor
// one whose task has yet to end until it has, unless the task waits for an answer without a pod.
func TestChatStoreAskedThreads(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	d := insertAskedThreadsData(ctx, t, schemaDatabase(t))
	// Olivia talked to Critic before, and to Builder never.
	d.insertConversation(ctx, t, "Olivia", uuid.Nil, "")
	d.insertConversation(ctx, t, "Olivia", d.repoID, "")
	d.insertConversation(ctx, t, "Olivia", uuid.Nil, "Critic")
	d.insertConversation(ctx, t, "Max", uuid.Nil, "")
	tests := []askedThreadCase{
		{name: "asked about the organization", asked: []string{"Builder"}, state: "succeeded", owner: "Olivia", want: d.conversationID("Olivia", uuid.Nil, "Builder")},
		{name: "asked about a repository", asked: []string{"Critic"}, state: "failed", owner: "Olivia", repo: d.repoID, want: d.conversationID("Olivia", uuid.Nil, "Critic")},
		{name: "asked two agents: the first one's", asked: []string{"", "Builder", "Critic"}, state: "cancelled", owner: "Olivia", want: d.conversationID("Olivia", uuid.Nil, "Builder")},
		{name: "another's", asked: []string{"Builder"}, state: "succeeded", owner: "Max", want: d.conversationID("Max", uuid.Nil, "Builder")},
		{name: "asked nobody", asked: []string{""}, owner: "Olivia", repo: d.repoID, want: d.conversationID("Olivia", d.repoID, "")},
		{name: "waits for an answer without a pod", asked: []string{"Builder"}, state: "waiting", stoppedFor: time.Hour, owner: "Max", want: d.conversationID("Max", uuid.Nil, "Builder")},
		{name: "waits for an answer in its pod", asked: []string{"Builder"}, state: "waiting", owner: "Max", want: d.conversationID("Max", uuid.Nil, "")},
		{name: "waits for an answer, its pod stopping", asked: []string{"Builder"}, state: "waiting", stoppedFor: time.Second, owner: "Max", want: d.conversationID("Max", uuid.Nil, "")},
		{name: "answered, its next pod starting", asked: []string{"Builder"}, state: "waiting", stoppedFor: time.Hour, isLeased: true, owner: "Max", want: d.conversationID("Max", uuid.Nil, "")},
		{name: "still worked on", asked: []string{"Builder"}, state: "running", owner: "Olivia", repo: d.repoID, want: d.conversationID("Olivia", d.repoID, "")},
	}
	threadIDs := make([]uuid.UUID, len(tests))
	for i, tt := range tests {
		threadIDs[i] = d.insertThread(ctx, t, tt)
	}
	d.move(ctx, t, 5)
	for i, tt := range tests {
		t.Run(tt.name, func(t *testing.T) { d.checkThread(ctx, t, threadIDs[i], tt) })
	}
	exec(ctx, t, d.pool, "UPDATE agent_tasks SET state = 'succeeded', ended_at = now() WHERE state IN ('running', 'waiting')")
	d.move(ctx, t, 4)
	worked := tests[len(tests)-1]
	worked.want = d.conversationID("Olivia", uuid.Nil, "Builder")
	d.checkThread(ctx, t, threadIDs[len(tests)-1], worked)
	d.move(ctx, t, 0)
}

// TestChatStoreMoveAskedThreadChanged checks that a thread that changed after it was listed stays, and leaves no
// conversation behind: a task works in it again, or its agent is gone.
func TestChatStoreMoveAskedThreadChanged(t *testing.T) {
	t.Parallel()
	for name, change := range map[string]func(context.Context, *testing.T, *askedThreadsData, uuid.UUID){
		"another task": func(ctx context.Context, t *testing.T, d *askedThreadsData, threadID uuid.UUID) {
			t.Helper()
			d.insertTask(ctx, t, threadID, "Critic", askedThreadCase{owner: "Olivia", state: "running"})
		},
		"its agent gone": func(ctx context.Context, t *testing.T, d *askedThreadsData, _ uuid.UUID) {
			t.Helper()
			exec(ctx, t, d.pool, "DELETE FROM principals WHERE id = $1", d.agents["Builder"])
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			ctx := context.Background()
			d := insertAskedThreadsData(ctx, t, schemaDatabase(t))
			d.insertConversation(ctx, t, "Olivia", uuid.Nil, "")
			tt := askedThreadCase{asked: []string{"Builder"}, state: "succeeded", owner: "Olivia", want: d.conversationID("Olivia", uuid.Nil, "")}
			threadID := d.insertThread(ctx, t, tt)
			listed := d.list(ctx, t, 1)
			change(ctx, t, d, threadID)
			if moved, err := d.store.MoveAskedThread(ctx, listed[0]); moved || err != nil {
				t.Errorf("MoveAskedThread() = %t, %v; want it to stay", moved, err)
			}
			var conversationCount int
			if err := d.pool.QueryRow(ctx, "SELECT count(*) FROM conversations").Scan(&conversationCount); err != nil || conversationCount != 1 {
				t.Errorf("there are %d conversations, %v; want the thread's alone", conversationCount, err)
			}
			d.checkThread(ctx, t, threadID, tt)
		})
	}
}

// TestChatStoreMoveAskedThreadWaits checks that a move waits for a change to the thread's conversation that has yet to
// commit, whose event then moves with the others.
func TestChatStoreMoveAskedThreadWaits(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	d := insertAskedThreadsData(ctx, t, schemaDatabase(t))
	d.insertConversation(ctx, t, "Olivia", uuid.Nil, "")
	threadID := d.insertThread(ctx, t, askedThreadCase{asked: []string{"Builder"}, state: "succeeded", owner: "Olivia"})
	listed := d.list(ctx, t, 1)
	moveErr := make(chan error, 1)
	err := d.store.Transact(ctx, d.owners["Olivia"], func(txCtx context.Context) error {
		if _, _, err := d.store.Post(txCtx, chats.Poster{ID: d.owners["Olivia"]}, listed[0].Conversation, threadID, v7(), chats.MessageContent{Body: "And then?"}); err != nil {
			return fmt.Errorf("posting: %w", err)
		}
		go func() {
			moved, err := d.store.MoveAskedThread(ctx, listed[0])
			if err == nil && !moved {
				err = errors.New("it stayed")
			}
			moveErr <- err
		}()
		return d.waitForLock(ctx)
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := <-moveErr; err != nil {
		t.Fatalf("MoveAskedThread() = %v", err)
	}
	d.checkThread(ctx, t, threadID, askedThreadCase{asked: []string{"Builder", ""}, owner: "Olivia", want: d.conversationID("Olivia", uuid.Nil, "Builder")})
}

// waitForLock waits until a session of the database waits for an advisory lock.
func (d *askedThreadsData) waitForLock(ctx context.Context) error {
	for range 200 {
		var isWaiting bool
		if err := d.pool.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database()))").Scan(&isWaiting); err != nil {
			return fmt.Errorf("reading the locks: %w", err)
		}
		if isWaiting {
			return nil
		}
		time.Sleep(25 * time.Millisecond)
	}
	return errors.New("nothing waits for a lock")
}

// list lists the threads that asked an agent, which are count.
func (d *askedThreadsData) list(ctx context.Context, t *testing.T, count int) []chats.AskedThread {
	t.Helper()
	threads, err := d.store.AskedThreads(ctx)
	if err != nil || len(threads) != count {
		t.Fatalf("AskedThreads() = %+v, %v; want %d", threads, err, count)
	}
	return threads
}

// move moves the threads that asked an agent, of which count can move.
func (d *askedThreadsData) move(ctx context.Context, t *testing.T, count int) {
	t.Helper()
	threads, err := d.store.AskedThreads(ctx)
	if err != nil {
		t.Fatal(err)
	}
	movedCount := 0
	for _, thread := range threads {
		moved, err := d.store.MoveAskedThread(ctx, thread)
		if err != nil {
			t.Fatalf("MoveAskedThread(%s) = %v", thread.ID, err)
		}
		if moved {
			movedCount++
		}
	}
	if movedCount != count {
		t.Fatalf("%d of %d threads moved, want %d", movedCount, len(threads), count)
	}
}

func insertAskedThreadsData(ctx context.Context, t *testing.T, pool *pgxpool.Pool) *askedThreadsData {
	t.Helper()
	d := &askedThreadsData{pool: pool, store: NewChatStore(pool), agents: map[string]uuid.UUID{}, owners: map[string]uuid.UUID{"Olivia": uuid.New(), "Max": uuid.New()}}
	d.orgID = insertOrganizationWithAgents(ctx, t, pool, []string{"Builder", "Critic"})
	d.repoID = insertRepository(ctx, t, pool, d.orgID)
	for _, name := range []string{"Builder", "Critic"} {
		var id uuid.UUID
		if err := pool.QueryRow(ctx, "SELECT principal_id FROM agents WHERE org_id = $1 AND name = $2", d.orgID, name).Scan(&id); err != nil {
			t.Fatal(err)
		}
		d.agents[name] = id
	}
	for name, id := range d.owners {
		exec(ctx, t, pool, "INSERT INTO principals (id, kind, display_name) VALUES ($1, 'user', $2)", id, name)
	}
	return d
}

// conversationID is that of the owner's conversation about a repository, with an agent, or, with neither, about the
// organization.
func (d *askedThreadsData) conversationID(owner string, repoID uuid.UUID, agent string) uuid.UUID {
	return chats.ConversationID(d.owners[owner], d.orgID, repoID, d.agents[agent])
}

func (d *askedThreadsData) insertConversation(ctx context.Context, t *testing.T, owner string, repoID uuid.UUID, agent string) {
	t.Helper()
	exec(ctx, t, d.pool, "INSERT INTO conversations (id, org_id, owner_id, repo_id, agent_id) VALUES ($1, $2, $3, NULLIF($4, $6::uuid), NULLIF($5, $6::uuid))",
		d.conversationID(owner, repoID, agent), d.orgID, d.owners[owner], repoID, d.agents[agent], uuid.Nil)
}

// insertThread inserts the thread of tt with its messages, the tasks they asked for and their events, and answers its ID.
func (d *askedThreadsData) insertThread(ctx context.Context, t *testing.T, tt askedThreadCase) uuid.UUID {
	t.Helper()
	threadID, conversationID, ownerID := uuid.Must(uuid.NewV7()), d.conversationID(tt.owner, tt.repo, ""), d.owners[tt.owner]
	exec(ctx, t, d.pool, "INSERT INTO chat_threads (id, org_id, conversation_id, created_by) VALUES ($1, $2, $3, $4)", threadID, d.orgID, conversationID, ownerID)
	for n, agent := range tt.asked {
		var taskID *uuid.UUID
		if agent != "" {
			task := askedThreadCase{owner: tt.owner, state: "succeeded"}
			if n == len(tt.asked)-1 {
				task = tt
			}
			taskID = d.insertTask(ctx, t, threadID, agent, task)
		}
		messageID := uuid.Must(uuid.NewV7())
		exec(ctx, t, d.pool, "INSERT INTO chat_messages (id, thread_id, org_id, author_id, body, asked_task_id, created_at) VALUES ($1, $2, $3, $4, 'Words', $5, now() + make_interval(secs => $6))",
			messageID, threadID, d.orgID, ownerID, taskID, n)
		exec(ctx, t, d.pool, "INSERT INTO events (actor_id, kind, subject_id, details, org_id) VALUES ($1, 'chat.message.posted', $2, jsonb_build_object('conversation', $2::uuid, 'thread', $3::uuid, 'message', $4::uuid), $5)",
			ownerID, conversationID, threadID, messageID, d.orgID)
	}
	return threadID
}

// insertTask inserts a task of the agent in the thread, with the state and the pod of tt's, and answers its ID.
func (d *askedThreadsData) insertTask(ctx context.Context, t *testing.T, threadID uuid.UUID, agent string, tt askedThreadCase) *uuid.UUID {
	t.Helper()
	d.taskCount++
	id := uuid.Must(uuid.NewV7())
	exec(ctx, t, d.pool, "INSERT INTO agent_tasks (id, org_id, number, agent_id, kind, assigned_by, title, thread_id, state, ended_at) "+
		"VALUES ($1, $2, $3, $4, 'chat', $5, 'Asked', $6, $7, CASE WHEN $7 NOT IN ('running', 'waiting') THEN now() END)", id, d.orgID, d.taskCount, d.agents[agent], d.owners[tt.owner], threadID, tt.state)
	exec(ctx, t, d.pool, "INSERT INTO agent_task_pods (task_id, attempt, pod_started_at, stopped_at, lease_until) VALUES ($1, 1, now(), "+
		"CASE WHEN $2::float8 > 0 THEN now() - make_interval(secs => $2) END, CASE WHEN $3 THEN now() + interval '1 minute' END)", id, tt.stoppedFor.Seconds(), tt.isLeased)
	return &id
}

// checkThread checks that the thread of ID threadID is where tt wants it, with its messages and its events.
func (d *askedThreadsData) checkThread(ctx context.Context, t *testing.T, threadID uuid.UUID, tt askedThreadCase) {
	t.Helper()
	var got, ownerID uuid.UUID
	var messageCount, eventCount int
	if err := d.pool.QueryRow(ctx, "SELECT c.id, c.owner_id, (SELECT count(*) FROM chat_messages m WHERE m.thread_id = th.id) FROM chat_threads th JOIN conversations c ON c.id = th.conversation_id WHERE th.id = $1",
		threadID).Scan(&got, &ownerID, &messageCount); err != nil {
		t.Fatal(err)
	}
	if got != tt.want || ownerID != d.owners[tt.owner] || messageCount != len(tt.asked) {
		t.Errorf("the thread is in conversation %s of %s with %d messages, want %s of %s with %d", got, ownerID, messageCount, tt.want, d.owners[tt.owner], len(tt.asked))
	}
	if err := d.pool.QueryRow(ctx, "SELECT count(*) FROM events WHERE subject_id = $1 AND details ->> 'conversation' = $1::text AND details ->> 'thread' = $2::text",
		tt.want, threadID).Scan(&eventCount); err != nil || eventCount != len(tt.asked) {
		t.Errorf("its conversation has %d of its events, %v; want %d", eventCount, err, len(tt.asked))
	}
}
