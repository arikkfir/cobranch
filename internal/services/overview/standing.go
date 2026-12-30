package overview

import (
	"context"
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
	"cobranch.dev/internal/services/repos"
)

// movingDays is how many days a branch counts as moving after its last push; after them it is quiet.
const movingDays = 7

// RepositoryStanding is how a repository stands now, as a viewer sees it: where main runs, and how many branches, runs
// and issues are open.
type RepositoryStanding struct {
	Main Main
	// OpenBranchCount counts the live branches, but main, that aren't merged, and MovingBranchCount those of them whose
	// head moved in the last week.
	OpenBranchCount   int64
	MovingBranchCount int64
	// NeedsViewerCount counts the branches that wait for the viewer to act, and QueuedBranchCount those the merge queue
	// holds; both nil for a visitor, whom no branch needs and who doesn't see the queue.
	NeedsViewerCount  *int64
	QueuedBranchCount *int64
	RunningRunCount   int64
	// Issues counts the repository's issues; nil for a viewer who doesn't read them.
	Issues *RepositoryIssues
}

// Main is a repository's default branch: the commit it is at, empty before its first, and where that runs.
type Main struct {
	Commit string
	// Liveness is the worst of its environments', and Undelivered with none.
	Liveness Liveness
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

// weigh sets the liveness of each of m's environments, and of m, the worst of them.
func (m *Main) weigh() {
	m.Liveness = Undelivered
	for i := range m.Environments {
		e := &m.Environments[i]
		e.Liveness = e.liveness()
		if i == 0 || slices.Index(livenessOrder, e.Liveness) < slices.Index(livenessOrder, m.Liveness) {
			m.Liveness = e.Liveness
		}
	}
}

// RepositoryStanding answers how the repository stands now, as v sees it. It takes repo.read, and answers
// repos.ErrNotFound without it; its issues take issues.read on the repository.
func (s *Service) RepositoryStanding(ctx context.Context, v Viewer, repoID uuid.UUID) (RepositoryStanding, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.RepositoryStanding", trace.WithAttributes(attribute.String("cobranch.repository.id", repoID.String())))
	defer span.End()
	permissions, visiting, err := s.reads(ctx, v, repoID)
	if err != nil {
		return RepositoryStanding{}, recordFailure(span, "reading the repository's standing", err)
	}
	st, err := s.store.RepositoryStanding(ctx, repoID, time.Now().AddDate(0, 0, -movingDays))
	if err != nil {
		return RepositoryStanding{}, recordFailure(span, "reading the repository's standing", err)
	}
	st.Main.weigh()
	if slices.Contains(permissions, issues.PermRead) {
		if st.Issues, err = s.store.RepositoryIssues(ctx, repoID); err != nil {
			return RepositoryStanding{}, recordFailure(span, "counting the repository's issues", err)
		}
	}
	if visiting {
		return st, nil
	}
	if st.QueuedBranchCount, err = s.store.QueuedBranchCount(ctx, repoID); err != nil {
		return RepositoryStanding{}, recordFailure(span, "counting the merge queue", err)
	}
	needsViewerCount, err := s.branches.AttentionCount(ctx, v, repoID)
	if err != nil {
		return RepositoryStanding{}, recordFailure(span, "counting the branches that need the viewer", err)
	}
	st.NeedsViewerCount = &needsViewerCount
	return st, nil
}

// FollowRepositoryStanding sends the repository's standing, as RepositoryStanding answers it, at once, then again each
// time it changes, until ctx ends or a read fails, and then closes the channel. The repository's pages follow it.
func (s *Service) FollowRepositoryStanding(ctx context.Context, v Viewer, repoID uuid.UUID) (<-chan RepositoryStanding, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.FollowRepositoryStanding", trace.WithAttributes(attribute.String("cobranch.repository.id", repoID.String())))
	defer span.End()
	standings, err := live.Follow(ctx, s.notifier, live.Poll, func(ctx context.Context) (RepositoryStanding, error) { return s.RepositoryStanding(ctx, v, repoID) }, repoID)
	if err != nil {
		return nil, recordFailure(span, "following the repository's standing", err)
	}
	return standings, nil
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
