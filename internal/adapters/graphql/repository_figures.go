package graphql

import (
	"time"

	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/overview"
)

// repositoryStanding is st as the API shows it.
func repositoryStanding(st overview.RepositoryStanding) *models.RepositoryStanding {
	b := st.Branches
	out := &models.RepositoryStanding{Main: mainStanding(st.Main), RunningRunCount: st.RunningRunCount,
		Branches: &models.OpenBranchCounts{OpenCount: b.Count, BlockedCount: b.BlockedCount, MovingCount: b.MovingCount, NeedsViewerCount: b.NeedsViewerCount, QueuedCount: b.QueuedCount},
		Moving:   mapAll(b.Moving, branchSummary),
		People:   mapAll(st.People, func(a code.Actor) *models.Actor { return actor(&a) }),
	}
	if st.Issues != nil {
		out.Issues = &models.RepositoryIssueCounts{OpenCount: st.Issues.OpenCount, BlockedCount: st.Issues.BlockedCount}
	}
	return out
}

// mainStanding is m as the API shows it.
func mainStanding(m overview.Main) *models.MainStanding {
	return &models.MainStanding{Commit: optional(m.Commit), State: models.Liveness(upper(m.Liveness)), LiveSince: utc(m.LiveSince), Environments: mapAll(m.Environments, mainEnvironment)}
}

// branchSummary is b as the API shows it.
func branchSummary(b code.BranchSummary) *models.BranchSummary {
	return &models.BranchSummary{ID: b.ID.String(), Repository: b.Repo, Number: b.Number, Name: b.Name, Status: models.BranchStatus(upper(b.Status)), Author: actor(b.Author),
		UpdatedAt: b.UpdatedAt.UTC(), Stops: branchStops(b.Stops)}
}

// mainEnvironment is e as the API shows it.
func mainEnvironment(e overview.MainEnvironment) *models.MainEnvironment {
	out := &models.MainEnvironment{ID: e.ID.String(), Target: commitPrincipal(&e.Target), State: models.Liveness(upper(e.Liveness)), Commit: optional(e.Commit),
		Since: utc(e.HeldSince), Health: models.EnvironmentHealth(upper(e.Health)), Paused: e.Paused}
	if d := e.Delivery; d != nil {
		out.Delivery = &models.MainDelivery{Number: d.Number, Kind: models.DeliveryKind(upper(d.Kind)), Commit: d.Commit, State: models.DeliveryState(upper(d.State)),
			EndedAt: utc(d.EndedAt)}
	}
	return out
}

// repositoryStatistics is st as the API shows it, its days written in the period's zone.
func repositoryStatistics(st overview.RepositoryStatistics) *models.RepositoryStatistics {
	out := &models.RepositoryStatistics{From: day(st.Period.From), To: day(st.Period.To), Zone: st.Period.Zone, MergedBranchCount: st.MergedBranchCount,
		Runs:       &models.Outcomes{SuccessCount: st.Runs.SuccessCount, FailureCount: st.Runs.FailureCount},
		Deliveries: &models.Outcomes{SuccessCount: st.Deliveries.SuccessCount, FailureCount: st.Deliveries.FailureCount},
		Days: mapAll(st.Days, func(d overview.CommitDay) *models.CommitDay {
			return &models.CommitDay{Date: day(d.Date), PeopleCommitCount: d.PeopleCommitCount, AgentCommitCount: d.AgentCommitCount,
				AutomationCommitCount: d.AutomationCommitCount}
		}),
		People: commitAuthors(st.People), Agents: commitAuthors(st.Agents), GitDataBytes: st.GitDataBytes}
	if st.PushToLive != nil {
		seconds := int64(*st.PushToLive / time.Second)
		out.PushToLiveSeconds = &seconds
	}
	if st.Facts != nil {
		out.Facts = repositoryFacts(*st.Facts)
	}
	return out
}

// repositoryFacts are f as the API shows them.
func repositoryFacts(f code.RepositoryFacts) *models.RepositoryFacts {
	out := &models.RepositoryFacts{Commit: f.Commit, CommitCount: f.History.CommitCount, FirstCommitAt: f.History.FirstCommitAt.UTC(),
		Languages: mapAll(f.Languages, func(l code.Language) *models.Language { return &models.Language{Name: l.Name, Bytes: l.Bytes} }),
		Licenses:  mapAll(f.Licenses, func(l code.License) *models.License { return &models.License{Path: l.Path, SpdxID: optional(l.SPDXID)} })}
	if f.LatestTag != nil {
		out.LatestTag = &models.LatestTag{Name: f.LatestTag.Name, CreatedAt: f.LatestTag.CreatedAt.UTC()}
	}
	return out
}

// commitAuthors are authors as the API shows them.
func commitAuthors(authors overview.Authors) *models.CommitAuthors {
	return &models.CommitAuthors{Count: authors.Count, Latest: mapAll(authors.Latest, func(p code.Principal) *models.PrincipalRef { return commitPrincipal(&p) })}
}
