package postgres

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/repos"
)

// ClaimOverview finds a repository whose overview is to be looked at again, and holds it for lease; false when none is
// (code.OverviewStore).
func (s *CodeStore) ClaimOverview(ctx context.Context, version int, lease time.Duration) (code.OverviewDue, bool, error) {
	claimedUntil := time.Now().Add(lease)
	r, err := s.db.Everywhere("the Git servers' written overviews, across organizations").ClaimWrittenOverview(ctx, int32(version), &claimedUntil) //nolint:gosec // a small constant
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return code.OverviewDue{}, false, nil
	case err != nil:
		return code.OverviewDue{}, false, fmt.Errorf("claiming a repository whose overview is due: %w", err)
	}
	w := r.WrittenOverview
	return code.OverviewDue{OrgID: w.OrgID, RepoID: w.RepoID, Head: r.Head, Model: r.DefaultModel, LastModel: w.Model,
		Last: overviewLook(w)}, true, nil
}

// SetOverview records what a look at due left, whose text was searched for secrets, and lets it go; nothing once its
// organization turned its overviews off
// (code.OverviewStore).
func (s *CodeStore) SetOverview(ctx context.Context, due code.OverviewDue, version int, look code.OverviewLook) error {
	p := queries.SetWrittenOverviewParams{OrgID: due.OrgID, RepoID: due.RepoID, Sha: due.Head, Model: due.Model, Version: int32(version), //nolint:gosec // a small constant
		Needed: look.Needed, AskAfter: nilIfZero(look.AskAfter), Pending: look.Pending}
	if t := look.Text; t != nil {
		p.Body, p.BodySha, p.Digest, p.WrittenAt = t.Markdown, t.Commit, t.Digest, &t.WrittenAt
	}
	if f := look.Failure; f != nil {
		reason := string(f.Reason)
		p.FailedAt, p.FailureReason = &f.FailedAt, &reason
	}
	if err := s.db.In(due.OrgID).SetWrittenOverview(ctx, p); err != nil {
		return fmt.Errorf("recording the overview of repository %s: %w", due.RepoID, err)
	}
	return nil
}

// DeferOverview holds due for wait, after which it is due again (code.OverviewStore).
func (s *CodeStore) DeferOverview(ctx context.Context, due code.OverviewDue, wait time.Duration) error {
	claimedUntil := time.Now().Add(wait)
	if err := s.db.In(due.OrgID).DeferWrittenOverview(ctx, &claimedUntil, due.RepoID); err != nil {
		return fmt.Errorf("putting off the overview of repository %s: %w", due.RepoID, err)
	}
	return nil
}

// WritesOverviews says whether the organization has Cobranch write overviews (code.OverviewStore).
func (s *CodeStore) WritesOverviews(ctx context.Context, orgID uuid.UUID) (bool, error) {
	writes, err := s.db.In(orgID).WritesOverviews(ctx, orgID)
	if err != nil {
		return false, fmt.Errorf("reading whether organization %s writes overviews: %w", orgID, err)
	}
	return writes, nil
}

// OverviewFacts finds what is known of the repository's overview, or repos.ErrNotFound (code.OverviewStore).
func (s *CodeStore) OverviewFacts(ctx context.Context, repoID uuid.UUID) (code.OverviewFacts, error) {
	r, err := s.db.Of(Repositories, repoID).WrittenOverviewFacts(ctx, repoID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return code.OverviewFacts{}, repos.ErrNotFound
	case err != nil:
		return code.OverviewFacts{}, fmt.Errorf("finding the overview of repository %s: %w", repoID, err)
	}
	facts := code.OverviewFacts{OrgID: r.OrgID, HasMain: r.HasMain, WritesOverviews: r.WritesOverviews, HasModel: r.HasModel}
	w, err := s.db.Of(Repositories, repoID).WrittenOverview(ctx, repoID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return facts, nil
	case err != nil:
		return code.OverviewFacts{}, fmt.Errorf("finding the overview of repository %s: %w", repoID, err)
	}
	look := overviewLook(w)
	facts.Look = &look
	return facts, nil
}

// PublicOverview finds the overview that a visitor of the repository reads; nil for none (code.OverviewStore).
func (s *CodeStore) PublicOverview(ctx context.Context, repoID uuid.UUID) (*code.OverviewText, error) {
	r, err := s.db.Of(Repositories, repoID).PublicOverview(ctx, repoID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return nil, nil //nolint:nilnil // none is an answer, not a failure
	case err != nil:
		return nil, fmt.Errorf("finding the public overview of repository %s: %w", repoID, err)
	}
	return &code.OverviewText{Markdown: r.Body, Commit: r.BodySha, WrittenAt: *r.WrittenAt}, nil
}

// overviewLook is what the last look left that w keeps.
func overviewLook(w queries.WrittenOverview) code.OverviewLook {
	look := code.OverviewLook{Needed: w.Needed, AskAfter: orZero(w.AskAfter), Pending: w.Pending}
	if w.WrittenAt != nil {
		look.Text = &code.OverviewText{Markdown: w.Body, Commit: w.BodySha, Digest: w.Digest, WrittenAt: *w.WrittenAt}
	}
	if w.FailedAt != nil {
		provider, _, _ := strings.Cut(w.Model, "/")
		look.Failure = &code.OverviewFailure{FailedAt: *w.FailedAt, Reason: code.OverviewFailureReason(orEmpty(w.FailureReason)), Provider: provider}
	}
	return look
}
