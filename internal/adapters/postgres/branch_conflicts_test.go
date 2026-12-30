package postgres

import (
	"context"
	"encoding/json"
	"math"
	"slices"
	"testing"

	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/webhooks"
)

// TestBranchConflict checks, push by push, that a branch in conflict with main is Blocked on the paths in conflict until a
// push solves it, and that event branch.conflicted says each conflict once.
func TestBranchConflict(t *testing.T) {
	t.Parallel()
	f := newAutoMergeFixture(t)
	f.pass(t)
	steps := []struct {
		name       string
		conflicts  []string
		want       code.BranchStatus
		wantPaths  []string
		wantEvents []string
	}{
		{name: "main moves, with no conflict", conflicts: []string{}, want: code.StatusReady},
		{name: "main moves, and it conflicts", conflicts: []string{"cart.js"}, want: code.StatusBlocked, wantPaths: []string{"cart.js"}, wantEvents: []string{"cart.js"}},
		{name: "a push that moved neither", want: code.StatusBlocked, wantPaths: []string{"cart.js"}, wantEvents: []string{"cart.js"}},
		{name: "main moves, and it conflicts on more", conflicts: []string{"cart.js", "go.mod"}, want: code.StatusBlocked, wantPaths: []string{"cart.js", "go.mod"},
			wantEvents: []string{"cart.js"}},
		{name: "solved", conflicts: []string{}, want: code.StatusReady, wantEvents: []string{"cart.js"}},
		{name: "in conflict again", conflicts: []string{"go.mod"}, want: code.StatusBlocked, wantPaths: []string{"go.mod"}, wantEvents: []string{"cart.js", "go.mod"}},
	}
	for i, s := range steps {
		f.pushFacts(t, git.Facts{Branch: "feature", Ahead: 1, Behind: i + 1, ConflictPaths: s.conflicts})
		b, err := f.c.Branch(context.Background(), f.website.ID, "feature")
		if err != nil {
			t.Fatal(err)
		}
		var paths []string
		for _, c := range b.Checks {
			if c.Kind == code.CheckConflict {
				paths = c.Paths
			}
		}
		if events := f.conflictsSaid(t); b.Status != s.want || !slices.Equal(paths, s.wantPaths) || !slices.Equal(events, s.wantEvents) {
			t.Errorf("%s: %s on %v, events on %v; want %s on %v, events on %v", s.name, b.Status, paths, events, s.want, s.wantPaths, s.wantEvents)
		}
	}
}

// pushFacts records a push of a new branch, which moves neither feature nor main, with facts of feature's.
func (f *jobsFixture) pushFacts(t *testing.T, facts git.Facts) {
	t.Helper()
	p := pushOf(f.website.ID, f.olivia, "", []git.RefUpdate{created("other-"+string(rune('a'+facts.Behind)), shaA)})
	p.Facts = []git.Facts{facts}
	f.push(t, p)
}

// conflictsSaid lists the first path of each conflict that the events say of feature, oldest first. It reads past other
// tests' transactions, which would hold them back.
func (f *jobsFixture) conflictsSaid(t *testing.T) []string {
	t.Helper()
	recorded, err := NewWebhookStore(f.pool).RecentEvents(context.Background(), f.acme.ID, webhooks.RecentQuery{RepoID: f.website.ID, Branch: "feature",
		Kinds: []webhooks.Kind{webhooks.KindBranchConflicted}, Horizon: math.MaxInt64, Limit: webhooks.MaxPageSize})
	if err != nil {
		t.Fatal(err)
	}
	var paths []string
	for _, e := range recorded {
		var event webhooks.Event
		if err := json.Unmarshal(e.Event, &event); err != nil || event.Branch == nil || len(event.Branch.ConflictPaths) == 0 {
			t.Fatalf("event %s = %v, want a branch in conflict", e.Event, err)
		}
		paths = append(paths, event.Branch.ConflictPaths[0])
	}
	return paths
}

// TestRestoredBranchConflict checks that a branch archived in conflict with main says so again once it is restored.
func TestRestoredBranchConflict(t *testing.T) {
	t.Parallel()
	f := newAutoMergeFixture(t)
	f.pushFacts(t, git.Facts{Branch: "feature", Ahead: 1, Behind: 1, ConflictPaths: []string{"cart.js"}})
	b, err := f.c.Branch(context.Background(), f.website.ID, "feature")
	if err != nil {
		t.Fatal(err)
	}
	f.push(t, pushOf(f.website.ID, f.olivia, "", []git.RefUpdate{{Name: "refs/heads/feature", Old: b.Commit.SHA, New: git.ZeroSHA}}))
	restore := pushOf(f.website.ID, f.olivia, "", []git.RefUpdate{created("feature", b.Commit.SHA)})
	restore.RestoredBranchID = b.ID
	restore.Facts = []git.Facts{{Branch: "feature", Ahead: 1, Behind: 1, ConflictPaths: []string{"cart.js"}}}
	f.push(t, restore)
	if events := f.conflictsSaid(t); !slices.Equal(events, []string{"cart.js", "cart.js"}) {
		t.Errorf("events on %v, want one before it was archived and one after it was restored", events)
	}
}
