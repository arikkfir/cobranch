package postgres

import (
	"context"
	"reflect"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
)

// websiteFacts are facts of website at commit.
func websiteFacts(commit string) code.RepositoryFacts {
	at := time.Date(2026, 11, 2, 14, 20, 0, 0, time.UTC)
	return code.RepositoryFacts{Commit: commit, Languages: []code.Language{{Name: "Go", Bytes: 7100}, {Name: "SQL", Bytes: 800}},
		Licenses: []code.License{{Path: "COPYING"}, {Path: "LICENSE", SPDXID: "MIT"}}, History: code.History{CommitCount: 4, FirstCommitAt: at},
		LatestTag: &code.LatestTag{Name: "v0.0.2", CreatedAt: at.Add(time.Hour)}}
}

// TestCodeStoreFacts claims and sets website's facts: due before they were ever worked out, again after a push, a
// deleted branch included, and once another version works them out; never while another Git server holds them. Secret
// has no main, so it is never due. Each step builds on the one before, so they run in order.
func TestCodeStoreFacts(t *testing.T) {
	t.Parallel()
	f := newCodeFixture(t)
	ctx := t.Context()
	facts := websiteFacts(f.shaD)
	known := facts
	known.LatestTag = nil
	var first code.FactsDue

	t.Run("due before they were ever worked out", func(t *testing.T) {
		first = wantFactsDue(ctx, t, f, 1, &code.FactsDue{OrgID: f.acme.ID, RepoID: f.website.ID, Head: f.shaD})
		wantWebsiteFacts(ctx, t, f, nil)
	})
	t.Run("held by the Git server that claimed them", func(t *testing.T) { wantFactsDue(ctx, t, f, 1, nil) })
	t.Run("worked out", func(t *testing.T) {
		if err := f.c.SetFacts(ctx, first, 1, facts); err != nil {
			t.Fatal(err)
		}
		wantFactsDue(ctx, t, f, 1, nil)
		wantWebsiteFacts(ctx, t, f, &facts)
	})
	t.Run("due again after a push that leaves main where it is", func(t *testing.T) {
		if err := f.g.Record(ctx, pushOf(f.website.ID, f.olivia, "", []git.RefUpdate{{Name: "refs/heads/stray", Old: f.shaE, New: git.ZeroSHA}})); err != nil {
			t.Fatal(err)
		}
		due := wantFactsDue(ctx, t, f, 1, &code.FactsDue{OrgID: f.acme.ID, RepoID: f.website.ID, Head: f.shaD, Facts: &known})
		if due.PushID == first.PushID {
			t.Errorf("claimed for push %s again", due.PushID)
		}
		wantWebsiteFacts(ctx, t, f, &facts)
	})
	t.Run("put off after a failure, and due once the wait is over", func(t *testing.T) {
		if err := f.c.DeferFacts(ctx, first, time.Hour); err != nil {
			t.Fatal(err)
		}
		wantFactsDue(ctx, t, f, 1, nil)
		exec(ctx, t, f.pool, "UPDATE repository_facts SET claimed_until = now() - interval '1 second'")
		due := wantFactsDue(ctx, t, f, 1, &code.FactsDue{OrgID: f.acme.ID, RepoID: f.website.ID, Head: f.shaD, Facts: &known})
		if err := f.c.SetFacts(ctx, due, 1, facts); err != nil {
			t.Fatal(err)
		}
		wantFactsDue(ctx, t, f, 1, nil)
	})
	t.Run("due again, without the old ones, once another version works them out", func(t *testing.T) {
		wantFactsDue(ctx, t, f, 2, &code.FactsDue{OrgID: f.acme.ID, RepoID: f.website.ID, Head: f.shaD})
	})
	t.Run("never due in a repository that is being deleted", func(t *testing.T) {
		exec(ctx, t, f.pool, "UPDATE repository_facts SET claimed_until = NULL")
		exec(ctx, t, f.pool, "UPDATE repositories SET deleting_at = now() WHERE id = $1", f.website.ID)
		wantFactsDue(ctx, t, f, 2, nil)
	})
}

// TestCodeStoreFactsOrder checks that the repository pushed to last is claimed first, and that Git servers that claim
// at once never hold the same one.
func TestCodeStoreFactsOrder(t *testing.T) {
	t.Parallel()
	f := newCodeFixture(t)
	ctx := t.Context()
	if err := f.g.Record(ctx, pushOf(f.secret.ID, f.olivia, "pack-3", []git.RefUpdate{{Name: "refs/heads/main", Old: git.ZeroSHA, New: shaA}},
		commit(shaA, person("Ada Author", "ada@example.com")))); err != nil {
		t.Fatal(err)
	}
	f.process(t)

	t.Run("the one pushed to last first", func(t *testing.T) {
		wantFactsDue(ctx, t, f, 1, &code.FactsDue{OrgID: f.acme.ID, RepoID: f.secret.ID, Head: shaA})
		wantFactsDue(ctx, t, f, 1, &code.FactsDue{OrgID: f.acme.ID, RepoID: f.website.ID, Head: f.shaD})
	})
	t.Run("one Git server at a time", func(t *testing.T) {
		exec(ctx, t, f.pool, "DELETE FROM repository_facts WHERE repo_id = $1", f.website.ID)
		const claimCount = 8
		claimed := make(chan bool, claimCount)
		for range claimCount {
			go func() {
				_, ok, err := f.c.ClaimFacts(ctx, 1, time.Minute)
				if err != nil {
					t.Errorf("ClaimFacts() error = %v", err)
				}
				claimed <- ok
			}()
		}
		heldCount := 0
		for range claimCount {
			if <-claimed {
				heldCount++
			}
		}
		if heldCount != 1 {
			t.Errorf("%d Git servers hold website, want 1", heldCount)
		}
	})
}

// wantFactsDue claims facts of version, fails t unless the claim is want, nil for none, and answers it. It compares no
// push, which it only wants named.
func wantFactsDue(ctx context.Context, t *testing.T, f *codeFixture, version int, want *code.FactsDue) code.FactsDue {
	t.Helper()
	got, ok, err := f.c.ClaimFacts(ctx, version, time.Minute)
	if err != nil || ok != (want != nil) {
		t.Fatalf("ClaimFacts() = %+v, %v, %v; want %+v", got, ok, err, want)
	}
	if want == nil {
		return got
	}
	compared := got
	compared.PushID = uuid.Nil
	if got.PushID == uuid.Nil || !reflect.DeepEqual(inUTC(compared), *want) {
		t.Errorf("ClaimFacts() = %+v, want %+v", got, *want)
	}
	return got
}

// inUTC is due with the times of its facts in UTC.
func inUTC(due code.FactsDue) code.FactsDue {
	if due.Facts != nil {
		facts := *due.Facts
		facts.History.FirstCommitAt = facts.History.FirstCommitAt.UTC()
		due.Facts = &facts
	}
	return due
}

// wantWebsiteFacts fails t unless website's facts are want.
func wantWebsiteFacts(ctx context.Context, t *testing.T, f *codeFixture, want *code.RepositoryFacts) {
	t.Helper()
	got, err := NewOverviewStore(f.pool).RepositoryFacts(ctx, f.website.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got != nil {
		got.History.FirstCommitAt, got.LatestTag.CreatedAt = got.History.FirstCommitAt.UTC(), got.LatestTag.CreatedAt.UTC()
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("RepositoryFacts() = %+v, want %+v", got, want)
	}
}
