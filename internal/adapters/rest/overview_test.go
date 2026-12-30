package rest

import (
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/adapters/rest/reposapi"
	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/overview"
)

// onOverview is a path with Acme's figures: 3 tasks and $1.75 on 2 November, how these stand, website's, Scout's and
// job build's shares of them, and its counts.
func onOverview(path string) func(*orgFixture) string {
	return func(f *orgFixture) string {
		f.overviewStore.Overviews[f.acme.ID] = overview.Overview{MemberCount: 2, AgentCount: 2, Issues: &overview.Issues{OpenCount: 5, OpenedCount: 1}, ReadyBranches: 1, BlockedBranches: 1, MovingBranches: 3,
			WorkingAgents: 1, QueuedTasks: 2,
			Days: []overview.Day{{Date: time.Date(2026, 11, 2, 0, 0, 0, 0, time.UTC), Figures: overview.Figures{TaskCount: 3, Spend: 1_750_000, JobMinutes: 12, JobRunCount: 2}}},
			ByRepository: []overview.RepositoryFigures{{RepoID: f.website.ID, RepoSlug: "website", CommitCount: 4, MergedBranchCount: 1,
				Figures: overview.Figures{TaskCount: 1, Spend: 1_500_000, JobMinutes: 12, JobRunCount: 2}}},
			Outcomes: agents.TaskOutcomes{SucceededCount: 1, FailedCount: 1, CappedCount: 1, ActiveCount: 1},
			ByAgent:  []overview.AgentFigures{{Agent: agents.Principal{ID: f.scout.ID, DisplayName: "Scout"}, TaskCount: 3, Spend: 1_750_000}},
			ByJob:    []overview.JobFigures{{RepoSlug: "website", Name: "build", Minutes: 12, RunCount: 2}}}
		return path
	}
}

// overviewDays is the overview of three days, of which onOverview's figures are.
const overviewDays = "/v1/orgs/acme/overview?from=2026-11-01&to=2026-11-03&zone=Asia/Jerusalem"

func TestOrganizationOverview(t *testing.T) {
	t.Parallel()
	runOrgCases(t, []orgCase{
		{name: "every day of the period, in its zone", viewer: olivia, method: "GET", path: onOverview(overviewDays), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				got := decode[orgsapi.OrganizationOverview](t, body)
				if got.From != "2026-11-01" || got.To != "2026-11-03" || got.Zone != "Asia/Jerusalem" || len(got.Days) != 3 ||
					got.Days[1] != (orgsapi.OverviewDay{Date: "2026-11-02", Tasks: 3, SpentUSD: "1.75", JobMinutes: 12, Jobs: 2}) || got.Days[0].SpentUSD != "0.00" {
					t.Fatalf("overview = %s", body)
				}
				if got.Totals != (orgsapi.OverviewFigures{Tasks: 3, SpentUSD: "1.75", JobMinutes: 12, Jobs: 2}) || got.Members != 2 || got.Repositories != 1 ||
					got.ReadyBranches != 1 || got.BlockedBranches != 1 || got.MovingBranches != 3 || got.WorkingAgents != 1 || got.QueuedTasks != 2 ||
					got.Issues == nil || *got.Issues != (orgsapi.OverviewIssues{OpenCount: 5, OpenedCount: 1}) {
					t.Errorf("overview = %s", body)
				}
				want := orgsapi.OverviewRepository{Repository: "website", Commits: 4, Merged: 1, Tasks: 1, SpentUSD: "1.50", JobMinutes: 12, Jobs: 2}
				if len(got.ByRepository) != 1 || got.ByRepository[0] != want {
					t.Errorf("by repository = %+v, want %+v", got.ByRepository, want)
				}
			}},
		{name: "this month so far in UTC by default", viewer: maxim, method: "GET", path: onOverview("/v1/orgs/acme/overview"), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				got := decode[orgsapi.OrganizationOverview](t, body)
				last, err := time.Parse("2006-01-02", got.To)
				if err != nil {
					t.Fatalf("overview = %s: %v", body, err)
				}
				// The handler read the clock before this check did: its today is this one or, across midnight, the day before.
				now := time.Now().UTC()
				today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
				if !last.Equal(today) && !last.Equal(today.AddDate(0, 0, -1)) {
					t.Errorf("to = %s, want today in UTC", got.To)
				}
				if got.Zone != "UTC" || got.From != last.Format("2006-01")+"-01" || len(got.Days) != last.Day() || got.ByRepository == nil || got.ByAgent == nil || got.ByJob == nil {
					t.Errorf("overview = %s", body)
				}
			}},
		{name: "what the caller holds", viewer: olivia, method: "GET", path: onOverview(overviewDays), wantStatus: 304,
			headerFor: func(f *orgFixture) http.Header { return held(olivia, onOverview(overviewDays))(f) }},
		{name: "what the caller held before the figures changed", viewer: olivia, method: "GET", path: fixed(overviewDays), wantStatus: 200,
			headerFor: func(f *orgFixture) http.Header {
				h := held(olivia, fixed(overviewDays))(f)
				onOverview(overviewDays)(f)
				return h
			}},
		{name: "a period longer than a quarter", viewer: olivia, method: "GET", path: fixed("/v1/orgs/acme/overview?from=2026-08-01&to=2026-12-01"),
			wantStatus: 400, wantCode: "overview.period_invalid"},
		{name: "a zone that isn't one", viewer: olivia, method: "GET", path: fixed(overviewDays + "/Mars"), wantStatus: 400, wantCode: "overview.zone_invalid"},
		{name: "as an outsider", viewer: nia, method: "GET", path: fixed(overviewDays), wantStatus: 404, wantCode: "organization.not_found"},
	})
}

// TestOrganizationOverviewShares checks how the period's tasks went, and its shares by agent and by job.
func TestOrganizationOverviewShares(t *testing.T) {
	t.Parallel()
	runOrgCases(t, []orgCase{
		{name: "of a period with tasks and runs", viewer: olivia, method: "GET", path: onOverview(overviewDays), wantStatus: 200,
			check: func(t *testing.T, f *orgFixture, body []byte) {
				got := decode[orgsapi.OrganizationOverview](t, body)
				if got.Outcomes != (commonapi.TaskOutcomes{SucceededCount: 1, FailedCount: 1, CappedCount: 1, ActiveCount: 1}) ||
					len(got.ByAgent) != 1 || got.ByAgent[0].Agent.Id != f.scout.ID || got.ByAgent[0].Tasks != 3 || got.ByAgent[0].SpentUSD != "1.75" ||
					!slices.Equal(got.ByJob, []orgsapi.OverviewJob{{Repository: "website", Name: "build", JobMinutes: 12, Jobs: 2}}) {
					t.Errorf("overview = %s", body)
				}
			}},
		{name: "of one where nothing happened yet", viewer: olivia, method: "GET", path: fixed(overviewDays), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				if got := decode[orgsapi.OrganizationOverview](t, body); got.ByAgent == nil || got.ByJob == nil || got.Outcomes != (commonapi.TaskOutcomes{}) {
					t.Errorf("overview = %s, want empty lists", body)
				}
			}},
	})
}

// justNow is when a branch of the fixtures moved, the same for each request of a case.
var justNow = time.Now().Truncate(time.Microsecond)

// onFigures is a path with website's figures: main live in production and rolling out in demo, feature/login moved just
// now, and 3 commits of Olivia's and 2 of an agent's on 2 November.
func onFigures(path string) func(*orgFixture) string {
	return func(f *orgFixture) string {
		since, pushToLive := time.Date(2026, 11, 2, 14, 20, 0, 0, time.UTC), 42*time.Minute
		idOf := func(name string) uuid.UUID { return uuid.NewSHA1(uuid.Nil, []byte(name)) }
		target := func(name string) code.Principal { return code.Principal{ID: idOf("target " + name), DisplayName: name} }
		f.overviewStore.Standings[f.website.ID] = overview.RepositoryStanding{Repo: "website", RunningRunCount: 2,
			Issues: &overview.RepositoryIssues{OpenCount: 6, BlockedCount: 1},
			Main: overview.Main{Commit: shaOf("c"), Environments: []overview.MainEnvironment{
				{ID: idOf("demo"), Target: target("demo"), Commit: shaOf("b"), Health: code.Progressing},
				{ID: idOf("production"), Target: target("production"), Commit: shaOf("c"), HeldSince: &since, Health: code.Healthy,
					Delivery: &overview.MainDelivery{Number: 28, Kind: code.DeliverCommit, State: code.DeliverySucceeded, Commit: shaOf("c"), EndedAt: &since}}}}}
		f.overviewStore.Statistics[f.website.ID] = overview.RepositoryStatistics{MergedBranchCount: 31, PushToLive: &pushToLive, GitDataBytes: 84 << 20,
			Runs: overview.Outcomes{SuccessCount: 1053, FailureCount: 67}, Deliveries: overview.Outcomes{SuccessCount: 27, FailureCount: 1},
			Facts: &code.RepositoryFacts{Commit: shaOf("c"), Languages: []code.Language{{Name: "Go", Bytes: 7100}, {Name: "SQL", Bytes: 800}},
				Licenses: []code.License{{Path: "COPYING"}, {Path: "LICENSE", SPDXID: "MIT"}}, History: code.History{CommitCount: 1284, FirstCommitAt: since},
				LatestTag: &code.LatestTag{Name: "v0.0.2", CreatedAt: since}}}
		f.codeStore.UpdateBranch(f.website.ID, "feature/login", func(b *code.Branch) { b.UpdatedAt = justNow })
		day := time.Date(2026, 11, 2, 0, 0, 0, 0, time.UTC)
		f.overviewStore.Authors[f.website.ID] = []overview.AuthorDay{
			{Date: day, Key: "olivia", Kind: auth.KindUser, Principal: &code.Principal{ID: f.olivia.User.ID, DisplayName: "Olivia"}, CommitCount: 3, LatestAt: day},
			{Date: day, Key: "scout", Kind: auth.KindAgent, Principal: &code.Principal{ID: f.scout.ID, DisplayName: "Scout"}, CommitCount: 2, LatestAt: day}}
		return path
	}
}

func TestRepositoryStanding(t *testing.T) {
	t.Parallel()
	const standing = "/v1/orgs/acme/repos/website/standing"
	runOrgCases(t, []orgCase{
		{name: "where main runs, and what is open", viewer: olivia, method: "GET", path: onFigures(standing), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				got := decode[commonapi.RepositoryStanding](t, body)
				if got.Main.State != commonapi.LivenessDelivering || got.Main.Commit == nil || *got.Main.Commit != shaOf("c") || len(got.Main.Environments) != 2 {
					t.Fatalf("standing = %s", body)
				}
				demo, production := got.Main.Environments[0], got.Main.Environments[1]
				if demo.State != commonapi.LivenessDelivering || demo.Since != nil || demo.Delivery != nil || production.State != commonapi.LivenessLive || production.Target.DisplayName != "production" ||
					production.Since == nil || production.Delivery == nil || production.Delivery.Number != 28 || production.Delivery.State != "succeeded" {
					t.Errorf("standing = %s", body)
				}
				if b := got.Branches; b.OpenCount != 2 || b.BlockedCount != 1 || b.MovingCount != 1 || b.NeedsViewerCount == nil || *b.NeedsViewerCount != 1 || b.QueuedCount == nil || *b.QueuedCount != 0 {
					t.Errorf("standing = %s", body)
				}
				if len(got.Moving) != 1 || got.Moving[0].Name != "feature/login" || got.Moving[0].Repository != "website" || got.Moving[0].Status != commonapi.BranchStatusProcessing ||
					got.Moving[0].Author == nil || len(got.People) != 1 || got.People[0] != *got.Moving[0].Author {
					t.Errorf("standing = %s", body)
				}
				if got.Main.LiveSince != nil || got.RunningRunCount != 2 || got.Issues == nil || *got.Issues != (commonapi.RepositoryIssueCounts{OpenCount: 6, BlockedCount: 1}) {
					t.Errorf("standing = %s", body)
				}
			}},
		{name: "of a repository nothing was pushed to", viewer: olivia, method: "GET", path: fixed(standing), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				got := decode[commonapi.RepositoryStanding](t, body)
				if got.Main.State != commonapi.LivenessUndelivered || got.Main.Commit != nil || !strings.Contains(string(body), `"environments":[]`) {
					t.Errorf("standing = %s", body)
				}
			}},
		{name: "what the caller holds", viewer: olivia, method: "GET", path: onFigures(standing), wantStatus: 304,
			headerFor: func(f *orgFixture) http.Header { return held(olivia, onFigures(standing))(f) }},
		{name: "as an outsider", viewer: nia, method: "GET", path: fixed(standing), wantStatus: 404, wantCode: "repository.not_found"},
	})
}

func TestRepositoryStatistics(t *testing.T) {
	t.Parallel()
	const days = "/v1/orgs/acme/repos/website/statistics?from=2026-11-01&to=2026-11-03"
	runOrgCases(t, []orgCase{
		{name: "every day of the period, and who wrote its commits", viewer: olivia, method: "GET", path: onFigures(days), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				got := decode[reposapi.RepositoryStatistics](t, body)
				if got.From != "2026-11-01" || got.To != "2026-11-03" || got.Zone != "UTC" || !slices.Equal(got.Days,
					[]reposapi.CommitDay{{Date: "2026-11-01"}, {Date: "2026-11-02", PeopleCommitCount: 3, AgentCommitCount: 2}, {Date: "2026-11-03"}}) {
					t.Fatalf("statistics = %s", body)
				}
				if got.MergedBranchCount != 31 || got.PushToLiveSeconds == nil || *got.PushToLiveSeconds != 2520 || got.Runs != (reposapi.Outcomes{SuccessCount: 1053, FailureCount: 67}) ||
					got.Deliveries != (reposapi.Outcomes{SuccessCount: 27, FailureCount: 1}) || got.GitDataBytes != 84<<20 {
					t.Errorf("statistics = %s", body)
				}
				if got.People.Count != 1 || got.People.Latest[0].DisplayName != "Olivia" || got.Agents.Count != 1 || got.Agents.Latest[0].DisplayName != "Scout" {
					t.Errorf("statistics = %s", body)
				}
				if want := `"facts":{"commit":"` + shaOf("c") + `","commitCount":1284,"firstCommitAt":"2026-11-02T14:20:00Z",` +
					`"languages":[{"bytes":7100,"name":"Go"},{"bytes":800,"name":"SQL"}],"latestTag":{"createdAt":"2026-11-02T14:20:00Z","name":"v0.0.2"},` +
					`"licenses":[{"path":"COPYING"},{"path":"LICENSE","spdxID":"MIT"}]}`; !strings.Contains(string(body), want) {
					t.Errorf("statistics = %s, want %s in it", body, want)
				}
			}},
		{name: "the last 30 days by default, with nothing in them", viewer: olivia, method: "GET", path: fixed("/v1/orgs/acme/repos/website/statistics"), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				got := decode[reposapi.RepositoryStatistics](t, body)
				if len(got.Days) != 30 || got.Days[29].Date != got.To || got.PushToLiveSeconds != nil || got.People.Latest == nil || got.Facts != nil {
					t.Errorf("statistics = %s", body)
				}
			}},
		{name: "what the caller holds", viewer: olivia, method: "GET", path: onFigures(days), wantStatus: 304,
			headerFor: func(f *orgFixture) http.Header { return held(olivia, onFigures(days))(f) }},
		{name: "a period longer than a quarter", viewer: olivia, method: "GET", path: fixed("/v1/orgs/acme/repos/website/statistics?from=2026-08-01&to=2026-12-01"),
			wantStatus: 400, wantCode: "overview.period_invalid"},
		{name: "as an outsider", viewer: nia, method: "GET", path: fixed(days), wantStatus: 404, wantCode: "repository.not_found"},
	})
}
