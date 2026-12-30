package code

import (
	"context"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"

	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
)

// MovingDays is how many days a branch counts as moving after a push last moved its head; after them it is quiet.
const MovingDays = 7

// movingListed is the most moving branches OpenBranches lists of a repository.
const movingListed = 30

// BranchState is an open branch, one that is live, not main, and not merged, with what tells whom it needs and whether
// it moves: little enough to weigh every branch of an organization.
type BranchState struct {
	ID     uuid.UUID
	RepoID uuid.UUID
	Status BranchStatus
	Checks []Check
	// AuthorID is the principal who wrote its head; uuid.Nil when none matches the author.
	AuthorID uuid.UUID
	// Reviewed is whether the viewer reviewed its head, and Queued whether the merge queue holds it, which a visitor
	// doesn't read.
	Reviewed  bool
	Queued    bool
	UpdatedAt time.Time
}

// moves reports whether a push moved b's head since the time a branch goes quiet.
func (b BranchState) moves(quietBefore time.Time) bool { return !b.UpdatedAt.Before(quietBefore) }

// BranchSummary is a branch, live or archived, as a list that shows only how far each got names it.
type BranchSummary struct {
	ID     uuid.UUID
	RepoID uuid.UUID
	Repo   string
	Number int
	Name   string
	Status BranchStatus
	// Author wrote its head; nil when no principal matches the author, or the viewer may not see who.
	Author    *Actor
	UpdatedAt time.Time
	Stops     *BranchStops
}

// OpenBranches sums up the open branches of a repository, as a viewer sees them.
type OpenBranches struct {
	Count        int64
	BlockedCount int64
	// MovingCount counts those whose head moved in the last week, and Moving lists the 30 of them that moved last.
	MovingCount int64
	Moving      []BranchSummary
	// NeedsViewerCount counts those that wait for the viewer to act, and QueuedCount those the merge queue holds; both nil
	// for a visitor, whom no branch needs and who doesn't see the queue.
	NeedsViewerCount *int64
	QueuedCount      *int64
}

// OpenBranches sums up the open branches of each of the organization's repositories of repoIDs, by the repository's ID,
// as v sees them. The lists of repositories and a repository's home say it. It takes repo.read on each, and leaves out
// a repository without it.
func (s *Service) OpenBranches(ctx context.Context, v Viewer, orgID uuid.UUID, repoIDs []uuid.UUID) (map[uuid.UUID]*OpenBranches, error) {
	ctx, span := tracer.Start(ctx, "code.Service.OpenBranches")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.organization.id", orgID.String()), attribute.Int("cobranch.repository_count", len(repoIDs)))
	may, err := s.repositoriesWith(ctx, v, orgID, repos.PermRead, repos.PermMerge, PermReview)
	if err != nil {
		return nil, recordFailure(span, "summing up the open branches", err)
	}
	ownRepoIDs, err := s.authz.OwnRepositories(ctx, v.ID, orgID, repos.PermRead)
	if err != nil {
		return nil, recordFailure(span, "summing up the open branches", fmt.Errorf("listing the repositories the viewer's own grants let them read: %w", err))
	}
	readIDs := slices.DeleteFunc(slices.Clone(repoIDs), func(id uuid.UUID) bool { return !slices.Contains(may[repos.PermRead], id) })
	summaries := make(map[uuid.UUID]*OpenBranches, len(readIDs))
	for _, id := range readIDs {
		summaries[id] = &OpenBranches{}
		if slices.Contains(ownRepoIDs, id) {
			summaries[id].NeedsViewerCount, summaries[id].QueuedCount = new(int64), new(int64)
		}
	}
	states, err := s.store.OpenBranchStates(ctx, v.ID, readIDs)
	if err != nil {
		return nil, recordFailure(span, "summing up the open branches", err)
	}
	var movingIDs []uuid.UUID
	quietBefore := time.Now().AddDate(0, 0, -MovingDays)
	for _, b := range states { // the latest moved first
		sum := summaries[b.RepoID]
		sum.add(b, needOf(v.ID, b, may))
		if b.moves(quietBefore) {
			if sum.MovingCount++; sum.MovingCount <= movingListed {
				movingIDs = append(movingIDs, b.ID)
			}
		}
	}
	moving, err := s.store.BranchSummaries(ctx, readIDs, movingIDs)
	if err != nil {
		return nil, recordFailure(span, "summing up the open branches", err)
	}
	for _, b := range moving {
		summaries[b.RepoID].Moving = append(summaries[b.RepoID].Moving, b)
	}
	return summaries, nil
}

// add counts b, which needs the viewer for need, "" when it doesn't, among o's branches. Whether it moves is its
// caller's to count.
func (o *OpenBranches) add(b BranchState, need Need) {
	o.Count++
	if b.Status == StatusBlocked {
		o.BlockedCount++
	}
	if o.NeedsViewerCount != nil && need.acts() {
		*o.NeedsViewerCount++
	}
	if o.QueuedCount != nil && b.Queued {
		*o.QueuedCount++
	}
}

// MovingQuery is which of an organization's moving branches MovingBranches answers: those whose head AuthorID wrote,
// or everyone's for uuid.Nil, on the page After names, a page's Next, or on the first when it is empty.
type MovingQuery struct {
	AuthorID uuid.UUID
	After    string
}

// movingCursor is where a page of MovingBranches starts: after b, of which it knows what orders it alone. It reads as
// b's need, the microseconds since the epoch of its last move and its ID, with dots between.
func movingCursor(b weighedBranch) string {
	return string(b.need) + "." + strconv.FormatInt(b.UpdatedAt.UnixMicro(), 10) + "." + b.ID.String()
}

// parseMovingCursor is the branch the cursor was made of, with what orders it alone.
func parseMovingCursor(cursor string) (weighedBranch, error) {
	parts := strings.Split(cursor, ".")
	if len(parts) == 3 && (parts[0] == "" || slices.Contains(needOrder, Need(parts[0]))) {
		micros, microsErr := strconv.ParseInt(parts[1], 10, 64)
		id, idErr := uuid.Parse(parts[2])
		if microsErr == nil && idErr == nil {
			return weighedBranch{need: Need(parts[0]), BranchState: BranchState{ID: id, UpdatedAt: time.UnixMicro(micros)}}, nil
		}
	}
	return weighedBranch{}, &orgs.ValidationError{Field: "cursor", Code: "cursor.invalid", Message: "no page of the moving branches starts here"}
}

// MovingPage is a page of the branches of an organization that need a viewer or move.
type MovingPage struct {
	// Count counts them on every page, and NeedsViewerCount those of them that wait for the viewer to act.
	Count            int64
	NeedsViewerCount int64
	// Branches are the page's; Need is empty for one that only moves.
	Branches []Attention
	// Next is the cursor of the page after it; empty on the last.
	Next string
}

// movingPageSize is how many branches a page of MovingBranches holds.
const movingPageSize = 50

// MovingBranches pages through the branches of the organization's repositories v reads that wait for v to act, by need
// as Attention orders them, then those whose head moved in the last week, each group the latest moved first. Today shows
// them. It takes org.read, and answers orgs.ErrNotFound without it.
func (s *Service) MovingBranches(ctx context.Context, v Viewer, orgID uuid.UUID, q MovingQuery) (MovingPage, error) {
	ctx, span := tracer.Start(ctx, "code.Service.MovingBranches")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.organization.id", orgID.String()))
	page, err := s.movingBranches(ctx, v, orgID, q)
	return page, recordFailure(span, "listing the moving branches", err)
}

func (s *Service) movingBranches(ctx context.Context, v Viewer, orgID uuid.UUID, q MovingQuery) (MovingPage, error) {
	var after *weighedBranch
	if q.After != "" {
		b, err := parseMovingCursor(q.After)
		if err != nil {
			return MovingPage{}, err
		}
		after = &b
	}
	weighed, readIDs, err := s.weighed(ctx, v, orgID)
	if err != nil {
		return MovingPage{}, err
	}
	quietBefore := time.Now().AddDate(0, 0, -MovingDays)
	var page MovingPage
	listed := make([]weighedBranch, 0, len(weighed))
	for _, b := range weighed {
		if !b.need.acts() {
			b.need = "" // its own jobs and reviews move it
		}
		if (q.AuthorID != uuid.Nil && b.AuthorID != q.AuthorID) || (b.need == "" && !b.moves(quietBefore)) {
			continue
		}
		page.Count++
		if b.need != "" {
			page.NeedsViewerCount++
		}
		if after == nil || compareWeighed(b, *after) > 0 {
			listed = append(listed, b)
		}
	}
	slices.SortFunc(listed, compareWeighed)
	if len(listed) > movingPageSize {
		listed = listed[:movingPageSize]
		page.Next = movingCursor(listed[movingPageSize-1])
	}
	page.Branches, err = s.attentionOf(ctx, readIDs, listed)
	return page, err
}

// landedListed is the most branches LandedBranches lists.
const landedListed = 50

// LandedBranches are the branches of an organization that merged lately: how many, and the 50 that merged last.
type LandedBranches struct {
	Count    int64
	Branches []BranchSummary
}

// LandedBranches lists the branches of the organization's repositories v reads that merged from since on, live or
// archived, the latest merged first: those whose head authorID wrote, or everyone's for uuid.Nil. Today shows them. It
// takes org.read, and answers orgs.ErrNotFound without it.
func (s *Service) LandedBranches(ctx context.Context, v Viewer, orgID, authorID uuid.UUID, since time.Time) (LandedBranches, error) {
	ctx, span := tracer.Start(ctx, "code.Service.LandedBranches")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.organization.id", orgID.String()))
	may, err := s.repositoriesOfMember(ctx, v, orgID, repos.PermRead)
	if err != nil {
		return LandedBranches{}, recordFailure(span, "listing the landed branches", err)
	}
	landed, err := s.store.LandedBranches(ctx, may[repos.PermRead], authorID, since, landedListed)
	return landed, recordFailure(span, "listing the landed branches", err)
}
