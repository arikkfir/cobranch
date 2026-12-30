package graphql

import (
	"context"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/overview"
)

// Overview is the service of the figures of an organization and of its repositories, and of the summary of an
// organization's settings, as GraphQL uses it.
type Overview interface {
	Overview(ctx context.Context, v overview.Viewer, orgID uuid.UUID, p overview.Period) (overview.Overview, error)
	SettingsSummary(ctx context.Context, v overview.Viewer, orgID uuid.UUID) (overview.SettingsSummary, error)
	Today(ctx context.Context, v overview.Viewer, orgID uuid.UUID, q overview.TodayQuery) (overview.Today, error)
	Home(ctx context.Context, v overview.Viewer, yoursAfter, publicAfter string) (overview.Home, error)
	RepositoryStanding(ctx context.Context, v overview.Viewer, orgID, repoID uuid.UUID) (overview.RepositoryStanding, error)
	RepositoryStandings(ctx context.Context, v overview.Viewer, orgID uuid.UUID) ([]overview.RepositoryStanding, error)
	RepositoryStatistics(ctx context.Context, v overview.Viewer, repoID uuid.UUID, p overview.Period) (overview.RepositoryStatistics, error)
}

// organizationOverview is o as the API shows it, its days written in the period's zone.
func organizationOverview(o overview.Overview) *models.OrganizationOverview {
	out := &models.OrganizationOverview{From: day(o.Period.From), To: day(o.Period.To), Zone: o.Period.Zone, Members: o.MemberCount, Repositories: o.RepositoryCount,
		Agents: o.AgentCount, ReadyBranches: o.ReadyBranches, BlockedBranches: o.BlockedBranches, MovingBranches: o.MovingBranches, WorkingAgents: o.WorkingAgents, QueuedTasks: o.QueuedTasks,
		Totals: &models.OverviewFigures{Tasks: o.Totals.TaskCount, SpentUsd: o.Totals.Spend.String(), JobMinutes: o.Totals.JobMinutes, Jobs: o.Totals.JobRunCount},
		Days: mapAll(o.Days, func(d overview.Day) *models.OverviewDay {
			return &models.OverviewDay{Date: day(d.Date), Tasks: d.TaskCount, SpentUsd: d.Spend.String(), JobMinutes: d.JobMinutes, Jobs: d.JobRunCount}
		}),
		ByRepository: mapAll(o.ByRepository, func(r overview.RepositoryFigures) *models.OverviewRepository {
			return &models.OverviewRepository{Repository: r.RepoSlug, Commits: r.CommitCount, Merged: r.MergedBranchCount, Tasks: r.TaskCount, SpentUsd: r.Spend.String(),
				JobMinutes: r.JobMinutes, Jobs: r.JobRunCount}
		}),
		Outcomes: taskOutcomes(o.Outcomes),
		ByAgent: mapAll(o.ByAgent, func(f overview.AgentFigures) *models.OverviewAgent {
			return &models.OverviewAgent{Agent: agentPrincipal(&f.Agent), Tasks: f.TaskCount, SpentUsd: f.Spend.String()}
		}),
		ByJob: mapAll(o.ByJob, func(j overview.JobFigures) *models.OverviewJob {
			return &models.OverviewJob{Repository: j.RepoSlug, Name: j.Name, JobMinutes: j.Minutes, Jobs: j.RunCount}
		})}
	if o.Issues != nil {
		out.Issues = &models.OverviewIssues{OpenCount: o.Issues.OpenCount, OpenedCount: o.Issues.OpenedCount}
	}
	return out
}

// day is the date t falls on in its own zone, such as 2026-11-05.
func day(t time.Time) string { return t.Format("2006-01-02") }
