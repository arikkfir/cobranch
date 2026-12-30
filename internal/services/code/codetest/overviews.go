package codetest

import (
	"context"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/repos"
)

// Overviews is what the Store holds of the written overviews: the repositories that ClaimOverview finds due, each once,
// in order; what SetOverview recorded, and how long DeferOverview held each that failed, by repository ID; the
// organizations that write none; and what OverviewFacts and PublicOverview answer, by repository ID.
type Overviews struct {
	Due       []code.OverviewDue
	Looks     map[uuid.UUID]code.OverviewLook
	Deferred  map[uuid.UUID]time.Duration
	TurnedOff map[uuid.UUID]bool
	Facts     map[uuid.UUID]code.OverviewFacts
	Public    map[uuid.UUID]*code.OverviewText
}

// ClaimOverview takes the first of Overviews.Due.
func (s *Store) ClaimOverview(context.Context, int, time.Duration) (code.OverviewDue, bool, error) {
	if s.Fail != nil || len(s.Overviews.Due) == 0 {
		return code.OverviewDue{}, false, s.Fail
	}
	due := s.Overviews.Due[0]
	s.Overviews.Due = s.Overviews.Due[1:]
	return due, true, nil
}

// SetOverview records look for the repository due names.
func (s *Store) SetOverview(_ context.Context, due code.OverviewDue, _ int, look code.OverviewLook) error {
	if s.Overviews.Looks == nil {
		s.Overviews.Looks = map[uuid.UUID]code.OverviewLook{}
	}
	s.Overviews.Looks[due.RepoID] = look
	return s.Fail
}

// DeferOverview holds the repository due names for wait.
func (s *Store) DeferOverview(_ context.Context, due code.OverviewDue, wait time.Duration) error {
	if s.Overviews.Deferred == nil {
		s.Overviews.Deferred = map[uuid.UUID]time.Duration{}
	}
	s.Overviews.Deferred[due.RepoID] = wait
	return s.Fail
}

// WritesOverviews says whether the organization isn't in Overviews.TurnedOff.
func (s *Store) WritesOverviews(_ context.Context, orgID uuid.UUID) (bool, error) {
	return !s.Overviews.TurnedOff[orgID], s.Fail
}

// OverviewFacts finds the repository's in Overviews.Facts.
func (s *Store) OverviewFacts(_ context.Context, repoID uuid.UUID) (code.OverviewFacts, error) {
	facts, ok := s.Overviews.Facts[repoID]
	if !ok && s.Fail == nil {
		return code.OverviewFacts{}, repos.ErrNotFound
	}
	return facts, s.Fail
}

// PublicOverview finds the repository's in Overviews.Public.
func (s *Store) PublicOverview(_ context.Context, repoID uuid.UUID) (*code.OverviewText, error) {
	return s.Overviews.Public[repoID], s.Fail
}
