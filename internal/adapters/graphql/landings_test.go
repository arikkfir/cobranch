package graphql

import (
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
)

// landedAt is when website's main came to commit c in landedFeature.
var landedAt = time.Date(2026, 12, 29, 9, 0, 0, 0, time.UTC)

// landedFeature is withLinks with website's commit c, main's head, brought by feature, which Maxim merged into main with
// b, Olivia having approved it, and which went live an hour later.
func landedFeature(viewer func(f *orgFixture) *auth.Authentication) func(f *orgFixture) *auth.Authentication {
	return withLinks(func(f *orgFixture) *auth.Authentication {
		branch, landingPushID := &code.CommitBranch{Number: 7, Name: "feature"}, uuid.New()
		for id, b := range f.issueStore.Live {
			if b.Repository.ID == f.website.ID && b.Name == "feature" {
				branch.ID = id
			}
		}
		c := f.codeStore.Commits[f.website.ID][shaOf("c")]
		c.Branch, c.LandingPushID = branch, landingPushID
		f.codeStore.Commits[f.website.ID][shaOf("c")] = c
		f.codeStore.Landed[landingPushID] = code.LandingFacts{PushID: landingPushID, At: landedAt, CommitSHA: shaOf("c"), CommitCount: 2,
			By: &code.Actor{ID: f.max.User.ID, DisplayName: "Max", Kind: "user"},
			Merges: []code.MergedHead{{SHA: shaOf("c"), Branch: branch, LiveSince: new(landedAt.Add(time.Hour)), Reviews: []code.Review{{State: code.ReviewApproved,
				SubmittedAt: landedAt.Add(-time.Hour), ReviewerKind: auth.KindUser, Reviewer: &code.Principal{ID: f.olivia.User.ID, DisplayName: "Olivia"}}}}}}
		return viewer(f)
	})
}

// TestCommitLandingQueries checks that a commit read by itself, in a history and in a blame says how it came into main,
// with the issues of its branch that its reader reads, and that a branch's head says neither.
func TestCommitLandingQueries(t *testing.T) {
	const branch = `{"number":7,"name":"feature","issues":[{"identifier":"ACME-1"}]}`
	const fields = `branch { number name issues { identifier } } landing { branch { number name issues { identifier } } }`
	landed := []string{`"branch":` + branch + `,"landing":{"branch":` + branch + `}`}
	repo := func(fields string) func(*orgFixture) string {
		return fixed(`{ organization(slug: "acme") { repository(slug: "website") { ` + fields + ` } } }`)
	}
	runOrgCases(t, []orgCase{
		{name: "how a commit came into main", viewer: landedFeature(olivia),
			document: repo(`commit(sha: "` + shaOf("c") + `") { landing { at by { displayName } commitSHA commitCount approvals { by { displayName } at } liveSince } }`),
			want: []string{`"landing":{"at":"2026-12-29T09:00:00Z","by":{"displayName":"Max"},"commitSHA":"` + shaOf("c") + `","commitCount":2,` +
				`"approvals":[{"by":{"displayName":"Olivia"},"at":"2026-12-29T08:00:00Z"}],"liveSince":"2026-12-29T10:00:00Z"}`}},
		{name: "a commit's branch and its issues", viewer: landedFeature(olivia), document: repo(`commit(sha: "` + shaOf("c") + `") { ` + fields + ` }`), want: landed},
		{name: "a history's", viewer: landedFeature(olivia), document: repo(`history(first: 1) { commits { ` + fields + ` } }`), want: landed},
		{name: "a blame's", viewer: landedFeature(olivia), document: repo(`blame(path: "README.md") { ranges { commit { ` + fields + ` } } }`), want: landed},
		{name: "a visitor, to whom the issues of public repositories are open", viewer: landedFeature(nia), document: publicWebsite(repo(`commit(sha: "` + shaOf("c") + `") { ` + fields + ` }`)), want: landed},
		{name: "a commit that main doesn't hold", viewer: landedFeature(olivia), document: publicWebsite(repo(`commit(sha: "` + shaOf("f") + `") { landing { at } }`)),
			want: []string{`"commit":{"landing":null}`}},
		{name: "a branch's head", viewer: landedFeature(olivia), document: repo(`branch(name: "main") { commit { branch { issues { identifier } } landing { at } } }`),
			want: []string{`"landing":null`}},
	})
}
