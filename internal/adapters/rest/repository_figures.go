package rest

import (
	"context"
	"time"

	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/adapters/rest/reposapi"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/overview"
)

// GetRepositoryStanding answers how the repository stands now, or 304 while the caller holds that answer, after waiting
// for it to change as wait asks.
func (a api) GetRepositoryStanding(ctx context.Context, req reposapi.GetRepositoryStandingRequestObject) (reposapi.GetRepositoryStandingResponseObject, error) {
	v, repo, waits, err := a.codeList(ctx, req.Org, req.Repo, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) (overview.RepositoryStanding, error) {
		st, err := a.overview.RepositoryStanding(ctx, v, repo.OrgID, repo.ID)
		return st, fail(err, "repository")
	}, func(ctx context.Context) (<-chan overview.RepositoryStanding, error) {
		standings, err := a.overview.FollowRepositoryStanding(ctx, v, repo.OrgID, repo.ID)
		return standings, fail(err, "repository")
	}, func(st overview.RepositoryStanding) (reposapi.GetRepositoryStandingResponseObject, bool, error) {
		out := reposapi.GetRepositoryStanding200JSONResponse{Body: repositoryStanding(st)}
		return listAnswer("repository-standing", out.Body, req.Params.IfNoneMatch,
			func(etag string) reposapi.GetRepositoryStandingResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) reposapi.GetRepositoryStandingResponseObject {
				return reposapi.GetRepositoryStanding304Response{Headers: reposapi.GetRepositoryStanding304ResponseHeaders{ETag: etag}}
			})
	})
}

// ListRepositoryStandings answers how each of the organization's repositories that the caller reads stands now, or 304
// while the caller holds that answer, after waiting for it to change as wait asks.
func (a api) ListRepositoryStandings(ctx context.Context, req orgsapi.ListRepositoryStandingsRequestObject) (orgsapi.ListRepositoryStandingsResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) ([]overview.RepositoryStanding, error) {
		standings, err := a.overview.RepositoryStandings(ctx, v, org.ID)
		return standings, fail(err, "organization")
	}, func(ctx context.Context) (<-chan []overview.RepositoryStanding, error) {
		standings, err := a.overview.FollowRepositoryStandings(ctx, v, org.ID)
		return standings, fail(err, "organization")
	}, func(standings []overview.RepositoryStanding) (orgsapi.ListRepositoryStandingsResponseObject, bool, error) {
		out := orgsapi.ListRepositoryStandings200JSONResponse{}
		out.Body.Repositories = mapAll(standings, func(st overview.RepositoryStanding) orgsapi.ListedRepositoryStanding {
			return orgsapi.ListedRepositoryStanding{Repository: st.Repo, Standing: repositoryStanding(st)}
		})
		return listAnswer("repository-standings", out.Body, req.Params.IfNoneMatch,
			func(etag string) orgsapi.ListRepositoryStandingsResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) orgsapi.ListRepositoryStandingsResponseObject {
				return orgsapi.ListRepositoryStandings304Response{Headers: orgsapi.ListRepositoryStandings304ResponseHeaders{ETag: etag}}
			})
	})
}

// repositoryStanding is st as the API shows it.
func repositoryStanding(st overview.RepositoryStanding) commonapi.RepositoryStanding {
	b := st.Branches
	out := commonapi.RepositoryStanding{Main: mainStanding(st.Main), RunningRunCount: st.RunningRunCount,
		Branches: commonapi.OpenBranchCounts{OpenCount: b.Count, BlockedCount: b.BlockedCount, MovingCount: b.MovingCount, NeedsViewerCount: b.NeedsViewerCount, QueuedCount: b.QueuedCount},
		Moving:   mapAll(b.Moving, branchSummary),
		People:   mapAll(st.People, func(a code.Actor) commonapi.Actor { return *actor(&a) }),
	}
	if st.Issues != nil {
		out.Issues = &commonapi.RepositoryIssueCounts{OpenCount: st.Issues.OpenCount, BlockedCount: st.Issues.BlockedCount}
	}
	return out
}

// mainStanding is m as the API shows it.
func mainStanding(m overview.Main) commonapi.MainStanding {
	return commonapi.MainStanding{Commit: optional(m.Commit), State: commonapi.Liveness(m.Liveness), LiveSince: utc(m.LiveSince), Environments: mapAll(m.Environments, mainEnvironment)}
}

// branchSummary is b as the API shows it.
func branchSummary(b code.BranchSummary) commonapi.BranchSummary {
	return commonapi.BranchSummary{Id: b.ID, Repository: b.Repo, Number: b.Number, Name: b.Name, Status: commonapi.BranchStatus(b.Status), Author: actor(b.Author),
		UpdatedAt: b.UpdatedAt.UTC(), Stops: branchStops(b.Stops)}
}

// mainEnvironment is e as the API shows it.
func mainEnvironment(e overview.MainEnvironment) commonapi.MainEnvironment {
	out := commonapi.MainEnvironment{Id: e.ID, Target: *principal(&e.Target), State: commonapi.Liveness(e.Liveness), Commit: optional(e.Commit), Since: utc(e.HeldSince),
		Health: commonapi.EnvironmentHealth(e.Health), Paused: e.Paused}
	if d := e.Delivery; d != nil {
		out.Delivery = &commonapi.MainDelivery{Number: d.Number, Kind: commonapi.DeliveryKind(d.Kind), Commit: d.Commit, State: commonapi.DeliveryState(d.State), EndedAt: utc(d.EndedAt)}
	}
	return out
}

// GetRepositoryStatistics answers what the repository did over a span of days in a time zone, the last 30 in UTC by
// default, or 304 while the caller holds that answer.
func (a api) GetRepositoryStatistics(ctx context.Context, req reposapi.GetRepositoryStatisticsRequestObject) (reposapi.GetRepositoryStatisticsResponseObject, error) {
	v, repo, _, err := a.codeList(ctx, req.Org, req.Repo, nil, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	p, err := overview.StatisticsPeriodIn(orEmpty(req.Params.From), orEmpty(req.Params.To), orEmpty(req.Params.Zone), time.Now())
	if err != nil {
		return nil, fail(err, "repository")
	}
	st, err := a.overview.RepositoryStatistics(ctx, v, repo.ID, p)
	if err != nil {
		return nil, fail(err, "repository")
	}
	out := reposapi.GetRepositoryStatistics200JSONResponse{Body: repositoryStatistics(st)}
	answer, _, err := listAnswer("repository-statistics", out.Body, req.Params.IfNoneMatch,
		func(etag string) reposapi.GetRepositoryStatisticsResponseObject { out.Headers.ETag = etag; return out },
		func(etag string) reposapi.GetRepositoryStatisticsResponseObject {
			return reposapi.GetRepositoryStatistics304Response{Headers: reposapi.GetRepositoryStatistics304ResponseHeaders{ETag: etag}}
		})
	return answer, err
}

// repositoryStatistics is st as the API shows it, its days written in the period's zone.
func repositoryStatistics(st overview.RepositoryStatistics) reposapi.RepositoryStatistics {
	out := reposapi.RepositoryStatistics{From: day(st.Period.From), To: day(st.Period.To), Zone: st.Period.Zone, MergedBranchCount: st.MergedBranchCount,
		Runs:       reposapi.Outcomes{SuccessCount: st.Runs.SuccessCount, FailureCount: st.Runs.FailureCount},
		Deliveries: reposapi.Outcomes{SuccessCount: st.Deliveries.SuccessCount, FailureCount: st.Deliveries.FailureCount},
		Days: mapAll(st.Days, func(d overview.CommitDay) reposapi.CommitDay {
			return reposapi.CommitDay{Date: day(d.Date), PeopleCommitCount: d.PeopleCommitCount, AgentCommitCount: d.AgentCommitCount, AutomationCommitCount: d.AutomationCommitCount}
		}),
		People: commitAuthors(st.People), Agents: commitAuthors(st.Agents), GitDataBytes: st.GitDataBytes}
	if st.PushToLive != nil {
		seconds := int64(st.PushToLive.Seconds())
		out.PushToLiveSeconds = &seconds
	}
	if st.Facts != nil {
		facts := repositoryFacts(*st.Facts)
		out.Facts = &facts
	}
	return out
}

// repositoryFacts are f as the API shows them.
func repositoryFacts(f code.RepositoryFacts) reposapi.RepositoryFacts {
	out := reposapi.RepositoryFacts{Commit: f.Commit, CommitCount: f.History.CommitCount, FirstCommitAt: f.History.FirstCommitAt.UTC(),
		Languages: mapAll(f.Languages, func(l code.Language) reposapi.Language { return reposapi.Language{Name: l.Name, Bytes: l.Bytes} }),
		Licenses: mapAll(f.Licenses, func(l code.License) reposapi.License {
			return reposapi.License{Path: l.Path, SpdxID: optional(l.SPDXID)}
		})}
	if f.LatestTag != nil {
		out.LatestTag = &reposapi.LatestTag{Name: f.LatestTag.Name, CreatedAt: f.LatestTag.CreatedAt.UTC()}
	}
	return out
}

// commitAuthors are authors as the API shows them.
func commitAuthors(authors overview.Authors) reposapi.CommitAuthors {
	return reposapi.CommitAuthors{Count: authors.Count, Latest: mapAll(authors.Latest, func(p code.Principal) commonapi.Principal { return *principal(&p) })}
}
