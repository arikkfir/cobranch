package rest

import (
	"net/http"
	"net/url"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/overview"
)

// onToday readies website's figures (onFigures), and an issue of website whose agent, Scout, asks Olivia something; and
// what she answered today.
func onToday(f *orgFixture) {
	onFigures("")(f)
	withIssues(olivia)(f)
	issue := &f.issueStore.Issues[0]
	issue.Assignee = &issues.Principal{ID: f.scout.ID, DisplayName: "Scout", IsAgent: true}
	f.issueStore.Drives = append(f.issueStore.Drives, issues.Drive{ID: uuid.New(), OrgID: f.acme.ID, IssueID: issue.ID, Agent: *issue.Assignee, State: issues.DriveNeedsYou, Needs: issues.NeedsAnswer, Version: 1})
	f.issueStore.Asked = map[uuid.UUID]string{issue.ID: "The old logo, or the new?"}
	f.overviewStore.AnsweredBy[f.olivia.User.ID] = overview.Answered{ReviewCount: 2, PlanCount: 1, QuestionCount: 3, MergedBranchCount: 4}
}

// landed has website's branch feature merge just now, at the head it has.
func landed(f *orgFixture) {
	f.codeStore.UpdateBranch(f.website.ID, "feature", func(b *code.Branch) {
		b.Status, b.Merge = code.StatusMerged, &code.Merge{Head: b.Head, By: &code.Principal{ID: f.olivia.User.ID}, At: justNow}
	})
}

// movingLines says each moving branch as "need repository name", its need "moves" when it waits for nobody.
func movingLines(branches []orgsapi.MovingBranch) []string {
	var lines []string
	for _, b := range branches {
		need := "moves"
		if b.Need != nil {
			need = string(*b.Need)
		}
		lines = append(lines, need+" "+b.Repository+" "+b.Branch.Name)
	}
	return lines
}

func TestOrganizationToday(t *testing.T) {
	t.Parallel()
	const today = "/v1/orgs/acme/today"
	runOrgCases(t, []orgCase{
		{name: "what moves, what waits, where main runs and what one answered", viewer: olivia, method: "GET", path: fixed(today + "?zone=Asia/Jerusalem"), before: onToday, wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				got := decode[orgsapi.OrganizationToday](t, body)
				if want := []string{"fix website feature", "moves website feature/login"}; !slices.Equal(movingLines(got.Moving.Branches), want) || got.Moving.Count != 2 || got.Moving.NeedsViewerCount != 1 || got.Moving.Branches[0].Issues == nil {
					t.Errorf("moving = %+v, want %q", got.Moving, want)
				}
				if got.Issues == nil || got.Issues.Count != 1 || got.Issues.Issues[0].Issue.Identifier != "ACME-1" || got.Issues.Issues[0].Question == nil || *got.Issues.Issues[0].Question != "The old logo, or the new?" {
					t.Errorf("issues = %+v, want ACME-1 with its question", got.Issues)
				}
				if len(got.Mains) != 2 || got.Mains[0].Main.State != commonapi.LivenessUndelivered || got.Mains[1].Repository != "website" || got.Mains[1].Main.State != commonapi.LivenessDelivering || got.Landed.Count != 0 || got.Landed.Branches == nil {
					t.Errorf("mains = %+v, landed = %+v; want docs undelivered, website delivering, and none landed", got.Mains, got.Landed)
				}
				if got.Answered != (orgsapi.Answered{ReviewCount: 2, PlanCount: 1, QuestionCount: 3, MergedBranchCount: 4}) {
					t.Errorf("answered = %+v", got.Answered)
				}
			}},
		{name: "what landed", viewer: olivia, method: "GET", path: fixed(today), before: landed, wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				if got := decode[orgsapi.OrganizationToday](t, body).Landed; got.Count != 1 || len(got.Branches) != 1 || got.Branches[0].Name != "feature" || got.Branches[0].Status != commonapi.BranchStatusMerged {
					t.Errorf("landed = %+v, want feature", got)
				}
			}},
		{name: "one principal's branches", viewer: olivia, method: "GET", path: func(f *orgFixture) string { return today + "?principal=" + f.max.User.ID.String() }, before: onToday, wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				if got := decode[orgsapi.OrganizationToday](t, body); got.Moving.Count != 0 || got.Moving.Branches == nil {
					t.Errorf("moving = %+v, want none of Max's", got.Moving)
				}
			}},
		{name: "a cursor nobody answered", viewer: olivia, method: "GET", path: fixed(today + "?cursor=x"), wantStatus: 400, wantCode: "cursor.invalid"},
		{name: "a zone that isn't one", viewer: olivia, method: "GET", path: fixed(today + "?zone=Mars/Olympus"), wantStatus: 400, wantCode: "overview.zone_invalid"},
		{name: "as an outsider", viewer: nia, method: "GET", path: fixed(today), wantStatus: 404, wantCode: "organization.not_found"},
	})
}

// TestTodayPages checks that Today's Link names the page after a full one, with what was asked for.
func TestTodayPages(t *testing.T) {
	t.Parallel()
	f := newOrgFixture(t)
	for i := range 51 {
		name := "wip/" + uuid.NewString()
		f.codeStore.SetBranch(f.website.ID, name, shaOf("c"))
		f.codeStore.UpdateBranch(f.website.ID, name, func(b *code.Branch) {
			b.Base, b.Status, b.UpdatedAt = "main", code.StatusProcessing, time.Now().Truncate(time.Microsecond).Add(-time.Duration(i)*time.Minute)
		})
	}
	viewer := olivia(f)
	first := f.call(viewer, http.MethodGet, "/v1/orgs/acme/today?zone=Asia/Jerusalem", "")
	link := first.Header().Get("Link")
	if first.Code != http.StatusOK || len(decode[orgsapi.OrganizationToday](t, first.Body.Bytes()).Moving.Branches) != 50 || len(link) < len(`<>; rel="next"`) {
		t.Fatalf("the first page = %d, Link %q; want 50 branches and a next page", first.Code, link)
	}
	query, err := url.ParseQuery(link[len("<?") : len(link)-len(`>; rel="next"`)])
	if err != nil || query.Get("zone") != "Asia/Jerusalem" {
		t.Fatalf("Link = %q, %v; want the zone asked for", link, err)
	}
	second := f.call(viewer, http.MethodGet, "/v1/orgs/acme/today?"+query.Encode(), "")
	if got := decode[orgsapi.OrganizationToday](t, second.Body.Bytes()).Moving; len(got.Branches) != 2 || got.Count != 52 || second.Header().Get("Link") != "" {
		t.Errorf("the second page = %d of %d, Link %q; want 2 of 52 and no next page", len(got.Branches), got.Count, second.Header().Get("Link"))
	}
}

func TestRepositoryStandings(t *testing.T) {
	t.Parallel()
	const standings = "/v1/orgs/acme/standings"
	listed := func(t *testing.T, body []byte) []orgsapi.ListedRepositoryStanding {
		t.Helper()
		return decode[struct {
			Repositories []orgsapi.ListedRepositoryStanding
		}](t, body).Repositories
	}
	runOrgCases(t, []orgCase{
		{name: "each repository the viewer reads", viewer: olivia, method: "GET", path: onFigures(standings), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				if got := listed(t, body); len(got) != 1 || got[0].Repository != "website" || got[0].Standing.Main.State != commonapi.LivenessDelivering || got[0].Standing.Branches.MovingCount != 1 ||
					got[0].Standing.Branches.NeedsViewerCount == nil {
					t.Errorf("standings = %s", body)
				}
			}},
		{name: "as a visitor, whom nothing waits for", method: "GET", path: onFigures(standings), before: pushedPublicWebsite, wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				if got := listed(t, body); len(got) != 1 || got[0].Standing.Branches.OpenCount != 2 || got[0].Standing.Branches.NeedsViewerCount != nil || got[0].Standing.Branches.QueuedCount != nil {
					t.Errorf("standings = %s", body)
				}
			}},
		{name: "as one who reads no repository", viewer: maxim, method: "GET", path: onFigures(standings), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				if got := listed(t, body); len(got) != 0 {
					t.Errorf("standings = %s, want none", body)
				}
			}},
		{name: "as an outsider", viewer: nia, method: "GET", path: fixed(standings), wantStatus: 404, wantCode: "organization.not_found"},
	})
}
