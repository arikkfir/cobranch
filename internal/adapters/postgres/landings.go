package postgres

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
)

// Landings reads what those of the repository's pushes that pushIDs names brought to its default branch, by push
// (code.Store). A visitor's leave out the reviews of a head that a rewrite of the default branch dropped since, which
// they can't reach.
func (s *CodeStore) Landings(ctx context.Context, repoID uuid.UUID, pushIDs []uuid.UUID) (map[uuid.UUID]code.LandingFacts, error) {
	rows, err := s.db.Of(Repositories, repoID).Landings(ctx, repoID, pushIDs)
	if err != nil {
		return nil, fmt.Errorf("reading what the pushes brought to the default branch: %w", err)
	}
	landings := make(map[uuid.UUID]code.LandingFacts, len(pushIDs))
	for _, r := range rows {
		f, ok := landings[r.ID]
		if !ok {
			f = code.LandingFacts{PushID: r.ID, At: r.CommittedAt, By: actorOf(r.PusherID, r.PusherName, r.PusherUsername, r.PusherKind), CommitSHA: r.Tip,
				CommitCount: int(r.CommitCount)}
		}
		if r.Head != "" {
			merged, err := mergedHeadOf(r)
			if err != nil {
				return nil, fmt.Errorf("reading the merge of %s by push %s: %w", r.Head, r.ID, err)
			}
			if auth.Visiting(ctx) && !r.HeadInMain {
				merged.Reviews = nil
			}
			f.Merges = append(f.Merges, merged)
		}
		landings[r.ID] = f
	}
	return landings, nil
}

// mergedHeadOf is the branch that the push of r merged, at the head it merged. When it went live is recorded of a
// branch's last merge alone.
func mergedHeadOf(r queries.LandingsRow) (code.MergedHead, error) {
	reviews, err := headReviewsOf(r.Reviews)
	if err != nil {
		return code.MergedHead{}, err
	}
	merged := code.MergedHead{SHA: r.Head, Branch: commitBranchOf(r.BranchID, r.Number, r.Name, r.ArchivedAt), Reviews: reviews}
	for _, id := range []*uuid.UUID{r.AuthorID, r.HeadPusherID} {
		if id != nil {
			merged.Authors = append(merged.Authors, *id)
		}
	}
	if r.DeliveredSomewhere && r.MergedHead != nil && *r.MergedHead == r.Head {
		merged.LiveSince = code.LiveSince(r.MergedAt, r.DeliveredAt)
	}
	return merged, nil
}
