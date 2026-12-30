// Package overviewtest fakes the overview domain's ports for tests of what uses its service.
package overviewtest

import (
	"context"
	"slices"
	"sync"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/overview"
)

// Store is an in-memory overview.Store: each organization's overview and each repository's figures as a store reads
// them, of which it answers those asked for, what the organizations' settings hold, and the last period it was asked.
type Store struct {
	mu sync.Mutex
	// Overviews are the organizations' overviews, by ID; ByRepository holds every repository's share, whoever reads it.
	Overviews map[uuid.UUID]overview.Overview
	// Settings are what the organizations' settings hold, by ID.
	Settings map[uuid.UUID]overview.SettingsCounts
	// RepositorySettings are what the repositories' settings hold of their own, by ID.
	RepositorySettings map[uuid.UUID]overview.RepositorySettingsCounts
	// Standings are the repositories' standings, by ID, each with its issues and the length of its merge queue, which
	// only their own methods answer.
	Standings map[uuid.UUID]overview.RepositoryStanding
	// Statistics are what the repositories did, and Authors who wrote their commits, by ID.
	Statistics map[uuid.UUID]overview.RepositoryStatistics
	Authors    map[uuid.UUID][]overview.AuthorDay
	// Asked is the last period Overview or RepositoryStatistics was asked for.
	Asked overview.Period
	// AskedIssueScopeIDs are the repositories and the single issues whose issues Overview last counted; nil for every issue.
	AskedIssueScopeIDs []uuid.UUID
	// Fail, when set, is what every call answers.
	Fail error
}

// NewStore returns an empty Store.
func NewStore() *Store {
	return &Store{Overviews: map[uuid.UUID]overview.Overview{}, Settings: map[uuid.UUID]overview.SettingsCounts{},
		RepositorySettings: map[uuid.UUID]overview.RepositorySettingsCounts{},
		Standings:          map[uuid.UUID]overview.RepositoryStanding{}, Statistics: map[uuid.UUID]overview.RepositoryStatistics{}, Authors: map[uuid.UUID][]overview.AuthorDay{}}
}

// Overview answers the organization's overview, with only the repositories of repoIDs among ByRepository, and
// remembers issueScopeIDs.
func (s *Store) Overview(_ context.Context, orgID uuid.UUID, repoIDs, issueScopeIDs []uuid.UUID, p overview.Period) (overview.Overview, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.Asked, s.AskedIssueScopeIDs = p, issueScopeIDs
	if s.Fail != nil {
		return overview.Overview{}, s.Fail
	}
	o := s.Overviews[orgID]
	o.ByRepository = slices.DeleteFunc(slices.Clone(o.ByRepository), func(r overview.RepositoryFigures) bool { return !slices.Contains(repoIDs, r.RepoID) })
	if o.Issues != nil {
		issues := *o.Issues
		o.Issues = &issues
	}
	return o, nil
}

// SettingsCounts answers what the organization's settings hold.
func (s *Store) SettingsCounts(_ context.Context, orgID uuid.UUID) (overview.SettingsCounts, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.Fail != nil {
		return overview.SettingsCounts{}, s.Fail
	}
	return s.Settings[orgID], nil
}

// RepositorySettingsCounts answers what the repository's settings hold of their own.
func (s *Store) RepositorySettingsCounts(_ context.Context, repoID uuid.UUID) (overview.RepositorySettingsCounts, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.RepositorySettings[repoID], s.Fail
}

// RepositoryStanding answers the repository's standing without its issues and its merge queue, as a store does.
func (s *Store) RepositoryStanding(_ context.Context, repoID uuid.UUID, _ time.Time) (overview.RepositoryStanding, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := s.Standings[repoID]
	st.Main.Environments = slices.Clone(st.Main.Environments)
	st.Issues, st.QueuedBranchCount = nil, nil
	return st, s.Fail
}

// RepositoryIssues answers the issues of the repository's standing.
func (s *Store) RepositoryIssues(_ context.Context, repoID uuid.UUID) (*overview.RepositoryIssues, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.Standings[repoID].Issues, s.Fail
}

// QueuedBranchCount answers the length of the merge queue of the repository's standing.
func (s *Store) QueuedBranchCount(_ context.Context, repoID uuid.UUID) (*int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.Standings[repoID].QueuedBranchCount, s.Fail
}

// RepositoryStatistics answers what the repository did, whatever the period, which it remembers.
func (s *Store) RepositoryStatistics(_ context.Context, repoID uuid.UUID, p overview.Period) (overview.RepositoryStatistics, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.Asked = p
	st := s.Statistics[repoID]
	st.Facts = nil
	return st, s.Fail
}

// RepositoryFacts answers the facts of the repository's statistics.
func (s *Store) RepositoryFacts(_ context.Context, repoID uuid.UUID) (*code.RepositoryFacts, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.Statistics[repoID].Facts, s.Fail
}

// AuthorDays answers who wrote the repository's commits, whatever the period.
func (s *Store) AuthorDays(_ context.Context, repoID uuid.UUID, _ overview.Period) ([]overview.AuthorDay, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.Authors[repoID], s.Fail
}

// Branches is an overview.Branches in memory: how many of each repository's branches need whoever asks.
type Branches map[uuid.UUID]int64

// AttentionCount answers the repository's count.
func (b Branches) AttentionCount(_ context.Context, _ overview.Viewer, repoID uuid.UUID) (int64, error) {
	return b[repoID], nil
}
