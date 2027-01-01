package rest

import (
	"net/http"
	"testing"

	"cobranch.dev/internal/adapters/rest/chatsapi"
	"cobranch.dev/internal/adapters/stacktest"
)

// The seeded comment on ACME-2, website's, and its first message (db/seeds).
const (
	issueThread  = "00000000-0000-7000-8000-00000000d501"
	issueMessage = "00000000-0000-7000-8000-00000000d511"
)

// TestVisitorsReadChats checks what a visitor, and someone signed in who belongs to neither organization, read of chats
// through the API: the threads of website's branches and of the issues attached to it, but not handbook's, nor those of
// issues attached to handbook or to no repository, nor Globex's; and that they post in none.
func TestVisitorsReadChats(t *testing.T) {
	t.Parallel()
	s := newLeakStack(t)
	thread, message := s.BranchThread(t, stacktest.Website, "feature")
	handbookThread, _ := s.BranchThread(t, stacktest.Handbook, "main")
	const acme = "/v1/orgs/acme"
	feature, old := websitePath+"/branches/feature/chat", websitePath+"/archived-branches/"+s.archived.Old.String()+"/chat"
	issue := acme + "/issues/2/chat"
	cases := []leak{
		read(feature + "/threads/" + thread.String()), read(feature + "/threads/" + thread.String() + "/messages/" + message.String()),
		read(issue + "/threads/" + issueThread), read(issue + "/threads/" + issueThread + "/messages/" + issueMessage),
		hidden(handbookPath + "/branches/main/chat/threads/" + handbookThread.String()),
		hidden(acme + "/issues/4/chat/threads/" + issueThread), hidden(acme + "/issues/6/chat/threads/" + issueThread),
		hidden("/v1/orgs/globex/issues/1/chat/threads/" + issueThread),
	}
	for _, chat := range []string{feature, old, issue} {
		threadPath := chat + "/threads/" + issueThread
		cases = append(cases, closed(http.MethodPost, chat+"/threads"), closed(http.MethodPatch, threadPath), closed(http.MethodPost, threadPath+"/messages"),
			closed(http.MethodPatch, threadPath+"/messages/"+issueMessage), closed(http.MethodDelete, threadPath+"/messages/"+issueMessage))
	}
	s.check(t, cases)
	t.Run("a visitor reads a chat's messages", func(t *testing.T) {
		var seeded chatsapi.ChatThread
		decodeInto(t, s.call("anyone", http.MethodGet, issue+"/threads/"+issueThread), &seeded)
		if seeded.Messages == nil || len(*seeded.Messages) != 2 {
			t.Errorf("thread %+v, want the seeded comment and its two messages", seeded)
		}
	})
	t.Run("but not the task a message asked an agent for", func(t *testing.T) {
		for caller, asks := range map[string]bool{"anyone": false, "nia": false, "max": true} {
			var m chatsapi.ChatMessage
			decodeInto(t, s.call(caller, http.MethodGet, feature+"/threads/"+thread.String()+"/messages/"+message.String()), &m)
			if (m.AskedTaskID != nil) != asks || (m.AskedAgent != nil) != asks || m.Body == "" {
				t.Errorf("%s: %+v, want the task it asked for shown: %t", caller, m, asks)
			}
		}
	})
}
