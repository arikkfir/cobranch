package rest

import (
	"context"
	"time"

	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/overview"
)

// GetRepositoryStanding answers how the repository stands now, or 304 while the caller holds that answer, after waiting
// for it to change as wait asks.
func (a api) GetRepositoryStanding(ctx context.Context, req GetRepositoryStandingRequestObject) (GetRepositoryStandingResponseObject, error) {
	v, repo, waits, err := a.codeList(ctx, req.Org, req.Repo, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) (overview.RepositoryStanding, error) {
		st, err := a.overview.RepositoryStanding(ctx, v, repo.ID)
		return st, fail(err, "repository")
	}, func(ctx context.Context) (<-chan overview.RepositoryStanding, error) {
		standings, err := a.overview.FollowRepositoryStanding(ctx, v, repo.ID)
		return standings, fail(err, "repository")
	}, func(st overview.RepositoryStanding) (GetRepositoryStandingResponseObject, bool, error) {
		out := GetRepositoryStanding200JSONResponse{Body: repositoryStanding(st)}
		return listAnswer("repository-standing", out.Body, req.Params.IfNoneMatch,
			func(etag string) GetRepositoryStandingResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) GetRepositoryStandingResponseObject {
				return GetRepositoryStanding304Response{Headers: GetRepositoryStanding304ResponseHeaders{ETag: etag}}
			})
	})
}

// repositoryStanding is st as the API shows it.
func repositoryStanding(st overview.RepositoryStanding) RepositoryStanding {
	out := RepositoryStanding{
		Main: MainStanding{Commit: optional(st.Main.Commit), State: Liveness(st.Main.Liveness), Environments: mapAll(st.Main.Environments, mainEnvironment)},
		Branches: OpenBranchCounts{OpenCount: st.OpenBranchCount, MovingCount: st.MovingBranchCount, NeedsViewerCount: st.NeedsViewerCount,
			QueuedCount: st.QueuedBranchCount},
		RunningRunCount: st.RunningRunCount,
	}
	if st.Issues != nil {
		out.Issues = &RepositoryIssueCounts{OpenCount: st.Issues.OpenCount, BlockedCount: st.Issues.BlockedCount}
	}
	return out
}

// mainEnvironment is e as the API shows it.
func mainEnvironment(e overview.MainEnvironment) MainEnvironment {
	out := MainEnvironment{Id: e.ID, Target: *principal(&e.Target), State: Liveness(e.Liveness), Commit: optional(e.Commit), Since: utc(e.HeldSince),
		Health: EnvironmentHealth(e.Health), Paused: e.Paused}
	if d := e.Delivery; d != nil {
		out.Delivery = &MainDelivery{Number: d.Number, Kind: DeliveryKind(d.Kind), Commit: d.Commit, State: DeliveryState(d.State), EndedAt: utc(d.EndedAt)}
	}
	return out
}

// GetRepositoryStatistics answers what the repository did over a span of days in a time zone, the last 30 in UTC by
// default, or 304 while the caller holds that answer.
func (a api) GetRepositoryStatistics(ctx context.Context, req GetRepositoryStatisticsRequestObject) (GetRepositoryStatisticsResponseObject, error) {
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
	out := GetRepositoryStatistics200JSONResponse{Body: repositoryStatistics(st)}
	answer, _, err := listAnswer("repository-statistics", out.Body, req.Params.IfNoneMatch,
		func(etag string) GetRepositoryStatisticsResponseObject { out.Headers.ETag = etag; return out },
		func(etag string) GetRepositoryStatisticsResponseObject {
			return GetRepositoryStatistics304Response{Headers: GetRepositoryStatistics304ResponseHeaders{ETag: etag}}
		})
	return answer, err
}

// repositoryStatistics is st as the API shows it, its days written in the period's zone.
func repositoryStatistics(st overview.RepositoryStatistics) RepositoryStatistics {
	out := RepositoryStatistics{From: day(st.Period.From), To: day(st.Period.To), Zone: st.Period.Zone, MergedBranchCount: st.MergedBranchCount,
		Runs:       Outcomes{SuccessCount: st.Runs.SuccessCount, FailureCount: st.Runs.FailureCount},
		Deliveries: Outcomes{SuccessCount: st.Deliveries.SuccessCount, FailureCount: st.Deliveries.FailureCount},
		Days: mapAll(st.Days, func(d overview.CommitDay) CommitDay {
			return CommitDay{Date: day(d.Date), PeopleCommitCount: d.PeopleCommitCount, AgentCommitCount: d.AgentCommitCount, AutomationCommitCount: d.AutomationCommitCount}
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
func repositoryFacts(f code.RepositoryFacts) RepositoryFacts {
	out := RepositoryFacts{Commit: f.Commit, CommitCount: f.History.CommitCount, FirstCommitAt: f.History.FirstCommitAt.UTC(),
		Languages: mapAll(f.Languages, func(l code.Language) Language { return Language{Name: l.Name, Bytes: l.Bytes} }),
		Licenses:  mapAll(f.Licenses, func(l code.License) License { return License{Path: l.Path, SpdxID: optional(l.SPDXID)} })}
	if f.LatestTag != nil {
		out.LatestTag = &LatestTag{Name: f.LatestTag.Name, CreatedAt: f.LatestTag.CreatedAt.UTC()}
	}
	return out
}

// commitAuthors are authors as the API shows them.
func commitAuthors(authors overview.Authors) CommitAuthors {
	return CommitAuthors{Count: authors.Count, Latest: mapAll(authors.Latest, func(p code.Principal) Principal { return *principal(&p) })}
}
