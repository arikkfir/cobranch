package postgres

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/overview"
)

// RepositoryStandings reads how each of the repositories of repoIDs stands, by slug: main's commit and the environments
// that follow it, its running runs, and whoever pushed last (overview.Store).
func (s *OverviewStore) RepositoryStandings(ctx context.Context, repoIDs []uuid.UUID) ([]overview.RepositoryStanding, error) {
	if len(repoIDs) == 0 {
		return nil, nil
	}
	facts, err := s.db.OfAny(Repositories, repoIDs).StandingFacts(ctx, repoIDs)
	if err != nil {
		return nil, fmt.Errorf("reading the mains and runs of the repositories: %w", err)
	}
	rows, err := s.db.OfAny(Repositories, repoIDs).EnvironmentsOfMain(ctx, repoIDs)
	if err != nil {
		return nil, fmt.Errorf("listing the environments of the repositories' mains: %w", err)
	}
	environments := map[uuid.UUID][]overview.MainEnvironment{}
	for _, r := range rows {
		e := overview.MainEnvironment{ID: r.ID, Target: code.Principal{ID: r.TargetID, DisplayName: r.TargetName}, Commit: r.Revision, HeldSince: r.HeldSince,
			Health: code.Health(r.Health), Paused: r.Paused}
		if r.DeliveryNumber != 0 {
			e.Delivery = &overview.MainDelivery{Number: r.DeliveryNumber, Kind: code.DeliveryKind(r.DeliveryKind), State: code.DeliveryState(r.DeliveryState),
				Commit: r.DeliverySha, EndedAt: r.DeliveryEndedAt}
		}
		environments[r.RepoID] = append(environments[r.RepoID], e)
	}
	out := make([]overview.RepositoryStanding, 0, len(facts))
	for _, f := range facts {
		st := overview.RepositoryStanding{RepoID: f.RepoID, Repo: f.RepoSlug, Main: overview.Main{Commit: f.MainHead, Environments: environments[f.RepoID]}, RunningRunCount: f.RunningRunCount}
		if pusher := actorOf(f.PusherID, f.PusherName, f.PusherUsername, f.PusherKind); pusher != nil {
			st.People = []code.Actor{*pusher}
		}
		out = append(out, st)
	}
	return out, nil
}

// RepositoryIssues counts the open and Blocked issues of each of the repositories of repoIDs that has any, by ID
// (overview.Store).
func (s *OverviewStore) RepositoryIssues(ctx context.Context, repoIDs []uuid.UUID) (map[uuid.UUID]overview.RepositoryIssues, error) {
	if len(repoIDs) == 0 {
		return nil, nil
	}
	rows, err := s.db.OfAny(Repositories, repoIDs).RepositoryIssues(ctx, repoIDs)
	if err != nil {
		return nil, fmt.Errorf("counting the issues of the repositories: %w", err)
	}
	counts := make(map[uuid.UUID]overview.RepositoryIssues, len(rows))
	for _, r := range rows {
		counts[r.RepoID] = overview.RepositoryIssues{OpenCount: r.OpenIssueCount, BlockedCount: r.BlockedIssueCount}
	}
	return counts, nil
}

// Answered counts what the principal did in the organization from since on that others waited for (overview.Store).
func (s *OverviewStore) Answered(ctx context.Context, orgID, principalID uuid.UUID, since time.Time) (overview.Answered, error) {
	c, err := s.db.In(orgID).AnsweredCounts(ctx, orgID, &principalID, since)
	if err != nil {
		return overview.Answered{}, fmt.Errorf("counting what principal %s answered in organization %s: %w", principalID, orgID, err)
	}
	return overview.Answered{ReviewCount: c.ReviewCount, PlanCount: c.PlanCount, QuestionCount: c.QuestionCount, MergedBranchCount: c.MergedBranchCount}, nil
}

// RepositoryStatistics sums up what the repository did over p (overview.Store).
func (s *OverviewStore) RepositoryStatistics(ctx context.Context, repoID uuid.UUID, p overview.Period) (overview.RepositoryStatistics, error) {
	t, err := s.db.Of(Repositories, repoID).RepositoryTotals(ctx, queries.RepositoryTotalsParams{RepoID: repoID, Since: p.Since(), Until: p.Until(),
		FirstDay: pgtype.Date{Time: p.From, Valid: true}, LastDay: pgtype.Date{Time: p.To, Valid: true}})
	if err != nil {
		return overview.RepositoryStatistics{}, fmt.Errorf("summing up repository %s: %w", repoID, err)
	}
	live, err := s.db.Of(Repositories, repoID).PushToLive(ctx, repoID, p.Since(), p.Until())
	if err != nil {
		return overview.RepositoryStatistics{}, fmt.Errorf("measuring how long the merges of repository %s took to go live: %w", repoID, err)
	}
	out := overview.RepositoryStatistics{MergedBranchCount: t.MergedBranchCount, GitDataBytes: t.GitDataBytes,
		Runs:       overview.Outcomes{SuccessCount: t.RunSuccessCount, FailureCount: t.RunFailureCount},
		Deliveries: overview.Outcomes{SuccessCount: t.DeliverySuccessCount, FailureCount: t.DeliveryFailureCount}}
	if live.MergeCount > 0 {
		median := time.Duration(live.MedianSeconds * float64(time.Second)).Round(time.Second)
		out.PushToLive = &median
	}
	return out, nil
}

// AuthorDays lists, by day of p in its zone, who wrote the commits the repository got then (overview.Store).
func (s *OverviewStore) AuthorDays(ctx context.Context, repoID uuid.UUID, p overview.Period) ([]overview.AuthorDay, error) {
	rows, err := s.db.Of(Repositories, repoID).AuthorDays(ctx, queries.AuthorDaysParams{Zone: p.Zone, RepoID: repoID, Since: p.Since(), Until: p.Until()})
	if err != nil {
		return nil, fmt.Errorf("counting the commits of repository %s by author: %w", repoID, err)
	}
	out := make([]overview.AuthorDay, len(rows))
	for i, r := range rows {
		out[i] = overview.AuthorDay{Date: dateIn(r.Day, p.From.Location()), Key: r.UnmatchedEmail, CommitCount: r.CommitCount, LatestAt: r.LatestAt}
		if r.AuthorID != nil {
			out[i].Key = r.AuthorID.String()
		}
		if r.Kind != nil {
			out[i].Kind = auth.Kind(*r.Kind)
			out[i].Principal = &code.Principal{ID: *r.AuthorID, DisplayName: orEmpty(r.DisplayName), Username: orEmpty(r.Username)}
		}
	}
	return out, nil
}

// dateIn is day's first moment in zone loc.
func dateIn(day pgtype.Date, loc *time.Location) time.Time {
	return time.Date(day.Time.Year(), day.Time.Month(), day.Time.Day(), 0, 0, 0, 0, loc)
}
