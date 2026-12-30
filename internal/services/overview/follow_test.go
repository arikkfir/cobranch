package overview_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"cobranch.dev/internal/services/live/livetest"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/overview"
	"cobranch.dev/internal/services/repos"
)

// next answers what ch sends next, or fails after a few seconds.
func next[T any](t *testing.T, ch <-chan T) T {
	t.Helper()
	select {
	case sent, ok := <-ch:
		if !ok {
			t.Fatal("the follower stopped")
		}
		return sent
	case <-time.After(5 * time.Second):
		t.Fatal("the follower sent nothing")
	}
	panic("unreachable")
}

// TestFollowOverview checks that a follower of the Overview hears of a change to the organization's figures, and that
// an outsider can't follow it.
func TestFollowOverview(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f := newFixture(t)
	notifier := &livetest.Notifier{}
	f.service.WithNotifier(notifier)
	if _, err := f.service.FollowOverview(ctx, f.nia, f.org, f.period); !errors.Is(err, orgs.ErrNotFound) {
		t.Errorf("an outsider follows it: %v; want %v", err, orgs.ErrNotFound)
	}
	figures, err := f.service.FollowOverview(ctx, f.max, f.org, f.period)
	if err != nil {
		t.Fatal(err)
	}
	if got := next(t, figures).QueuedTasks; got != 5 {
		t.Errorf("first = %d queued; want 5", got)
	}
	o := f.store.Overviews[f.org]
	o.QueuedTasks = 6
	f.store.Overviews[f.org] = o
	notifier.Wake(f.org)
	if got := next(t, figures).QueuedTasks; got != 6 {
		t.Errorf("after a task queued elsewhere = %d queued; want 6", got)
	}
}

// TestFollowRepositoryStanding checks that a follower of a repository's standing hears of a change to the repository,
// and that one who doesn't read it can't follow it.
func TestFollowRepositoryStanding(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f := newFixture(t)
	notifier := &livetest.Notifier{}
	f.service.WithNotifier(notifier)
	if _, err := f.service.FollowRepositoryStanding(ctx, f.nia, f.org, f.website); !errors.Is(err, repos.ErrNotFound) {
		t.Errorf("an outsider follows it: %v; want %v", err, repos.ErrNotFound)
	}
	f.store.Standings[f.website] = overview.RepositoryStanding{RunningRunCount: 2}
	standings, err := f.service.FollowRepositoryStanding(ctx, f.max, f.org, f.website)
	if err != nil {
		t.Fatal(err)
	}
	if got := next(t, standings); got.RunningRunCount != 2 {
		t.Errorf("first = %d running runs; want 2", got.RunningRunCount)
	}
	f.store.Standings[f.website] = overview.RepositoryStanding{RunningRunCount: 3}
	notifier.Wake(f.website)
	if got := next(t, standings); got.RunningRunCount != 3 {
		t.Errorf("after a run started elsewhere = %d running runs; want 3", got.RunningRunCount)
	}
}
