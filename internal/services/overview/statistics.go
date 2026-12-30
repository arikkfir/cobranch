package overview

import (
	"cmp"
	"context"
	"slices"
	"time"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
)

const (
	// statisticsDays is how many days a repository's statistics cover when its first isn't asked for.
	statisticsDays = 30
	// authorsListed is the most people, and the most agents, a repository's statistics name.
	authorsListed = 10
)

// RepositoryStatistics is what a repository did over a period.
type RepositoryStatistics struct {
	Period            Period
	MergedBranchCount int64
	// PushToLive is the median time from the push of a merged head until every environment that follows main held the
	// merge; nil when none did in the period, as when nothing follows main.
	PushToLive *time.Duration
	// Runs and Deliveries are how its job runs and its deliveries ended, over the period's days in UTC.
	Runs       Outcomes
	Deliveries Outcomes
	// Days are the period's days, first to last, each with the commits written then.
	Days []CommitDay
	// People and Agents are who wrote them.
	People Authors
	Agents Authors
	// GitDataBytes is the size of its Git data now.
	GitDataBytes int64
	// Facts are what its code says of itself now; nil before the Git servers worked them out.
	Facts *code.RepositoryFacts
}

// Outcomes counts what ended well and what failed; one that was cancelled did neither.
type Outcomes struct {
	SuccessCount int64
	FailureCount int64
}

// CommitDay counts the commits written on one day of a period, as its first moment in the period's zone: by people, by
// agents, and by automation, which is everyone else, such as a job.
type CommitDay struct {
	Date                  time.Time
	PeopleCommitCount     int64
	AgentCommitCount      int64
	AutomationCommitCount int64
}

// Authors counts who wrote commits, and names those the viewer may see who wrote the latest, latest first, at most
// authorsListed.
type Authors struct {
	Count  int64
	Latest []code.Principal
}

// AuthorDay is what one author wrote in a repository on one day. Key tells the author from every other.
type AuthorDay struct {
	Date time.Time
	Key  string
	// Kind is the author's; empty for one the push worker hasn't matched to a principal yet, and for one the viewer may
	// not see, who has no Principal either.
	Kind        auth.Kind
	Principal   *code.Principal
	CommitCount int64
	LatestAt    time.Time
}

// StatisticsPeriodIn reads the days from and to in zone as PeriodIn does, but covers the 30 days that end on to when
// from is empty.
func StatisticsPeriodIn(from, to, zone string, now time.Time) (Period, error) {
	p, err := PeriodIn(from, to, zone, now)
	if err == nil && from == "" {
		p.From = p.To.AddDate(0, 0, 1-statisticsDays)
	}
	return p, err
}

// RepositoryStatistics answers what the repository did over p, as v sees it. It takes repo.read, and answers
// repos.ErrNotFound without it. Every day of p has its entry.
func (s *Service) RepositoryStatistics(ctx context.Context, v Viewer, repoID uuid.UUID, p Period) (RepositoryStatistics, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.RepositoryStatistics", trace.WithAttributes(
		attribute.String("cobranch.repository.id", repoID.String()),
		attribute.String("cobranch.overview.from", p.From.Format(dateLayout)),
		attribute.String("cobranch.overview.to", p.To.Format(dateLayout)),
		attribute.String("cobranch.overview.zone", p.Zone)))
	defer span.End()
	if _, _, err := s.reads(ctx, v, repoID); err != nil {
		return RepositoryStatistics{}, recordFailure(span, "reading the repository's statistics", err)
	}
	st, err := s.store.RepositoryStatistics(ctx, repoID, p)
	if err != nil {
		return RepositoryStatistics{}, recordFailure(span, "reading the repository's statistics", err)
	}
	authorDays, err := s.store.AuthorDays(ctx, repoID, p)
	if err != nil {
		return RepositoryStatistics{}, recordFailure(span, "reading the repository's authors", err)
	}
	if st.Facts, err = s.store.RepositoryFacts(ctx, repoID); err != nil {
		return RepositoryStatistics{}, recordFailure(span, "reading the repository's facts", err)
	}
	st.Period, st.Days = p, commitDays(p, authorDays)
	st.People = authorsOf(authorDays, isPerson)
	st.Agents = authorsOf(authorDays, isAgent)
	return st, nil
}

// isPerson reports whether an author of kind counts as a person: a user, or one Cobranch can't name.
func isPerson(kind auth.Kind) bool { return kind == "" || kind == auth.KindUser }

// isAgent reports whether an author of kind is an agent.
func isAgent(kind auth.Kind) bool { return kind == auth.KindAgent }

// commitDays sums authorDays up by day, with an entry for each of p's days, first to last.
func commitDays(p Period, authorDays []AuthorDay) []CommitDay {
	all := p.Days()
	out, indexByDate := make([]CommitDay, len(all)), make(map[string]int, len(all))
	for i, d := range all {
		out[i], indexByDate[d.Format(dateLayout)] = CommitDay{Date: d}, i
	}
	for _, a := range authorDays {
		i, ok := indexByDate[a.Date.Format(dateLayout)]
		switch {
		case !ok:
		case isPerson(a.Kind):
			out[i].PeopleCommitCount += a.CommitCount
		case isAgent(a.Kind):
			out[i].AgentCommitCount += a.CommitCount
		default:
			out[i].AutomationCommitCount += a.CommitCount
		}
	}
	return out
}

// authorsOf counts the authors of authorDays whose kind is one that includes admits, and names the latest.
func authorsOf(authorDays []AuthorDay, includes func(auth.Kind) bool) Authors {
	latestByKey := map[string]AuthorDay{}
	for _, a := range authorDays {
		if known, ok := latestByKey[a.Key]; includes(a.Kind) && (!ok || a.LatestAt.After(known.LatestAt)) {
			latestByKey[a.Key] = a
		}
	}
	out := Authors{Count: int64(len(latestByKey))}
	named := make([]AuthorDay, 0, len(latestByKey))
	for _, a := range latestByKey {
		if a.Principal != nil {
			named = append(named, a)
		}
	}
	slices.SortFunc(named, func(a, b AuthorDay) int {
		return cmp.Or(b.LatestAt.Compare(a.LatestAt), cmp.Compare(a.Key, b.Key))
	})
	for _, a := range named[:min(len(named), authorsListed)] {
		out.Latest = append(out.Latest, *a.Principal)
	}
	return out
}
