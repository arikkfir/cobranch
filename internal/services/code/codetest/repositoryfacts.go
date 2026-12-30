package codetest

import (
	"context"
	"slices"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/code"
)

// Facts are what the Store holds of the repositories' facts, by repository ID: those SetFacts recorded, the push they
// took in, and how long DeferFacts held each that failed.
type Facts struct {
	Recorded map[uuid.UUID]code.RepositoryFacts
	Pushes   map[uuid.UUID]uuid.UUID
	Deferred map[uuid.UUID]time.Duration
}

// ClaimFacts finds the first of DueFacts whose push isn't the one its facts took in, with the facts it has. A repository
// that DeferFacts holds isn't due.
func (s *Store) ClaimFacts(_ context.Context, _ int, _ time.Duration) (code.FactsDue, bool, error) {
	if s.Fail != nil {
		return code.FactsDue{}, false, s.Fail
	}
	i := slices.IndexFunc(s.DueFacts, func(d code.FactsDue) bool {
		return s.Facts.Deferred[d.RepoID] == 0 && s.Facts.Pushes[d.RepoID] != d.PushID
	})
	if i < 0 {
		return code.FactsDue{}, false, nil
	}
	due := s.DueFacts[i]
	if facts, ok := s.Facts.Recorded[due.RepoID]; ok {
		due.Facts = &facts
	}
	return due, true, nil
}

// SetFacts records facts for the repository due names.
func (s *Store) SetFacts(_ context.Context, due code.FactsDue, _ int, facts code.RepositoryFacts) error {
	if s.Facts.Recorded == nil {
		s.Facts.Recorded, s.Facts.Pushes = map[uuid.UUID]code.RepositoryFacts{}, map[uuid.UUID]uuid.UUID{}
	}
	s.Facts.Recorded[due.RepoID], s.Facts.Pushes[due.RepoID] = facts, due.PushID
	return s.Fail
}

// DeferFacts holds the repository due names for wait.
func (s *Store) DeferFacts(_ context.Context, due code.FactsDue, wait time.Duration) error {
	if s.Facts.Deferred == nil {
		s.Facts.Deferred = map[uuid.UUID]time.Duration{}
	}
	s.Facts.Deferred[due.RepoID] = wait
	return s.Fail
}
