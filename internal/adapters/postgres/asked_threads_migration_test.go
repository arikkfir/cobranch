package postgres

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"cobranch.dev/db/migrations"
	"cobranch.dev/internal/services/chats"
)

// askedThreadsData is an organization before migration 00205, with a repository, its agents and people who talk to them.
type askedThreadsData struct {
	pool           *pgxpool.Pool
	orgID, repoID  uuid.UUID
	agents, owners map[string]uuid.UUID
	taskCount      int
}

// askedThreadCase is a thread before the migration: asked are the agents its messages asked, in order, each empty for a
// message that asked none, state is that of the task of the last one, and want is the conversation that it ends up in.
type askedThreadCase struct {
	name  string
	asked []string
	state string
	owner string
	repo  uuid.UUID
	want  uuid.UUID
}

// TestAskedThreadsMigration checks that migration 00205 moves each thread of a person's conversations about their
// organization and its repositories in which they asked an agent into their conversation with the agent they asked first,
// with its events, and leaves where it is one that asked none, or whose task has yet to end.
func TestAskedThreadsMigration(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	pool := testDatabase(t)
	if err := newSchema(t, pool, migrationsBefore(t, "00205")).Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	d := insertAskedThreadsData(ctx, t, pool)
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
		{name: "still worked on", asked: []string{"Builder"}, state: "running", owner: "Olivia", repo: d.repoID, want: d.conversationID("Olivia", d.repoID, "")},
	}
	threadIDs := make([]uuid.UUID, len(tests))
	for i, tt := range tests {
		threadIDs[i] = d.insertThread(ctx, t, tt)
	}
	if err := newSchema(t, pool, migrations.FS, migrations.Go...).Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	for i, tt := range tests {
		t.Run(tt.name, func(t *testing.T) { d.checkThread(ctx, t, threadIDs[i], tt) })
	}
}

func insertAskedThreadsData(ctx context.Context, t *testing.T, pool *pgxpool.Pool) *askedThreadsData {
	t.Helper()
	d := &askedThreadsData{pool: pool, agents: map[string]uuid.UUID{}, owners: map[string]uuid.UUID{"Olivia": uuid.New(), "Max": uuid.New()}}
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
			state := "succeeded"
			if n == len(tt.asked)-1 {
				state = tt.state
			}
			taskID = d.insertTask(ctx, t, threadID, agent, ownerID, state)
		}
		messageID := uuid.Must(uuid.NewV7())
		exec(ctx, t, d.pool, "INSERT INTO chat_messages (id, thread_id, org_id, author_id, body, asked_task_id, created_at) VALUES ($1, $2, $3, $4, 'Words', $5, now() + make_interval(secs => $6))",
			messageID, threadID, d.orgID, ownerID, taskID, n)
		exec(ctx, t, d.pool, "INSERT INTO events (actor_id, kind, subject_id, details, org_id) VALUES ($1, 'chat.message.posted', $2, jsonb_build_object('conversation', $2::uuid, 'thread', $3::uuid, 'message', $4::uuid), $5)",
			ownerID, conversationID, threadID, messageID, d.orgID)
	}
	return threadID
}

func (d *askedThreadsData) insertTask(ctx context.Context, t *testing.T, threadID uuid.UUID, agent string, ownerID uuid.UUID, state string) *uuid.UUID {
	t.Helper()
	d.taskCount++
	id := uuid.Must(uuid.NewV7())
	exec(ctx, t, d.pool, "INSERT INTO agent_tasks (id, org_id, number, agent_id, kind, assigned_by, title, thread_id, state, ended_at) "+
		"VALUES ($1, $2, $3, $4, 'chat', $5, 'Asked', $6, $7, CASE WHEN $7 <> 'running' THEN now() END)", id, d.orgID, d.taskCount, d.agents[agent], ownerID, threadID, state)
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
