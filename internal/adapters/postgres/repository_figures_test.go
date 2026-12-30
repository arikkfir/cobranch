package postgres

import (
	"context"
	"fmt"
	"maps"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/overview"
)

// figuresFixture is agentFixture with Acme's repository secret, which nobody has pushed to, for a test to fill.
type figuresFixture struct {
	*agentFixture
	store  *OverviewStore
	main   string
	number int64
}

func newFiguresFixture(t *testing.T) *figuresFixture {
	t.Helper()
	f := &figuresFixture{agentFixture: newAgentFixture(t), main: git.ZeroSHA}
	f.store = NewOverviewStore(f.pool)
	return f
}

// sha is a commit's name made of c alone.
func sha(c string) string { return strings.Repeat(c, 40) }

// at is a moment of June 2026 in UTC.
func at(day, hour, minute int) time.Time {
	return time.Date(2026, 6, day, hour, minute, 0, 0, time.UTC)
}

// written is a commit that author, an email, wrote and committed at committedAt.
func written(name, author, message string, authoredAt, committedAt time.Time, parents ...string) git.Commit {
	return git.Commit{SHA: name, Tree: shaC, Parents: parents, Message: message, Author: git.Person{Name: "A", Email: author, At: authoredAt, Zone: "+0000"},
		Committer: git.Person{Name: "C", Email: author, At: committedAt, Zone: "+0000"}}
}

// push records a push that reached secret at when, which moves main to the last of commits, and processes it unless
// it waits.
func (f *figuresFixture) push(t *testing.T, when time.Time, waits bool, commits ...git.Commit) {
	t.Helper()
	head := commits[len(commits)-1].SHA
	f.pushRef(t, when, git.RefUpdate{Name: "refs/heads/main", Old: f.main, New: head}, commits...)
	f.main = head
	if !waits {
		f.process(t)
	}
}

// pushRef records a push that reached secret at when, which moves one ref and brings commits, and leaves it for the
// push worker.
func (f *figuresFixture) pushRef(t *testing.T, when time.Time, update git.RefUpdate, commits ...git.Commit) {
	t.Helper()
	pack := ""
	if len(commits) > 0 {
		pack = "pack-" + uuid.NewString()
	}
	p := pushOf(f.secret.ID, f.olivia, pack, []git.RefUpdate{update}, commits...)
	if err := f.g.Record(context.Background(), p); err != nil {
		t.Fatal(err)
	}
	exec(context.Background(), t, f.pool, "UPDATE pushes SET committed_at = $2 WHERE id = $1", p.ID, when)
}

// tag records a push that reached secret at when, which moves a tag to object, an annotated tag that names commit, and
// leaves it for the push worker.
func (f *figuresFixture) tag(t *testing.T, when time.Time, name, object, commit string) {
	t.Helper()
	ctx, ref := context.Background(), "refs/tags/"+name
	old := git.ZeroSHA
	if err := f.pool.QueryRow(ctx, "SELECT coalesce((SELECT sha FROM refs WHERE repo_id = $1 AND name = $2), $3)", f.secret.ID, ref, old).Scan(&old); err != nil {
		t.Fatal(err)
	}
	p := pushOf(f.secret.ID, f.olivia, "", []git.RefUpdate{{Name: ref, Old: old, New: object}})
	p.Peeled = map[string]string{ref: commit}
	if err := f.g.Record(ctx, p); err != nil {
		t.Fatal(err)
	}
	exec(ctx, t, f.pool, "UPDATE pushes SET committed_at = $2 WHERE id = $1", p.ID, when)
}

// environment makes an environment of secret that follows branch, on a target of its own called name, at revision.
func (f *figuresFixture) environment(t *testing.T, name, branch, revision string) uuid.UUID {
	t.Helper()
	ctx, target, id := context.Background(), uuid.New(), uuid.New()
	exec(ctx, t, f.pool, "INSERT INTO principals (id, kind, display_name, org_id) VALUES ($1, 'target', $2, $3)", target, name, f.acme.ID)
	exec(ctx, t, f.pool, "INSERT INTO delivery_targets (principal_id, org_id, repo_id, name) VALUES ($1, $2, $3, $4)", target, f.acme.ID, f.secret.ID, name)
	exec(ctx, t, f.pool, `INSERT INTO environments (id, org_id, repo_id, target_id, branch, namespace, service_account, revision, health)
		VALUES ($1, $2, $3, $4, $5, $6, 'secret', nullif($7, ''), 'healthy')`, id, f.acme.ID, f.secret.ID, target, branch, name, revision)
	return id
}

// delivery records the next delivery of kind into the environment, of commit, which ended in state at endedAt, or is
// on its way.
func (f *figuresFixture) delivery(t *testing.T, environmentID uuid.UUID, kind, commit, state string, dryRun bool, endedAt time.Time) {
	t.Helper()
	f.number++
	var ended *time.Time
	if !endedAt.IsZero() {
		ended = &endedAt
	}
	exec(context.Background(), t, f.pool, `INSERT INTO deliveries (id, org_id, repo_id, number, environment_id, kind, sha, trigger, state, dry_run, ended_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, 'push', $8, $9, $10)`, uuid.New(), f.acme.ID, f.secret.ID, f.number, environmentID, kind, commit, state, dryRun, ended)
}

// environmentLine says what e is as "target at commit since when, paused, delivery".
func environmentLine(e overview.MainEnvironment) string {
	line := e.Target.DisplayName + " at " + fmt.Sprintf("%.1s", e.Commit)
	if e.HeldSince != nil {
		line += " since " + e.HeldSince.UTC().Format("2 15:04")
	}
	if e.Paused {
		line += ", paused"
	}
	if d := e.Delivery; d != nil {
		line += fmt.Sprintf(", #%d %s %.1s %s", d.Number, d.Kind, d.Commit, d.State)
	}
	return line
}

// TestMainStandingStore checks where a repository's standing says main is: its commit, and the environments that follow
// it, with since when each holds its commit.
func TestMainStandingStore(t *testing.T) {
	t.Parallel()
	f := newFiguresFixture(t)
	ctx := context.Background()
	f.push(t, at(1, 8, 0), false, written(sha("1"), "ada@example.com", "One\n", at(1, 7, 0), at(1, 7, 0)))
	f.push(t, at(2, 8, 0), false, written(sha("2"), "ada@example.com", "Two\n", at(2, 7, 0), at(2, 7, 0), sha("1")))

	// It held 1, then 2, then 1 again, which a retry and a resync brought there twice more; the next was superseded, and
	// the newest only rehearsed.
	production := f.environment(t, "production", "main", sha("1"))
	f.delivery(t, production, "deliver", sha("1"), "succeeded", false, at(1, 9, 0))
	f.delivery(t, production, "deliver", sha("2"), "succeeded", false, at(2, 9, 0))
	f.delivery(t, production, "deliver", sha("2"), "succeeded", true, at(2, 10, 0))
	f.delivery(t, production, "deliver", sha("1"), "succeeded", false, at(3, 9, 0))
	f.delivery(t, production, "deliver", sha("1"), "succeeded", false, at(3, 10, 0))
	f.delivery(t, production, "resync", sha("1"), "succeeded", false, at(3, 11, 0))
	f.delivery(t, production, "deliver", sha("2"), "cancelled", false, at(3, 12, 0))
	f.delivery(t, production, "resync", sha("1"), "failed", true, at(3, 13, 0))
	demo := f.environment(t, "demo", "main", "")
	exec(ctx, t, f.pool, "UPDATE environments SET paused = true WHERE id = $1", demo)
	f.delivery(t, demo, "deliver", sha("2"), "applying", false, time.Time{})
	f.environment(t, "staging", "main", sha("2"))
	exec(ctx, t, f.pool, "UPDATE environments SET dry_run = true WHERE id = $1", f.environment(t, "rehearsal", "main", sha("2")))
	exec(ctx, t, f.pool, "UPDATE environments SET deleted_at = now() WHERE id = $1", f.environment(t, "gone", "main", sha("2")))
	f.environment(t, "preview", "feature", sha("2"))

	standings, err := f.store.RepositoryStandings(ctx, []uuid.UUID{f.secret.ID})
	if err != nil || len(standings) != 1 {
		t.Fatalf("RepositoryStandings() = %+v, %v; want secret's", standings, err)
	}
	got := standings[0]
	var environments []string
	for _, e := range got.Main.Environments {
		environments = append(environments, environmentLine(e))
	}
	want := []string{"demo at , paused, #9 deliver 2 applying", "production at 1 since 3 09:00, #6 resync 1 succeeded", "staging at 2"}
	if got.Main.Commit != sha("2") || !slices.Equal(environments, want) {
		t.Errorf("main = %.1s, %q; want 2, %q", got.Main.Commit, environments, want)
	}
	if none, err := f.store.RepositoryStandings(ctx, []uuid.UUID{uuid.New()}); err != nil || len(none) != 0 {
		t.Errorf("RepositoryStandings() of a repository that is gone = %+v, %v; want none", none, err)
	}
}

// TestRepositoryStandingsStore checks what the repositories' standings say, by slug: the runs that are running, who
// pushed last, and their issues.
func TestRepositoryStandingsStore(t *testing.T) {
	t.Parallel()
	f := newFiguresFixture(t)
	ctx := context.Background()
	f.push(t, at(2, 8, 0), false, written(sha("2"), "ada@example.com", "Two\n", at(2, 7, 0), at(2, 7, 0)))
	job := uuid.New()
	exec(ctx, t, f.pool, "INSERT INTO principals (id, kind, display_name, org_id) VALUES ($1, 'job', 'build', $2)", job, f.acme.ID)
	exec(ctx, t, f.pool, "INSERT INTO jobs (principal_id, org_id, repo_id, name) VALUES ($1, $2, $3, 'build')", job, f.acme.ID, f.secret.ID)
	for i, state := range []string{"running", "queued"} {
		exec(ctx, t, f.pool, `INSERT INTO job_runs (id, org_id, repo_id, number, job_id, sha, ref, trigger, definition, state)
			VALUES ($1, $2, $3, $4, $5, $6, 'refs/heads/main', '{}', '{}', $7)`, uuid.New(), f.acme.ID, f.secret.ID, i+1, job, sha("2"), state)
	}
	for i, issue := range []struct{ kind, status, closed string }{{"issue", "todo", ""}, {"issue", "blocked", ""}, {"issue", "delivered", "2026-06-01"}, {"epic", "todo", ""}} {
		exec(ctx, t, f.pool, `INSERT INTO issues (id, org_id, number, title, status, kind, created_at, updated_at, closed_at, repo_id)
			VALUES ($1, $2, $3, 'x', $4, $5, now(), now(), nullif($6, '')::timestamptz, $7)`, uuid.New(), f.acme.ID, 100+i, issue.status, issue.kind, issue.closed, f.secret.ID)
	}
	empty := uuid.New()
	exec(ctx, t, f.pool, "INSERT INTO repositories (id, org_id, slug, name) VALUES ($1, $2, 'empty', 'Empty')", empty, f.acme.ID)

	repoIDs := []uuid.UUID{f.secret.ID, empty}
	got, err := f.store.RepositoryStandings(ctx, repoIDs)
	if err != nil || len(got) != 2 || got[0].RepoID != empty || got[1].RepoID != f.secret.ID {
		t.Fatalf("RepositoryStandings() = %+v, %v; want empty's, then secret's", got, err)
	}
	if e := got[0]; e.Repo != "empty" || e.Main.Commit != "" || e.Main.Environments != nil || e.RunningRunCount != 0 || e.People != nil {
		t.Errorf("a repository nothing was pushed to stands at %+v", e)
	}
	if s := got[1]; s.Repo != "secret" || s.Main.Commit != sha("2") || s.RunningRunCount != 1 || len(s.People) != 1 || s.People[0].ID != f.olivia || s.People[0].Kind != string(auth.KindUser) {
		t.Errorf("secret stands at %+v; want 1 run running, last pushed to by Olivia", s)
	}
	issues, err := f.store.RepositoryIssues(ctx, repoIDs)
	if want := map[uuid.UUID]overview.RepositoryIssues{f.secret.ID: {OpenCount: 2, BlockedCount: 1}}; err != nil || !maps.Equal(issues, want) {
		t.Errorf("RepositoryIssues() = %+v, %v; want %+v", issues, err, want)
	}
}

// juneDays is the period 1 to 10 June 2026 in Jerusalem, three hours ahead of UTC.
func juneDays(t *testing.T) overview.Period {
	t.Helper()
	p, err := overview.PeriodIn("2026-06-01", "2026-06-10", "Asia/Jerusalem", now)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

// TestAuthorDaysStore checks which commits a repository's authors are counted by, and on which day: the day each was
// made in the period's zone, copies once, and neither merges nor an import's history.
func TestAuthorDaysStore(t *testing.T) {
	t.Parallel()
	f := newFiguresFixture(t)
	ctx := context.Background()
	const ada = "ada@example.com"
	scout := f.scout.ID.String() + "@agents.cobranch.invalid"
	f.push(t, at(3, 10, 0), false,
		written(sha("1"), ada, "Long ago\n", at(3, 9, 0).AddDate(-1, 0, 0), at(3, 9, 0).AddDate(-1, 0, 0)),
		written(sha("2"), ada, "Work\n", at(3, 9, 0), at(3, 9, 0), sha("1")),
		written(sha("3"), scout, "Help\n", at(3, 9, 30), at(3, 9, 30), sha("2")),
		written(sha("4"), ada, "Merge\n", at(3, 9, 40), at(3, 9, 40), sha("2"), sha("3")))
	f.push(t, at(3, 21, 30), false,
		written(sha("5"), ada, "Work\n", at(3, 9, 0), at(3, 21, 0), sha("4")),
		written(sha("6"), ada, "Late\n", at(3, 21, 15), at(3, 21, 15), sha("5")),
		written(sha("7"), ada, "From a clock ahead\n", at(3, 21, 20), at(30, 0, 0), sha("6")))
	f.push(t, at(5, 10, 0), true,
		written(sha("8"), "New@Example.com", "First\n", at(5, 8, 0), at(5, 8, 0), sha("7")),
		written(sha("9"), "new@example.com", "Second\n", at(5, 9, 0), at(5, 9, 0), sha("8")))
	f.push(t, at(11, 10, 0), true, written(sha("a"), ada, "After\n", at(11, 9, 0), at(11, 9, 0), sha("9")),
		written(sha("b"), ada, "Kept until after\n", at(5, 9, 0), at(5, 9, 0), sha("a")))
	// A branch of work still open counts. One that is gone doesn't, and neither does what the merge queue tries.
	f.pushRef(t, at(6, 10, 0), created("open", sha("c")), written(sha("c"), "new@example.com", "Open\n", at(6, 9, 0), at(6, 9, 0), sha("9")))
	f.pushRef(t, at(7, 10, 0), created("gone", sha("d")), written(sha("d"), "new@example.com", "Gone\n", at(7, 9, 0), at(7, 9, 0), sha("9")))
	f.pushRef(t, at(7, 11, 0), git.RefUpdate{Name: "refs/heads/gone", Old: sha("d"), New: git.ZeroSHA})
	f.pushRef(t, at(7, 12, 0), created("cobranch/queue", sha("e")), written(sha("e"), "new@example.com", "Tried\n", at(7, 9, 0), at(7, 9, 0), sha("9")))
	// An annotated tag, whose ref names the tag itself, holds a commit whose branch is gone. One moved off it doesn't.
	f.pushRef(t, at(8, 10, 0), created("tagged", sha("f")), written(sha("f"), "new@example.com", "Tagged\n", at(8, 9, 0), at(8, 9, 0), sha("9")))
	f.tag(t, at(8, 11, 0), "v1", strings.Repeat("01", 20), sha("f"))
	f.tag(t, at(8, 11, 0), "latest", strings.Repeat("02", 20), sha("d"))
	f.tag(t, at(8, 12, 0), "latest", strings.Repeat("03", 20), sha("9"))
	f.pushRef(t, at(8, 13, 0), git.RefUpdate{Name: "refs/heads/tagged", Old: sha("f"), New: git.ZeroSHA})

	got, err := f.store.AuthorDays(ctx, f.secret.ID, juneDays(t))
	if err != nil {
		t.Fatalf("AuthorDays() error = %v", err)
	}
	var lines []string
	for _, d := range got {
		name := d.Key
		if d.Principal != nil {
			name = d.Principal.DisplayName
		}
		lines = append(lines, fmt.Sprintf("%s %s(%s) %d, last %s", d.Date.Format("2 MST"), name, d.Kind, d.CommitCount, d.LatestAt.UTC().Format("2 15:04")))
	}
	want := []string{"3 IDT Ada Author(user) 1, last 3 09:00", "3 IDT Scout(agent) 1, last 3 09:30", "4 IDT Ada Author(user) 2, last 3 21:30", "5 IDT new@example.com() 2, last 5 09:00",
		"6 IDT new@example.com() 1, last 6 09:00", "8 IDT new@example.com() 1, last 8 09:00"}
	if !slices.Equal(lines, want) {
		t.Errorf("AuthorDays() = %q, want %q", lines, want)
	}
}

// TestRepositoryStatisticsStore checks what a repository's statistics sum up over a period: the branches merged, how
// long merges took to go live, how runs and deliveries ended, and its Git data.
func TestRepositoryStatisticsStore(t *testing.T) {
	t.Parallel()
	f := newFiguresFixture(t)
	ctx := context.Background()
	f.push(t, at(3, 8, 0), false, written(sha("1"), "ada@example.com", "One\n", at(3, 7, 0), at(3, 7, 0)))
	f.push(t, at(4, 8, 0), false, written(sha("2"), "ada@example.com", "Two\n", at(4, 7, 0), at(4, 7, 0), sha("1")))
	f.push(t, at(10, 21, 0), false, written(sha("3"), "ada@example.com", "Three\n", at(10, 20, 0), at(10, 20, 0), sha("2")))
	exec(ctx, t, f.pool, `UPDATE pushes SET merged_heads = '[{"branch": "a"}, {"branch": "b"}]' WHERE repo_id = $1`, f.secret.ID)
	// Each branch merged the head of its commit: one went live 10 minutes after its push, one 30 and one 50; one merged
	// before Cobranch kept that time, and one went live after the period.
	for _, b := range []struct {
		name, head  string
		mergedAt    time.Time
		deliveredAt time.Time
	}{{"ten", sha("1"), at(3, 8, 5), at(3, 8, 10)}, {"thirty", sha("2"), at(4, 8, 5), at(4, 8, 30)}, {"fifty", sha("2"), at(4, 8, 5), at(4, 8, 50)},
		{"before", sha("1"), at(4, 9, 0), at(4, 9, 0)}, {"after", sha("1"), at(3, 9, 0), at(11, 9, 0)}} {
		exec(ctx, t, f.pool, `INSERT INTO branches (id, org_id, repo_id, name, head, status, created_at, updated_at, merged_head, merged_at, delivered_at)
			VALUES ($1, $2, $3, $4, $5, 'merged', $6, $6, $5, $6, $7)`, uuid.New(), f.acme.ID, f.secret.ID, b.name, b.head, b.mergedAt, b.deliveredAt)
	}
	job := uuid.New()
	exec(ctx, t, f.pool, "INSERT INTO principals (id, kind, display_name, org_id) VALUES ($1, 'job', 'build', $2)", job, f.acme.ID)
	production := f.environment(t, "production", "main", sha("2"))
	var target uuid.UUID
	if err := f.pool.QueryRow(ctx, "SELECT target_id FROM environments WHERE id = $1", production).Scan(&target); err != nil {
		t.Fatal(err)
	}
	for _, d := range []struct {
		principal        uuid.UUID
		day              string
		success, failure int
	}{{job, "2026-05-31", 100, 100}, {job, "2026-06-01", 4, 1}, {job, "2026-06-10", 5, 0}, {job, "2026-06-11", 100, 100}, {target, "2026-06-04", 3, 2}} {
		exec(ctx, t, f.pool, "INSERT INTO performance_days (principal_id, day, org_id, repo_id, success_count, failure_count) VALUES ($1, $2::date, $3, $4, $5, $6)",
			d.principal, d.day, f.acme.ID, f.secret.ID, d.success, d.failure)
	}

	minutes := func(n int) *time.Duration { d := time.Duration(n) * time.Minute; return &d }
	tests := []struct {
		name        string
		environment string
		wantLive    *time.Duration
	}{
		{name: "production follows main", environment: "dry_run = false", wantLive: minutes(30)},
		{name: "production only rehearses", environment: "dry_run = true"},
		{name: "production follows another branch", environment: "dry_run = false, branch = 'stable'"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			exec(ctx, t, f.pool, "UPDATE environments SET "+tt.environment+" WHERE id = $1", production)
			got, err := f.store.RepositoryStatistics(ctx, f.secret.ID, juneDays(t))
			if err != nil {
				t.Fatalf("RepositoryStatistics() error = %v", err)
			}
			if (got.PushToLive == nil) != (tt.wantLive == nil) || (got.PushToLive != nil && *got.PushToLive != *tt.wantLive) {
				t.Errorf("PushToLive = %v, want %v", got.PushToLive, tt.wantLive)
			}
			got.PushToLive = nil
			want := overview.RepositoryStatistics{MergedBranchCount: 4, Runs: overview.Outcomes{SuccessCount: 9, FailureCount: 1},
				Deliveries: overview.Outcomes{SuccessCount: 3, FailureCount: 2}, GitDataBytes: 300}
			if fmt.Sprintf("%+v", got) != fmt.Sprintf("%+v", want) {
				t.Errorf("RepositoryStatistics() = %+v, want %+v", got, want)
			}
		})
	}
}

// TestPushToLiveStore checks that a merge counts among those that went live only when an environment followed main as it
// merged, not one that follows it since.
func TestPushToLiveStore(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name        string
		environment string
		wantLive    bool
	}{{name: "merged while production follows main", environment: "live", wantLive: true}, {name: "merged before production follows main"}} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			ctx, f := context.Background(), newStageFixture(t, tt.environment)
			f.merge(t)
			f.delivers = true
			f.pushAs(t, f.olivia, []git.RefUpdate{{Name: "refs/heads/main", Old: shaB, New: shaC}}, []git.Commit{commit(shaC, person("Olivia", "olivia@example.com"), shaB)})
			f.setProduction(t, shaC, code.Healthy)
			f.deliverByMaintenance(t)
			p, err := overview.StatisticsPeriodIn("", "", "UTC", time.Now())
			if err != nil {
				t.Fatal(err)
			}
			got, err := NewOverviewStore(f.pool).RepositoryStatistics(ctx, f.website.ID, p)
			if err != nil || (got.PushToLive != nil) != tt.wantLive {
				t.Errorf("PushToLive = %v, %v; want one: %t", got.PushToLive, err, tt.wantLive)
			}
		})
	}
}

// TestVisitorsReadRepositoryFigures checks that a visitor's reads of a repository's figures reach only tables open to
// them, and answer nothing of a private repository.
func TestVisitorsReadRepositoryFigures(t *testing.T) {
	t.Parallel()
	f := newVisitorsFixture(t)
	ctx, store, branches := auth.AsVisitor(context.Background()), NewOverviewStore(f.pool), NewCodeStore(f.pool)
	days := juneDays(t)
	// Each answers whether it read something of the repository.
	reads := map[string]func(repoID uuid.UUID) (bool, error){
		"RepositoryStandings": func(repoID uuid.UUID) (bool, error) {
			standings, err := store.RepositoryStandings(ctx, []uuid.UUID{repoID})
			return len(standings) == 1 && standings[0].Main.Environments != nil, err
		},
		"OpenBranchStates": func(repoID uuid.UUID) (bool, error) {
			states, err := branches.OpenBranchStates(ctx, uuid.Nil, []uuid.UUID{repoID})
			return len(states) > 0, err
		},
		"RepositoryIssues": func(repoID uuid.UUID) (bool, error) {
			issues, err := store.RepositoryIssues(ctx, []uuid.UUID{repoID})
			return issues[repoID].OpenCount > 0, err
		},
		"RepositoryStatistics": func(repoID uuid.UUID) (bool, error) {
			statistics, err := store.RepositoryStatistics(ctx, repoID, days)
			return statistics.GitDataBytes > 0, err
		},
		"RepositoryFacts": func(repoID uuid.UUID) (bool, error) {
			facts, err := store.RepositoryFacts(ctx, repoID)
			return facts != nil, err
		},
	}
	for _, tt := range []struct {
		name   string
		repoID uuid.UUID
		want   bool
	}{{name: "a public repository", repoID: f.ledger, want: true}, {name: "a private one", repoID: f.vault}} {
		t.Run(tt.name, func(t *testing.T) {
			for name, read := range reads {
				if got, err := read(tt.repoID); err != nil || got != tt.want {
					t.Errorf("%s() reads something: %t, %v; want %t", name, got, err, tt.want)
				}
			}
			if _, err := store.AuthorDays(ctx, tt.repoID, days); err != nil {
				t.Errorf("AuthorDays() error = %v", err)
			}
		})
	}
}
