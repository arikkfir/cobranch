package overview

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/live"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
)

// RepositoryStanding is how a repository stands now, as a viewer sees it: where main runs, its open branches, and how
// many runs and issues are open.
type RepositoryStanding struct {
	RepoID uuid.UUID
	// Repo is its slug.
	Repo string
	Main Main
	// Branches sum up its open branches, and list those that moved last.
	Branches        code.OpenBranches
	RunningRunCount int64
	// People wrote the branches of Branches.Moving, the one whose branch moved last first; while none moves, it is
	// whoever pushed last.
	People []code.Actor
	// Issues counts the repository's issues; nil for a viewer who doesn't read them.
	Issues *RepositoryIssues
}

// Main is a repository's default branch: the commit it is at, empty before its first, and where that runs.
type Main struct {
	Commit string
	// Liveness is the worst of its environments', and Undelivered with none.
	Liveness Liveness
	// LiveSince is when the last of its environments got its commit, while it is Live; nil otherwise, and once that isn't
	// known any more.
	LiveSince *time.Time
	// Environments are those that follow main, but the ones in dry mode, by target.
	Environments []MainEnvironment
}

// Liveness is how far an environment that follows main got with it.
type Liveness string

// The livenesses: Failed is an environment whose newest delivery failed, Unhealthy one whose objects aren't all well,
// Delivering one whose delivery, or the rollout after it, is on its way, Undelivered one that got no commit yet, and
// Live one that runs its commit well.
const (
	Failed      Liveness = "failed"
	Unhealthy   Liveness = "unhealthy"
	Delivering  Liveness = "delivering"
	Undelivered Liveness = "undelivered"
	Live        Liveness = "live"
)

// livenessOrder ranks the livenesses from the worst.
var livenessOrder = []Liveness{Failed, Unhealthy, Delivering, Undelivered, Live}

// MainEnvironment is an environment that follows main.
type MainEnvironment struct {
	ID uuid.UUID
	// Target is the principal it delivers as, named as the target.
	Target   code.Principal
	Liveness Liveness
	// Commit is the one it holds, empty before its first delivery, and HeldSince when a delivery brought it there; nil
	// before one, and once that delivery is forgotten.
	Commit    string
	HeldSince *time.Time
	Health    code.Health
	Paused    bool
	// Delivery is its newest that wasn't cancelled; nil before one.
	Delivery *MainDelivery
}

// MainDelivery is a delivery to an environment that follows main.
type MainDelivery struct {
	Number int64
	Kind   code.DeliveryKind
	State  code.DeliveryState
	Commit string
	// EndedAt is when it succeeded or failed; nil while it is on its way.
	EndedAt *time.Time
}

// RepositoryIssues counts a repository's open issues, epics left out, and those of them that are Blocked.
type RepositoryIssues struct {
	OpenCount    int64
	BlockedCount int64
}

// liveness is how far e got with main. A resync brings no commit, so one on its way changes nothing.
func (e MainEnvironment) liveness() Liveness {
	switch d := e.Delivery; {
	case d != nil && d.State == code.DeliveryFailed:
		return Failed
	case d != nil && d.State.Active() && d.Kind == code.DeliverCommit:
		return Delivering
	case e.Commit == "":
		return Undelivered
	case e.Health == code.Progressing:
		return Delivering
	case e.Health != code.Healthy:
		return Unhealthy
	}
	return Live
}

// weigh sets the liveness of each of m's environments, and of m, the worst of them, and since when it is Live.
func (m *Main) weigh() {
	m.Liveness, m.LiveSince = Undelivered, nil
	for i := range m.Environments {
		e := &m.Environments[i]
		e.Liveness = e.liveness()
		if i == 0 || slices.Index(livenessOrder, e.Liveness) < slices.Index(livenessOrder, m.Liveness) {
			m.Liveness = e.Liveness
		}
	}
	if m.Liveness != Live {
		return
	}
	for _, e := range m.Environments {
		if e.HeldSince == nil {
			m.LiveSince = nil
			return
		}
		if m.LiveSince == nil || e.HeldSince.After(*m.LiveSince) {
			m.LiveSince = e.HeldSince
		}
	}
}

// RepositoryStanding answers how one of the organization's repositories stands now, as v sees it. It takes repo.read,
// and answers repos.ErrNotFound without it; its issues take issues.read on the repository.
func (s *Service) RepositoryStanding(ctx context.Context, v Viewer, orgID, repoID uuid.UUID) (RepositoryStanding, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.RepositoryStanding", trace.WithAttributes(attribute.String("cobranch.repository.id", repoID.String())))
	defer span.End()
	standings, err := s.standings(ctx, v, orgID, []uuid.UUID{repoID})
	if err != nil {
		return RepositoryStanding{}, recordFailure(span, "reading the repository's standing", err)
	}
	if len(standings) == 0 {
		return RepositoryStanding{}, repos.ErrNotFound
	}
	return standings[0], nil
}

// RepositoryStandings answers how each of the organization's repositories that v reads stands now, as RepositoryStanding
// answers each, by slug. The lists of repositories show them. It takes org.view, and answers
// orgs.ErrNotFound without it.
func (s *Service) RepositoryStandings(ctx context.Context, v Viewer, orgID uuid.UUID) ([]RepositoryStanding, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.RepositoryStandings", trace.WithAttributes(attribute.String("cobranch.organization.id", orgID.String())))
	defer span.End()
	if err := s.authz.Can(ctx, v.ID, orgs.PermView, auth.ScopeOrganization, orgID); err != nil {
		if errors.Is(err, auth.ErrForbidden) {
			err = orgs.ErrNotFound
		}
		return nil, recordFailure(span, "reading the repositories' standings", err)
	}
	standings, err := s.standings(ctx, v, orgID, nil)
	return standings, recordFailure(span, "reading the repositories' standings", err)
}

// standings is how those of the organization's repositories of repoIDs that v reads stand, or of all of them for nil, by
// slug: one read of each part, however many they are.
func (s *Service) standings(ctx context.Context, v Viewer, orgID uuid.UUID, repoIDs []uuid.UUID) ([]RepositoryStanding, error) {
	readIDs, err := s.authz.Repositories(ctx, v.ID, orgID, repos.PermRead)
	if err != nil {
		return nil, fmt.Errorf("listing the repositories the viewer reads: %w", err)
	}
	if repoIDs != nil {
		readIDs = slices.DeleteFunc(readIDs, func(id uuid.UUID) bool { return !slices.Contains(repoIDs, id) })
	}
	if len(readIDs) == 0 {
		return nil, nil
	}
	issueRepoIDs, err := s.authz.Repositories(ctx, v.ID, orgID, issues.PermRead)
	if err != nil {
		return nil, fmt.Errorf("listing the repositories whose issues the viewer reads: %w", err)
	}
	standings, err := s.store.RepositoryStandings(ctx, readIDs)
	if err != nil {
		return nil, fmt.Errorf("reading the repositories: %w", err)
	}
	branches, err := s.branches.OpenBranches(ctx, v, orgID, readIDs)
	if err != nil {
		return nil, fmt.Errorf("summing up the open branches: %w", err)
	}
	issueCounts, err := s.store.RepositoryIssues(ctx, readIDs)
	if err != nil {
		return nil, fmt.Errorf("counting the issues: %w", err)
	}
	for i := range standings {
		st := &standings[i]
		st.Main.weigh()
		if open := branches[st.RepoID]; open != nil {
			st.Branches = *open
		}
		if authors := movingAuthors(st.Branches.Moving); len(authors) > 0 {
			st.People = authors
		}
		if slices.Contains(issueRepoIDs, st.RepoID) {
			counts := issueCounts[st.RepoID]
			st.Issues = &counts
		}
	}
	return standings, nil
}

// movingAuthors are the principals who wrote the heads of branches, each once, in the branches' order.
func movingAuthors(branches []code.BranchSummary) []code.Actor {
	var authors []code.Actor
	for _, b := range branches {
		if b.Author != nil && !slices.ContainsFunc(authors, func(a code.Actor) bool { return a.ID == b.Author.ID }) {
			authors = append(authors, *b.Author)
		}
	}
	return authors
}

// FollowRepositoryStanding sends the repository's standing, as RepositoryStanding answers it, at once, then again each
// time it changes, until ctx ends or a read fails, and then closes the channel. The repository's pages follow it.
func (s *Service) FollowRepositoryStanding(ctx context.Context, v Viewer, orgID, repoID uuid.UUID) (<-chan RepositoryStanding, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.FollowRepositoryStanding", trace.WithAttributes(attribute.String("cobranch.repository.id", repoID.String())))
	defer span.End()
	standings, err := live.Follow(ctx, s.notifier, live.Poll, func(ctx context.Context) (RepositoryStanding, error) {
		return s.RepositoryStanding(ctx, v, orgID, repoID)
	}, repoID)
	if err != nil {
		return nil, recordFailure(span, "following the repository's standing", err)
	}
	return standings, nil
}

// FollowRepositoryStandings sends the standings of the organization's repositories, as RepositoryStandings answers them,
// at once, then again each time one changes, until ctx ends or a read fails, and then closes the channel. The lists of
// repositories follow them.
func (s *Service) FollowRepositoryStandings(ctx context.Context, v Viewer, orgID uuid.UUID) (<-chan []RepositoryStanding, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.FollowRepositoryStandings", trace.WithAttributes(attribute.String("cobranch.organization.id", orgID.String())))
	defer span.End()
	standings, err := live.Follow(ctx, s.notifier, live.Poll, func(ctx context.Context) ([]RepositoryStanding, error) {
		return s.RepositoryStandings(ctx, v, orgID)
	}, orgID)
	return standings, recordFailure(span, "following the repositories' standings", err)
}

// reads lists what v holds at the repository, or answers repos.ErrNotFound when v doesn't read it, and reports whether
// v visits it: reads it only as anyone may, holding no repo.read of their own.
func (s *Service) reads(ctx context.Context, v Viewer, repoID uuid.UUID) ([]string, bool, error) {
	permissions, err := s.authz.Holds(ctx, v.ID, auth.ScopeRepository, repoID)
	if err != nil {
		return nil, false, fmt.Errorf("reading the viewer's permissions: %w", err)
	}
	if !slices.Contains(permissions, repos.PermRead) {
		return nil, false, repos.ErrNotFound
	}
	own, err := s.authz.Own(ctx, v.ID, auth.ScopeRepository, repoID)
	if err != nil {
		return nil, false, fmt.Errorf("reading the viewer's own permissions: %w", err)
	}
	return permissions, !slices.Contains(own, repos.PermRead), nil
}
