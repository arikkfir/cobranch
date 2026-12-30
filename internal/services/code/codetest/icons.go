package codetest

import (
	"context"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/code"
)

// IconsDue lists at most limit of Mains, each repository with main's head, what Icons holds for it and its
// organization's default model in DefaultModels, whose icon is due: Icons holds none at that head, or its README was read
// but that model didn't pick it. A repository in IconsFailed isn't due.
func (s *Store) IconsDue(_ context.Context, limit int) ([]code.IconDue, error) {
	if s.Fail != nil {
		return nil, s.Fail
	}
	var out []code.IconDue
	for _, d := range s.Mains {
		found, ok := s.Icons[d.RepoID]
		d.Found, d.DefaultModel = found, ""
		if m, has := s.DefaultModels[d.OrgID]; has {
			d.DefaultModel = m.String()
		}
		due := !ok || found.Commit != d.Head || (found.README != "" && found.PickedBy != d.DefaultModel)
		if due && !s.IconsFailed[d.RepoID] && len(out) < limit {
			out = append(out, d)
		}
	}
	return out, nil
}

// SetIcon records what was found for the repository in Icons, and takes it out of IconsFailed.
func (s *Store) SetIcon(_ context.Context, _, repoID uuid.UUID, found code.IconFound) error {
	if s.Fail != nil {
		return s.Fail
	}
	if s.Icons == nil {
		s.Icons = map[uuid.UUID]code.IconFound{}
	}
	s.Icons[repoID] = found
	delete(s.IconsFailed, repoID)
	return nil
}

// MarkIconFailed records the repository in IconsFailed.
func (s *Store) MarkIconFailed(_ context.Context, _, repoID uuid.UUID) error {
	if s.Fail != nil {
		return s.Fail
	}
	if s.IconsFailed == nil {
		s.IconsFailed = map[uuid.UUID]bool{}
	}
	s.IconsFailed[repoID] = true
	return nil
}

// DefaultModel finds the organization's default model in DefaultModels.
func (s *Store) DefaultModel(_ context.Context, orgID uuid.UUID) (code.DefaultModel, bool, error) {
	if s.Fail != nil {
		return code.DefaultModel{}, false, s.Fail
	}
	m, ok := s.DefaultModels[orgID]
	return m, ok, nil
}

// RecordRepositorySpend records the call in Spends.
func (s *Store) RecordRepositorySpend(_ context.Context, spend code.RepositorySpend) error {
	if s.Fail != nil {
		return s.Fail
	}
	s.Spends = append(s.Spends, spend)
	return nil
}
