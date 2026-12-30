package rest

import (
	"context"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/services/overview"
)

// Overview is the service of the figures of an organization and of its repositories, and of the summary of an
// organization's settings, as the API uses it.
type Overview interface {
	Overview(ctx context.Context, v overview.Viewer, orgID uuid.UUID, p overview.Period) (overview.Overview, error)
	FollowOverview(ctx context.Context, v overview.Viewer, orgID uuid.UUID, p overview.Period) (<-chan overview.Overview, error)
	SettingsSummary(ctx context.Context, v overview.Viewer, orgID uuid.UUID) (overview.SettingsSummary, error)
	FollowSettingsSummary(ctx context.Context, v overview.Viewer, orgID uuid.UUID) (<-chan overview.SettingsSummary, error)
	RepositorySettingsSummary(ctx context.Context, v overview.Viewer, orgID, repoID uuid.UUID) (overview.RepositorySettingsSummary, error)
	FollowRepositorySettingsSummary(ctx context.Context, v overview.Viewer, orgID, repoID uuid.UUID) (<-chan overview.RepositorySettingsSummary, error)
	Today(ctx context.Context, v overview.Viewer, orgID uuid.UUID, q overview.TodayQuery) (overview.Today, error)
	FollowToday(ctx context.Context, v overview.Viewer, orgID uuid.UUID, q overview.TodayQuery) (<-chan overview.Today, error)
	Home(ctx context.Context, v overview.Viewer, yoursAfter, publicAfter string) (overview.Home, error)
	RepositoryStanding(ctx context.Context, v overview.Viewer, orgID, repoID uuid.UUID) (overview.RepositoryStanding, error)
	FollowRepositoryStanding(ctx context.Context, v overview.Viewer, orgID, repoID uuid.UUID) (<-chan overview.RepositoryStanding, error)
	RepositoryStandings(ctx context.Context, v overview.Viewer, orgID uuid.UUID) ([]overview.RepositoryStanding, error)
	FollowRepositoryStandings(ctx context.Context, v overview.Viewer, orgID uuid.UUID) (<-chan []overview.RepositoryStanding, error)
	RepositoryStatistics(ctx context.Context, v overview.Viewer, repoID uuid.UUID, p overview.Period) (overview.RepositoryStatistics, error)
}

// GetOrganizationOverview answers how the organization's work stands and what it did over a span of days in a time
// zone, this month so far in UTC by default, or 304 while the caller holds that answer, after waiting for it to change
// as wait asks.
func (a api) GetOrganizationOverview(ctx context.Context, req orgsapi.GetOrganizationOverviewRequestObject) (orgsapi.GetOrganizationOverviewResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	p, err := overview.PeriodIn(orEmpty(req.Params.From), orEmpty(req.Params.To), orEmpty(req.Params.Zone), time.Now())
	if err != nil {
		return nil, fail(err, "organization")
	}
	return readList(ctx, waits, func(ctx context.Context) (overview.Overview, error) {
		o, err := a.overview.Overview(ctx, v, org.ID, p)
		return o, fail(err, "organization")
	}, func(ctx context.Context) (<-chan overview.Overview, error) {
		o, err := a.overview.FollowOverview(ctx, v, org.ID, p)
		return o, fail(err, "organization")
	}, func(o overview.Overview) (orgsapi.GetOrganizationOverviewResponseObject, bool, error) {
		body := organizationOverview(o)
		return listAnswer("overview", body, req.Params.IfNoneMatch,
			func(etag string) orgsapi.GetOrganizationOverviewResponseObject {
				return orgsapi.GetOrganizationOverview200JSONResponse{Body: body, Headers: orgsapi.GetOrganizationOverview200ResponseHeaders{ETag: etag}}
			},
			func(etag string) orgsapi.GetOrganizationOverviewResponseObject {
				return orgsapi.GetOrganizationOverview304Response{Headers: orgsapi.GetOrganizationOverview304ResponseHeaders{ETag: etag}}
			})
	})
}

// organizationOverview is o as the API shows it, its days written in the period's zone.
func organizationOverview(o overview.Overview) orgsapi.OrganizationOverview {
	out := orgsapi.OrganizationOverview{From: day(o.Period.From), To: day(o.Period.To), Zone: o.Period.Zone, Members: o.MemberCount, Repositories: o.RepositoryCount,
		Agents: o.AgentCount, ReadyBranches: o.ReadyBranches, BlockedBranches: o.BlockedBranches, MovingBranches: o.MovingBranches, WorkingAgents: o.WorkingAgents, QueuedTasks: o.QueuedTasks,
		Totals: orgsapi.OverviewFigures{Tasks: o.Totals.TaskCount, SpentUSD: usd(o.Totals.Spend), JobMinutes: o.Totals.JobMinutes, Jobs: o.Totals.JobRunCount},
		Days: mapAll(o.Days, func(d overview.Day) orgsapi.OverviewDay {
			return orgsapi.OverviewDay{Date: day(d.Date), Tasks: d.TaskCount, SpentUSD: usd(d.Spend), JobMinutes: d.JobMinutes, Jobs: d.JobRunCount}
		}),
		ByRepository: mapAll(o.ByRepository, func(r overview.RepositoryFigures) orgsapi.OverviewRepository {
			return orgsapi.OverviewRepository{Repository: r.RepoSlug, Commits: r.CommitCount, Merged: r.MergedBranchCount, Tasks: r.TaskCount, SpentUSD: usd(r.Spend),
				JobMinutes: r.JobMinutes, Jobs: r.JobRunCount}
		}),
		Outcomes: taskOutcomes(o.Outcomes),
		ByAgent: mapAll(o.ByAgent, func(f overview.AgentFigures) orgsapi.OverviewAgent {
			return orgsapi.OverviewAgent{Agent: *agentPrincipal(&f.Agent), Tasks: f.TaskCount, SpentUSD: usd(f.Spend)}
		}),
		ByJob: mapAll(o.ByJob, func(j overview.JobFigures) orgsapi.OverviewJob {
			return orgsapi.OverviewJob{Repository: j.RepoSlug, Name: j.Name, JobMinutes: j.Minutes, Jobs: j.RunCount}
		})}
	if o.Issues != nil {
		out.Issues = &orgsapi.OverviewIssues{OpenCount: o.Issues.OpenCount, OpenedCount: o.Issues.OpenedCount}
	}
	return out
}

// day is the date t falls on in its own zone, such as 2026-11-05.
func day(t time.Time) string { return t.Format("2006-01-02") }
