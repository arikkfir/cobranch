package mcpserver

import (
	"context"
	"encoding/json"
	"maps"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/modelcontextprotocol/go-sdk/mcp"

	"cobranch.dev/internal/adapters/postgres/postgrestest"
	"cobranch.dev/internal/adapters/rest"
	"cobranch.dev/internal/adapters/server"
	"cobranch.dev/internal/adapters/stacktest"
)

// TestMain runs the package's tests, then drops the template database the leak test copies.
func TestMain(m *testing.M) {
	os.Exit(postgrestest.Main(m))
}

// whispered is what every message for some says.
const whispered = "Between us: the merger closes on Friday"

// serveStack serves the REST API and the package's MCP server over s, and returns what connects a client as a user.
func serveStack(t *testing.T, s *stacktest.Stack) func(user uuid.UUID) *mcp.ClientSession {
	t.Helper()
	handler, err := sharedHandler("")
	if err != nil {
		t.Fatal(err)
	}
	api := httptest.NewServer(server.Authenticate("cobranch-session", s.Sessions, "", rest.NewHandler("v1", s.Sessions, s.Orgs, s.Repos, s.Code, s.Issues,
		s.Chats, s.Agents, s.Secrets, s.Mirrors, s.Publication, s.Artifacts, s.Overview, rest.WithTimeline(s.Timeline), rest.WithWebhooks(s.Webhooks))))
	t.Cleanup(api.Close)
	endpoint := httptest.NewServer(handler)
	t.Cleanup(endpoint.Close)
	return func(user uuid.UUID) *mcp.ClientSession {
		token := s.Token(t, user)
		restHosts.Store("Bearer "+token, api.Listener.Addr().String())
		return connect(t, endpoint.URL, token)
	}
}

// answerOf is what tool answers session with args, as text; it fails the test when the tool fails.
func answerOf(t *testing.T, session *mcp.ClientSession, tool string, args map[string]any) string {
	t.Helper()
	got, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: tool, Arguments: args})
	if err != nil {
		t.Fatalf("%s: %v", tool, err)
	}
	text, ok := got.Content[0].(*mcp.TextContent)
	if !ok || got.IsError {
		t.Fatalf("%s: %+v, want its answer", tool, got.Content[0])
	}
	return text.Text
}

// TestMessagesForSomeLeaveNoTrace checks that the tools that list what is posted answer a message for some people alone
// to those it names, and to nobody else, an organization's Owner included; and that the events a session waits on, the
// organization's and the repository's, carry none to anyone, its poster included.
func TestMessagesForSomeLeaveNoTrace(t *testing.T) {
	t.Parallel()
	s := stacktest.New(t)
	s.PushCode(t)
	sessionOf := serveStack(t, s)
	owner, poster, reader := sessionOf(stacktest.Olivia), sessionOf(stacktest.Max), sessionOf(stacktest.Gwen)
	issue, branch := map[string]any{"org": "acme", "number": 2}, map[string]any{"org": "acme", "repo": "website", "branch": "feature"}
	with := func(args map[string]any, more ...any) map[string]any {
		all := maps.Clone(args)
		for i := 0; i < len(more); i += 2 {
			all[more[i].(string)] = more[i+1]
		}
		return all
	}
	const posted = `"kind":"message.posted"`
	type eventsWait struct {
		session *mcp.ClientSession
		tool    string
		args    map[string]any
		cursor  string
	}
	events := map[string]any{"org": "acme", "kind": []string{"message.posted"}}
	waits := []eventsWait{{session: owner, tool: "list_organization_webhook_events", args: events},
		{session: poster, tool: "list_repository_webhook_events", args: with(events, "repo", "website")}}
	for i, wait := range waits {
		var now struct{ Cursor string }
		if err := json.Unmarshal([]byte(answerOf(t, wait.session, wait.tool, wait.args)), &now); err != nil || now.Cursor == "" {
			t.Fatalf("%s: cursor %q, %v", wait.tool, now.Cursor, err)
		}
		waits[i].cursor = now.Cursor
	}
	for tool, args := range map[string]map[string]any{"start_issue_thread": issue, "start_branch_thread": branch} {
		answerOf(t, poster, tool, with(args, "body", whispered, "readerIDs", []string{stacktest.Gwen.String()}))
		answerOf(t, poster, tool, with(args, "body", "For everyone"))
	}
	for _, read := range []struct {
		tool string
		args map[string]any
	}{
		{"list_issue_timeline", issue}, {"list_issue_threads", issue}, {"list_issue_chat_updates", with(issue, "updatesCursor", "0")},
		{"list_branch_timeline", branch}, {"list_branch_threads", branch}, {"list_branch_chat_updates", with(branch, "updatesCursor", "0")},
	} {
		for name, session := range map[string]*mcp.ClientSession{"owner": owner, "reader": reader} {
			got := answerOf(t, session, read.tool, read.args)
			if !strings.Contains(got, "For everyone") || strings.Contains(got, whispered) != (name == "reader") {
				t.Errorf("%s answers the %s %s, want the message for the reader alone", read.tool, name, got)
			}
		}
	}
	for _, wait := range waits {
		var got string
		// An event is answered once every transaction older than its own has ended, those of other packages' tests too.
		for deadline := time.Now().Add(30 * time.Second); strings.Count(got, posted) < 2 && time.Now().Before(deadline); {
			got = answerOf(t, wait.session, wait.tool, with(wait.args, "cursor", wait.cursor, "waitSeconds", 5))
		}
		if count := strings.Count(got, posted); count != 2 {
			t.Errorf("%s answers %d messages, want the 2 for everyone: %s", wait.tool, count, got)
		}
	}
}
