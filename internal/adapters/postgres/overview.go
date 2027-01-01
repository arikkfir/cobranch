package postgres

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/overview"
)

// OverviewStore reads the figures of an organization, and of its repositories, from its tasks, their spend, its job runs,
// deliveries, pushes, commits, branches and issues.
type OverviewStore struct {
	db *DB
}

// NewOverviewStore returns the overview's store on pool's database.
func NewOverviewStore(pool *pgxpool.Pool) *OverviewStore {
	return &OverviewStore{db: newDB(pool)}
}

var _ overview.Store = (*OverviewStore)(nil)

// Overview reads how the organization's work stands and what it did over p: its counts, those of issues
// over the ones in the scopes of issueScopeIDs or over every issue for nil, the days of p that saw anything, how its tasks
// stand, its agents and its jobs, and the repositories of repoIDs that saw anything, costliest first (overview.Store).
func (s *OverviewStore) Overview(ctx context.Context, orgID uuid.UUID, repoIDs, issueScopeIDs []uuid.UUID, p overview.Period) (overview.Overview, error) {
	since, until := p.Since(), p.Until()
	c, err := s.db.In(orgID).OverviewCounts(ctx, queries.OverviewCountsParams{OrgID: orgID, Since: since, Until: until, RepoIDs: repoIDs, IssueScopeIDs: issueScopeIDs,
		MovedSince: time.Now().AddDate(0, 0, -code.MovingDays)})
	if err != nil {
		return overview.Overview{}, fmt.Errorf("counting the figures of organization %s: %w", orgID, err)
	}
	out := overview.Overview{MemberCount: c.MemberCount, AgentCount: c.AgentCount, Issues: &overview.Issues{OpenCount: c.OpenIssueCount, OpenedCount: c.OpenedIssueCount},
		ReadyBranches: c.ReadyBranchCount, BlockedBranches: c.BlockedBranchCount, MovingBranches: c.MovingBranchCount, WorkingAgents: c.WorkingAgentCount, QueuedTasks: c.QueuedTaskCount}
	days, err := s.db.In(orgID).OverviewDays(ctx, queries.OverviewDaysParams{Zone: p.Zone, OrgID: orgID, Since: since, Until: until})
	if err != nil {
		return overview.Overview{}, fmt.Errorf("summing the days of organization %s: %w", orgID, err)
	}
	for _, d := range days {
		out.Days = append(out.Days, overview.Day{Date: dateIn(d.Day, p.From.Location()),
			Figures: overview.Figures{TaskCount: d.Tasks, Spend: agents.USD(d.Spent), JobMinutes: d.JobMinutes, JobRunCount: d.Jobs}})
	}
	if out.Outcomes, err = s.outcomes(ctx, orgID, p); err != nil {
		return overview.Overview{}, err
	}
	if out.ByAgent, err = s.byAgent(ctx, orgID, repoIDs, p); err != nil {
		return overview.Overview{}, err
	}
	if out.ByJob, err = s.byJob(ctx, orgID, repoIDs, p); err != nil {
		return overview.Overview{}, err
	}
	repos, err := s.db.In(orgID).OverviewRepositories(ctx, queries.OverviewRepositoriesParams{OrgID: orgID, Since: since, Until: until, RepoIDs: repoIDs})
	if err != nil {
		return overview.Overview{}, fmt.Errorf("summing the repositories of organization %s: %w", orgID, err)
	}
	for _, r := range repos {
		out.ByRepository = append(out.ByRepository, overview.RepositoryFigures{RepoID: r.ID, RepoSlug: r.Slug, CommitCount: r.Commits, MergedBranchCount: r.Merged,
			Figures: overview.Figures{TaskCount: r.Tasks, Spend: agents.USD(r.Spent), JobMinutes: r.JobMinutes, JobRunCount: r.Jobs}})
	}
	return out, nil
}

// outcomes counts how the organization's tasks queued in p stand now.
func (s *OverviewStore) outcomes(ctx context.Context, orgID uuid.UUID, p overview.Period) (agents.TaskOutcomes, error) {
	r, err := s.db.In(orgID).OverviewOutcomes(ctx, orgID, p.Since(), p.Until())
	if err != nil {
		return agents.TaskOutcomes{}, fmt.Errorf("counting the outcomes of organization %s's tasks: %w", orgID, err)
	}
	return agents.TaskOutcomes{SucceededCount: r.Succeeded, FailedCount: r.Failed, CappedCount: r.Capped, CancelledCount: r.Cancelled, ActiveCount: r.Active}, nil
}

// byAgent sums up the organization's agents that did anything in p, the busiest first, but those that a repository out
// of repoIDs declares.
func (s *OverviewStore) byAgent(ctx context.Context, orgID uuid.UUID, repoIDs []uuid.UUID, p overview.Period) ([]overview.AgentFigures, error) {
	rows, err := s.db.In(orgID).OverviewAgents(ctx, queries.OverviewAgentsParams{OrgID: orgID, Since: p.Since(), Until: p.Until(), RepoIDs: repoIDs})
	if err != nil {
		return nil, fmt.Errorf("summing the agents of organization %s: %w", orgID, err)
	}
	out := make([]overview.AgentFigures, 0, len(rows))
	for _, r := range rows {
		out = append(out, overview.AgentFigures{Agent: agents.Principal{ID: r.PrincipalID, DisplayName: r.Name, Username: orEmpty(r.Username)},
			TaskCount: r.Tasks, Spend: agents.USD(r.Spent)})
	}
	return out, nil
}

// byJob sums up the jobs of the repositories of repoIDs that ran longest in p, the longest first.
func (s *OverviewStore) byJob(ctx context.Context, orgID uuid.UUID, repoIDs []uuid.UUID, p overview.Period) ([]overview.JobFigures, error) {
	rows, err := s.db.In(orgID).OverviewJobs(ctx, queries.OverviewJobsParams{OrgID: orgID, RepoIDs: repoIDs, Since: p.Since(), Until: p.Until(), Lim: overview.MaxJobs})
	if err != nil {
		return nil, fmt.Errorf("summing the jobs of organization %s: %w", orgID, err)
	}
	out := make([]overview.JobFigures, 0, len(rows))
	for _, r := range rows {
		out = append(out, overview.JobFigures{RepoSlug: r.RepoSlug, Name: r.Name, Minutes: r.JobMinutes, RunCount: r.Jobs})
	}
	return out, nil
}

// RepositorySettingsCounts counts what the parts of the repository's settings hold of its own now (overview.Store).
func (s *OverviewStore) RepositorySettingsCounts(ctx context.Context, repoID uuid.UUID) (overview.RepositorySettingsCounts, error) {
	c, err := s.db.Of(Repositories, repoID).RepositorySettingsCounts(ctx, repoID)
	if err != nil {
		return overview.RepositorySettingsCounts{}, fmt.Errorf("counting what the settings of repository %s hold: %w", repoID, err)
	}
	return overview.RepositorySettingsCounts{
		Secrets:  overview.SecretsSummary{SecretCount: c.SecretCount},
		Mirrors:  overview.MirrorsSummary{MirrorCount: c.MirrorCount, WaitingMirrorCount: c.WaitingMirrorCount, FailingMirrorCount: c.FailingMirrorCount},
		Webhooks: overview.WebhooksSummary{WebhookCount: c.WebhookCount, FailingWebhookCount: c.FailingWebhookCount},
		Labels:   overview.LabelsSummary{LabelCount: c.LabelCount},
	}, nil
}

// SettingsCounts counts what each part of the organization's settings holds now (overview.Store).
func (s *OverviewStore) SettingsCounts(ctx context.Context, orgID uuid.UUID) (overview.SettingsCounts, error) {
	c, err := s.db.In(orgID).SettingsCounts(ctx, orgID, time.Now(), auth.AnonymousRoles)
	if err != nil {
		return overview.SettingsCounts{}, fmt.Errorf("counting what the settings of organization %s hold: %w", orgID, err)
	}
	return overview.SettingsCounts{
		Members:       overview.MembersSummary{MemberCount: c.MemberCount, InvitationCount: &c.InvitationCount, JoinRequestCount: &c.JoinRequestCount},
		Roles:         overview.RolesSummary{RoleCount: c.RoleCount, OwnRoleCount: c.OwnRoleCount},
		APIKeys:       overview.APIKeysSummary{APIKeyCount: c.ApiKeyCount, UnusedAPIKeyCount: c.UnusedApiKeyCount},
		ConnectedApps: overview.ConnectedAppsSummary{AppCount: c.ConnectedAppCount},
		Secrets:       overview.SecretsSummary{SecretCount: c.SecretCount},
		Webhooks:      overview.WebhooksSummary{WebhookCount: c.WebhookCount, FailingWebhookCount: c.FailingWebhookCount},
		Agents:        overview.AgentsSummary{AgentCount: c.AgentCount},
		Reviewers:     overview.ReviewersSummary{ReviewerCount: c.ReviewerCount, RequiredReviewerCount: c.RequiredReviewerCount},
		Models:        overview.ModelsSummary{ProviderCount: c.ModelProviderCount, BrokenProviderCount: c.BrokenModelProviderCount, UsedModelCount: c.UsedModelCount},
	}, nil
}
