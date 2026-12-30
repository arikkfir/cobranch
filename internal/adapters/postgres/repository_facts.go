package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/code"
)

// ClaimFacts finds a repository whose facts are due and holds it for lease (code.FactsStore).
func (s *CodeStore) ClaimFacts(ctx context.Context, version int, lease time.Duration) (code.FactsDue, bool, error) {
	claimedUntil := time.Now().Add(lease)
	r, err := s.db.Everywhere("the Git servers' facts, across organizations").ClaimRepositoryFacts(ctx, int32(version), &claimedUntil) //nolint:gosec // a small constant
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return code.FactsDue{}, false, nil
	case err != nil:
		return code.FactsDue{}, false, fmt.Errorf("claiming a repository whose facts are due: %w", err)
	}
	due := code.FactsDue{OrgID: r.OrgID, RepoID: r.RepoID, Head: r.Head, PushID: r.PushID}
	if int(r.Version) == version {
		facts, err := repositoryFacts(queries.RepositoryFactsRow{Sha: r.Sha, Languages: r.Languages, Licenses: r.Licenses, CommitCount: r.CommitCount,
			FirstCommitAt: r.FirstCommitAt})
		if err != nil {
			return code.FactsDue{}, false, fmt.Errorf("reading the facts of repository %s: %w", r.RepoID, err)
		}
		due.Facts = &facts
	}
	return due, true, nil
}

// SetFacts records the facts worked out for due, and lets it go (code.FactsStore).
func (s *CodeStore) SetFacts(ctx context.Context, due code.FactsDue, version int, facts code.RepositoryFacts) error {
	languages, err := json.Marshal(append([]code.Language{}, facts.Languages...))
	if err != nil {
		return fmt.Errorf("encoding the languages of repository %s: %w", due.RepoID, err)
	}
	licenses, err := json.Marshal(append([]code.License{}, facts.Licenses...))
	if err != nil {
		return fmt.Errorf("encoding the licenses of repository %s: %w", due.RepoID, err)
	}
	p := queries.SetRepositoryFactsParams{RepoID: due.RepoID, PushID: &due.PushID, Version: int32(version), Sha: facts.Commit, //nolint:gosec // a small constant
		Languages: languages, Licenses: licenses, CommitCount: facts.History.CommitCount, FirstCommitAt: &facts.History.FirstCommitAt}
	if facts.LatestTag != nil {
		p.LatestTag, p.LatestTagAt = &facts.LatestTag.Name, &facts.LatestTag.CreatedAt
	}
	if err := s.db.In(due.OrgID).SetRepositoryFacts(ctx, p); err != nil {
		return fmt.Errorf("recording the facts of repository %s: %w", due.RepoID, err)
	}
	return nil
}

// DeferFacts holds due for wait, after which it is due again (code.FactsStore).
func (s *CodeStore) DeferFacts(ctx context.Context, due code.FactsDue, wait time.Duration) error {
	claimedUntil := time.Now().Add(wait)
	if err := s.db.In(due.OrgID).DeferRepositoryFacts(ctx, &claimedUntil, due.RepoID); err != nil {
		return fmt.Errorf("putting off the facts of repository %s: %w", due.RepoID, err)
	}
	return nil
}

// RepositoryFacts finds what the repository's code says of itself; nil before the Git servers worked it out
// (overview.Store).
func (s *OverviewStore) RepositoryFacts(ctx context.Context, repoID uuid.UUID) (*code.RepositoryFacts, error) {
	r, err := s.db.Of(Repositories, repoID).RepositoryFacts(ctx, repoID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return nil, nil
	case err != nil:
		return nil, fmt.Errorf("finding the facts of repository %s: %w", repoID, err)
	}
	facts, err := repositoryFacts(r)
	if err != nil {
		return nil, fmt.Errorf("reading the facts of repository %s: %w", repoID, err)
	}
	return &facts, nil
}

// repositoryFacts are the facts that r keeps.
func repositoryFacts(r queries.RepositoryFactsRow) (code.RepositoryFacts, error) {
	facts := code.RepositoryFacts{Commit: r.Sha, History: code.History{CommitCount: r.CommitCount, FirstCommitAt: orZero(r.FirstCommitAt)}}
	if err := json.Unmarshal(r.Languages, &facts.Languages); err != nil {
		return code.RepositoryFacts{}, fmt.Errorf("decoding its languages: %w", err)
	}
	if err := json.Unmarshal(r.Licenses, &facts.Licenses); err != nil {
		return code.RepositoryFacts{}, fmt.Errorf("decoding its licenses: %w", err)
	}
	if r.LatestTag != nil {
		facts.LatestTag = &code.LatestTag{Name: *r.LatestTag, CreatedAt: orZero(r.LatestTagAt)}
	}
	return facts, nil
}
