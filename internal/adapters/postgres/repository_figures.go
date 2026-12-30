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

// RepositoryStanding reads how the repository stands: main's commit and the environments that follow it, its open
// branches, those whose head moved since movedSince as moving, and its running runs (overview.Store).
func (s *OverviewStore) RepositoryStanding(ctx context.Context, repoID uuid.UUID, movedSince time.Time) (overview.RepositoryStanding, error) {
	c, err := s.db.Of(Repositories, repoID).StandingCounts(ctx, repoID, movedSince)
	if err != nil {
		return overview.RepositoryStanding{}, fmt.Errorf("counting the branches and runs of repository %s: %w", repoID, err)
	}
	rows, err := s.db.Of(Repositories, repoID).EnvironmentsOfMain(ctx, repoID)
	if err != nil {
		return overview.RepositoryStanding{}, fmt.Errorf("listing the environments of main of repository %s: %w", repoID, err)
	}
	out := overview.RepositoryStanding{Main: overview.Main{Commit: c.MainHead}, OpenBranchCount: c.OpenBranchCount, MovingBranchCount: c.MovingBranchCount,
		RunningRunCount: c.RunningRunCount}
	for _, r := range rows {
		e := overview.MainEnvironment{ID: r.ID, Target: code.Principal{ID: r.TargetID, DisplayName: r.TargetName}, Commit: r.Revision, HeldSince: r.HeldSince,
			Health: code.Health(r.Health), Paused: r.Paused}
		if r.DeliveryNumber != 0 {
			e.Delivery = &overview.MainDelivery{Number: r.DeliveryNumber, Kind: code.DeliveryKind(r.DeliveryKind), State: code.DeliveryState(r.DeliveryState),
				Commit: r.DeliverySha, EndedAt: r.DeliveryEndedAt}
		}
		out.Main.Environments = append(out.Main.Environments, e)
	}
	return out, nil
}

// RepositoryIssues counts the repository's open and Blocked issues (overview.Store).
func (s *OverviewStore) RepositoryIssues(ctx context.Context, repoID uuid.UUID) (*overview.RepositoryIssues, error) {
	c, err := s.db.Of(Repositories, repoID).RepositoryIssues(ctx, repoID)
	if err != nil {
		return nil, fmt.Errorf("counting the issues of repository %s: %w", repoID, err)
	}
	return &overview.RepositoryIssues{OpenCount: c.OpenIssueCount, BlockedCount: c.BlockedIssueCount}, nil
}

// QueuedBranchCount counts the branches the repository's merge queue holds (overview.Store).
func (s *OverviewStore) QueuedBranchCount(ctx context.Context, repoID uuid.UUID) (*int64, error) {
	queuedBranchCount, err := s.db.Of(Repositories, repoID).QueuedBranchCount(ctx, repoID)
	if err != nil {
		return nil, fmt.Errorf("counting the merge queue of repository %s: %w", repoID, err)
	}
	return &queuedBranchCount, nil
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
