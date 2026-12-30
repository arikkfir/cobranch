package rest

import (
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
)

// landedAt is when website's main came to commit c in landedFeature.
var landedAt = time.Date(2026, 12, 29, 9, 0, 0, 0, time.UTC)

// landedFeature is withPartOf with website's commit c, main's head, brought by feature, which Maxim merged into main with
// b, Olivia having approved it, and which went live an hour later.
func landedFeature(viewer func(f *orgFixture) *auth.Authentication) func(f *orgFixture) *auth.Authentication {
	return withPartOf(func(f *orgFixture) *auth.Authentication {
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

// wantLanding checks that the commit that commitOf finds in the answer says how it came into main, and names these issues
// with both its branch and its landing's.
func wantLanding(commitOf func(t *testing.T, body []byte) commonapi.Commit, identifiers ...string) func(t *testing.T, f *orgFixture, body []byte) {
	return func(t *testing.T, f *orgFixture, body []byte) {
		c := commitOf(t, body)
		if c.Branch == nil || c.Landing == nil || c.Landing.Branch == nil {
			t.Fatalf("commit = %s, want its branch and its landing's", body)
		}
		l := *c.Landing
		if !l.At.Equal(landedAt) || l.By == nil || l.By.Id != f.max.User.ID || l.CommitSHA != shaOf("c") || l.CommitCount != 2 || l.LiveSince == nil || !l.LiveSince.Equal(landedAt.Add(time.Hour)) ||
			len(l.Approvals) != 1 || l.Approvals[0].By.Id != f.olivia.User.ID || !l.Approvals[0].At.Equal(landedAt.Add(-time.Hour)) {
			t.Errorf("landing = %+v, want Max's merge of two commits, approved by Olivia and live", l)
		}
		for _, b := range []*commonapi.CommitBranch{c.Branch, l.Branch} {
			if b.Number != 7 || b.Name != "feature" || b.Issues == nil || len(*b.Issues) != len(identifiers) {
				t.Fatalf("branch = %+v, want feature, number 7, with issues %v", b, identifiers)
			}
			for i, identifier := range identifiers {
				if (*b.Issues)[i].Identifier != identifier {
					t.Errorf("issue %d of the branch = %+v, want %s", i, (*b.Issues)[i], identifier)
				}
			}
		}
	}
}

// TestCommitLandingAPI checks that a commit read by itself, in a history and in a blame says how it came into main, with
// the issues of its branch that its reader reads, and a directory's latest commits and a branch's head say neither.
func TestCommitLandingAPI(t *testing.T) {
	t.Parallel()
	const website = "/v1/orgs/acme/repos/website"
	itself := func(t *testing.T, body []byte) commonapi.Commit { return decode[commonapi.Commit](t, body) }
	first := func(t *testing.T, body []byte) commonapi.Commit { return decode[commitPage](t, body).Commits[0] }
	commit := fixed(website + "/commits/" + shaOf("c"))
	runOrgCases(t, []orgCase{
		{name: "a commit", viewer: landedFeature(olivia), method: http.MethodGet, path: commit, wantStatus: 200, check: wantLanding(itself, "ACME-1", "ACME-3")},
		{name: "a history", viewer: landedFeature(olivia), method: http.MethodGet, path: fixed(website + "/commits"), wantStatus: 200, check: wantLanding(first, "ACME-1", "ACME-3")},
		{name: "a blame", viewer: landedFeature(olivia), method: http.MethodGet, path: fixed(website + "/blame?path=README.md"), wantStatus: 200, check: wantLanding(first, "ACME-1", "ACME-3")},
		{name: "a visitor, to whom the issues of public repositories alone are open", viewer: landedFeature(nia), method: http.MethodGet, path: commit, before: publicWebsite, wantStatus: 200,
			check: wantLanding(itself, "ACME-1")},
		{name: "a reader of no issues", viewer: landedFeature(oliviaToken("repo.read")), method: http.MethodGet, path: commit, wantStatus: 200, check: wantLanding(itself)},
		{name: "a commit that main doesn't hold", viewer: landedFeature(olivia), method: http.MethodGet, path: fixed(website + "/commits/" + shaOf("f")), before: publicWebsite, wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				if c := decode[commonapi.Commit](t, body); c.Landing != nil {
					t.Errorf("commit = %s, want no landing", body)
				}
			}},
		{name: "a branch's head", viewer: landedFeature(olivia), method: http.MethodGet, path: fixed(website + "/branches/main"), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				if c := decode[commonapi.Branch](t, body).Commit; c == nil || c.Landing != nil {
					t.Errorf("branch = %s, want its head without a landing", body)
				}
			}},
	})
}
