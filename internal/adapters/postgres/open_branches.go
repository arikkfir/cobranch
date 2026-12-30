package postgres

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
)

// OpenBranchStates lists, latest moved first, every open branch of the repositories of repoIDs with what tells whom it
// needs (code.Store). A visitor's say nothing of the merge queue, whose table their role may not read.
func (s *CodeStore) OpenBranchStates(ctx context.Context, viewerID uuid.UUID, repoIDs []uuid.UUID) ([]code.BranchState, error) {
	if len(repoIDs) == 0 {
		return nil, nil
	}
	rows, err := s.db.OfAny(Repositories, repoIDs).OpenBranchStates(ctx, &viewerID, repoIDs)
	if err != nil {
		return nil, fmt.Errorf("listing the open branches: %w", err)
	}
	queued := map[uuid.UUID]bool{}
	if !auth.Visiting(ctx) {
		ids, err := s.db.OfAny(Repositories, repoIDs).QueuedBranches(ctx, repoIDs)
		if err != nil {
			return nil, fmt.Errorf("listing the branches in the merge queues: %w", err)
		}
		for _, id := range ids {
			queued[id] = true
		}
	}
	states := make([]code.BranchState, 0, len(rows))
	for _, r := range rows {
		checks, err := checksOf(r.Checks)
		if err != nil {
			return nil, err
		}
		b := code.BranchState{ID: r.ID, RepoID: r.RepoID, Status: openStatus(r.Status), Checks: checks, Reviewed: r.Reviewed, Queued: queued[r.ID], UpdatedAt: r.UpdatedAt}
		if r.AuthorID != nil {
			b.AuthorID = *r.AuthorID
		}
		states = append(states, b)
	}
	return states, nil
}

// openStatus is the status of a branch other than main as the database holds it: Processing until a push worked it out.
func openStatus(status *string) code.BranchStatus {
	if status == nil {
		return code.StatusProcessing
	}
	return code.BranchStatus(*status)
}

// BranchesAmong reads those of ids that are live branches of the repositories of repoIDs, each with its head commit and
// its repository (code.Store).
func (s *CodeStore) BranchesAmong(ctx context.Context, repoIDs, ids []uuid.UUID) ([]code.RepoBranch, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	rows, err := s.db.OfAny(Repositories, repoIDs).BranchesAmong(ctx, repoIDs, ids)
	if err != nil {
		return nil, fmt.Errorf("reading the branches: %w", err)
	}
	out := make([]code.RepoBranch, 0, len(rows))
	heads := map[uuid.UUID][]string{}
	for _, r := range rows {
		b, err := branchFrom(liveRow(r))
		if err != nil {
			return nil, err
		}
		out = append(out, code.RepoBranch{RepoID: r.RepoID, Repo: r.RepoSlug, Branch: b})
		heads[r.RepoID] = append(heads[r.RepoID], r.Head)
	}
	for repoID, shas := range heads {
		commits, err := s.CommitsAt(ctx, repoID, shas)
		if err != nil {
			return nil, err
		}
		for i := range out {
			if c, ok := commits[out[i].Head]; ok && out[i].RepoID == repoID {
				out[i].Commit = &c
			}
		}
	}
	branches := make([]code.Branch, len(out))
	for i := range out {
		branches[i] = out[i].Branch
	}
	if err := s.withReviews(ctx, s.db.OfAny(Repositories, repoIDs), branches); err != nil {
		return nil, err
	}
	if err := s.withAutoMerges(ctx, s.db.OfAny(Repositories, repoIDs), branches); err != nil {
		return nil, err
	}
	if err := s.withQueuePlacesIn(ctx, out, branches); err != nil {
		return nil, err
	}
	if err := withStops(ctx, s.db.OfAny(Repositories, repoIDs), branches); err != nil {
		return nil, err
	}
	for i := range out {
		out[i].Branch = branches[i]
	}
	return out, nil
}

// liveRow is a branch's row as LiveBranches reads it, without its repository.
func liveRow(r queries.BranchesAmongRow) queries.LiveBranchesRow {
	return queries.LiveBranchesRow{ID: r.ID, Number: r.Number, Name: r.Name, Head: r.Head, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt, Base: r.Base, Ahead: r.Ahead,
		Behind: r.Behind, Merges: r.Merges, Status: r.Status, Checks: r.Checks, RequiredAnnotations: r.RequiredAnnotations,
		LinearHistory: r.LinearHistory, RequiredApprovals: r.RequiredApprovals, RequiredReviewers: r.RequiredReviewers,
		RequiredMergeQueueTimeoutSeconds: r.RequiredMergeQueueTimeoutSeconds, RequiredResolvedThreads: r.RequiredResolvedThreads, RequiredLinkedIssue: r.RequiredLinkedIssue, MergedHead: r.MergedHead, MergedBase: r.MergedBase,
		MergedBy: r.MergedBy, MergedByName: r.MergedByName, MergedByUsername: r.MergedByUsername, MergedAt: r.MergedAt, SettingsError: r.SettingsError, ManualJobs: r.ManualJobs}
}

// BranchSummaries reads the branches of the repositories of repoIDs that ids names, in the order of ids, each with its
// stops (code.Store).
func (s *CodeStore) BranchSummaries(ctx context.Context, repoIDs, ids []uuid.UUID) ([]code.BranchSummary, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	rows, err := s.db.OfAny(Repositories, repoIDs).BranchSummaries(ctx, repoIDs, ids)
	if err != nil {
		return nil, fmt.Errorf("reading the branches: %w", err)
	}
	stops, err := branchStopsOf(ctx, s.db.OfAny(Repositories, repoIDs), ids)
	if err != nil {
		return nil, err
	}
	out := make([]code.BranchSummary, 0, len(rows))
	for _, r := range rows {
		out = append(out, code.BranchSummary{ID: r.ID, RepoID: r.RepoID, Repo: r.RepoSlug, Number: int(r.Number), Name: r.Name, Status: openStatus(r.Status),
			Author: actorOf(r.AuthorID, r.AuthorName, r.AuthorUsername, r.AuthorKind), UpdatedAt: r.UpdatedAt, Stops: stops[r.ID]})
	}
	return out, nil
}

// LandedBranches counts the branches of the repositories of repoIDs that merged from since on, and lists the latest limit
// of them, those of authorID alone unless it is uuid.Nil (code.Store).
func (s *CodeStore) LandedBranches(ctx context.Context, repoIDs []uuid.UUID, authorID uuid.UUID, since time.Time, limit int) (code.LandedBranches, error) {
	params := queries.LandedBranchesParams{RepoIDs: repoIDs, Since: since, RowLimit: int32(limit)} //nolint:gosec // a page's size
	if authorID != uuid.Nil {
		params.AuthorID = &authorID
	}
	rows, err := s.db.OfAny(Repositories, repoIDs).LandedBranches(ctx, params)
	if err != nil {
		return code.LandedBranches{}, fmt.Errorf("listing the landed branches: %w", err)
	}
	if len(rows) == 0 {
		return code.LandedBranches{}, nil
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.ID)
	}
	branches, err := s.BranchSummaries(ctx, repoIDs, ids)
	return code.LandedBranches{Count: rows[0].LandedBranchCount, Branches: branches}, err
}
