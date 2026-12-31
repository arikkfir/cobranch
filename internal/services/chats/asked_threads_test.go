package chats_test

import (
	"context"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
)

// TestMoveAskedThreads checks that a thread that asked an agent moves into its owner's conversation with it while the
// owner reads both conversations.
func TestMoveAskedThreads(t *testing.T) {
	member := func(f *conversationFixture) chats.Viewer { return f.mem }
	tests := []struct {
		name    string
		kind    chats.Kind
		owner   func(*conversationFixture) chats.Viewer
		asks    bool
		change  func(*conversationFixture)
		isMoved bool
	}{
		{name: "about the organization", kind: chats.KindOrganization, owner: member, asks: true, isMoved: true},
		{name: "about a repository", kind: chats.KindRepository, owner: member, asks: true, isMoved: true},
		{name: "asked nobody", kind: chats.KindOrganization, owner: member},
		{name: "about a repository its owner reads no longer", kind: chats.KindRepository, owner: member, asks: true, change: func(f *conversationFixture) {
			f.grants.revoke(f.mem.ID)
			f.o.Grant(f.mem.ID, auth.RoleGuest, auth.ScopeOrganization, f.org)
		}},
		{name: "about a repository of an organization its owner doesn't read", kind: chats.KindRepository, owner: func(f *conversationFixture) chats.Viewer { return f.rae }, asks: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := newConversationFixture(t)
			owner := tt.owner(f)
			from, threadID := f.startAsking(t, owner, tt.kind, tt.asks)
			if tt.change != nil {
				tt.change(f)
			}
			if !tt.isMoved {
				f.moveAsked(t, 0)
				f.checkIn(t, from, threadID)
				return
			}
			f.moveAsked(t, 1)
			to, err := f.store.Conversation(context.Background(), owner.ID, f.org, uuid.Nil, f.agent)
			if err != nil {
				t.Fatal(err)
			}
			f.checkIn(t, to, threadID)
			f.moveAsked(t, 0)
		})
	}
}

// startAsking starts a thread in owner's conversation of kind, which asks Builder if asks, and answers both.
func (f *conversationFixture) startAsking(t *testing.T, owner chats.Viewer, kind chats.Kind, asks bool) (chats.Subject, uuid.UUID) {
	t.Helper()
	from, threadID, by := f.mine(t, owner, kind), uuid.New(), chats.Poster{ID: owner.ID}
	if asks {
		by.AskedTaskID = uuid.New()
		f.store.NameTask(by.AskedTaskID, 1, chats.Principal{ID: f.agent, DisplayName: "Builder"})
	}
	if _, _, err := f.store.StartThread(context.Background(), by, from, threadID, uuid.New(), nil, chats.MessageContent{Body: "What changed?"}); err != nil {
		t.Fatal(err)
	}
	return from, threadID
}

// moveAsked moves the threads that asked an agent, and checks that they are count.
func (f *conversationFixture) moveAsked(t *testing.T, count int) {
	t.Helper()
	if movedCount, err := f.service.MoveAskedThreads(context.Background()); err != nil || movedCount != count {
		t.Errorf("MoveAskedThreads() = %d, %v; want %d", movedCount, err, count)
	}
}

// checkIn checks that the thread is in the conversation subj, with its message.
func (f *conversationFixture) checkIn(t *testing.T, subj chats.Subject, threadID uuid.UUID) {
	t.Helper()
	if th, err := f.store.Thread(context.Background(), subj, threadID); err != nil || len(th.Messages) != 1 {
		t.Errorf("Thread() in conversation %s = %+v, %v; want it with its message", subj.Kind(), th, err)
	}
}
