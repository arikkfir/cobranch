package rest

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	contract "cobranch.dev/api"
	"cobranch.dev/internal/services/auth"
)

// TestSunsets tests that the contract gives each deprecated operation the date that its answers' Sunset header says, as
// x-sunset: before that date, the check of the contract refuses to have the operation removed (ci/api-contract.sh).
func TestSunsets(t *testing.T) {
	t.Parallel()
	headers := map[string]string{"listBuiltInRoles": rolesSunset, "removeModel": catalogSunset, "getDeletedBranch": deletedBranchSunset,
		"listChatThreads": chatListsSunset, "listChatUpdates": chatListsSunset, "listArchivedChatThreads": chatListsSunset,
		"listArchivedChatUpdates": chatListsSunset, "listIssueChatThreads": chatListsSunset, "listIssueChatUpdates": chatListsSunset,
		"listIssueActivity": chatListsSunset}
	for _, conversation := range []string{"OrganizationConversation", "RepositoryConversation"} {
		for _, operation := range []string{"list%sThreads", "start%sThread", "get%sThread", "update%sThread", "post%sMessage", "get%sMessage",
			"edit%sMessage", "delete%sMessage", "list%sUpdates"} {
			headers[fmt.Sprintf(operation, conversation)] = chatListsSunset
		}
	}
	spec, err := contract.REST()
	if err != nil {
		t.Fatal(err)
	}
	for path, item := range spec.Paths.Map() {
		for method, op := range item.Operations() {
			if !op.Deprecated {
				continue
			}
			t.Run(op.OperationID, func(t *testing.T) {
				t.Parallel()
				at, err := http.ParseTime(headers[op.OperationID])
				if err != nil {
					t.Fatalf("%s %s is deprecated, and this test knows no Sunset header of it: %v", method, path, err)
				}
				if got, want := op.Extensions["x-sunset"], at.Format(time.DateOnly); got != want {
					t.Errorf("x-sunset is %v, and the answers' Sunset header says %s", got, want)
				}
			})
		}
	}
}

// TestOldListsAnnounceTheirEnd tests that each list an activity took the place of still answers, with the date it goes.
func TestOldListsAnnounceTheirEnd(t *testing.T) {
	t.Parallel()
	const branchPath, issueChatPath = "/v1/orgs/acme/repos/website/branches/feature%2Flogin", "/v1/orgs/acme/issues/7/chat"
	const eventsPath = "/v1/orgs/acme/issues/1/activity"
	announced := http.Header{"Deprecation": {chatListsDeprecation}, "Sunset": {chatListsSunset}}
	archivedPath := func(f *orgFixture) string {
		return "/v1/orgs/acme/repos/website/archived-branches/" + archivedLogin(t, f).String()
	}
	runOrgCases(t, []orgCase{
		{name: "a branch's threads", viewer: olivia, method: "GET", path: fixed(branchPath + "/chat"), wantStatus: 200, wantHeader: announced},
		{name: "a branch's updates", viewer: olivia, method: "GET", path: fixed(branchPath + "/chat/updates?updatesCursor=0"), wantStatus: 200, wantHeader: announced},
		{name: "an archived branch's threads", viewer: olivia, method: "GET", path: func(f *orgFixture) string { return archivedPath(f) + "/chat" },
			wantStatus: 200, wantHeader: announced},
		{name: "an archived branch's updates", viewer: olivia, method: "GET", path: func(f *orgFixture) string { return archivedPath(f) + "/chat/updates?updatesCursor=0" },
			wantStatus: 200, wantHeader: announced},
		{name: "an issue's threads", viewer: olivia, method: "GET", path: fixed(issueChatPath), wantStatus: 200, wantHeader: announced},
		{name: "an issue's updates", viewer: olivia, method: "GET", path: fixed(issueChatPath + "/updates?updatesCursor=0"), wantStatus: 200, wantHeader: announced},
		{name: "an issue's events", viewer: withIssues(maxim), method: "GET", path: fixed(eventsPath), wantStatus: 200, wantHeader: announced},
		{name: "an issue's events, still those the caller holds", viewer: withIssues(olivia), method: "GET", path: fixed(eventsPath), wantStatus: 304,
			headerFor: held(olivia, fixed(eventsPath)), wantHeader: announced},
	})
}

// TestOldConversationsAnnounceTheirEnd tests that the viewer's conversations about an organization and about a repository
// still answer, with the date they go, and that their conversation with an agent, which stays, names none.
func TestOldConversationsAnnounceTheirEnd(t *testing.T) {
	t.Parallel()
	const orgPath, repoPath = "/v1/orgs/acme/conversation", "/v1/orgs/acme/repos/website/conversation"
	announced := http.Header{"Deprecation": {chatListsDeprecation}, "Sunset": {chatListsSunset}}
	runOrgCases(t, []orgCase{
		{name: "an organization's", before: (*orgFixture).addConversations, viewer: olivia, method: "GET", path: fixed(orgPath), wantStatus: 200, wantHeader: announced},
		{name: "a thread started in it", before: (*orgFixture).addConversations, viewer: olivia, method: "POST", path: fixed(orgPath + "/threads"),
			body: `{"body":"Hi"}`, wantStatus: 201, wantHeader: announced},
		{name: "a thread it doesn't have", before: (*orgFixture).addConversations, viewer: olivia, method: "GET",
			path: fixed(orgPath + "/threads/" + flakyIssueID), wantStatus: 404, wantHeader: announced},
		{name: "a page that can't be read", viewer: olivia, method: "GET", path: fixed(orgPath + "?limit=many"), wantStatus: 400, wantHeader: announced},
		{name: "a message that can't be read", viewer: olivia, method: "POST", path: fixed(repoPath + "/threads"), body: `{`, wantStatus: 400, wantHeader: announced},
		{name: "nobody signed in", viewer: func(*orgFixture) *auth.Authentication { return nil }, method: "GET", path: fixed(repoPath), wantStatus: 401, wantHeader: announced},
		{name: "a repository's", before: (*orgFixture).addConversations, viewer: olivia, method: "GET", path: fixed(repoPath), wantStatus: 200, wantHeader: announced},
		{name: "an agent's", before: (*orgFixture).addConversations, viewer: olivia, method: "GET",
			path:       func(f *orgFixture) string { return "/v1/orgs/acme/agents/" + f.scout.ID.String() + "/conversation" },
			wantStatus: 200, wantHeader: http.Header{"Deprecation": nil, "Sunset": nil}},
	})
}
