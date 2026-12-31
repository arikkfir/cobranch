package overview_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/live/livetest"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/overview"
	"cobranch.dev/internal/services/repos"
)

// dayStart is when the day of at began, in at's zone.
func dayStart(at time.Time) time.Time {
	year, month, day := at.Date()
	return time.Date(year, month, day, 0, 0, 0, 0, at.Location())
}

// TestToday checks what Today puts together for each viewer: the moving branches with their issues, the issues that wait
// unless they read none, the landed branches, the messages that mention them, the mains of the repositories they read, and what they answered since the
// day began in the zone.
func TestToday(t *testing.T) {
	t.Parallel()
	jerusalem, err := time.LoadLocation("Asia/Jerusalem")
	if err != nil {
		t.Fatal(err)
	}
	author, branchID := uuid.New(), uuid.New()
	tests := []struct {
		name      string
		viewer    func(f *fixture) overview.Viewer
		query     overview.TodayQuery
		noIssues  bool
		wantMains []string
		wantZone  *time.Location
	}{
		{name: "a member, their day in UTC", viewer: func(f *fixture) overview.Viewer { return f.max }, wantMains: []string{"website live"}, wantZone: time.UTC},
		{name: "an Owner, where they are, one author's next page", viewer: func(f *fixture) overview.Viewer { return f.ona },
			query: overview.TodayQuery{Zone: "Asia/Jerusalem", AuthorID: author, After: "fix.1.2"}, wantMains: []string{"secret undelivered", "website live"}, wantZone: jerusalem},
		{name: "a member who reads no issues", viewer: func(f *fixture) overview.Viewer { return f.max }, noIssues: true, wantMains: []string{"website live"}, wantZone: time.UTC},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newFixture(t)
			v := tt.viewer(f)
			f.onToday(v, branchID, tt.noIssues)
			before := time.Now()
			today, err := f.service.Today(context.Background(), v, f.org, tt.query)
			if err != nil {
				t.Fatal(err)
			}
			if mains := mainLines(today.Mains); !slices.Equal(mains, tt.wantMains) || f.branches.Query != (code.MovingQuery{AuthorID: tt.query.AuthorID, After: tt.query.After}) {
				t.Errorf("Today() = mains %q, asking for %+v; want %q", mains, f.branches.Query, tt.wantMains)
			}
			// The test may run past midnight.
			if since := f.store.AskedSince; !since.Equal(dayStart(before.In(tt.wantZone))) && !since.Equal(dayStart(time.Now().In(tt.wantZone))) {
				t.Errorf("Today() counts since %v; want since the day began in %v", since, tt.wantZone)
			}
			if today.Branches.Count != 1 || len(today.BranchIssues[branchID]) != 1 || today.Landed.Count != 4 || today.Answered.ReviewCount != 2 || today.Mentions.Count != 5 ||
				(today.Issues == nil) != tt.noIssues || (today.Issues != nil && today.Issues.Count != 3) {
				t.Errorf("Today() = %+v; want a branch of one issue, 4 landed, 2 reviews, 5 mentions, and the issues that wait: %t", today, !tt.noIssues)
			}
		})
	}
}

// onToday gives v a day: website live and secret nowhere, a moving branch of branchID with an issue, 4 landed ones, 3
// issues that wait unless they read none, 5 mentions, and what they answered.
func (f *fixture) onToday(v overview.Viewer, branchID uuid.UUID, noIssues bool) {
	f.store.Standings[f.website] = overview.RepositoryStanding{Repo: "website", Main: overview.Main{Environments: []overview.MainEnvironment{{Commit: "a", Health: code.Healthy}}}}
	f.store.Standings[f.secret] = overview.RepositoryStanding{Repo: "secret"}
	f.store.AnsweredBy[v.ID] = overview.Answered{ReviewCount: 2, PlanCount: 1}
	f.branches.Moving = code.MovingPage{Count: 1, Branches: []code.Attention{{RepoBranch: code.RepoBranch{RepoID: f.website, Branch: code.Branch{ID: branchID}}}}}
	f.branches.Landed = code.LandedBranches{Count: 4}
	f.mentions.Set(v.ID, chats.Mentions{Count: 5})
	f.issues.Linked = map[uuid.UUID][]issues.RelatedIssue{branchID: {{Number: 12}}}
	if !noIssues {
		f.issues.Waits = &issues.WaitingIssues{Count: 3}
	}
}

// mainLines says each main as "repository state".
func mainLines(mains []overview.RepositoryMain) []string {
	var lines []string
	for _, m := range mains {
		lines = append(lines, m.Repo+" "+string(m.Main.Liveness))
	}
	return lines
}

// TestTodayRefused checks who gets no Today: someone who isn't a member, and a member who names a zone nobody has.
func TestTodayRefused(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	if _, err := f.service.Today(context.Background(), f.nia, f.org, overview.TodayQuery{}); !errors.Is(err, orgs.ErrNotFound) {
		t.Errorf("Today() of no member: error = %v, want %v", err, orgs.ErrNotFound)
	}
	var verr *orgs.ValidationError
	if _, err := f.service.Today(context.Background(), f.max, f.org, overview.TodayQuery{Zone: "Mars/Olympus"}); !errors.As(err, &verr) || verr.Field != "zone" {
		t.Errorf("Today() on Mars: error = %v; want its zone refused", err)
	}
}

// TestFollowToday checks that a follower of Today hears of a change of the organization's and of a mention of theirs, and that who doesn't read
// the organization can't follow it.
func TestFollowToday(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f := newFixture(t)
	notifier := &livetest.Notifier{}
	f.service.WithNotifier(notifier)
	if _, err := f.service.FollowToday(ctx, f.nia, f.org, overview.TodayQuery{}); !errors.Is(err, orgs.ErrNotFound) {
		t.Errorf("an outsider follows it: %v; want %v", err, orgs.ErrNotFound)
	}
	todays, err := f.service.FollowToday(ctx, f.max, f.org, overview.TodayQuery{})
	if err != nil {
		t.Fatal(err)
	}
	if got := next(t, todays); got.Answered.ReviewCount != 0 {
		t.Errorf("first = %d reviews; want 0", got.Answered.ReviewCount)
	}
	f.store.AnsweredBy[f.max.ID] = overview.Answered{ReviewCount: 1}
	notifier.Wake(f.org)
	if got := next(t, todays); got.Answered.ReviewCount != 1 {
		t.Errorf("after a review = %d reviews; want 1", got.Answered.ReviewCount)
	}
	f.mentions.Set(f.max.ID, chats.Mentions{Count: 1})
	notifier.Wake(f.max.ID)
	if got := next(t, todays); got.Mentions.Count != 1 {
		t.Errorf("after a mention = %d mentions; want 1", got.Mentions.Count)
	}
}

// TestHome checks that the home says how each repository stands: the viewer's own as they see it, and the public ones as
// a visitor does.
func TestHome(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	acme := orgs.Organization{ID: f.org, Slug: "acme", Name: "Acme", MembershipRoleID: auth.RoleMember}
	globex := orgs.Organization{ID: uuid.New(), Slug: "globex", Name: "Globex", MembershipRoleID: auth.RoleMember}
	docs := uuid.New()
	for _, org := range []orgs.Organization{acme, globex} {
		f.grants.Orgs[org.ID], f.grants.Slugs[org.Slug] = org, org.ID
	}
	f.grants.AddMember(f.org, f.max.ID, auth.RoleMember)
	f.grants.Repos[docs] = globex.ID
	f.repoStore.Repos[f.website] = repos.Repository{ID: f.website, OrgID: f.org, Slug: "website"}
	f.repoStore.Repos[docs] = repos.Repository{ID: docs, OrgID: globex.ID, Slug: "docs"}
	f.repoStore.RepoSummaries[docs] = repos.Summary{LastPushAt: time.Now()}
	f.grants.AllowPublicAccess(true)
	f.grants.Grant(auth.AnonymousID, auth.RoleVisitor, auth.ScopeOrganization, globex.ID)
	f.grants.Grant(auth.AnonymousID, auth.RolePublicReader, auth.ScopeRepository, docs)
	f.branches.Open[docs] = &code.OpenBranches{Count: 5, NeedsViewerCount: ptr(int64(1)), QueuedCount: ptr(int64(1))}

	home, err := f.service.Home(context.Background(), f.max, "", "")
	if err != nil {
		t.Fatalf("Home() error = %v", err)
	}
	if len(home.Yours.Rows) != 1 || len(home.Public.Rows) != 1 {
		t.Fatalf("Home() = %d of the viewer's own and %d public; want one of each", len(home.Yours.Rows), len(home.Public.Rows))
	}
	yours, public := home.Yours.Rows[0], home.Public.Rows[0]
	if yours.Slug != "website" || yours.Standing.Branches.Count != 12 || !equal(yours.Standing.Branches.NeedsViewerCount, ptr(int64(2))) {
		t.Errorf("Home().Yours = %s with %+v; want website with 12 branches, 2 of them the viewer's to act on", yours.Slug, yours.Standing.Branches)
	}
	if public.Slug != "docs" || public.Standing.Branches.Count != 5 || public.Standing.Branches.NeedsViewerCount != nil || public.Standing.Branches.QueuedCount != nil {
		t.Errorf("Home().Public = %s with %+v; want docs with 5 branches as a visitor sees them", public.Slug, public.Standing.Branches)
	}
	if _, err := f.service.Home(context.Background(), f.max, "nope", ""); err == nil {
		t.Error("Home() after a cursor no page answered: no error, want cursor.invalid")
	}
}
