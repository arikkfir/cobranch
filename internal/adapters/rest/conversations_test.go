package rest

import (
	"testing"

	"github.com/google/uuid"
)

// addConversations lets the fixture's chats hold conversations with Scout.
func (f *orgFixture) addConversations() {
	f.chatStore.SetOrganization(f.acme.ID, "acme")
	f.chatStore.SetAgent(f.acme.ID, f.scout.ID, f.scout.Name)
}

func TestConversations(t *testing.T) {
	t.Parallel()
	f := newOrgFixture(t)
	f.addConversations()
	page := "acme/agents/" + f.scout.ID.String()
	chat := "/v1/orgs/acme/agents/" + f.scout.ID.String() + "/conversation"
	anchor := `"anchor":{"sha":"` + shaOf("c") + `","path":"README.md","startLine":1,"endLine":2}`
	steps := []chatStep{
		{name: "Max starts a thread", viewer: maxim, method: "POST", path: "/threads", body: `{"body":"Where does the push worker start?"}`,
			wantStatus: 201, want: []string{`"startedBy":{"displayName":"Max"`}, wantTag: `"1-`,
			wantHeader: map[string]string{"Location": chat + "/threads/{thread}"}},
		{name: "a conversation's thread points at no file", viewer: maxim, method: "POST", path: "/threads", body: `{"body":"Here",` + anchor + `}`,
			wantStatus: 400, wantCode: "anchor.not_allowed"},
		{name: "Max follows up", viewer: maxim, method: "POST", path: "/threads/{thread}/messages", body: `{"body":"In cmd/cobranch?"}`,
			wantStatus: 201, want: []string{`"author":{"displayName":"Max"`, `"url":"https://cobranch.test/` + page + `#message-{message}"`}, wantTag: `"1-`,
			wantHeader: map[string]string{"Location": chat + "/threads/{thread}/messages/{message}"}},
		{name: "Max reads his conversation", viewer: maxim, method: "GET", path: "", wantStatus: 200,
			want: []string{`"updatesCursor":"2"`, `"id":"{thread}"`, `"body":"In cmd/cobranch?"`}},
		{name: "the Owner's own conversation holds none of it", viewer: olivia, method: "GET", path: "", wantStatus: 200,
			want: []string{`"threads":[]`, `"updatesCursor":"0"`}},
		{name: "the Owner finds no thread of Max's", viewer: olivia, method: "GET", path: "/threads/{thread}", wantStatus: 404, wantCode: "thread.not_found"},
		{name: "the Owner may not post to Max's thread", viewer: olivia, method: "POST", path: "/threads/{thread}/messages", body: `{"body":"Hi"}`,
			wantStatus: 404, wantCode: "thread.not_found"},
		{name: "the Owner may not delete Max's message", viewer: olivia, method: "DELETE", path: "/threads/{thread}/messages/{message}", ifMatch: "*",
			wantStatus: 404},
		{name: "the Owner follows none of Max's updates", viewer: olivia, method: "GET", path: "/updates?updatesCursor=0", wantStatus: 200,
			want: []string{`"updates":[]`}},
		{name: "Max edits his message", viewer: maxim, method: "PATCH", path: "/threads/{thread}/messages/{message}", body: `{"body":"In cmd/cobranch."}`,
			ifMatch: "{tag}", wantStatus: 200, want: []string{`"editedAt":`}, wantTag: `"2-`},
		{name: "the message, still the one held", viewer: maxim, method: "GET", path: "/threads/{thread}/messages/{message}", ifNoneMatch: "{tag}",
			wantStatus: 304, wantTag: `"2-`},
		{name: "Max resolves his thread", viewer: maxim, method: "PATCH", path: "/threads/{thread}", body: `{"resolved":true}`, ifMatch: "*",
			wantStatus: 200, want: []string{`"resolvedBy":{"displayName":"Max"`}, wantTag: `"4-`},
		{name: "the updates, in order", viewer: maxim, method: "GET", path: "/updates?updatesCursor=0", wantStatus: 200,
			want: []string{`"updatesCursor":"4"`, `"kind":"thread.started"`, `"kind":"message.posted"`, `"kind":"message.edited"`, `"kind":"thread.resolved"`}},
		{name: "Max deletes his message", viewer: maxim, method: "DELETE", path: "/threads/{thread}/messages/{message}", ifMatch: "*", wantStatus: 204},
		{name: "no such thread", viewer: maxim, method: "GET", path: "/threads/" + uuid.NewString(), wantStatus: 404, wantCode: "thread.not_found"},
		{name: "an outsider finds none", viewer: nia, method: "GET", path: "", wantStatus: 404, wantCode: "organization.not_found"},
	}
	var ids chatIDs
	for _, s := range steps {
		s.run(t, f, chat, &ids)
	}
}

func TestConversationsNotFound(t *testing.T) {
	t.Parallel()
	f := newOrgFixture(t)
	f.addConversations()
	tests := map[string]string{
		"/v1/orgs/acme/agents/" + uuid.NewString() + "/conversation":       "agent.not_found",
		"/v1/orgs/acme/agents/" + f.max.User.ID.String() + "/conversation": "agent.not_found",
		"/v1/orgs/nowhere/agents/" + f.scout.ID.String() + "/conversation": "organization.not_found",
	}
	for path, code := range tests {
		for _, p := range []string{path, path + "/updates?updatesCursor=0"} {
			if rec := f.call(&f.olivia, "GET", p, ""); rec.Code != 404 {
				t.Errorf("GET %s = %d, want 404: %s", p, rec.Code, rec.Body)
			} else {
				checkBody(t, rec, "", code)
			}
		}
	}
}
