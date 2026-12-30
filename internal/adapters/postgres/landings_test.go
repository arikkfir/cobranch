package postgres

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/db/migrations"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
)

// landingLines are what brought each commit of shas into website's main, as the store tells whoever ctx reads as, by the
// first letter of the commit: the commit main came to, who moved it, how many commits it brought but for merge commits, and
// each branch it merged, with its reviews and whether it is live.
func (f *stageFixture) landingLines(ctx context.Context, t *testing.T, shas ...string) map[string]string {
	t.Helper()
	commits, err := f.cs.CommitsAt(ctx, f.website.ID, shas)
	if err != nil {
		t.Fatal(err)
	}
	pushIDs := make([]uuid.UUID, 0, len(commits))
	for _, c := range commits {
		pushIDs = append(pushIDs, c.LandingPushID)
	}
	landings, err := f.cs.Landings(ctx, f.website.ID, pushIDs)
	if err != nil {
		t.Fatal(err)
	}
	names := map[uuid.UUID]string{f.olivia: "Olivia", f.max: "Max"} // every display name of the fixture is the same
	lines := make(map[string]string, len(commits))
	for sha, c := range commits {
		landed, ok := landings[c.LandingPushID]
		if !ok {
			lines[sha[:1]] = "not in main"
			continue
		}
		line := fmt.Sprintf("%s by %s, %d", landed.CommitSHA[:1], names[landed.By.ID], landed.CommitCount)
		for _, m := range landed.Merges {
			line += fmt.Sprintf(", %s of %s#%d", m.SHA[:1], m.Branch.Name, m.Branch.Number)
			for _, r := range m.Reviews {
				line += fmt.Sprintf(" %s by %s", r.State, names[r.Reviewer.ID])
			}
			for _, id := range m.Authors {
				line += " from " + names[id]
			}
			if m.LiveSince != nil {
				line += " live"
			}
		}
		lines[sha[:1]] = line
	}
	return lines
}

// TestCommitLandings checks which push brought each commit into main, and what it tells of that: a branch's merge, which
// its approval and its delivery follow, a push of two merges, a push to main itself, and a rewrite of main, whose lost
// commits aren't in it any more. A visitor reads the same.
func TestCommitLandings(t *testing.T) {
	t.Parallel()
	f := newStopsFixture(t)
	ctx := context.Background()
	sha := func(c string) string { return strings.Repeat(c, 40) }
	maxim, olivia := person("Max", "max@example.com"), person("Olivia", "olivia@example.com")
	// moveMain records by's move of main from one commit to the next, bringing commits and merging heads.
	moveMain := func(by uuid.UUID, pack, from, to string, heads []git.Head, commits ...git.Commit) {
		p := pushOf(f.website.ID, by, pack, []git.RefUpdate{{Name: "refs/heads/main", Old: from, New: to}}, commits...)
		if len(heads) > 0 {
			p.Brought = []git.Brought{{Branch: git.DefaultBranch, Heads: heads}}
		}
		p.MayMerge, p.Settings, p.Requirements = true, []git.TipSettings{tip(t, "main", "blob-1", stopsFile)}, stopsRequirements
		f.recordPush(t, p)
	}
	all := []string{shaA, shaB, sha("e"), sha("f"), sha("g"), sha("h"), sha("i"), sha("j")}
	const login, landed = "b of acme-1-login#2 approved by Olivia from Max from Max", "e by Max, 1, "
	for _, step := range []struct {
		name string
		act  func()
		want map[string]string
	}{
		{name: "a branch's push", act: func() {
			f.recordPush(t, pushOf(f.website.ID, f.max, "pack-2", []git.RefUpdate{created("acme-1-login", shaB)}, commit(shaB, maxim, shaA)))
			f.review(t, f.olivia)
		}, want: map[string]string{"a": "a by Olivia, 1", "b": "not in main"}},
		{name: "its merge, with a merge commit", act: func() {
			moveMain(f.max, "pack-3", shaA, sha("e"), []git.Head{{Branch: "acme-1-login", SHA: shaB}}, commit(sha("e"), maxim, shaA, shaB))
		}, want: map[string]string{"a": "a by Olivia, 1", "b": landed + login, "e": landed + login}},
		{name: "its delivery", act: func() { f.deliverMain(t) },
			want: map[string]string{"a": "a by Olivia, 1", "b": landed + login + " live", "e": landed + login + " live"}},
		{name: "a push of two merges, the second by a fast-forward", act: func() {
			f.recordPush(t, pushOf(f.website.ID, f.olivia, "pack-4", []git.RefUpdate{created("one", sha("f")), created("two", sha("h"))},
				commit(sha("f"), olivia, shaA), commit(sha("g"), olivia, sha("e"), sha("f")), commit(sha("h"), olivia, sha("g"))))
			moveMain(f.max, "", sha("e"), sha("h"), []git.Head{{Branch: "one", SHA: sha("f")}, {Branch: "two", SHA: sha("h")}})
		}, want: map[string]string{"a": "a by Olivia, 1", "b": landed + login + " live", "e": landed + login + " live",
			"f": "h by Max, 2, f of one#3 from Olivia from Olivia, h of two#4 from Olivia from Olivia", "g": "h by Max, 2, f of one#3 from Olivia from Olivia, h of two#4 from Olivia from Olivia",
			"h": "h by Max, 2, f of one#3 from Olivia from Olivia, h of two#4 from Olivia from Olivia"}},
		{name: "a rewrite, which keeps only the first merge", act: func() {
			moveMain(f.olivia, "pack-5", sha("h"), sha("i"), nil, commit(sha("i"), olivia, sha("e")))
		}, want: map[string]string{"a": "a by Olivia, 1", "b": landed + login + " live", "e": landed + login + " live",
			"f": "not in main", "g": "not in main", "h": "not in main", "i": "i by Olivia, 1"}},
		{name: "main back at what it held", act: func() { moveMain(f.max, "", sha("i"), sha("e"), nil) },
			want: map[string]string{"a": "a by Olivia, 1", "b": landed + login + " live", "e": landed + login + " live",
				"f": "not in main", "g": "not in main", "h": "not in main", "i": "not in main"}},
	} {
		step.act()
		for reader, readCtx := range map[string]context.Context{"a member": ctx, "a visitor": auth.AsVisitor(ctx)} {
			got := f.landingLines(readCtx, t, all...)
			if len(got) != len(step.want) {
				t.Errorf("%s, to %s: %d commits, want %d", step.name, reader, len(got), len(step.want))
			}
			for c, want := range step.want {
				if got[c] != want {
					t.Errorf("%s, to %s: %s came %q, want %q", step.name, reader, c, got[c], want)
				}
			}
		}
	}
}

// TestCommitLandingsOfRewrittenMerge checks that a commit main keeps from a merge whose head a rewrite dropped still names
// the merge, and that only a member reads there who reviewed that head.
func TestCommitLandingsOfRewrittenMerge(t *testing.T) {
	t.Parallel()
	f := newStopsFixture(t)
	ctx := context.Background()
	author := person("Max", "max@example.com")
	f.recordPush(t, pushOf(f.website.ID, f.max, "pack-2", []git.RefUpdate{created("acme-1-login", shaC)}, commit(shaB, author, shaA), commit(shaC, author, shaB)))
	if _, err := f.cs.SubmitReview(ctx, f.olivia, f.website.ID, shaC, code.ReviewInput{State: code.ReviewApproved}); err != nil {
		t.Fatal(err)
	}
	merge := pushOf(f.website.ID, f.max, "", []git.RefUpdate{{Name: "refs/heads/main", Old: shaA, New: shaC}})
	merge.Brought = []git.Brought{{Branch: git.DefaultBranch, Heads: []git.Head{{Branch: "acme-1-login", SHA: shaC}}}}
	f.recordPush(t, merge)
	f.recordPush(t, pushOf(f.website.ID, f.max, "", []git.RefUpdate{{Name: "refs/heads/main", Old: shaC, New: shaB}}))
	const merged, reviewed, authored = "c by Max, 1, c of acme-1-login#2", " approved by Olivia", " from Max from Max"
	for want, readCtx := range map[string]context.Context{merged + reviewed + authored: ctx, merged + authored: auth.AsVisitor(ctx)} {
		if got := f.landingLines(readCtx, t, shaB)["b"]; got != want {
			t.Errorf("b came %q, want %q", got, want)
		}
	}
}

// TestCommitLandingsMigrationBackfills checks that migration 00194 finds the push that brought each commit pushed before
// it into main: a merge's own and its branch's commits by the merge, and none for what main never held or lost.
func TestCommitLandingsMigrationBackfills(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	pool := testDatabase(t)
	if err := newSchema(t, pool, migrationsBefore(t, "00194")).Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	f := &backfillFixture{t: t, pool: pool, repo: insertRepositories(ctx, t, pool, map[string][]string{"website": {"website"}})["website"],
		at: time.Date(2026, 11, 1, 12, 0, 0, 0, time.UTC)}
	if err := pool.QueryRow(ctx, "SELECT org_id FROM repositories WHERE id = $1", f.repo).Scan(&f.org); err != nil {
		t.Fatal(err)
	}
	first := f.push(0, [][3]string{{"refs/heads/main", "", "a"}}, map[string][]string{"a": nil})
	f.push(1, [][3]string{{"refs/heads/feature", "", "c"}}, map[string][]string{"b": {"a"}, "c": {"b"}})
	merge := f.push(2, [][3]string{{"refs/heads/main", "a", "d"}}, map[string][]string{"d": {"a", "c"}})
	f.push(3, [][3]string{{"refs/heads/main", "d", "e"}, {"refs/tags/v1", "", "f"}}, map[string][]string{"e": {"d"}, "f": {"d"}})
	rewrite := f.push(4, [][3]string{{"refs/heads/main", "e", "9"}}, map[string][]string{"9": {"d"}})
	if err := newSchema(t, pool, migrations.FS, migrations.Go...).Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	for c, want := range map[string]*uuid.UUID{"a": &first, "b": &merge, "c": &merge, "d": &merge, "e": nil, "f": nil, "9": &rewrite} {
		var got *uuid.UUID
		if err := pool.QueryRow(ctx, "SELECT landing_push_id FROM commits WHERE repo_id = $1 AND sha = $2", f.repo, filledSHA(c)).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if (got == nil) != (want == nil) || (got != nil && *got != *want) {
			t.Errorf("commit %s came into main with %v, want %v", c, got, want)
		}
	}
}
