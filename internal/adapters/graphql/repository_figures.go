package graphql

import (
	"time"

	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/overview"
)

// repositoryStanding is st as the API shows it.
func repositoryStanding(st overview.RepositoryStanding) *RepositoryStanding {
	out := &RepositoryStanding{
		Main: &MainStanding{Commit: optional(st.Main.Commit), State: Liveness(upper(st.Main.Liveness)),
			Environments: mapAll(st.Main.Environments, mainEnvironment)},
		Branches: &OpenBranchCounts{OpenCount: st.OpenBranchCount, MovingCount: st.MovingBranchCount, NeedsViewerCount: st.NeedsViewerCount,
			QueuedCount: st.QueuedBranchCount},
		RunningRunCount: st.RunningRunCount,
	}
	if st.Issues != nil {
		out.Issues = &RepositoryIssueCounts{OpenCount: st.Issues.OpenCount, BlockedCount: st.Issues.BlockedCount}
	}
	return out
}

// mainEnvironment is e as the API shows it.
func mainEnvironment(e overview.MainEnvironment) *MainEnvironment {
	out := &MainEnvironment{ID: e.ID.String(), Target: commitPrincipal(&e.Target), State: Liveness(upper(e.Liveness)), Commit: optional(e.Commit),
		Since: utc(e.HeldSince), Health: EnvironmentHealth(upper(e.Health)), Paused: e.Paused}
	if d := e.Delivery; d != nil {
		out.Delivery = &MainDelivery{Number: d.Number, Kind: DeliveryKind(upper(d.Kind)), Commit: d.Commit, State: DeliveryState(upper(d.State)),
			EndedAt: utc(d.EndedAt)}
	}
	return out
}

// repositoryStatistics is st as the API shows it, its days written in the period's zone.
func repositoryStatistics(st overview.RepositoryStatistics) *RepositoryStatistics {
	out := &RepositoryStatistics{From: day(st.Period.From), To: day(st.Period.To), Zone: st.Period.Zone, MergedBranchCount: st.MergedBranchCount,
		Runs:       &Outcomes{SuccessCount: st.Runs.SuccessCount, FailureCount: st.Runs.FailureCount},
		Deliveries: &Outcomes{SuccessCount: st.Deliveries.SuccessCount, FailureCount: st.Deliveries.FailureCount},
		Days: mapAll(st.Days, func(d overview.CommitDay) *CommitDay {
			return &CommitDay{Date: day(d.Date), PeopleCommitCount: d.PeopleCommitCount, AgentCommitCount: d.AgentCommitCount,
				AutomationCommitCount: d.AutomationCommitCount}
		}),
		People: commitAuthors(st.People), Agents: commitAuthors(st.Agents), GitDataBytes: st.GitDataBytes}
	if st.PushToLive != nil {
		seconds := int64(*st.PushToLive / time.Second)
		out.PushToLiveSeconds = &seconds
	}
	return out
}

// commitAuthors are authors as the API shows them.
func commitAuthors(authors overview.Authors) *CommitAuthors {
	return &CommitAuthors{Count: authors.Count, Latest: mapAll(authors.Latest, func(p code.Principal) *PrincipalRef { return commitPrincipal(&p) })}
}
