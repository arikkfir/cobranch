package graphql

import (
	"strings"
	"testing"

	"cobranch.dev/internal/services/auth"
)

// withIssue creates Acme's first issue, ACME-1, of website, which Max develops, and whose chat the fixture's chats'
// store knows.
func withIssue(t *testing.T, f *orgFixture) {
	t.Helper()
	f.store.Grant(f.max.User.ID, auth.RoleDeveloper, auth.ScopeRepository, f.website.ID)
	if body := f.query(&f.olivia, `mutation { createIssue(organizationID: "`+f.acme.ID.String()+`", input: {title: "Safari", repositoryID: "`+f.website.ID.String()+`"}) { identifier } }`); !strings.Contains(body, `"ACME-1"`) {
		t.Fatal(body)
	}
}

func TestIssueChats(t *testing.T) {
	const target = `organizationID: "{org}", number: 1`
	steps := []chatStep{
		{name: "a Member comments", viewer: maxim,
			document: `mutation { startIssueChatThread(` + target + `, input: {body: "Seen in *Safari* too"}) { id anchor { path } startedBy { displayName } messages { html } } }`,
			want:     []string{`"anchor":null,"startedBy":{"displayName":"Max"}`, `\u003cem\u003eSafari\u003c/em\u003e`}},
		{name: "a comment points at no file", viewer: maxim,
			document: `mutation { startIssueChatThread(` + target + `, input: {body: "Here", anchor: {sha: "` + shaOf("c") + `", path: "a", startLine: 1, endLine: 1}}) { id } }`,
			wantCode: badUserInput, wantReason: "anchor.not_allowed"},
		{name: "an Owner replies", viewer: olivia,
			document: `mutation { postIssueChatMessage(` + target + `, threadID: "{thread}", input: {body: "On it"}) { id threadID author { displayName } } }`,
			want:     []string{`"threadID":"{thread}","author":{"displayName":"Olivia"}`}},
		{name: "a Member may not delete the Owner's reply", viewer: maxim,
			document: `mutation { deleteIssueChatMessage(` + target + `, threadID: "{thread}", messageID: "{message}") }`, wantCode: forbidden},
		{name: "the Owner edits her reply", viewer: olivia,
			document: `mutation { editIssueChatMessage(` + target + `, threadID: "{thread}", messageID: "{message}", body: "On it, today", expectedVersion: 1) { body version } }`,
			want:     []string{`"body":"On it, today","version":2`}},
		{name: "the Owner resolves the Member's thread", viewer: olivia,
			document: `mutation { resolveIssueChatThread(` + target + `, threadID: "{thread}", resolved: true) { resolvedBy { displayName } } }`,
			want:     []string{`"resolvedBy":{"displayName":"Olivia"}`}},
		{name: "the Owner deletes her reply", viewer: olivia,
			document: `mutation { deleteIssueChatMessage(` + target + `, threadID: "{thread}", messageID: "{message}") }`, want: []string{`{"data":{"deleteIssueChatMessage":true}}`}},
		{name: "an outsider finds no issue", viewer: nia,
			document: `mutation { startIssueChatThread(` + target + `, input: {body: "Hi"}) { id } }`, wantCode: notFound, wantReason: "issue.not_found"},
		{name: "no such issue", viewer: maxim,
			document: `mutation { startIssueChatThread(organizationID: "{org}", number: 2, input: {body: "Hi"}) { id } }`, wantCode: notFound, wantReason: "issue.not_found"},
	}
	f := newOrgFixture()
	withIssue(t, f)
	var ids chatIDs
	for _, s := range steps {
		s.run(t, f, &ids)
	}
}
