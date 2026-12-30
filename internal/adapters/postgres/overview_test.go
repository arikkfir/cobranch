package postgres

import (
	"context"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/overview"
)

// overviewDay is the day of 2026 the overview's figures fall on, in UTC: far from the fixture's own now, so that only
// what seedOverview dates lands in the periods asked.
var overviewDay = time.Date(2026, 6, 10, 0, 0, 0, 0, time.UTC)

// seedOverview gives Acme, on overviewDay: a task of Scout's on website, running since 10:00, which spent $1.50 at
// 11:00; a pick of website's icon at 13:00 that cost $3,000, past what an int32 of micros holds; a job run on website
// from 12:00 for 90 seconds; website's pushes, at 09:00, one of which merged a branch; an
// issue opened at 08:00; feature Ready and stray Blocked. The evening before, at 23:30, it queued a task off any
// repository, which spent $0.25 at 23:40, and two days before closed an issue. The open issue is website's.
func seedOverview(t *testing.T, f *agentFixture) {
	t.Helper()
	ctx := context.Background()
	at := func(hours float64) time.Time { return overviewDay.Add(time.Duration(hours * float64(time.Hour))) }
	running := f.assigned(t, "Look around", true, uuid.Nil)
	exec(ctx, t, f.pool, "UPDATE agent_tasks SET state = 'running', created_at = $2 WHERE id = $1", running.ID, at(10))
	queued := f.assigned(t, "Look elsewhere", false, uuid.Nil)
	exec(ctx, t, f.pool, "UPDATE agent_tasks SET created_at = $2 WHERE id = $1", queued.ID, at(-0.5))
	for _, s := range []struct {
		task uuid.UUID
		cost int64
		at   time.Time
	}{{running.ID, 1_500_000, at(11)}, {queued.ID, 250_000, at(-1.0 / 3)}} {
		exec(ctx, t, f.pool, `INSERT INTO task_spend (task_id, id, org_id, agent_id, provider, model, input_tokens, output_tokens, cost, created_at)
			VALUES ($1, $2, $3, $4, 'anthropic', 'test-model', 1, 1, $5, $6)`, s.task, uuid.New(), f.acme.ID, f.scout.ID, s.cost, s.at)
	}
	exec(ctx, t, f.pool, `INSERT INTO repository_spend (id, org_id, repo_id, purpose, provider, model, input_tokens, output_tokens, cost, created_at)
		VALUES ($1, $2, $3, 'icon', 'deepseek', 'flash', 1, 1, 3000000000, $4)`, uuid.New(), f.acme.ID, f.website.ID, at(13))
	job := uuid.New()
	exec(ctx, t, f.pool, "INSERT INTO principals (id, kind, display_name, created_at, org_id) VALUES ($1, 'job', 'build', now(), $2)", job, f.acme.ID)
	exec(ctx, t, f.pool, "INSERT INTO jobs (principal_id, org_id, repo_id, name) VALUES ($1, $2, $3, 'build')", job, f.acme.ID, f.website.ID)
	exec(ctx, t, f.pool, `INSERT INTO job_runs (id, org_id, repo_id, number, job_id, sha, ref, trigger, definition, state, started_at, ended_at)
		VALUES ($1, $2, $3, 1, $4, $5, 'refs/heads/main', '{}', '{}', 'succeeded', $6, $7)`,
		uuid.New(), f.acme.ID, f.website.ID, job, shaA, at(12), at(12).Add(90*time.Second))
	exec(ctx, t, f.pool, "UPDATE pushes SET committed_at = $2, merged_heads = '[]' WHERE repo_id = $1", f.website.ID, at(9))
	exec(ctx, t, f.pool, `UPDATE pushes SET merged_heads = '[{"branch": "feature"}]' WHERE id = $1`, f.second.ID)
	for name, status := range map[string]string{"feature": "ready", "stray": "blocked"} {
		exec(ctx, t, f.pool, "UPDATE branches SET status = $1 WHERE repo_id = $2 AND name = $3 AND archived_at IS NULL", status, f.website.ID, name)
	}
	exec(ctx, t, f.pool, `INSERT INTO issues (id, org_id, number, title, status, created_at, updated_at, closed_at, repo_id)
		VALUES ($1, $2, 1, 'Opened', 'todo', $3, $3, NULL, $6), ($4, $2, 2, 'Closed', 'delivered', $5, $5, $5, $7)`,
		uuid.New(), f.acme.ID, at(8), uuid.New(), at(-48), f.website.ID, f.secret.ID)
}

// dayLine says what d is as "date: tasks, spent, minutes, jobs".
func dayLine(d overview.Day) string {
	return fmt.Sprintf("%s: %d tasks, %d spent, %d min, %d jobs", d.Date.Format("2006-01-02 MST"), d.TaskCount, d.Spend, d.JobMinutes, d.JobRunCount)
}

// repoLine says what r is as "repo: commits, merged, tasks, spent, minutes, jobs".
func repoLine(r overview.RepositoryFigures) string {
	return fmt.Sprintf("%s: %d commits, %d merged, %d tasks, %d spent, %d min, %d jobs", r.RepoSlug, r.CommitCount, r.MergedBranchCount, r.TaskCount, r.Spend, r.JobMinutes, r.JobRunCount)
}

// seedShares adds to seedOverview's day a task of Scout's of each end, a task each of Keeper, website's own agent, and of
// Warden, secret's, and a run of secret's job lint, of five minutes and a half.
func seedShares(t *testing.T, f *agentFixture) {
	t.Helper()
	ctx := context.Background()
	at := overviewDay.Add(14 * time.Hour)
	for state, capped := range map[string]bool{"succeeded": false, "failed": false, "failed ": true, "cancelled": false, "waiting": false} {
		task := f.assigned(t, state, false, uuid.Nil)
		exec(ctx, t, f.pool, "UPDATE agent_tasks SET state = trim($2), cap_reached = $3, created_at = $4, ended_at = CASE WHEN $2 <> 'waiting' THEN $4::timestamptz END WHERE id = $1", task.ID, state, capped, at)
	}
	for name, repoID := range map[string]uuid.UUID{"Keeper": f.website.ID, "Warden": f.secret.ID} {
		agent := f.created(t, name)
		exec(ctx, t, f.pool, "UPDATE agents SET repo_id = $2 WHERE principal_id = $1", agent.ID, repoID)
		task := f.assigned(t, name+"'s", false, uuid.Nil)
		exec(ctx, t, f.pool, "UPDATE agent_tasks SET agent_id = $2, state = 'succeeded', created_at = $3, ended_at = $3 WHERE id = $1", task.ID, agent.ID, at)
	}
	job := uuid.New()
	exec(ctx, t, f.pool, "INSERT INTO principals (id, kind, display_name, created_at, org_id) VALUES ($1, 'job', 'lint', now(), $2)", job, f.acme.ID)
	exec(ctx, t, f.pool, "INSERT INTO jobs (principal_id, org_id, repo_id, name) VALUES ($1, $2, $3, 'lint')", job, f.acme.ID, f.secret.ID)
	if err := f.g.Record(ctx, pushOf(f.secret.ID, f.olivia, "pack-3", []git.RefUpdate{{Name: "refs/heads/main", Old: git.ZeroSHA, New: shaA}}, commit(shaA, person("Ada", "ada@example.com")))); err != nil {
		t.Fatal(err)
	}
	f.process(t)
	exec(ctx, t, f.pool, `INSERT INTO job_runs (id, org_id, repo_id, number, job_id, sha, ref, trigger, definition, state, started_at, ended_at)
		VALUES ($1, $2, $3, 1, $4, $5, 'refs/heads/main', '{}', '{}', 'failed', $6, $7)`, uuid.New(), f.acme.ID, f.secret.ID, job, shaA, at, at.Add(330*time.Second))
}

// TestOverviewShares checks how a period's tasks stand, and its agents' and its jobs' shares of it, each only what the
// viewer reads.
func TestOverviewShares(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	seedOverview(t, f)
	seedShares(t, f)
	ctx := context.Background()
	day, err := overview.PeriodIn("2026-06-10", "2026-06-10", "UTC", overviewDay)
	if err != nil {
		t.Fatal(err)
	}
	before, err := overview.PeriodIn("", "2026-05-31", "UTC", overviewDay)
	if err != nil {
		t.Fatal(err)
	}
	outcomes := agents.TaskOutcomes{SucceededCount: 3, FailedCount: 2, CappedCount: 1, CancelledCount: 1, ActiveCount: 2}
	tests := []struct {
		name         string
		repoIDs      []uuid.UUID
		period       overview.Period
		wantOutcomes agents.TaskOutcomes
		wantAgents   []string
		wantJobs     []overview.JobFigures
	}{
		{name: "for who reads both repositories", repoIDs: []uuid.UUID{f.website.ID, f.secret.ID}, period: day, wantOutcomes: outcomes,
			wantAgents: []string{"Scout: 6 tasks, 1500000 spent", "Keeper: 1 tasks, 0 spent", "Warden: 1 tasks, 0 spent"},
			wantJobs:   []overview.JobFigures{{RepoSlug: "secret", Name: "lint", Minutes: 6, RunCount: 1}, {RepoSlug: "website", Name: "build", Minutes: 2, RunCount: 1}}},
		{name: "for who reads website alone", repoIDs: []uuid.UUID{f.website.ID}, period: day, wantOutcomes: outcomes,
			wantAgents: []string{"Scout: 6 tasks, 1500000 spent", "Keeper: 1 tasks, 0 spent"},
			wantJobs:   []overview.JobFigures{{RepoSlug: "website", Name: "build", Minutes: 2, RunCount: 1}}},
		{name: "for who reads no repository", period: day, wantOutcomes: outcomes, wantAgents: []string{"Scout: 6 tasks, 1500000 spent"}, wantJobs: []overview.JobFigures{}},
		{name: "a month before", repoIDs: []uuid.UUID{f.website.ID, f.secret.ID}, period: before, wantJobs: []overview.JobFigures{}},
	}
	for _, tt := range tests {
		got, err := NewOverviewStore(f.pool).Overview(ctx, f.acme.ID, tt.repoIDs, nil, tt.period)
		if err != nil {
			t.Fatalf("%s: Overview() = %v", tt.name, err)
		}
		var byAgent []string
		for _, a := range got.ByAgent {
			byAgent = append(byAgent, fmt.Sprintf("%s: %d tasks, %d spent", a.Agent.DisplayName, a.TaskCount, a.Spend))
		}
		if got.Outcomes != tt.wantOutcomes || !slices.Equal(byAgent, tt.wantAgents) || !slices.Equal(got.ByJob, tt.wantJobs) {
			t.Errorf("%s: Overview() = outcomes %+v, agents %q, jobs %+v; want %+v, %q, %+v", tt.name, got.Outcomes, byAgent, got.ByJob, tt.wantOutcomes, tt.wantAgents, tt.wantJobs)
		}
	}
}

// TestOverviewStore checks that an organization's overview counts what stands and sums, by day in the period's zone
// and by each repository asked for, what happened in the period alone.
func TestOverviewStore(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	seedOverview(t, f)
	s := NewOverviewStore(f.pool)
	ctx := context.Background()
	// Of website's two open branches, stray stopped moving.
	exec(ctx, t, f.pool, "UPDATE branches SET updated_at = now() - interval '8 days' WHERE repo_id = $1 AND name = 'stray'", f.website.ID)
	period := func(from, to, zone string) overview.Period {
		p, err := overview.PeriodIn(from, to, zone, overviewDay)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	tests := []struct {
		name               string
		repos, issueRepos  []uuid.UUID
		period             overview.Period
		wantDays, wantRepo []string
		wantReady          [2]int64
		wantOpened         int64
	}{
		{name: "two days in UTC", repos: []uuid.UUID{f.website.ID, f.secret.ID}, period: period("2026-06-09", "2026-06-10", "UTC"),
			wantDays: []string{"2026-06-09 UTC: 1 tasks, 250000 spent, 0 min, 0 jobs", "2026-06-10 UTC: 1 tasks, 3001500000 spent, 2 min, 1 jobs"},
			wantRepo: []string{"website: 4 commits, 1 merged, 1 tasks, 3001500000 spent, 2 min, 1 jobs"}, wantReady: [2]int64{1, 1}, wantOpened: 1},
		{name: "the evening before is the day itself in Jerusalem", repos: []uuid.UUID{f.website.ID}, period: period("2026-06-10", "2026-06-10", "Asia/Jerusalem"),
			wantDays: []string{"2026-06-10 IDT: 2 tasks, 3001750000 spent, 2 min, 1 jobs"},
			wantRepo: []string{"website: 4 commits, 1 merged, 1 tasks, 3001500000 spent, 2 min, 1 jobs"}, wantReady: [2]int64{1, 1}, wantOpened: 1},
		{name: "only the evening before", repos: []uuid.UUID{f.website.ID}, period: period("2026-06-09", "2026-06-09", "UTC"),
			wantDays: []string{"2026-06-09 UTC: 1 tasks, 250000 spent, 0 min, 0 jobs"}, wantReady: [2]int64{1, 1}},
		{name: "a repository nothing happened in", repos: []uuid.UUID{f.secret.ID}, period: period("2026-06-10", "2026-06-10", "UTC"),
			wantDays: []string{"2026-06-10 UTC: 1 tasks, 3001500000 spent, 2 min, 1 jobs"}, wantOpened: 1},
		{name: "the issues of the repository that holds them", issueRepos: []uuid.UUID{f.website.ID}, period: period("2026-06-08", "2026-06-08", "UTC"), wantReady: [2]int64{0, 0}},
		{name: "a month before", repos: []uuid.UUID{f.website.ID}, period: period("", "2026-05-31", "UTC"), wantReady: [2]int64{1, 1}},
	}
	// Acme's built-in agents count beside Scout.
	members := int64(count(t, f.pool, "SELECT count(*) FROM memberships WHERE org_id = $1", f.acme.ID))
	agentCount := int64(count(t, f.pool, "SELECT count(*) FROM agents WHERE org_id = $1", f.acme.ID))
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := s.Overview(ctx, f.acme.ID, tt.repos, tt.issueRepos, tt.period)
			if err != nil {
				t.Fatalf("Overview() error = %v", err)
			}
			var days, repos []string
			for _, d := range got.Days {
				days = append(days, dayLine(d))
			}
			for _, r := range got.ByRepository {
				repos = append(repos, repoLine(r))
			}
			if !slices.Equal(days, tt.wantDays) || !slices.Equal(repos, tt.wantRepo) {
				t.Errorf("Overview() = days %q, repositories %q; want %q, %q", days, repos, tt.wantDays, tt.wantRepo)
			}
			if got.MemberCount != members || got.AgentCount != agentCount || got.WorkingAgents != 1 || got.QueuedTasks != 1 ||
				[2]int64{got.ReadyBranches, got.BlockedBranches} != tt.wantReady || got.MovingBranches != tt.wantReady[0] || got.Issues == nil || *got.Issues != (overview.Issues{OpenCount: 1, OpenedCount: tt.wantOpened}) {
				t.Errorf("Overview() counts = %d members, %d agents, %d working, %d queued, %d ready, %d blocked, %d moving, issues %+v; want %d, %d, 1, 1, %v, the Ready one moving, {1 %d}",
					got.MemberCount, got.AgentCount, got.WorkingAgents, got.QueuedTasks, got.ReadyBranches, got.BlockedBranches, got.MovingBranches, got.Issues, members, agentCount, tt.wantReady, tt.wantOpened)
			}
		})
	}
}
