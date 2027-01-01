package graphql

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"cobranch.dev/internal/adapters/stacktest"
)

// TestVisitorsPostInNoChat checks that a visitor, and someone signed in who belongs to neither organization, post in no
// chat through the API, and aren't told of the task that a message they read asked an agent for.
func TestVisitorsPostInNoChat(t *testing.T) {
	t.Parallel()
	s := newLeakStack(t)
	thread, _ := s.BranchThread(t, stacktest.Website, "feature")
	const issueThread = `"00000000-0000-7000-8000-00000000d501"`
	branch := `repositoryID: ` + websiteID + `, branch: "feature"`
	issue := `organizationID: ` + acmeID + `, number: 2`
	for _, caller := range []string{"anyone", "nia"} {
		t.Run(caller, func(t *testing.T) {
			s.checkChanges(t, caller, []string{
				`startChatThread(` + branch + `, input: {body: "Spam"}) { id }`,
				`postChatMessage(` + branch + `, threadID: "` + thread.String() + `", input: {body: "Spam"}) { id }`,
				`resolveChatThread(` + branch + `, threadID: "` + thread.String() + `", resolved: true) { id }`,
				`startIssueChatThread(` + issue + `, input: {body: "Spam"}) { id }`,
				`postIssueChatMessage(` + issue + `, threadID: ` + issueThread + `, input: {body: "Spam"}) { id }`,
				`resolveIssueChatThread(` + issue + `, threadID: ` + issueThread + `, resolved: true) { id }`,
				`deleteIssueChatMessage(` + issue + `, threadID: ` + issueThread + `, messageID: "00000000-0000-7000-8000-00000000d511")`,
			})
		})
	}
	t.Run("a member alone reads the task a message asked for", func(t *testing.T) {
		document := website(`timeline(branch: "feature", types: [MESSAGE]) { entries { thread { messages { body askedTaskID } } } }`)
		for caller, asks := range map[string]bool{"anyone": false, "nia": false, "max": true} {
			got := s.query(t, caller, document)
			message := []string{"organization", "repository", "timeline", "entries", "0", "thread", "messages", "0"}
			if len(got.Errors) > 0 || lookup(got.Data, append(message, "body")...) == nil || (lookup(got.Data, append(message, "askedTaskID")...) != nil) != asks {
				t.Errorf("%s: %+v, want the task shown: %t", caller, got, asks)
			}
		}
	})
}

// checkSubscription subscribes to subscription as caller, named in tokens or anyone without a credential, and checks
// that the server sends a message that holds want before any that isn't an update.
func (s *leakStack) checkSubscription(t *testing.T, caller, subscription, want string) {
	t.Helper()
	// An activity's update waits for every older transaction of the server, those of other packages' tests too.
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	srv := httptest.NewServer(s.handler)
	defer srv.Close()
	header := http.Header{}
	if token, ok := s.tokens[caller]; ok {
		header.Set("Authorization", "Bearer "+token)
	}
	conn, err := dialWSWith(ctx, "ws"+strings.TrimPrefix(srv.URL, "http"), header)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.CloseNow() }() // the check is done with it
	c := &wsClient{t: t, ctx: ctx, conn: conn}
	c.subscribe(`subscription { ` + subscription + ` }`)
	for m := c.read(); !strings.Contains(string(m.Payload), want); m = c.read() {
		if m.Type != "next" {
			t.Errorf("%s: %s: message %s %s, want %s", caller, subscription, m.Type, m.Payload, want)
			return
		}
	}
}
