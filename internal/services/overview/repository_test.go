package overview_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/overview"
	"cobranch.dev/internal/services/repos"
)

// ptr returns a pointer to v.
func ptr[T any](v T) *T { return &v }

// TestLiveness checks how far an environment that follows main got with it, from the commit it holds, the health of its
// objects and its newest delivery.
func TestLiveness(t *testing.T) {
	t.Parallel()
	delivery := func(kind code.DeliveryKind, state code.DeliveryState) *overview.MainDelivery {
		return &overview.MainDelivery{Kind: kind, State: state}
	}
	tests := []struct {
		name string
		overview.MainEnvironment
		want overview.Liveness
	}{
		{name: "nothing delivered yet", want: overview.Undelivered},
		{name: "its first delivery on its way", MainEnvironment: overview.MainEnvironment{Delivery: delivery(code.DeliverCommit, code.DeliveryQueued)}, want: overview.Delivering},
		{name: "its first delivery failed", MainEnvironment: overview.MainEnvironment{Delivery: delivery(code.DeliverCommit, code.DeliveryFailed)}, want: overview.Failed},
		{name: "well", MainEnvironment: overview.MainEnvironment{Commit: "a", Health: code.Healthy, Delivery: delivery(code.DeliverCommit, code.DeliverySucceeded)}, want: overview.Live},
		{name: "well, with its deliveries forgotten", MainEnvironment: overview.MainEnvironment{Commit: "a", Health: code.Healthy}, want: overview.Live},
		{name: "the next commit on its way", MainEnvironment: overview.MainEnvironment{Commit: "a", Health: code.Healthy, Delivery: delivery(code.DeliverCommit, code.DeliveryApplying)}, want: overview.Delivering},
		{name: "a resync on its way", MainEnvironment: overview.MainEnvironment{Commit: "a", Health: code.Healthy, Delivery: delivery(code.Resync, code.DeliveryApplying)}, want: overview.Live},
		{name: "the next commit failed", MainEnvironment: overview.MainEnvironment{Commit: "a", Health: code.Healthy, Delivery: delivery(code.DeliverCommit, code.DeliveryFailed)}, want: overview.Failed},
		{name: "delivered, and rolling out", MainEnvironment: overview.MainEnvironment{Commit: "a", Health: code.Progressing, Delivery: delivery(code.DeliverCommit, code.DeliverySucceeded)}, want: overview.Delivering},
		{name: "unwell", MainEnvironment: overview.MainEnvironment{Commit: "a", Health: code.Degraded, Delivery: delivery(code.DeliverCommit, code.DeliverySucceeded)}, want: overview.Unhealthy},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newFixture(t)
			f.store.Standings[f.website] = overview.RepositoryStanding{Main: overview.Main{Environments: []overview.MainEnvironment{tt.MainEnvironment}}}
			got, err := f.service.RepositoryStanding(context.Background(), f.max, f.org, f.website)
			if err != nil {
				t.Fatalf("RepositoryStanding() error = %v", err)
			}
			if got.Main.Environments[0].Liveness != tt.want || got.Main.Liveness != tt.want {
				t.Errorf("RepositoryStanding() = %s, and main %s; want %s for both", got.Main.Environments[0].Liveness, got.Main.Liveness, tt.want)
			}
		})
	}
}

// TestMainLiveness checks that main stands as the worst of the environments that follow it.
func TestMainLiveness(t *testing.T) {
	t.Parallel()
	live := overview.MainEnvironment{Commit: "a", Health: code.Healthy}
	unwell := overview.MainEnvironment{Commit: "a", Health: code.Degraded}
	delivering := overview.MainEnvironment{Commit: "a", Health: code.Progressing}
	failed := overview.MainEnvironment{Delivery: &overview.MainDelivery{State: code.DeliveryFailed}}
	tests := []struct {
		name         string
		environments []overview.MainEnvironment
		want         overview.Liveness
	}{
		{name: "nothing follows it", want: overview.Undelivered},
		{name: "every one is live", environments: []overview.MainEnvironment{live, live}, want: overview.Live},
		{name: "one got nothing yet", environments: []overview.MainEnvironment{live, {}}, want: overview.Undelivered},
		{name: "one is on its way", environments: []overview.MainEnvironment{{}, delivering, live}, want: overview.Delivering},
		{name: "one is unwell", environments: []overview.MainEnvironment{delivering, unwell}, want: overview.Unhealthy},
		{name: "one failed", environments: []overview.MainEnvironment{unwell, failed, live}, want: overview.Failed},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newFixture(t)
			f.store.Standings[f.website] = overview.RepositoryStanding{Main: overview.Main{Environments: tt.environments}}
			if got, err := f.service.RepositoryStanding(context.Background(), f.max, f.org, f.website); err != nil || got.Main.Liveness != tt.want {
				t.Errorf("RepositoryStanding().Main.Liveness = %s, %v; want %s", got.Main.Liveness, err, tt.want)
			}
		})
	}
}

// publish gives Anonymous what a public organization's public repository gives everyone.
func (f *fixture) publish(repoID uuid.UUID) {
	f.grants.AllowPublicAccess(true)
	f.grants.Grant(auth.AnonymousID, auth.RoleVisitor, auth.ScopeOrganization, f.org)
	f.grants.Grant(auth.AnonymousID, auth.RolePublicReader, auth.ScopeRepository, repoID)
}

// TestRepositoryStanding checks what each viewer sees of a repository's standing: its issues when they read them, and
// nothing of a repository they don't read.
func TestRepositoryStanding(t *testing.T) {
	t.Parallel()
	issueCounts := &overview.RepositoryIssues{OpenCount: 6, BlockedCount: 1}
	boom := errors.New("boom")
	tests := []struct {
		name       string
		viewer     func(f *fixture) overview.Viewer
		public     bool
		fail       error
		wantIssues *overview.RepositoryIssues
		wantErr    error
	}{
		{name: "a member who reads its issues", viewer: func(f *fixture) overview.Viewer { return f.max }, wantIssues: issueCounts},
		{name: "a guest who doesn't", viewer: func(f *fixture) overview.Viewer { return f.gus }},
		{name: "a signed-in visitor of a public repository", viewer: func(f *fixture) overview.Viewer { return f.nia }, public: true, wantIssues: issueCounts},
		{name: "one who doesn't read it", viewer: func(f *fixture) overview.Viewer { return f.nia }, wantErr: repos.ErrNotFound},
		{name: "the store failing", viewer: func(f *fixture) overview.Viewer { return f.max }, fail: boom, wantErr: boom},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newFixture(t)
			if tt.public {
				f.publish(f.website)
			}
			f.store.Standings[f.website] = overview.RepositoryStanding{RunningRunCount: 3, Issues: issueCounts}
			f.store.Fail = tt.fail
			got, err := f.service.RepositoryStanding(context.Background(), tt.viewer(f), f.org, f.website)
			if !errors.Is(err, tt.wantErr) {
				t.Fatalf("RepositoryStanding() error = %v, want %v", err, tt.wantErr)
			}
			if err == nil && (got.Branches.Count != 12 || got.RunningRunCount != 3 || !equal(got.Issues, tt.wantIssues)) {
				t.Errorf("RepositoryStanding() = %d open, %d running, issues %v; want 12, 3 and %v", got.Branches.Count, got.RunningRunCount, got.Issues, tt.wantIssues)
			}
		})
	}
}

// TestStandingPeople checks who works on a repository: whoever wrote its moving branches, each once, the one whose
// branch moved last first, and whoever pushed last while none moves.
func TestStandingPeople(t *testing.T) {
	t.Parallel()
	ada, scout, bo := &code.Actor{ID: uuid.New(), Username: "ada"}, &code.Actor{ID: uuid.New(), Username: "scout", Kind: string(auth.KindAgent)}, code.Actor{ID: uuid.New(), Username: "bo"}
	tests := []struct {
		name   string
		moving []code.BranchSummary
		want   []code.Actor
	}{
		{name: "the authors of its moving branches", moving: []code.BranchSummary{{Author: scout}, {Author: ada}, {}, {Author: scout}}, want: []code.Actor{*scout, *ada}},
		{name: "none moves", want: []code.Actor{bo}},
		{name: "one moves whose author nobody knows", moving: []code.BranchSummary{{}}, want: []code.Actor{bo}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newFixture(t)
			f.store.Standings[f.website] = overview.RepositoryStanding{People: []code.Actor{bo}}
			f.branches.Open[f.website].Moving = tt.moving
			if got, err := f.service.RepositoryStanding(context.Background(), f.max, f.org, f.website); err != nil || !slices.Equal(got.People, tt.want) {
				t.Errorf("RepositoryStanding().People = %v, %v; want %v", got.People, err, tt.want)
			}
		})
	}
}

// TestLiveSince checks since when main is live: since the last of its environments got its commit, and not known while
// one of them isn't live, or its deliveries are forgotten.
func TestLiveSince(t *testing.T) {
	t.Parallel()
	first, last := time.Date(2026, 11, 5, 9, 0, 0, 0, time.UTC), time.Date(2026, 11, 5, 11, 0, 0, 0, time.UTC)
	live := func(since *time.Time) overview.MainEnvironment {
		return overview.MainEnvironment{Commit: "a", Health: code.Healthy, HeldSince: since}
	}
	tests := []struct {
		name         string
		environments []overview.MainEnvironment
		want         *time.Time
	}{
		{name: "nothing follows it"},
		{name: "every one is live", environments: []overview.MainEnvironment{live(&last), live(&first)}, want: &last},
		{name: "one's deliveries are forgotten", environments: []overview.MainEnvironment{live(&first), live(nil)}},
		{name: "one is unwell", environments: []overview.MainEnvironment{live(&first), {Commit: "a", Health: code.Degraded, HeldSince: &last}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newFixture(t)
			f.store.Standings[f.website] = overview.RepositoryStanding{Main: overview.Main{Environments: tt.environments}}
			if got, err := f.service.RepositoryStanding(context.Background(), f.max, f.org, f.website); err != nil || !equal(got.Main.LiveSince, tt.want) {
				t.Errorf("RepositoryStanding().Main.LiveSince = %v, %v; want %v", got.Main.LiveSince, err, tt.want)
			}
		})
	}
}

// TestRepositoryStandings checks that the standings of an organization's repositories are those of the ones the viewer
// reads, and that one who doesn't see the organization finds none.
func TestRepositoryStandings(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	f.store.Standings[f.website] = overview.RepositoryStanding{Repo: "website", Main: overview.Main{Environments: []overview.MainEnvironment{{Commit: "a", Health: code.Healthy}}}}
	f.store.Standings[f.secret] = overview.RepositoryStanding{Repo: "secret"}
	tests := []struct {
		name    string
		viewer  overview.Viewer
		want    []string
		wantErr error
	}{
		{name: "an Owner", viewer: f.ona, want: []string{"secret undelivered", "website live"}},
		{name: "a member who reads one", viewer: f.max, want: []string{"website live"}},
		{name: "no member", viewer: f.nia, wantErr: orgs.ErrNotFound},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			standings, err := f.service.RepositoryStandings(context.Background(), tt.viewer, f.org)
			if !errors.Is(err, tt.wantErr) {
				t.Fatalf("RepositoryStandings() error = %v, want %v", err, tt.wantErr)
			}
			var got []string
			for _, st := range standings {
				got = append(got, st.Repo+" "+string(st.Main.Liveness))
			}
			if !slices.Equal(got, tt.want) {
				t.Errorf("RepositoryStandings() = %q, want %q", got, tt.want)
			}
		})
	}
}

// equal reports whether a and b point to equal values, or are both nil.
func equal[T comparable](a, b *T) bool { return a == b || a != nil && b != nil && *a == *b }

// TestRepositoryStatistics checks how a repository's statistics count its commits by day and name who wrote them:
// people, those Cobranch can't name among them, agents, and automation apart, the latest first.
func TestRepositoryStatistics(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	day := func(d int) time.Time { return time.Date(2026, 11, d, 0, 0, 0, 0, f.period.From.Location()) }
	ada, bo, scout := &code.Principal{ID: uuid.New(), DisplayName: "Ada"}, &code.Principal{ID: uuid.New(), DisplayName: "Bo"}, &code.Principal{ID: uuid.New(), DisplayName: "Scout"}
	f.store.Statistics[f.website] = overview.RepositoryStatistics{MergedBranchCount: 31, Runs: overview.Outcomes{SuccessCount: 9, FailureCount: 1}}
	f.store.Authors[f.website] = []overview.AuthorDay{
		{Date: day(1), Key: "ada", Kind: auth.KindUser, Principal: ada, CommitCount: 2, LatestAt: day(1).Add(time.Hour)},
		{Date: day(1), Key: "bo", Kind: auth.KindUser, Principal: bo, CommitCount: 1, LatestAt: day(1).Add(2 * time.Hour)},
		{Date: day(1), Key: "scout", Kind: auth.KindAgent, Principal: scout, CommitCount: 4, LatestAt: day(1).Add(3 * time.Hour)},
		{Date: day(3), Key: "ada", Kind: auth.KindUser, Principal: ada, CommitCount: 3, LatestAt: day(3)},
		{Date: day(3), Key: "new@example.com", CommitCount: 5, LatestAt: day(3)},
		{Date: day(3), Key: "build", Kind: auth.KindJob, Principal: &code.Principal{ID: uuid.New(), DisplayName: "build"}, CommitCount: 6, LatestAt: day(3)},
	}
	got, err := f.service.RepositoryStatistics(context.Background(), f.max, f.website, f.period)
	if err != nil {
		t.Fatalf("RepositoryStatistics() error = %v", err)
	}
	want := []overview.CommitDay{{Date: day(1), PeopleCommitCount: 3, AgentCommitCount: 4}, {Date: day(2)}, {Date: day(3), PeopleCommitCount: 8, AutomationCommitCount: 6}, {Date: day(4)}, {Date: day(5)}}
	if !slices.EqualFunc(got.Days, want, func(a, b overview.CommitDay) bool {
		return a.Date.Equal(b.Date) && a.PeopleCommitCount == b.PeopleCommitCount && a.AgentCommitCount == b.AgentCommitCount && a.AutomationCommitCount == b.AutomationCommitCount
	}) {
		t.Errorf("RepositoryStatistics().Days = %+v, want %+v", got.Days, want)
	}
	if got.People.Count != 3 || !slices.Equal(got.People.Latest, []code.Principal{*ada, *bo}) || got.Agents.Count != 1 || !slices.Equal(got.Agents.Latest, []code.Principal{*scout}) {
		t.Errorf("RepositoryStatistics() = people %+v, agents %+v; want 3 with Ada then Bo, and 1 with Scout", got.People, got.Agents)
	}
	if got.Period != f.period || f.store.Asked != f.period || got.MergedBranchCount != 31 || got.Runs.SuccessCount != 9 {
		t.Errorf("RepositoryStatistics() = %+v over %v, asked %v; want the store's over %v", got, got.Period, f.store.Asked, f.period)
	}
	if _, err := f.service.RepositoryStatistics(context.Background(), f.max, f.secret, f.period); !errors.Is(err, repos.ErrNotFound) {
		t.Errorf("RepositoryStatistics() of a repository the viewer doesn't read: error = %v, want %v", err, repos.ErrNotFound)
	}
}

// TestLatestAuthors checks that a repository's statistics name ten of its people at most, and count them all.
func TestLatestAuthors(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	for i := range 12 {
		id := uuid.New()
		f.store.Authors[f.website] = append(f.store.Authors[f.website], overview.AuthorDay{Date: f.period.From, Key: id.String(), Kind: auth.KindUser,
			Principal: &code.Principal{ID: id, Username: string(rune('a' + i))}, CommitCount: 1, LatestAt: f.period.From.Add(time.Duration(i) * time.Minute)})
	}
	got, err := f.service.RepositoryStatistics(context.Background(), f.max, f.website, f.period)
	if err != nil {
		t.Fatalf("RepositoryStatistics() error = %v", err)
	}
	if got.People.Count != 12 || len(got.People.Latest) != 10 || got.People.Latest[0].Username != "l" || got.People.Latest[9].Username != "c" {
		t.Errorf("RepositoryStatistics().People = %d, naming %+v; want 12, naming l to c", got.People.Count, got.People.Latest)
	}
}

// TestStatisticsPeriodIn checks that a repository's statistics cover the last 30 days unless a first day is asked for.
func TestStatisticsPeriodIn(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 11, 5, 23, 0, 0, 0, time.UTC)
	tests := []struct {
		name, from, to, zone, want string
		wantErr                    bool
	}{
		{name: "nothing asked", want: "2026-10-07 to 2026-11-05"},
		{name: "today where it is tomorrow already", zone: "Asia/Jerusalem", want: "2026-10-08 to 2026-11-06"},
		{name: "a last day alone", to: "2026-10-31", want: "2026-10-02 to 2026-10-31"},
		{name: "both", from: "2026-10-05", to: "2026-10-31", want: "2026-10-05 to 2026-10-31"},
		{name: "a zone nobody has", zone: "Mars/Olympus", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			p, err := overview.StatisticsPeriodIn(tt.from, tt.to, tt.zone, now)
			if (err != nil) != tt.wantErr {
				t.Fatalf("StatisticsPeriodIn() error = %v, want one: %t", err, tt.wantErr)
			}
			if got := p.From.Format(time.DateOnly) + " to " + p.To.Format(time.DateOnly); err == nil && got != tt.want {
				t.Errorf("StatisticsPeriodIn() = %s, want %s", got, tt.want)
			}
		})
	}
}
