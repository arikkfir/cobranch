package code_test

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/orgs"
)

// moved turns the branch's last move to days ago, on the clock the service reads.
func (f *attentionFixture) moved(repoID uuid.UUID, name string, days int) {
	f.store.UpdateBranch(repoID, name, func(b *code.Branch) {
		b.UpdatedAt = time.Now().Truncate(time.Microsecond).AddDate(0, 0, -days).Add(time.Minute)
	})
}

// names are the names of branches, in their order.
func names(branches []code.BranchSummary) []string {
	var out []string
	for _, b := range branches {
		out = append(out, b.Name)
	}
	return out
}

// TestOpenBranches checks what the open branches of two repositories come to for each viewer: how many, which are
// Blocked, move, wait for the viewer or are in the merge queue, and none of it for a repository they don't read.
func TestOpenBranches(t *testing.T) {
	t.Parallel()
	f := newAttentionFixture()
	f.branch(f.website, "wip/mine", f.max.ID, code.StatusProcessing, 0)
	f.moved(f.website, "wip/mine", 0)
	f.branch(f.website, "agent/ready", f.ann, code.StatusReady, 0)
	f.moved(f.website, "agent/ready", 1)
	f.branch(f.website, "queued/theirs", f.ann, code.StatusReady, 0)
	f.moved(f.website, "queued/theirs", 2)
	f.store.UpdateBranch(f.website, "queued/theirs", func(b *code.Branch) { b.AutoMerge = &code.AutoMerge{Queue: &code.QueuePlace{Position: 1}} })
	f.branch(f.website, "feature/quiet", f.ann, code.StatusBlocked, 0, unapproved)
	f.moved(f.website, "feature/quiet", 8)
	f.branch(f.website, "done", f.ann, code.StatusMerged, 0)
	f.branch(f.book, "fix/notes", f.max.ID, code.StatusBlocked, 0)
	f.moved(f.book, "fix/notes", 7)
	f.grants.AllowPublicAccess(true)
	f.grants.Grant(auth.AnonymousID, auth.RoleVisitor, auth.ScopeOrganization, f.org)
	f.grants.Grant(auth.AnonymousID, auth.RolePublicReader, auth.ScopeRepository, f.website)

	tests := []struct {
		name   string
		viewer code.Viewer
		repoID uuid.UUID
		want   string
	}{
		{name: "a member's: one to review and one to merge", viewer: f.max, repoID: f.website,
			want: "4 open, 1 blocked, 3 moving [wip/mine agent/ready queued/theirs], 2 wait, 1 queued"},
		{name: "one's own Blocked head where one only reads", viewer: f.max, repoID: f.book, want: "1 open, 1 blocked, 1 moving [fix/notes], 1 wait, 0 queued"},
		{name: "a visitor's, whom none waits for and who doesn't see the queue", viewer: f.nia, repoID: f.website,
			want: "4 open, 1 blocked, 3 moving [wip/mine agent/ready queued/theirs]"},
		{name: "a repository one doesn't read", viewer: f.nia, repoID: f.book, want: "none"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			all, err := f.service.OpenBranches(context.Background(), tt.viewer, f.org, []uuid.UUID{f.website, f.book})
			if err != nil {
				t.Fatalf("OpenBranches() error = %v", err)
			}
			got := "none"
			if o := all[tt.repoID]; o != nil {
				got = fmt.Sprintf("%d open, %d blocked, %d moving %v", o.Count, o.BlockedCount, o.MovingCount, names(o.Moving))
				if o.NeedsViewerCount != nil && o.QueuedCount != nil {
					got += fmt.Sprintf(", %d wait, %d queued", *o.NeedsViewerCount, *o.QueuedCount)
				}
			}
			if got != tt.want {
				t.Errorf("OpenBranches() = %s, want %s", got, tt.want)
			}
		})
	}
}

// TestOpenBranchesListed checks that a repository names the 30 branches that moved last, and counts them all.
func TestOpenBranchesListed(t *testing.T) {
	t.Parallel()
	f := newAttentionFixture()
	for i := range 32 {
		name := "wip/" + strconv.Itoa(i)
		f.branch(f.website, name, f.ann, code.StatusReady, 0)
		f.store.UpdateBranch(f.website, name, func(b *code.Branch) { b.UpdatedAt = time.Now().Add(-time.Duration(i) * time.Minute) })
	}
	all, err := f.service.OpenBranches(context.Background(), f.max, f.org, []uuid.UUID{f.website})
	if err != nil {
		t.Fatalf("OpenBranches() error = %v", err)
	}
	if got := all[f.website]; got.MovingCount != 32 || len(got.Moving) != 30 || got.Moving[0].Name != "wip/0" || got.Moving[29].Name != "wip/29" {
		t.Errorf("OpenBranches() = %d moving, listing %v; want 32, listing wip/0 to wip/29", got.MovingCount, names(got.Moving))
	}
}

// TestMovingBranches checks which branches of an organization a viewer finds moving, in what order, and with what each
// waits for them: those that need them, however quiet, before those that only move.
func TestMovingBranches(t *testing.T) {
	t.Parallel()
	f := newAttentionFixture()
	f.branch(f.website, "wip/mine", f.max.ID, code.StatusProcessing, 0)
	f.moved(f.website, "wip/mine", 0)
	f.branch(f.website, "broken/theirs", f.ann, code.StatusBlocked, 0)
	f.moved(f.website, "broken/theirs", 1)
	f.branch(f.website, "agent/ready", f.ann, code.StatusReady, 0)
	f.moved(f.website, "agent/ready", 2)
	f.branch(f.website, "feature/quiet", f.ann, code.StatusBlocked, 0, unapproved)
	f.moved(f.website, "feature/quiet", 30)
	f.branch(f.website, "empty/quiet", f.ann, code.StatusEmpty, 0)
	f.moved(f.website, "empty/quiet", 30)
	f.branch(f.book, "fix/notes", f.max.ID, code.StatusBlocked, 0)
	f.moved(f.book, "fix/notes", 9)
	tests := []struct {
		name           string
		viewer         code.Viewer
		query          code.MovingQuery
		want           []string
		wantNeedsCount int64
		wantErr        error
	}{
		{name: "everyone's", viewer: f.max, wantNeedsCount: 3,
			want: []string{"fix fix/notes", "review feature/quiet", "merge agent/ready", " wip/mine", " broken/theirs"}},
		{name: "one's own", viewer: f.max, query: code.MovingQuery{AuthorID: f.max.ID}, want: []string{"fix fix/notes", " wip/mine"}, wantNeedsCount: 1},
		{name: "one who doesn't read the organization", viewer: f.nia, wantErr: orgs.ErrNotFound},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			page, err := f.service.MovingBranches(context.Background(), tt.viewer, f.org, tt.query)
			if !errors.Is(err, tt.wantErr) {
				t.Fatalf("MovingBranches() error = %v, want %v", err, tt.wantErr)
			}
			var got []string
			for _, b := range page.Branches {
				got = append(got, string(b.Need)+" "+b.Name)
			}
			if !slices.Equal(got, tt.want) || page.Count != int64(len(tt.want)) || page.NeedsViewerCount != tt.wantNeedsCount || page.Next != "" {
				t.Errorf("MovingBranches() = %q, %d of them, %d waiting, next %q; want %q, %d waiting", got, page.Count, page.NeedsViewerCount, page.Next, tt.want, tt.wantNeedsCount)
			}
		})
	}
}

// TestMovingBranchesPages checks that the pages of the moving branches hold each of them once, 50 a page, across the
// need they are ordered by, and that a cursor no page answered is refused.
func TestMovingBranchesPages(t *testing.T) {
	t.Parallel()
	f := newAttentionFixture()
	at := time.Now().Truncate(time.Microsecond)
	for i := range 120 {
		status := code.StatusReady // Max's to merge
		if i%2 == 0 {
			status = code.StatusProcessing
		}
		name := "wip/" + strconv.Itoa(i)
		f.branch(f.website, name, f.ann, status, 0)
		f.store.UpdateBranch(f.website, name, func(b *code.Branch) { b.UpdatedAt = at.Add(-time.Duration(i/4) * time.Minute) }) // some moved at once
	}
	var names []string
	var after string
	for _, want := range []int{50, 50, 20} {
		page, err := f.service.MovingBranches(context.Background(), f.max, f.org, code.MovingQuery{After: after})
		if err != nil || len(page.Branches) != want || page.Count != 120 || page.NeedsViewerCount != 60 {
			t.Fatalf("MovingBranches(after %q) = %d of %d, %d waiting, %v; want %d of 120, 60 waiting", after, len(page.Branches), page.Count, page.NeedsViewerCount, err, want)
		}
		for _, b := range page.Branches {
			names = append(names, b.Name)
		}
		after = page.Next
	}
	slices.Sort(names)
	if names = slices.Compact(names); after != "" || len(names) != 120 {
		t.Errorf("three pages hold %d branches, and the next starts after %q; want all 120, and no next", len(names), after)
	}
	for _, cursor := range []string{"nope", "merge.1." + uuid.NewString() + ".2", "sleep.1." + uuid.NewString(), "merge.x." + uuid.NewString(), "merge.1.x"} {
		var verr *orgs.ValidationError
		if _, err := f.service.MovingBranches(context.Background(), f.max, f.org, code.MovingQuery{After: cursor}); !errors.As(err, &verr) || verr.Code != "cursor.invalid" {
			t.Errorf("MovingBranches(after %q) error = %v, want cursor.invalid", cursor, err)
		}
	}
}
