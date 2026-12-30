package postgres

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/db/migrations"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/repos"
	"cobranch.dev/internal/services/webhooks"
)

// TestChatStoreDelivery checks that a delivery's chat holds its threads apart from its branch's, that its messages are on
// its timeline and reach webhooks with the delivery, and that a delivery the repository doesn't have has no chat.
func TestChatStoreDelivery(t *testing.T) {
	t.Parallel()
	f := newTimelineFixture(t)
	ctx, repo := context.Background(), f.website.ID
	hooks := NewWebhookStore(f.pool)
	hook := createWebhook(t, hooks, f.olivia, f.acme.ID, repo, "", webhooks.KindMessagePosted)
	delivery, err := f.s.Delivery(ctx, repo, 1)
	if err != nil || delivery.DeliveryID != f.deliveryID(t, 1) || delivery.EnvironmentID == uuid.Nil || delivery.Number != 1 || delivery.Branch != "main" ||
		delivery.Head != shaA || delivery.OrgSlug != f.acme.Slug || delivery.RepoSlug != f.website.Slug || delivery.RepoID != repo || delivery.OrgID != f.acme.ID {
		t.Fatalf("Delivery(1) = %+v, %v; want main's at %s", delivery, err, shaA)
	}
	if _, err := f.s.Delivery(ctx, repo, 99); !errors.Is(err, repos.ErrNotFound) {
		t.Errorf("Delivery(99) = %v, want %v", err, repos.ErrNotFound)
	}
	thread, created, err := f.s.StartThread(ctx, chats.Poster{ID: f.max}, delivery, v7(), v7(), nil, chats.MessageContent{Body: "Is it stuck?"})
	if err != nil || !created {
		t.Fatalf("StartThread() = %v, %v", created, err)
	}
	if _, _, err := f.s.Post(ctx, chats.Poster{ID: f.nia}, delivery, thread.ID, v7(), chats.MessageContent{Body: "No"}); err != nil {
		t.Fatal(err)
	}
	if page, _, err := f.s.Threads(ctx, delivery, uuid.Nil, 10); err != nil || len(page) != 1 || len(page[0].Messages) != 2 {
		t.Errorf("Threads(the delivery) = %+v, %v; want its thread and reply", page, err)
	}
	main, err := f.s.Subject(ctx, repo, "main")
	if err != nil {
		t.Fatal(err)
	}
	if page, _, err := f.s.Threads(ctx, main, uuid.Nil, 10); err != nil || len(page) != 0 {
		t.Errorf("Threads(main) = %+v, %v; want none", page, err)
	}
	if updates, err := f.s.Updates(ctx, delivery, 0, 10); err != nil || len(updates) != 2 || updates[0].Kind != chats.ThreadStarted || updates[1].Kind != chats.MessagePosted {
		t.Errorf("Updates(the delivery) = %+v, %v; want the start and the reply", updates, err)
	}
	if got := f.timeline(t, delivery.DeliveryID); !slices.Contains(got, "message by Max") {
		t.Errorf("the delivery's timeline = %q, want Max's thread on it", got)
	}
	queuedEvents, events := deliveriesQueued(t, hooks, hook.ID)
	if len(queuedEvents) != 2 {
		t.Errorf("webhook posts = %v, want the two messages", queuedEvents)
	}
	assertEventFields(t, events, []eventField{
		{webhooks.KindMessagePosted, "delivery", map[string]any{"id": delivery.DeliveryID.String(), "number": float64(1), "state": "queued", "sha": shaA}},
		{webhooks.KindMessagePosted, "thread", map[string]any{"id": thread.ID.String()}},
	})
}

// TestAnswersMigration checks that migration 00202 has each reply posted before it answer its thread's first message, and
// gives whoever wrote and managed issues the messages' permissions, once.
func TestAnswersMigration(t *testing.T) {
	t.Parallel()
	f := newChatFixture(t)
	ctx := context.Background()
	schema := newSchema(t, f.pool, migrations.FS, migrations.Go...)
	if _, err := schema.provider.DownTo(ctx, 201); err != nil {
		t.Fatalf("rolling 00202 back = %v", err)
	}
	thread, first, second, third := v7(), v7(), v7(), v7()
	exec(ctx, t, f.pool, "INSERT INTO chat_threads (id, org_id, repo_id, branch_id) VALUES ($1, $2, $3, $4)", thread, f.acme.ID, f.website.ID, f.feature.BranchID)
	for i, id := range []uuid.UUID{first, second, third} {
		exec(ctx, t, f.pool, "INSERT INTO chat_messages (id, thread_id, org_id, author_id, body, created_at) VALUES ($1, $2, $3, $4, 'Hi', now() + $5 * interval '1 second')",
			id, thread, f.acme.ID, f.max, i)
	}
	held := map[string]struct{ before, want []string }{
		"Reads":   {[]string{"issues.read"}, []string{"issues.read"}},
		"Writes":  {[]string{"issues.read", "issues.write"}, []string{"issues.read", "issues.write", "messages.post"}},
		"Manages": {[]string{"issues.write", "issues.manage", "messages.post"}, []string{"issues.write", "issues.manage", "messages.post", "messages.moderate"}},
	}
	for name, role := range held {
		exec(ctx, t, f.pool, "INSERT INTO roles (id, scope, org_id, name, description, permissions, built_in) VALUES (uuidv7(), 'organization', $1, $2, '', $3, false)", f.acme.ID, name, role.before)
	}
	job := uuid.New()
	exec(ctx, t, f.pool, "INSERT INTO principals (id, kind, display_name, org_id) VALUES ($1, 'job', 'build', $2)", job, f.acme.ID)
	exec(ctx, t, f.pool, "INSERT INTO jobs (principal_id, org_id, repo_id, name) VALUES ($1, $2, $3, 'build')", job, f.acme.ID, f.website.ID)
	exec(ctx, t, f.pool, `INSERT INTO job_runs (id, org_id, repo_id, number, job_id, sha, ref, trigger, definition, state)
		SELECT uuidv7(), $1, $2, n, $3, (SELECT sha FROM commits WHERE repo_id = $2 ORDER BY sha OFFSET n - 1 LIMIT 1), 'refs/heads/feature', '{}', '{"permissions": ["issues.manage", "issues.write"]}', state
		FROM unnest('{waiting,queued}'::text[]) WITH ORDINALITY r (state, n)`, f.acme.ID, f.website.ID, job)
	if err := schema.Migrate(ctx); err != nil {
		t.Fatalf("migrating up again = %v", err)
	}
	if n := count(t, f.pool, `SELECT count(*) FROM job_runs WHERE definition -> 'permissions' @> '["messages.post", "messages.moderate"]'`); n != 2 {
		t.Errorf("%d of the waiting and the queued run keep commenting, want both", n)
	}
	for id, want := range map[uuid.UUID]int{first: 0, second: 1, third: 1} {
		if n := count(t, f.pool, "SELECT count(*) FROM chat_messages WHERE id = $1 AND answered_message_id = $2", id, first); n != want {
			t.Errorf("message %s answers the first = %d, want %d", id, n, want)
		}
	}
	for name, role := range held {
		var got []string
		if err := f.pool.QueryRow(ctx, "SELECT permissions FROM roles WHERE org_id = $1 AND name = $2", f.acme.ID, name).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if !slices.Equal(got, role.want) {
			t.Errorf("%s holds %q, want %q", name, got, role.want)
		}
	}
}
