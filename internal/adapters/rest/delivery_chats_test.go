package rest

import (
	"testing"

	"cobranch.dev/internal/services/auth"
)

func TestDeliveryChats(t *testing.T) {
	t.Parallel()
	const chat = "/v1/orgs/acme/repos/website/deliveries/1/chat"
	steps := []chatStep{
		{name: "a Developer starts a thread", viewer: maxim, method: "POST", path: "/threads", body: `{"body":"Is it stuck?"}`,
			wantStatus: 201, want: []string{`"startedBy":{"displayName":"Max"`}, wantTag: `"1-`, wantHeader: map[string]string{"Location": chat + "/threads/{thread}"}},
		{name: "a thread points at no file", viewer: maxim, method: "POST", path: "/threads",
			body:       `{"body":"Here","anchor":{"sha":"` + shaOf("c") + `","path":"README.md","startLine":1,"endLine":2}}`,
			wantStatus: 400, wantCode: "anchor.not_allowed"},
		{name: "an Owner replies", viewer: olivia, method: "POST", path: "/threads/{thread}/messages", body: `{"body":"Looking"}`,
			wantStatus: 201, want: []string{`"answeredMessageID":"`}, wantTag: `"1-`, wantHeader: map[string]string{"Location": chat + "/threads/{thread}/messages/{message}"}},
		{name: "a reply to a message the thread doesn't have", viewer: olivia, method: "POST", path: "/threads/{thread}/messages",
			body: `{"body":"To whom?","answeredMessageID":"{thread}"}`, wantStatus: 400, wantCode: "message.not_found"},
		{name: "the thread, read", viewer: maxim, method: "GET", path: "/threads/{thread}", wantStatus: 200, want: []string{`"body":"Looking"`}},
		{name: "a Developer may not delete the Owner's reply", viewer: maxim, method: "DELETE", path: "/threads/{thread}/messages/{message}", ifMatch: "*",
			wantStatus: 403, wantCode: "auth.forbidden"},
		{name: "the Owner edits her reply", viewer: olivia, method: "PATCH", path: "/threads/{thread}/messages/{message}", body: `{"body":"Looking now"}`,
			ifMatch: "*", wantStatus: 200, want: []string{`"editedAt":`}, wantTag: `"2-`},
		{name: "the reply, read", viewer: maxim, method: "GET", path: "/threads/{thread}/messages/{message}", wantStatus: 200, wantTag: `"2-`},
		{name: "a reply to the reply", viewer: maxim, method: "POST", path: "/threads/{thread}/messages", body: `{"body":"Thanks","answeredMessageID":"{message}"}`,
			wantStatus: 201, want: []string{`"body":"Thanks"`}},
		{name: "the Owner deletes it", viewer: olivia, method: "DELETE", path: "/threads/{thread}/messages/{message}", ifMatch: "*", wantStatus: 204},
		{name: "an outsider finds no repository", viewer: nia, method: "GET", path: "/threads/{thread}", wantStatus: 404, wantCode: "repository.not_found"},
	}
	f := newOrgFixture(t)
	f.store.Grant(f.max.User.ID, auth.RoleDeveloper, auth.ScopeRepository, f.website.ID)
	var ids chatIDs
	for _, s := range steps {
		s.run(t, f, chat, &ids)
	}
	rec := f.call(&f.max, "POST", "/v1/orgs/acme/repos/website/deliveries/2/chat/threads", `{"body":"Hi"}`)
	if rec.Code != 404 {
		t.Errorf("a thread on a delivery that isn't there = %d, want 404: %s", rec.Code, rec.Body)
	}
	checkBody(t, rec, "", "delivery.not_found")
}
