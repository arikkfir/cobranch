package chats_test

import (
	"context"
	"slices"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
)

// signedIn is a context whose viewer signed in as v, as the servers' middleware sets it.
func signedIn(v chats.Viewer) context.Context {
	return auth.WithViewer(context.Background(), auth.Authentication{User: v})
}

// idsOf are the IDs of the principals, sorted.
func idsOf(principals ...chats.Principal) []uuid.UUID {
	out := make([]uuid.UUID, len(principals))
	for i, p := range principals {
		out[i] = p.ID
	}
	slices.SortFunc(out, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	return out
}

// readersCase is a reply Mem posts on ACME-7, whose readers are chosen from those of the message it answers.
type readersCase struct {
	name string
	// answered are the readers of the message Mem answers, which Oz posted; none for everyone.
	answered func(f *askFixture) []uuid.UUID
	// named are the readers the reply names; nil for none.
	named func(f *askFixture) []uuid.UUID
	// ctx is what the reply is posted in; Mem signed in without it.
	ctx  func(f *askFixture) context.Context
	want func(f *askFixture) []uuid.UUID
	code string
}

func (f *askFixture) memAndBuilder() []uuid.UUID { return []uuid.UUID{f.mem.ID, f.agent} }

func replyCases() []readersCase {
	oz := func(f *askFixture) []uuid.UUID { return []uuid.UUID{f.oz.ID} }
	both := (*askFixture).memAndBuilder
	return []readersCase{
		{name: "none named, to a message for everyone"},
		{name: "none named, to a message for some", answered: both,
			want: func(f *askFixture) []uuid.UUID { return []uuid.UUID{f.oz.ID, f.mem.ID, f.agent} }},
		{name: "one named, to a message for everyone", named: oz,
			want: func(f *askFixture) []uuid.UUID { return []uuid.UUID{f.oz.ID, f.mem.ID} }},
		{name: "fewer than those of the message it answers", answered: both, named: oz,
			want: func(f *askFixture) []uuid.UUID { return []uuid.UUID{f.oz.ID, f.mem.ID} }},
		{name: "twice the same, and the poster", named: func(f *askFixture) []uuid.UUID { return []uuid.UUID{f.oz.ID, f.mem.ID, f.oz.ID} },
			want: func(f *askFixture) []uuid.UUID { return []uuid.UUID{f.oz.ID, f.mem.ID} }},
		{name: "the poster alone", named: func(f *askFixture) []uuid.UUID { return []uuid.UUID{f.mem.ID} }, code: "readers.alone"},
		{name: "an empty list", named: func(*askFixture) []uuid.UUID { return []uuid.UUID{} }, code: "readers.alone"},
		{name: "someone who doesn't read the message it answers", answered: func(f *askFixture) []uuid.UUID { return []uuid.UUID{f.mem.ID} },
			named: both, code: "readers.wider"},
		{name: "nobody there", named: func(*askFixture) []uuid.UUID { return []uuid.UUID{uuid.New()} }, code: "readers.not_reader"},
		{name: "someone who doesn't read the issue", named: func(f *askFixture) []uuid.UUID { return []uuid.UUID{f.scout} }, code: "readers.not_reader"},
		{name: "anyone at all", named: func(*askFixture) []uuid.UUID { return []uuid.UUID{auth.AnonymousID} }, code: "readers.not_reader"},
		{name: "too many", named: func(*askFixture) []uuid.UUID {
			ids := make([]uuid.UUID, chats.MaxReaders+1)
			for i := range ids {
				ids[i] = uuid.New()
			}
			return ids
		}, code: "readers.too_many"},
		{name: "a run's token, whose log more people read", named: oz, ctx: func(f *askFixture) context.Context {
			return auth.WithViewer(context.Background(), auth.Authentication{User: f.mem, Credential: auth.Credential{Kind: auth.CredentialRunToken, PrincipalID: f.mem.ID}})
		}, code: "readers.unseen"},
	}
}

func TestReadersOfReplies(t *testing.T) {
	t.Parallel()
	for _, tc := range replyCases() {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			tc.run(t)
		})
	}
}

func (tc readersCase) run(t *testing.T) {
	f := newAskFixture(t)
	ids := func(of func(*askFixture) []uuid.UUID) []uuid.UUID {
		if of == nil {
			return nil
		}
		return of(f)
	}
	th, err := f.service.StartThread(signedIn(f.oz), f.oz, f.issue, chats.ThreadInput{Body: "The incident.", ReaderIDs: ids(tc.answered)})
	if err != nil {
		t.Fatal(err)
	}
	ctx := signedIn(f.mem)
	if tc.ctx != nil {
		ctx = tc.ctx(f)
	}
	m, err := f.service.Post(ctx, f.mem, f.issue, th.ID, chats.MessageInput{Body: "Noted.", ReaderIDs: ids(tc.named)})
	if tc.code != "" {
		if !is(err, invalid(tc.code)) {
			t.Fatalf("Post = %v; want %s", err, tc.code)
		}
		return
	}
	if err != nil {
		t.Fatal(err)
	}
	want := ids(tc.want)
	slices.SortFunc(want, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	if got := idsOf(m.Readers...); !slices.Equal(got, want) || (m.ReadersMessageID == uuid.Nil) != (want == nil) {
		t.Errorf("readers = %v; want %v", got, want)
	}
}

// TestVisitorsAreNoReaders checks who may be named on what anyone reads, a public repository's branch and issue: not who
// reads it as a visitor, who would never be shown the message, but whoever holds something of their own there.
func TestVisitorsAreNoReaders(t *testing.T) {
	t.Parallel()
	f := newAskFixture(t)
	f.o.AllowPublicAccess(true)
	f.o.Grant(auth.AnonymousID, auth.RoleVisitor, auth.ScopeOrganization, f.org)
	f.o.Grant(auth.AnonymousID, auth.RolePublicReader, auth.ScopeRepository, f.repo)
	visitor, neighbour, other := uuid.New(), uuid.New(), uuid.New()
	f.o.Repos[other] = f.org
	f.store.Names[visitor], f.store.Names[neighbour] = "Vic", "Ned"
	f.o.Grant(neighbour, auth.RoleReader, auth.ScopeRepository, other)
	for _, tt := range []struct {
		name string
		id   uuid.UUID
		subj chats.Subject
		want bool
	}{
		{"a visitor on the issue", visitor, f.issue, false},
		{"a visitor on the branch", visitor, f.feature, false},
		{"the organization's guest on the issue", f.scout, f.issue, true},
		{"the organization's guest on the branch", f.scout, f.feature, true},
		{"another repository's reader on the issue, which reads the organization as its own", neighbour, f.issue, true},
		{"another repository's reader on the branch", neighbour, f.feature, false},
	} {
		_, err := f.service.StartThread(signedIn(f.mem), f.mem, tt.subj, chats.ThreadInput{Body: "Between us", ReaderIDs: []uuid.UUID{tt.id}})
		if tt.want && err != nil || !tt.want && !is(err, invalid("readers.not_reader")) {
			t.Errorf("%s: %v, want it a reader: %t", tt.name, err, tt.want)
		}
	}
}

func TestReadersWhereNoneAreChosen(t *testing.T) {
	t.Parallel()
	f := newAskFixture(t)
	named := []uuid.UUID{f.oz.ID}
	mine := f.mine(t, f.mem, chats.KindOrganization)
	if _, err := f.service.StartThread(signedIn(f.mem), f.mem, mine, chats.ThreadInput{Body: "A note", ReaderIDs: named}); !is(err, invalid("readers.not_allowed")) {
		t.Errorf("a private conversation's thread for some = %v; want readers.not_allowed", err)
	}
	f.store.AddCommit(f.repo, sha(2))
	in := chats.ThreadInput{Body: "Rename it", Anchor: &chats.Anchor{SHA: sha(2), Path: "main.go", StartLine: 1, EndLine: 1}}
	comment, err := f.service.StartThread(signedIn(f.mem), f.mem, f.feature, in)
	if err != nil {
		t.Fatal(err)
	}
	in.ReaderIDs = named
	if _, err := f.service.StartThread(signedIn(f.mem), f.mem, f.feature, in); !is(err, invalid("readers.not_allowed")) {
		t.Errorf("a review comment for some = %v; want readers.not_allowed", err)
	}
	if _, err := f.service.Post(signedIn(f.mem), f.mem, f.feature, comment.ID, chats.MessageInput{Body: "Why?", ReaderIDs: named}); !is(err, invalid("readers.not_allowed")) {
		t.Errorf("a reply to a review comment for some = %v; want readers.not_allowed", err)
	}
}

// TestReadersAtTheMost checks that whoever a message for as many as it may name asks or reaches replies to all of them:
// the agent it asked, which names nobody, and a person, who names every reader there is, themselves included.
func TestReadersAtTheMost(t *testing.T) {
	t.Parallel()
	f := newAskFixture(t)
	named := []uuid.UUID{f.agent, f.oz.ID}
	for len(named) < chats.MaxReaders {
		id := uuid.New()
		f.store.Names[id] = "Someone"
		f.o.Grant(id, auth.RoleOwner, auth.ScopeOrganization, f.org)
		named = append(named, id)
	}
	th, err := f.service.StartThread(signedIn(f.mem), f.mem, f.issue, chats.ThreadInput{Body: "Look", Ask: f.agent, ReaderIDs: named})
	if err != nil {
		t.Fatal(err)
	}
	readerIDs := idsOf(th.Messages[0].Readers...)
	ctx, builder := working(f.agent, auth.TaskGrant{ID: f.only(t).ID, OrgID: f.org, AssignerID: f.mem.ID, ThreadID: th.ID, ReaderIDs: readerIDs})
	if m, err := f.service.Post(ctx, builder, f.issue, th.ID, chats.MessageInput{Body: "Found it."}); err != nil || len(m.Readers) != chats.MaxReaders+1 {
		t.Errorf("the agent's reply = %d readers, %v; want all %d", len(m.Readers), err, chats.MaxReaders+1)
	}
	if _, err := f.service.Post(signedIn(f.oz), f.oz, f.issue, th.ID, chats.MessageInput{Body: "Thanks.", ReaderIDs: readerIDs}); err != nil {
		t.Errorf("a reply that names every reader = %v; want it posted", err)
	}
}

// TestReaderLeftAlone tests that an agent still answers what asked it once every other reader of the message is gone.
func TestReaderLeftAlone(t *testing.T) {
	t.Parallel()
	f := newAskFixture(t)
	th, err := f.service.StartThread(signedIn(f.mem), f.mem, f.issue, chats.ThreadInput{Body: "Look", Ask: f.agent, ReaderIDs: []uuid.UUID{f.agent}})
	if err != nil {
		t.Fatal(err)
	}
	ctx, builder := working(f.agent, auth.TaskGrant{ID: f.only(t).ID, OrgID: f.org, AssignerID: f.mem.ID, ThreadID: th.ID, ReaderIDs: []uuid.UUID{f.agent}})
	if m, err := f.service.Post(ctx, builder, f.issue, th.ID, chats.MessageInput{Body: "Found it."}); err != nil || !slices.Equal(idsOf(m.Readers...), []uuid.UUID{f.agent}) {
		t.Errorf("the agent's reply = %+v, %v; want one for it alone", m.Readers, err)
	}
	if _, err := f.service.Post(ctx, builder, f.issue, th.ID, chats.MessageInput{Body: "Found it.", ReaderIDs: []uuid.UUID{f.agent}}); !is(err, invalid("readers.alone")) {
		t.Errorf("a reply that names the agent alone = %v; want readers.alone", err)
	}
}

// TestReadersOfTasks tests what an agent posts while it works a task that a message for Oz, Mem and Builder asked for.
func TestReadersOfTasks(t *testing.T) {
	t.Parallel()
	f := newAskFixture(t)
	if _, err := f.service.StartThread(signedIn(f.mem), f.mem, f.issue, chats.ThreadInput{Body: "Look", Ask: f.agent, ReaderIDs: []uuid.UUID{f.oz.ID}}); !is(err, invalid("ask.not_reader")) {
		t.Errorf("asking an agent that doesn't read the message = %v; want ask.not_reader", err)
	}
	asked := []uuid.UUID{f.oz.ID, f.agent}
	th, err := f.service.StartThread(signedIn(f.mem), f.mem, f.issue, chats.ThreadInput{Body: "Look", Ask: f.agent, ReaderIDs: asked})
	if err != nil {
		t.Fatal(err)
	}
	task := f.only(t)
	if !task.Private || task.ReadersMessageID != th.Messages[0].ID {
		t.Fatalf("task = %+v; want a private one, for the readers of its message", task)
	}
	readerIDs := idsOf(th.Messages[0].Readers...)
	ctx, builder := working(f.agent, auth.TaskGrant{ID: task.ID, OrgID: f.org, AssignerID: f.mem.ID, ThreadID: th.ID, ReaderIDs: readerIDs})
	started, err := f.service.StartThread(ctx, builder, f.issue, chats.ThreadInput{Body: "Found it."})
	if err != nil || !slices.Equal(idsOf(started.Messages[0].Readers...), readerIDs) {
		t.Errorf("the task's own thread = %+v, %v; want one for the readers of the message that asked", started.Messages, err)
	}
	if _, err := f.service.StartThread(ctx, builder, f.issue, chats.ThreadInput{Body: "Found it.", ReaderIDs: []uuid.UUID{f.mem.ID, f.reader}}); !is(err, invalid("readers.wider")) {
		t.Errorf("the task's thread for another = %v; want readers.wider", err)
	}
	if _, err := f.service.StartThread(ctx, builder, f.issue, chats.ThreadInput{Body: "Found it.", ReaderIDs: []uuid.UUID{f.mem.ID}}); !is(err, invalid("readers.unseen")) {
		t.Errorf("the task's thread for fewer than read its transcript = %v; want readers.unseen", err)
	}
}
