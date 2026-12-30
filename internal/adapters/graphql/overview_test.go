package graphql

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/overview"
)

// onOverview is a document with Acme's figures: 3 tasks and $1.75 on 2 November, how these stand, website's, Scout's
// and job build's shares of them, and its counts.
func onOverview(document func(*orgFixture) string) func(*orgFixture) string {
	return func(f *orgFixture) string {
		f.overviewStore.Overviews[f.acme.ID] = overview.Overview{MemberCount: 2, AgentCount: 2, Issues: &overview.Issues{OpenCount: 5, OpenedCount: 1}, ReadyBranches: 1, BlockedBranches: 1, MovingBranches: 3,
			WorkingAgents: 1, QueuedTasks: 2,
			Days: []overview.Day{{Date: time.Date(2026, 11, 2, 0, 0, 0, 0, time.UTC), Figures: overview.Figures{TaskCount: 3, Spend: 1_750_000, JobMinutes: 12, JobRunCount: 2}}},
			ByRepository: []overview.RepositoryFigures{{RepoID: f.website.ID, RepoSlug: "website", CommitCount: 4, MergedBranchCount: 1,
				Figures: overview.Figures{TaskCount: 1, Spend: 1_500_000, JobMinutes: 12, JobRunCount: 2}}},
			Outcomes: agents.TaskOutcomes{SucceededCount: 1, FailedCount: 1, CappedCount: 1, ActiveCount: 1},
			ByAgent:  []overview.AgentFigures{{Agent: agents.Principal{ID: f.scout.ID, DisplayName: "Scout"}, TaskCount: 3, Spend: 1_750_000}},
			ByJob:    []overview.JobFigures{{RepoSlug: "website", Name: "build", Minutes: 12, RunCount: 2}}}
		return document(f)
	}
}

func TestOverviewQueries(t *testing.T) {
	figures := `tasks spentUSD jobMinutes jobs`
	ask := func(args string) func(*orgFixture) string {
		return ofAcme(`overview` + args + ` { from to zone members repositories agents issues { openCount openedCount } readyBranches blockedBranches movingBranches workingAgents ` +
			`queuedTasks totals { ` + figures + ` } days { date ` + figures + ` } byRepository { repository commits merged ` + figures + ` } ` +
			`outcomes { succeededCount failedCount cappedCount cancelledCount activeCount } byAgent { agent { displayName } tasks spentUSD } byJob { repository name jobMinutes jobs } }`)
	}
	days := `(from: "2026-11-01", to: "2026-11-03", zone: "Asia/Jerusalem")`
	runOrgCases(t, []orgCase{
		{name: "every day of the period, in its zone", viewer: olivia, document: onOverview(ask(days)),
			want: []string{`"from":"2026-11-01","to":"2026-11-03","zone":"Asia/Jerusalem","members":2,"repositories":1,"agents":2,"issues":{"openCount":5,"openedCount":1}`,
				`"readyBranches":1,"blockedBranches":1,"movingBranches":3,"workingAgents":1,"queuedTasks":2,"totals":{"tasks":3,"spentUSD":"1.75","jobMinutes":12,"jobs":2}`,
				`"days":[{"date":"2026-11-01","tasks":0,"spentUSD":"0.00","jobMinutes":0,"jobs":0},{"date":"2026-11-02","tasks":3,"spentUSD":"1.75","jobMinutes":12,"jobs":2},`,
				`"byRepository":[{"repository":"website","commits":4,"merged":1,"tasks":1,"spentUSD":"1.50","jobMinutes":12,"jobs":2}]`,
				`"outcomes":{"succeededCount":1,"failedCount":1,"cappedCount":1,"cancelledCount":0,"activeCount":1}`,
				`"byAgent":[{"agent":{"displayName":"Scout"},"tasks":3,"spentUSD":"1.75"}]`, `"byJob":[{"repository":"website","name":"build","jobMinutes":12,"jobs":2}]`}},
		{name: "a period longer than a quarter", viewer: olivia, document: ask(`(from: "2026-08-01", to: "2026-12-01")`), wantCode: "BAD_USER_INPUT",
			wantReason: "overview.period_invalid"},
		{name: "a zone that isn't one", viewer: olivia, document: ask(`(zone: "Mars/Olympus")`), wantCode: "BAD_USER_INPUT", wantReason: "overview.zone_invalid"},
		{name: "as an outsider", viewer: nia, document: ask(``), want: []string{`"organization":null`}},
	})
}

// justNow is when a branch of the fixtures moved, the same for each request of a case.
var justNow = time.Now().UTC().Truncate(time.Microsecond)

// onFigures is a document with website's figures: main live in production and rolling out in demo, feature/login moved
// just now, and 3 commits of Olivia's and 2 of an agent's on 2 November.
func onFigures(document func(*orgFixture) string) func(*orgFixture) string {
	return func(f *orgFixture) string {
		since, pushToLive := time.Date(2026, 11, 2, 14, 20, 0, 0, time.UTC), 42*time.Minute
		main, older := strings.Repeat("c", 40), strings.Repeat("b", 40)
		target := func(name string) code.Principal { return code.Principal{ID: uuid.New(), DisplayName: name} }
		f.overviewStore.Standings[f.website.ID] = overview.RepositoryStanding{Repo: "website", RunningRunCount: 2,
			Issues: &overview.RepositoryIssues{OpenCount: 6, BlockedCount: 1},
			Main: overview.Main{Commit: main, Environments: []overview.MainEnvironment{
				{ID: uuid.New(), Target: target("demo"), Commit: older, Health: code.Progressing},
				{ID: uuid.New(), Target: target("production"), Commit: main, HeldSince: &since, Health: code.Healthy,
					Delivery: &overview.MainDelivery{Number: 28, Kind: code.DeliverCommit, State: code.DeliverySucceeded, Commit: main, EndedAt: &since}}}}}
		f.overviewStore.Statistics[f.website.ID] = overview.RepositoryStatistics{MergedBranchCount: 31, PushToLive: &pushToLive, GitDataBytes: 84 << 20,
			Runs: overview.Outcomes{SuccessCount: 1053, FailureCount: 67}, Deliveries: overview.Outcomes{SuccessCount: 27, FailureCount: 1},
			Facts: &code.RepositoryFacts{Commit: main, Languages: []code.Language{{Name: "Go", Bytes: 7100}, {Name: "SQL", Bytes: 800}},
				Licenses: []code.License{{Path: "COPYING"}, {Path: "LICENSE", SPDXID: "MIT"}}, History: code.History{CommitCount: 1284, FirstCommitAt: since},
				LatestTag: &code.LatestTag{Name: "v0.0.2", CreatedAt: since}}}
		f.codeStore.UpdateBranch(f.website.ID, "feature/login", func(b *code.Branch) { b.UpdatedAt = justNow })
		day := time.Date(2026, 11, 2, 0, 0, 0, 0, time.UTC)
		f.overviewStore.Authors[f.website.ID] = []overview.AuthorDay{
			{Date: day, Key: "olivia", Kind: auth.KindUser, Principal: &code.Principal{ID: f.olivia.User.ID, DisplayName: "Olivia"}, CommitCount: 3, LatestAt: day},
			{Date: day, Key: "scout", Kind: auth.KindAgent, Principal: &code.Principal{ID: f.scout.ID, DisplayName: "Scout"}, CommitCount: 2, LatestAt: day}}
		return document(f)
	}
}

func TestRepositoryStandingQueries(t *testing.T) {
	ask := ofAcme(`repository(slug: "website") { standing { main { commit state liveSince environments { target { displayName } state commit since health paused ` +
		`delivery { number kind commit state endedAt } } } branches { openCount blockedCount movingCount needsViewerCount queuedCount } ` +
		`moving { repository name status author { displayName } } people { displayName } runningRunCount ` +
		`issues { openCount blockedCount } } }`)
	main, older := strings.Repeat("c", 40), strings.Repeat("b", 40)
	runOrgCases(t, []orgCase{
		{name: "where main runs, and what is open", viewer: olivia, document: onFigures(ask),
			want: []string{`"main":{"commit":"` + main + `","state":"DELIVERING","liveSince":null,"environments":[{"target":{"displayName":"demo"},"state":"DELIVERING","commit":"` + older +
				`","since":null,"health":"PROGRESSING","paused":false,"delivery":null},`,
				`{"target":{"displayName":"production"},"state":"LIVE","commit":"` + main + `","since":"2026-11-02T14:20:00Z","health":"HEALTHY","paused":false,` +
					`"delivery":{"number":28,"kind":"DELIVER","commit":"` + main + `","state":"SUCCEEDED","endedAt":"2026-11-02T14:20:00Z"}}]}`,
				`"branches":{"openCount":2,"blockedCount":1,"movingCount":1,"needsViewerCount":1,"queuedCount":0},` +
					`"moving":[{"repository":"website","name":"feature/login","status":"PROCESSING","author":{"displayName":"Olivia"}}],"people":[{"displayName":"Olivia"}],"runningRunCount":2,"issues":{"openCount":6,"blockedCount":1}`}},
		{name: "of a repository nothing was pushed to", viewer: olivia, document: ask, want: []string{`"main":{"commit":null,"state":"UNDELIVERED","liveSince":null,"environments":[]}`}},
		{name: "as an outsider", viewer: nia, document: ask, want: []string{`"organization":null`}},
	})
}

func TestRepositoryStatisticsQueries(t *testing.T) {
	ask := func(args string) func(*orgFixture) string {
		return ofAcme(`repository(slug: "website") { statistics` + args + ` { from to zone mergedBranchCount pushToLiveSeconds runs { successCount failureCount } ` +
			`deliveries { successCount failureCount } days { date peopleCommitCount agentCommitCount automationCommitCount } ` +
			`people { count latest { displayName } } agents { count latest { displayName } } gitDataBytes ` +
			`facts { commit languages { name bytes } licenses { path spdxID } commitCount firstCommitAt latestTag { name createdAt } } } }`)
	}
	days := `(from: "2026-11-01", to: "2026-11-02", zone: "Asia/Jerusalem")`
	runOrgCases(t, []orgCase{
		{name: "every day of the period, and who wrote its commits", viewer: olivia, document: onFigures(ask(days)),
			want: []string{`"from":"2026-11-01","to":"2026-11-02","zone":"Asia/Jerusalem","mergedBranchCount":31,"pushToLiveSeconds":2520,` +
				`"runs":{"successCount":1053,"failureCount":67},"deliveries":{"successCount":27,"failureCount":1}`,
				`"days":[{"date":"2026-11-01","peopleCommitCount":0,"agentCommitCount":0,"automationCommitCount":0},` +
					`{"date":"2026-11-02","peopleCommitCount":3,"agentCommitCount":2,"automationCommitCount":0}]`,
				`"people":{"count":1,"latest":[{"displayName":"Olivia"}]},"agents":{"count":1,"latest":[{"displayName":"Scout"}]},"gitDataBytes":88080384`,
				`"facts":{"commit":"` + strings.Repeat("c", 40) + `","languages":[{"name":"Go","bytes":7100},{"name":"SQL","bytes":800}],` +
					`"licenses":[{"path":"COPYING","spdxID":null},{"path":"LICENSE","spdxID":"MIT"}],"commitCount":1284,` +
					`"firstCommitAt":"2026-11-02T14:20:00Z","latestTag":{"name":"v0.0.2","createdAt":"2026-11-02T14:20:00Z"}}`}},
		{name: "with nothing in it", viewer: olivia, document: ask(days), want: []string{`"mergedBranchCount":0,"pushToLiveSeconds":null`, `"people":{"count":0,"latest":[]}`, `"facts":null`}},
		{name: "a period longer than a quarter", viewer: olivia, document: ask(`(from: "2026-08-01", to: "2026-12-01")`), wantCode: "BAD_USER_INPUT",
			wantReason: "overview.period_invalid"},
		{name: "as an outsider", viewer: nia, document: ask(days), want: []string{`"organization":null`}},
	})
}
