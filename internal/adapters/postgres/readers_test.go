package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"cobranch.dev/db/migrations"
	"cobranch.dev/internal/adapters/postgres/postgrestest"
	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
	"cobranch.dev/internal/services/webhooks"
)

// asReader is the context of a request of user's own.
func asReader(user uuid.UUID) context.Context {
	return auth.WithViewer(context.Background(), auth.Authentication{User: auth.User{Principal: auth.Principal{ID: user, Kind: auth.KindUser}}})
}

// asTask is the context of a request with the token of a task of Scout's, asked in a message for readerIDs.
func (f *agentFixture) asTask(readerIDs ...uuid.UUID) context.Context {
	return auth.WithViewer(context.Background(), auth.Authentication{User: auth.User{Principal: auth.Principal{ID: f.scout.ID, Kind: auth.KindAgent}},
		Credential: auth.Credential{Kind: auth.CredentialTaskToken, PrincipalID: f.scout.ID, Task: auth.TaskGrant{ID: v7(), OrgID: f.acme.ID, ReaderIDs: readerIDs}}})
}

// whisper has Max post body for readerIDs in the subject's chat, mentioning Nia, asking Scout for task when it isn't nil: in a new
// thread when thread is uuid.Nil. It answers the thread and the message.
func (f *agentFixture) whisper(t *testing.T, subj chats.Subject, thread uuid.UUID, task *agents.Task, readerIDs ...uuid.UUID) (uuid.UUID, chats.Message) {
	t.Helper()
	by, content := chats.Poster{ID: f.max}, chats.MessageContent{Body: "Between us", ReaderIDs: readerIDs, MentionedIDs: []uuid.UUID{f.nia}}
	if task != nil {
		by.AskedTaskID = task.ID
	}
	var m chats.Message
	if err := f.s.Transact(asReader(f.max), f.max, func(ctx context.Context) error {
		if thread == uuid.Nil {
			started, _, err := f.s.StartThread(ctx, by, subj, v7(), v7(), nil, content)
			if err != nil {
				return err
			}
			thread, m = started.ID, started.Messages[0]
		} else {
			var err error
			if m, _, err = f.s.Post(ctx, by, subj, thread, v7(), content); err != nil {
				return err
			}
		}
		if task == nil {
			return nil
		}
		task.ThreadID, task.ReadersMessageID = thread, m.ReadersMessageID
		assigned, err := f.a.Assign(ctx, f.max, *task)
		task.Number = assigned.Number
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return thread, m
}

// everyones has Olivia start a thread for everyone in the subject's chat, mentioning Nia, and answers it.
func (f *chatFixture) everyones(t *testing.T, subj chats.Subject) uuid.UUID {
	t.Helper()
	thread, _, err := f.s.StartThread(asReader(f.olivia), chats.Poster{ID: f.olivia}, subj, v7(), v7(), nil, chats.MessageContent{Body: "For everyone", MentionedIDs: []uuid.UUID{f.nia}})
	if err != nil {
		t.Fatal(err)
	}
	return thread.ID
}

// whisperedRow inserts a message of author's that says body, posted at at in the thread, for reader alone besides them,
// as the database's owner.
func whisperedRow(ctx context.Context, t *testing.T, pool *pgxpool.Pool, thread, author, reader uuid.UUID, body string, at time.Time) {
	t.Helper()
	id := v7()
	var b pgx.Batch
	b.Queue(`INSERT INTO chat_message_readers (message_id, reader_id, org_id)
		SELECT $1, reader_id, t.org_id FROM chat_threads t, unnest(ARRAY[$3, $4]::uuid[]) reader_id WHERE t.id = $2`, id, thread, author, reader)
	b.Queue(`INSERT INTO chat_messages (id, thread_id, org_id, author_id, body, created_at, readers_message_id)
		SELECT $1, t.id, t.org_id, $3, $4, $5, $1 FROM chat_threads t WHERE t.id = $2`, id, thread, author, body, at)
	// A batch is one transaction, at whose end the readers' message is there.
	if err := pool.SendBatch(ctx, &b).Close(); err != nil {
		t.Fatal(err)
	}
}

// TestThreadAnswered checks which message a reply to a thread starts from, whose readers it takes: the one it names,
// for some or for everyone, or the thread's first when that is for some; and none that its poster doesn't read or the
// thread doesn't have.
func TestThreadAnswered(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	everyones := f.everyones(t, f.feature)
	_, aside := f.whisper(t, f.feature, everyones, nil, f.max, f.nia)
	whispers, first := f.whisper(t, f.feature, uuid.Nil, nil, f.max, f.nia)
	for _, tt := range []struct {
		name                  string
		reader                uuid.UUID
		threadID, id, message uuid.UUID
		readerCount           int
		err                   error
	}{
		{"a thread for everyone", f.nia, everyones, uuid.Nil, uuid.Nil, 0, nil},
		{"a message for some in it", f.nia, everyones, aside.ID, aside.ID, 2, nil},
		{"one its poster doesn't read", f.olivia, everyones, aside.ID, uuid.Nil, 0, nil},
		{"a thread for some", f.nia, whispers, uuid.Nil, first.ID, 2, nil},
		{"one its poster doesn't read either", f.olivia, whispers, uuid.Nil, uuid.Nil, 0, repos.ErrNotFound},
		{"another thread's message", f.nia, whispers, aside.ID, uuid.Nil, 0, nil},
	} {
		got, err := f.s.ThreadAnswered(asReader(tt.reader), f.feature, tt.threadID, tt.id)
		if !errors.Is(err, tt.err) {
			t.Errorf("%s: %v, want %v", tt.name, err, tt.err)
			continue
		}
		var m chats.Message
		if len(got.Messages) > 0 {
			m = got.Messages[0]
		}
		if len(got.Messages) > 1 || m.ID != tt.message || len(m.Readers) != tt.readerCount {
			t.Errorf("%s: %+v, want message %s with %d readers", tt.name, got.Messages, tt.message, tt.readerCount)
		}
	}
}

// TestReadersAloneFindTheRows checks that whatever a query asks for, the rows of a message for Max and Nia, its
// thread's, its entry's, its event's, its readers' and its mention's, are there for each of them, and for a task both of them see, and
// for nobody else: no one signed in, Olivia, who owns the organization, nor a task that somebody else sees too.
func TestReadersAloneFindTheRows(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	thread := f.everyones(t, f.feature)
	f.whisper(t, f.feature, uuid.Nil, nil, f.max, f.nia)
	f.whisper(t, f.feature, thread, nil, f.max, f.nia)
	tables := []string{"chat_messages", "chat_threads", "timeline_entries", "events", "chat_message_readers", "mentions"}
	// Of the messages, threads, entries of threads, events of the chat, readers and mentions: those for everyone, and all.
	everyones, all := []int{1, 1, 1, 1, 0, 1}, []int{3, 2, 2, 3, 4, 3}
	for _, tt := range []struct {
		name string
		ctx  context.Context
		want []int
	}{
		{"nobody signed in", context.Background(), everyones},
		{"Olivia", asReader(f.olivia), everyones},
		{"Max", asReader(f.max), all},
		{"Nia", asReader(f.nia), all},
		{"a task everyone sees", f.asTask(), everyones},
		{"a task both see", f.asTask(f.max, f.nia), all},
		{"a task Max alone sees", f.asTask(f.max), all},
		{"a task Olivia sees too", f.asTask(f.max, f.nia, f.olivia), everyones},
	} {
		got := make([]int, len(tables))
		for i, table := range tables {
			where := map[string]string{"timeline_entries": " WHERE thread_id IS NOT NULL", "events": " WHERE kind LIKE 'chat.%'"}[table]
			if err := (scopedConn{f.s.db.In(f.acme.ID)}).QueryRow(tt.ctx, "SELECT count(*) FROM "+table+where).Scan(&got[i]); err != nil {
				t.Fatal(err)
			}
		}
		if !slices.Equal(got, tt.want) {
			t.Errorf("%s finds %v rows of %v, want %v", tt.name, got, tables, tt.want)
		}
	}
	// No request pins a list of nobody. One that did would read no message for some, rather than all.
	if n := count(t, f.pool, "SELECT count(*) FROM (SELECT pin_readers('{}') OFFSET 0) pinned, LATERAL (SELECT FROM chat_message_readers r WHERE reads_message(r.message_id) OFFSET 0) read"); n != 0 {
		t.Errorf("a transaction for nobody reads %d messages for some, want none", n)
	}
}

// TestReadersAreFixed checks that the database refuses what the services never ask of it: other readers for a message
// that is there, a reply for more readers than the message it answers has, readers of another thread's message, a
// message that names its readers in a review comment's thread, and a write by somebody who doesn't read the message.
func TestReadersAreFixed(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	thread, whispered := f.whisper(t, f.feature, uuid.Nil, nil, f.max, f.nia)
	everyones := f.everyones(t, f.feature)
	comment, _, err := f.s.StartThread(asReader(f.olivia), chats.Poster{ID: f.olivia}, f.feature, v7(), v7(), &chats.Anchor{SHA: shaC, Path: "README.md", StartLine: 1, EndLine: 1},
		chats.MessageContent{Body: "Why?"})
	if err != nil {
		t.Fatal(err)
	}
	const reader = "INSERT INTO chat_message_readers (message_id, reader_id, org_id) VALUES ($1, $2, $3)"
	const reply = "INSERT INTO chat_messages (id, thread_id, org_id, author_id, body, answered_message_id, readers_message_id) VALUES ($1, $2, $3, $4, 'Hi', $5, $6)"
	const checkViolation = "23514"
	reviewReplyID := v7()
	var pgErr *pgconn.PgError
	for _, tt := range []struct {
		name string
		args []any
		sql  string
		// code is the SQLSTATE it is refused with; empty for a write that finds no row.
		code string
	}{
		{"another reader", []any{whispered.ID, f.olivia, f.acme.ID}, reader, uniqueViolation},
		{"another reader's row", []any{f.olivia, whispered.ID}, "UPDATE chat_message_readers SET reader_id = $1 WHERE message_id = $2 AND reader_id <> $1", ""},
		{"a reader fewer", []any{f.nia, whispered.ID}, "DELETE FROM chat_message_readers WHERE reader_id = $1 AND message_id = $2", ""},
		{"no readers", []any{whispered.ID}, "UPDATE chat_messages SET readers_message_id = NULL WHERE id = $1", checkViolation},
		{"a reply for everyone", []any{v7(), thread, f.acme.ID, f.max, whispered.ID, nil}, reply, checkViolation},
		{"another thread's readers", []any{v7(), everyones, f.acme.ID, f.max, nil, whispered.ID}, reply, checkViolation},
		{"a review comment's thread", []any{reviewReplyID, comment.ID, f.acme.ID, f.max, nil, reviewReplyID}, reply, checkViolation},
	} {
		tag, err := (scopedConn{f.s.db.In(f.acme.ID)}).Exec(asReader(f.max), tt.sql, tt.args...)
		code := ""
		if errors.As(err, &pgErr) {
			code = pgErr.Code
		}
		if code != tt.code || tt.code == "" && (err != nil || tag.RowsAffected() != 0) {
			t.Errorf("%s = %v, %v, want SQLSTATE %q", tt.name, tag, err, tt.code)
		}
	}
	if tag, err := (scopedConn{f.s.db.In(f.acme.ID)}).Exec(asReader(f.olivia), "UPDATE chat_messages SET body = 'Mine' WHERE id = $1", whispered.ID); err != nil || tag.RowsAffected() != 0 {
		t.Errorf("Olivia edits %v, %v, want no message there", tag, err)
	}
	if _, err := (scopedConn{f.s.db.In(f.acme.ID)}).Exec(asReader(f.olivia), reply, v7(), thread, f.acme.ID, f.olivia, whispered.ID, whispered.ID); !errors.As(err, &pgErr) || pgErr.Code != insufficientPrivilege {
		t.Errorf("Olivia's message for others = %v, want SQLSTATE %s", err, insufficientPrivilege)
	}
	if n := count(t, f.pool, "SELECT count(*) FROM chat_message_readers WHERE message_id = $1", whispered.ID); n != 2 {
		t.Errorf("the message has %d readers, want the 2 it was posted for", n)
	}
}

// TestWebhooksHearNoMessageForSome checks that a message for some, in a branch's, an issue's and a delivery's chat,
// posts to no webhook and is among the events of no session that waits, while one for everyone beside it is.
func TestWebhooksHearNoMessageForSome(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	store := NewWebhookStore(f.pool)
	hook := createWebhook(t, store, f.olivia, f.acme.ID, uuid.Nil, "", allKinds...)
	_, before := recentKinds(t, store, f.acme.ID, webhooks.RecentQuery{})
	links := &linkFixture{gitFixture: f.gitFixture, is: NewIssueStore(f.pool), cs: NewCodeStore(f.pool)}
	issue, err := f.s.Issue(context.Background(), f.acme.ID, links.createIssue(t, "Log in", "todo").Number)
	if err != nil {
		t.Fatal(err)
	}
	subjects := []chats.Subject{f.feature, issue, f.deliveryChat(t)}
	for _, subj := range subjects {
		f.whisper(t, subj, uuid.Nil, nil, f.max, f.nia)
		f.whisper(t, subj, f.everyones(t, subj), nil, f.max, f.nia)
	}
	postgrestest.Settle(t, f.pool)
	posted := func(kinds []webhooks.Kind) int {
		return len(slices.DeleteFunc(kinds, func(kind webhooks.Kind) bool { return kind != webhooks.KindMessagePosted }))
	}
	deliveries, _ := deliveriesQueued(t, store, hook.ID)
	var told []webhooks.Kind
	for _, d := range deliveries {
		told = append(told, d.kind)
	}
	recent, _ := recentKinds(t, store, f.acme.ID, webhooks.RecentQuery{After: before})
	if posted(told) != len(subjects) || posted(recent) != len(subjects) {
		t.Errorf("a webhook hears of %v, and a session of %v; want the %d messages for everyone", told, recent, len(subjects))
	}
}

// TestTasksOfMessagesForSome checks a task asked in a message for Max and Nia: its token reads for both of them and for
// no one else, a task beside it talks to everyone in the same thread, each hears only what is posted to its own
// readers, and the lists of tasks say who may read it.
func TestTasksOfMessagesForSome(t *testing.T) {
	t.Parallel()
	f := newTaskPodFixture(t)
	ctx, chat := context.Background(), f.agentFixture.s
	thread := f.everyones(t, f.feature)
	hidden := f.chatTask(true)
	hidden.RepoID, hidden.BranchID = f.website.ID, f.feature.BranchID
	_, asked := f.whisper(t, f.feature, thread, &hidden, f.max, f.nia, f.scout.ID)
	if _, err := f.a.ActiveTask(ctx, thread, uuid.Nil); err == nil {
		t.Error("the task keeps everyone from asking in the thread, and so tells of its message")
	}
	if got, err := f.a.ActiveTask(asReader(f.max), thread, asked.ReadersMessageID); err != nil || got != hidden.Number {
		t.Errorf("ActiveTask(for its readers) = %d, %v; want %d", got, err, hidden.Number)
	}
	for reader, want := range map[uuid.UUID]bool{f.max: true, f.nia: true, f.olivia: false} {
		task, err := f.a.Task(asReader(reader), f.acme.ID, hidden.Number)
		if err != nil || task.IsReader != want || task.HiddenFrom(reader) == want {
			t.Errorf("Task() for %s = %+v, %v; want its reader: %t", reader, task, err, want)
		}
		listed, err := f.a.Tasks(asReader(reader), f.acme.ID, agents.TaskFilter{BranchID: f.feature.BranchID}, agents.ReadableTasks{RepoIDs: []uuid.UUID{f.website.ID}}, 10)
		if err != nil || (len(listed) == 1) != want {
			t.Errorf("Tasks(feature's) for %s = %+v, %v; want it: %t", reader, listed, err, want)
		}
	}
	whispered, _ := f.whisper(t, f.feature, uuid.Nil, nil, f.max, f.nia)
	if _, err := f.a.ThreadBranch(asReader(f.max), whispered); !errors.Is(err, orgs.ErrNotFound) {
		t.Errorf("ThreadBranch(a thread for some) = %v, want ErrNotFound, since a task given there would tell everyone of it", err)
	}
	tokens, secret := NewAuthStore(f.pool), auth.Hash(auth.NewSecret(auth.PrefixTaskToken))
	if err := tokens.CreateTaskToken(ctx, hidden.ID, secret, time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	c, _, err := tokens.TaskToken(ctx, secret)
	want := []uuid.UUID{f.max, f.nia, f.scout.ID}
	slices.SortFunc(want, func(a, b uuid.UUID) int { return strings.Compare(a.String(), b.String()) })
	slices.SortFunc(c.Task.ReaderIDs, func(a, b uuid.UUID) int { return strings.Compare(a.String(), b.String()) })
	if err != nil || c.Task.Private || !slices.Equal(c.Task.ReaderIDs, want) {
		t.Errorf("TaskToken() = %+v, %v; want readers %v, and no private conversation", c.Task, err, want)
	}

	f.claim(t, hidden.ID)
	if _, err := f.s.MarkRunning(ctx, hidden.ID); err != nil {
		t.Fatal(err)
	}
	if _, _, err := f.a.Append(f.asTask(want...), f.scout.ID, hidden.ID, agents.Entry{Seq: 1, Kind: agents.EntryState, Body: json.RawMessage(`{"state":"waiting"}`)},
		&agents.StateChange{State: agents.TaskWaiting}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := chat.Post(asReader(f.olivia), chats.Poster{ID: f.olivia}, f.feature, thread, v7(), chats.MessageContent{Body: "Hello, all"}); err != nil {
		t.Fatal(err)
	}
	f.checkIdle(t, "after a message for everyone", false, 0, false)
	if _, _, err := chat.Post(asReader(f.nia), chats.Poster{ID: f.nia}, f.feature, thread, v7(), chats.MessageContent{Body: "Main", AnsweredMessageID: asked.ID, ReaderIDs: want}); err != nil {
		t.Fatal(err)
	}
	f.checkIdle(t, "after a reply for its readers", false, 0, true)
}

// TestReviewsReplyToNoMessageForSome checks that a review, which everyone who reads the branch reads, replies in no
// thread for some, and that its refusal tells of the thread only whoever reads it.
func TestReviewsReplyToNoMessageForSome(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	thread, _ := f.whisper(t, f.feature, uuid.Nil, nil, f.max, f.nia)
	in := code.ReviewInput{State: code.ReviewNeutral, Branch: "feature", Replies: []code.ReviewReply{{ThreadID: thread, Body: "Agreed"}}}
	for reviewer, want := range map[uuid.UUID]string{f.max: "readers.wider", f.olivia: "thread.unknown"} {
		var invalid *orgs.ValidationError
		if _, err := f.c.SubmitReview(asReader(reviewer), reviewer, f.website.ID, shaC, in); !errors.As(err, &invalid) || invalid.Code != want {
			t.Errorf("SubmitReview() by %s = %v, want %s", reviewer, err, want)
		}
	}
	if n := count(t, f.pool, "SELECT count(*) FROM reviews WHERE repo_id = $1", f.website.ID) + count(t, f.pool, "SELECT count(*) FROM chat_messages WHERE thread_id = $1", thread); n != 1 {
		t.Errorf("%d reviews and messages of the thread, want the thread's first message alone", n)
	}
}

// TestBranchesTellNothingOfMessagesForSome checks that archiving and deleting a branch gives no message for others
// away: the tasks at work hold it back for those who read them alone, and a deletion by anyone else cancels them.
func TestBranchesTellNothingOfMessagesForSome(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	codeStore := NewCodeStore(f.pool)
	old, err := f.s.Subject(context.Background(), f.website.ID, "old")
	if err != nil {
		t.Fatal(err)
	}
	hidden := f.chatTask(true)
	hidden.RepoID, hidden.BranchID = f.website.ID, old.BranchID
	f.whisper(t, old, uuid.Nil, &hidden, f.max, f.nia, f.scout.ID)
	for reader, want := range map[uuid.UUID]int{f.max: 1, f.olivia: 0} {
		if atWork, err := codeStore.TasksAtWork(asReader(reader), old.BranchID, uuid.Nil); err != nil || len(atWork) != want {
			t.Errorf("TasksAtWork() for %s = %+v, %v; want %d", reader, atWork, err, want)
		}
	}
	var refused *code.TasksAtWorkError
	if err := codeStore.DeleteArchivedBranch(asReader(f.max), f.max, f.website.ID, old.BranchID, old.Head); !errors.As(err, &refused) {
		t.Errorf("DeleteArchivedBranch() by a reader = %v, want the task named", err)
	}
	if err := codeStore.DeleteArchivedBranch(asReader(f.olivia), f.olivia, f.website.ID, old.BranchID, old.Head); err != nil {
		t.Errorf("DeleteArchivedBranch() by Olivia = %v, want it deleted", err)
	}
	if n := count(t, f.pool, "SELECT count(*) FROM agent_tasks WHERE id = $1 AND state = 'cancelled'", hidden.ID); n != 1 {
		t.Error("the task works on once its branch is gone")
	}
}

// TestReadersMigrationDown checks that rolling 00205 back deletes the messages for some, which nothing would keep from
// everyone else, and leaves the rest as it was, and that it migrates up again.
func TestReadersMigrationDown(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	ctx := context.Background()
	thread := f.everyones(t, f.feature)
	f.whisper(t, f.feature, uuid.Nil, nil, f.max, f.nia)
	f.whisper(t, f.feature, thread, nil, f.max, f.nia)
	hidden := f.chatTask(true)
	f.whisper(t, f.feature, thread, &hidden, f.max, f.nia, f.scout.ID)
	schema := newSchema(t, f.pool, migrations.FS, migrations.Go...)
	if _, err := schema.provider.DownTo(ctx, 204); err != nil {
		t.Fatalf("rolling 00205 back = %v", err)
	}
	for query, want := range map[string]int{"SELECT count(*) FROM chat_messages": 1, "SELECT count(*) FROM chat_threads": 1,
		"SELECT count(*) FROM timeline_entries WHERE thread_id IS NOT NULL": 1, "SELECT count(*) FROM events WHERE kind LIKE 'chat.%'": 1,
		"SELECT count(*) FROM agent_tasks WHERE private": 1} {
		if n := count(t, f.pool, query); n != want {
			t.Errorf("%s = %d, want %d", query, n, want)
		}
	}
	if err := schema.Migrate(ctx); err != nil {
		t.Fatalf("migrating up again = %v", err)
	}
	f.whisper(t, f.feature, thread, nil, f.max, f.nia)
}
