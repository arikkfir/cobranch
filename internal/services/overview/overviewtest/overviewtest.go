// Package overviewtest fakes the overview domain's ports for tests of what uses its service.
package overviewtest

import (
	"cmp"
	"context"
	"slices"
	"sync"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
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
	// Standings are the repositories' standings, by ID, each with its issues, which only RepositoryIssues answers.
	Standings map[uuid.UUID]overview.RepositoryStanding
	// Statistics are what the repositories did, and Authors who wrote their commits, by ID.
	Statistics map[uuid.UUID]overview.RepositoryStatistics
	Authors    map[uuid.UUID][]overview.AuthorDay
	// AnsweredBy counts what each principal did, by ID, and AskedSince is the last moment Answered was asked from.
	AnsweredBy map[uuid.UUID]overview.Answered
	AskedSince time.Time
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
		Standings:          map[uuid.UUID]overview.RepositoryStanding{}, Statistics: map[uuid.UUID]overview.RepositoryStatistics{}, Authors: map[uuid.UUID][]overview.AuthorDay{},
		AnsweredBy: map[uuid.UUID]overview.Answered{}}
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

// RepositoryStandings answers the repositories' standings by slug, without their branches and issues, as a store does.
func (s *Store) RepositoryStandings(_ context.Context, repoIDs []uuid.UUID) ([]overview.RepositoryStanding, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var standings []overview.RepositoryStanding
	for _, id := range repoIDs {
		st := s.Standings[id]
		st.RepoID = id
		st.Main.Environments = slices.Clone(st.Main.Environments)
		st.Branches, st.Issues = code.OpenBranches{}, nil
		standings = append(standings, st)
	}
	slices.SortFunc(standings, func(a, b overview.RepositoryStanding) int { return cmp.Compare(a.Repo, b.Repo) })
	return standings, s.Fail
}

// RepositoryIssues answers the issues of the repositories' standings.
func (s *Store) RepositoryIssues(_ context.Context, repoIDs []uuid.UUID) (map[uuid.UUID]overview.RepositoryIssues, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	counts := map[uuid.UUID]overview.RepositoryIssues{}
	for _, id := range repoIDs {
		if s.Standings[id].Issues != nil {
			counts[id] = *s.Standings[id].Issues
		}
	}
	return counts, s.Fail
}

// Answered answers what the principal did, whatever the organization, and remembers since.
func (s *Store) Answered(_ context.Context, _, principalID uuid.UUID, since time.Time) (overview.Answered, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.AskedSince = since
	return s.AnsweredBy[principalID], s.Fail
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

// Branches is an overview.Branches in memory: what each repository's open branches come to, by the repository's ID, and
// the branches that move and that landed, whoever asks. It keeps the last query for the moving ones. Policies are the
// repositories' archive policies, by the repository's ID.
type Branches struct {
	Open   map[uuid.UUID]*code.OpenBranches
	Moving code.MovingPage
	Landed code.LandedBranches
	Query  code.MovingQuery

	Policies map[uuid.UUID]*code.ArchivePolicy
}

// OpenBranches answers what the open branches of the repositories come to, to a visitor without what waits for them and
// the merge queue.
func (b *Branches) OpenBranches(ctx context.Context, _ overview.Viewer, _ uuid.UUID, repoIDs []uuid.UUID) (map[uuid.UUID]*code.OpenBranches, error) {
	open := map[uuid.UUID]*code.OpenBranches{}
	for _, id := range repoIDs {
		if b.Open[id] == nil {
			continue
		}
		o := *b.Open[id]
		if auth.Visiting(ctx) {
			o.NeedsViewerCount, o.QueuedCount = nil, nil
		}
		open[id] = &o
	}
	return open, nil
}

// MovingBranches answers the page of moving branches.
func (b *Branches) MovingBranches(_ context.Context, _ overview.Viewer, _ uuid.UUID, q code.MovingQuery) (code.MovingPage, error) {
	b.Query = q
	return b.Moving, nil
}

// LandedBranches answers the branches that landed.
func (b *Branches) LandedBranches(context.Context, overview.Viewer, uuid.UUID, uuid.UUID, time.Time) (code.LandedBranches, error) {
	return b.Landed, nil
}

// ArchivePolicy answers the repository's archive policy.
func (b *Branches) ArchivePolicy(_ context.Context, _ overview.Viewer, repoID uuid.UUID) (*code.ArchivePolicy, error) {
	return b.Policies[repoID], nil
}

// Issues is an overview.IssueReader in memory: the issues that wait, nil for a viewer who reads none, and those the
// branches work on, by the branch's ID.
type Issues struct {
	Waits  *issues.WaitingIssues
	Linked map[uuid.UUID][]issues.RelatedIssue
}

// Waiting answers the issues that wait.
func (i *Issues) Waiting(context.Context, overview.Viewer, uuid.UUID) (issues.WaitingIssues, error) {
	if i.Waits == nil {
		return issues.WaitingIssues{}, auth.ErrForbidden
	}
	return *i.Waits, nil
}

// OfBranches answers the issues the branches work on.
func (i *Issues) OfBranches(_ context.Context, _ overview.Viewer, _ uuid.UUID, _, branchIDs []uuid.UUID) (map[uuid.UUID][]issues.RelatedIssue, error) {
	linked := map[uuid.UUID][]issues.RelatedIssue{}
	for _, id := range branchIDs {
		linked[id] = i.Linked[id]
	}
	return linked, nil
}

// Mentions is an overview.MentionReader in memory: each viewer's mentions, by their ID.
type Mentions struct {
	mu       sync.Mutex
	unopened map[uuid.UUID]chats.Mentions
}

// Set has principalID's mentions be mentions.
func (m *Mentions) Set(principalID uuid.UUID, mentions chats.Mentions) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.unopened == nil {
		m.unopened = map[uuid.UUID]chats.Mentions{}
	}
	m.unopened[principalID] = mentions
}

// Mentions answers the viewer's mentions.
func (m *Mentions) Mentions(_ context.Context, v overview.Viewer, _ uuid.UUID) (chats.Mentions, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.unopened[v.ID], nil
}
