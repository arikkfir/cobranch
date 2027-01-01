package graphql

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"cobranch.dev/internal/services/chats"
)

// addConversations lets the fixture's chats hold conversations with Scout.
func (f *orgFixture) addConversations() {
	f.chatStore.SetOrganization(f.acme.ID, "acme")
	f.chatStore.SetAgent(f.acme.ID, f.scout.ID, f.scout.Name)
}

func TestConversations(t *testing.T) {
	t.Parallel()
	const page = `conversation { updatesCursor nextCursor threads { id anchor { path } resolvedBy { displayName } messages { body deletedBy { displayName } } } }`
	f := newOrgFixture()
	f.addConversations()
	scout := f.scout.ID.String()
	target := `scope: {organizationID: "{org}", agentID: "` + scout + `"}`
	read := `{ organization(slug: "acme") { agent(id: "` + scout + `") { ` + page + ` } } }`
	steps := []chatStep{
		{name: "Max starts a thread", viewer: maxim,
			document: `mutation { startConversationThread(` + target + `, input: {body: "Where does the push worker start?"}) { id anchor { path } startedBy { displayName } } }`,
			want:     []string{`"anchor":null,"startedBy":{"displayName":"Max"}`}},
		{name: "a conversation's thread points at no file", viewer: maxim,
			document: `mutation { startConversationThread(` + target + `, input: {body: "Here", anchor: {sha: "` + shaOf("c") + `", path: "a", startLine: 1, endLine: 1}}) { id } }`,
			wantCode: badUserInput, wantReason: "anchor.not_allowed"},
		{name: "Max follows up", viewer: maxim,
			document: `mutation { postConversationMessage(` + target + `, threadID: "{thread}", input: {body: "In cmd/cobranch?"}) { id threadID author { displayName } } }`,
			want:     []string{`"threadID":"{thread}","author":{"displayName":"Max"}`}},
		{name: "Max reads his conversation", viewer: maxim, document: read,
			want: []string{`"updatesCursor":"2","nextCursor":null`, `"id":"{thread}","anchor":null`, `{"body":"In cmd/cobranch?","deletedBy":null}`}},
		{name: "the Owner's own conversation holds none of it", viewer: olivia, document: read, want: []string{`"updatesCursor":"0","nextCursor":null,"threads":[]`}},
		{name: "the Owner may not post to Max's thread", viewer: olivia,
			document: `mutation { postConversationMessage(` + target + `, threadID: "{thread}", input: {body: "Hi"}) { id } }`,
			wantCode: notFound, wantReason: "thread.not_found"},
		{name: "Max edits his message", viewer: maxim,
			document: `mutation { editConversationMessage(` + target + `, threadID: "{thread}", messageID: "{message}", body: "In cmd/cobranch.", expectedVersion: 1) { body version } }`,
			want:     []string{`"body":"In cmd/cobranch.","version":2`}},
		{name: "Max resolves his thread", viewer: maxim,
			document: `mutation { resolveConversationThread(` + target + `, threadID: "{thread}", resolved: true) { resolvedBy { displayName } } }`,
			want:     []string{`"resolvedBy":{"displayName":"Max"}`}},
		{name: "Max deletes his message", viewer: maxim,
			document: `mutation { deleteConversationMessage(` + target + `, threadID: "{thread}", messageID: "{message}") }`,
			want:     []string{`{"data":{"deleteConversationMessage":true}}`}},
		{name: "an outsider finds none", viewer: nia,
			document: `mutation { startConversationThread(` + target + `, input: {body: "Hi"}) { id } }`, wantCode: notFound, wantReason: "agent.not_found"},
	}
	var ids chatIDs
	for _, s := range steps {
		s.run(t, f, &ids)
	}
}

func TestConversationSubjects(t *testing.T) {
	t.Parallel()
	f := newOrgFixture()
	f.addConversations()
	tests := []struct {
		name, subject        string
		wantCode, wantReason string
	}{
		{name: "a person as an agent", subject: `{organizationID: "{org}", agentID: "` + f.max.User.ID.String() + `"}`, wantCode: notFound,
			wantReason: "agent.not_found"},
		{name: "no organization's ID", subject: `{organizationID: "acme", agentID: "{agent}"}`, wantCode: notFound, wantReason: "organization.not_found"},
		{name: "no agent's ID", subject: `{organizationID: "{org}", agentID: "scout"}`, wantCode: notFound, wantReason: "agent.not_found"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			subject := strings.NewReplacer("{agent}", f.scout.ID.String()).Replace(tt.subject)
			s := chatStep{name: tt.name, viewer: olivia, document: `mutation { startConversationThread(scope: ` + subject + `, input: {body: "Hi"}) { id } }`,
				wantCode: tt.wantCode, wantReason: tt.wantReason}
			s.run(t, f, &chatIDs{})
		})
	}
}

func TestConversationUpdatesSubscription(t *testing.T) {
	t.Parallel()
	f := newOrgFixture()
	f.addConversations()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	srv := httptest.NewServer(as(&f.olivia, NewHandler("v1", "https://console.example.com", nil, f.service, f.repos, f.code, f.issues, f.chats, f.agents, f.secrets, f.mirrors, f.publication, f.artifacts, f.overview)))
	defer srv.Close()
	conn, err := dialWS(ctx, "ws"+strings.TrimPrefix(srv.URL, "http"), "https://console.example.com")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.CloseNow() }() // the test is done with it
	c := &wsClient{t: t, ctx: ctx, conn: conn}
	subject := `scope: {organizationID: "` + f.acme.ID.String() + `", agentID: "` + f.scout.ID.String() + `"}`
	c.subscribe(`subscription { conversationUpdates(` + subject + `, updatesCursor: "0") { cursor kind message { body } } }`)
	if body := f.query(&f.olivia, `mutation { startConversationThread(`+subject+`, input: {body: "Hello"}) { id } }`); strings.Contains(body, `"errors"`) {
		t.Fatal(body)
	}
	f.notifier.Wake(chats.ConversationID(f.olivia.User.ID, f.acme.ID, f.scout.ID))
	if m := c.read(); m.Type != "next" || !strings.Contains(string(m.Payload), `"cursor":"1","kind":"THREAD_STARTED","message":{"body":"Hello"}`) {
		t.Fatalf("update = %s %s, want the thread started", m.Type, m.Payload)
	}
}
