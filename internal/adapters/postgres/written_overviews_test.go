package postgres

import (
	"bytes"
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
)

// overviewVersion is the version the tests' looks are of.
const overviewVersion = 1

// newOverviewsFixture is newCodeFixture's, where acme's default model is deepseek/flash.
func newOverviewsFixture(t *testing.T) *codeFixture {
	t.Helper()
	f := newCodeFixture(t)
	setDefaultModel(t.Context(), t, f, "flash")
	return f
}

// setDefaultModel sets acme's default model to deepseek's model, which the catalog lists, with a key of its provider.
func setDefaultModel(ctx context.Context, t *testing.T, f *codeFixture, model string) {
	t.Helper()
	exec(ctx, t, f.pool, `INSERT INTO model_providers (org_id, provider) VALUES ($1, 'deepseek') ON CONFLICT DO NOTHING`, f.acme.ID)
	exec(ctx, t, f.pool, `INSERT INTO model_catalog (provider, model, input_price, output_price, prices) VALUES ('deepseek', $1, 3, 15, '{}')
		ON CONFLICT (provider, model) DO UPDATE SET listed = true`, model)
	exec(ctx, t, f.pool, "UPDATE organizations SET default_provider = 'deepseek', default_model = $2 WHERE id = $1", f.acme.ID, model)
}

// overviewText is an overview of website, written from its commit.
func overviewText() *code.OverviewText {
	return &code.OverviewText{Markdown: "It launches rockets.", Commit: shaC, Digest: "digest", WrittenAt: time.Date(2026, 11, 2, 14, 20, 0, 0, time.UTC)}
}

// TestCodeStoreOverviews claims website's overview and records looks at it. Each step sets the look before it, changes
// something, and says what is due then; nothing is, once it is claimed.
func TestCodeStoreOverviews(t *testing.T) {
	t.Parallel()
	f := newOverviewsFixture(t)
	ctx := t.Context()
	text := overviewText()
	failure := &code.OverviewFailure{FailedAt: text.WrittenAt.Add(time.Hour), Reason: code.OverviewKeyRefused, Provider: "deepseek"}
	soon, past := time.Now().Add(time.Hour).UTC().Truncate(time.Second), time.Now().Add(-time.Minute).UTC().Truncate(time.Second)
	due := func(head, model, lastModel string, last code.OverviewLook) *code.OverviewDue {
		return &code.OverviewDue{OrgID: f.acme.ID, RepoID: f.website.ID, Head: head, Model: model, LastModel: lastModel, Last: last}
	}
	const flash, pro = "deepseek/flash", "deepseek/pro"
	written := code.OverviewLook{Needed: true, Text: text, AskAfter: soon}
	waiting := code.OverviewLook{Needed: true, Text: text, Failure: failure, AskAfter: past, Pending: true}
	first := due(f.shaD, flash, "", code.OverviewLook{Needed: true})
	wantOverviewDue(ctx, t, f, overviewVersion, first)
	for _, tt := range []struct {
		name    string
		look    code.OverviewLook
		change  func(*testing.T)
		version int
		want    *code.OverviewDue
	}{
		{name: "one that is written", look: written},
		{name: "one that waits until it may be asked", look: code.OverviewLook{Needed: true, Failure: failure, AskAfter: soon, Pending: true}},
		{name: "a README", look: code.OverviewLook{}},
		{name: "one that waited long enough", look: waiting, want: due(f.shaD, flash, flash, waiting)},
		{name: "another version", look: written, version: overviewVersion + 1, want: due(f.shaD, flash, flash, written)},
		{name: "another default model", look: written, change: func(t *testing.T) { setDefaultModel(t.Context(), t, f, "pro") }, want: due(f.shaD, pro, flash, written)},
		{name: "a model that no longer counts, while main stands", look: written,
			change: func(t *testing.T) { exec(t.Context(), t, f.pool, "UPDATE model_catalog SET listed = false") }},
		{name: "a main that moved, without a model", look: written, change: func(t *testing.T) { setMain(t.Context(), t, f, shaC) }, want: due(shaC, "", pro, written)},
		{name: "a main that moved, without a model or an overview", look: code.OverviewLook{Needed: true}, change: func(t *testing.T) { setMain(t.Context(), t, f, f.shaD) }},
		{name: "one that wasn't searched for secrets, without a model", look: written,
			change: func(t *testing.T) {
				exec(t.Context(), t, f.pool, "UPDATE written_overviews SET searched_written_at = NULL")
			}, want: due(f.shaD, "", pro, written)},
		{name: "one that wasn't searched for secrets", look: written, change: func(t *testing.T) {
			setDefaultModel(t.Context(), t, f, "flash")
			exec(t.Context(), t, f.pool, "UPDATE written_overviews SET searched_written_at = NULL, model = 'deepseek/flash'")
		}, want: due(f.shaD, flash, flash, written)},
		{name: "a repository that is being deleted", look: waiting, change: func(t *testing.T) {
			setDefaultModel(t.Context(), t, f, "flash")
			exec(t.Context(), t, f.pool, "UPDATE repositories SET deleting_at = now() WHERE id = $1", f.website.ID)
		}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			claimed := *first
			if err := f.pool.QueryRow(t.Context(), `SELECT m.sha, o.default_provider || '/' || o.default_model FROM refs m JOIN organizations o ON o.id = $2
				WHERE m.repo_id = $1 AND m.name = 'refs/heads/main'`, f.website.ID, f.acme.ID).Scan(&claimed.Head, &claimed.Model); err != nil {
				t.Fatal(err)
			}
			if err := f.c.SetOverview(t.Context(), claimed, overviewVersion, tt.look); err != nil {
				t.Fatal(err)
			}
			if tt.change != nil {
				tt.change(t)
			}
			wantOverviewDue(t.Context(), t, f, max(tt.version, overviewVersion), tt.want)
		})
	}
}

// TestCodeStoreOverviewsOrder checks that a repository whose main moved, so that its overview may have to go, is claimed
// before one whose overview only waits for the model.
func TestCodeStoreOverviewsOrder(t *testing.T) {
	t.Parallel()
	f := newOverviewsFixture(t)
	ctx := t.Context()
	exec(ctx, t, f.pool, "INSERT INTO refs (repo_id, name, org_id, sha) VALUES ($1, 'refs/heads/main', $2, $3)", f.secret.ID, f.acme.ID, f.shaD)
	ids := []uuid.UUID{f.website.ID, f.secret.ID}
	slices.SortFunc(ids, func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
	waiting, moved := ids[0], ids[1] // so that the order of the IDs alone would answer the other
	const written = `INSERT INTO written_overviews (repo_id, org_id, sha, model, version, body, written_at, searched_written_at, pending, ask_after)
		VALUES ($1, $2, $3, 'deepseek/flash', $4, 'It launches rockets.', now(), now(), true, now() - interval '1 minute')`
	exec(ctx, t, f.pool, written, waiting, f.acme.ID, f.shaD, overviewVersion)
	exec(ctx, t, f.pool, written, moved, f.acme.ID, shaC, overviewVersion)
	for _, want := range []uuid.UUID{moved, waiting} {
		if got, ok, err := f.c.ClaimOverview(ctx, overviewVersion, time.Minute); err != nil || !ok || got.RepoID != want {
			t.Errorf("ClaimOverview() = %+v, %v, %v; want repository %s", got, ok, err, want)
		}
	}
}

// setMain moves website's main to sha.
func setMain(ctx context.Context, t *testing.T, f *codeFixture, sha string) {
	t.Helper()
	exec(ctx, t, f.pool, "UPDATE refs SET sha = $2 WHERE repo_id = $1 AND name = 'refs/heads/main'", f.website.ID, sha)
}

// wantOverviewDue fails t unless claiming an overview of version answers want, nil for none, and then none again.
func wantOverviewDue(ctx context.Context, t *testing.T, f *codeFixture, version int, want *code.OverviewDue) {
	t.Helper()
	got, ok, err := f.c.ClaimOverview(ctx, version, time.Minute)
	if err != nil || ok != (want != nil) {
		t.Fatalf("ClaimOverview() = %+v, %v, %v; want %+v", got, ok, err, want)
	}
	if want != nil {
		if diff := cmp.Diff(*want, got); diff != "" {
			t.Errorf("ClaimOverview() (-want +got):\n%s", diff)
		}
	}
	if again, ok, err := f.c.ClaimOverview(ctx, version, time.Minute); err != nil || ok {
		t.Errorf("ClaimOverview() again = %+v, %v, %v; want none", again, ok, err)
	}
}

// TestCodeStoreOverviewDeferred checks that a look that failed is put off, and is due again after the wait.
func TestCodeStoreOverviewDeferred(t *testing.T) {
	t.Parallel()
	f := newOverviewsFixture(t)
	due := code.OverviewDue{OrgID: f.acme.ID, RepoID: f.website.ID, Head: f.shaD, Model: "deepseek/flash", Last: code.OverviewLook{Needed: true}}
	wantOverviewDue(t.Context(), t, f, overviewVersion, &due)
	if err := f.c.DeferOverview(t.Context(), due, time.Hour); err != nil {
		t.Fatal(err)
	}
	wantOverviewDue(t.Context(), t, f, overviewVersion, nil)
	if err := f.c.DeferOverview(t.Context(), due, -time.Second); err != nil {
		t.Fatal(err)
	}
	wantOverviewDue(t.Context(), t, f, overviewVersion, &due)
}

// TestCodeStoreOverviewFacts reads what is known of website's overview as its organization changes.
func TestCodeStoreOverviewFacts(t *testing.T) {
	t.Parallel()
	f := newCodeFixture(t)
	facts := func(repoID uuid.UUID, want code.OverviewFacts) {
		t.Helper()
		got, err := f.c.OverviewFacts(t.Context(), repoID)
		if diff := cmp.Diff(want, got); err != nil || diff != "" {
			t.Errorf("OverviewFacts() fails with %v, or (-want +got):\n%s", err, diff)
		}
	}
	facts(f.secret.ID, code.OverviewFacts{OrgID: f.acme.ID, WritesOverviews: true})
	facts(f.website.ID, code.OverviewFacts{OrgID: f.acme.ID, HasMain: true, WritesOverviews: true})
	setDefaultModel(t.Context(), t, f, "flash")
	due := code.OverviewDue{OrgID: f.acme.ID, RepoID: f.website.ID, Head: f.shaD, Model: "deepseek/flash", Last: code.OverviewLook{Needed: true}}
	wantOverviewDue(t.Context(), t, f, overviewVersion, &due)
	look := code.OverviewLook{Needed: true, Text: overviewText()}
	if err := f.c.SetOverview(t.Context(), due, overviewVersion, look); err != nil {
		t.Fatal(err)
	}
	facts(f.website.ID, code.OverviewFacts{OrgID: f.acme.ID, HasMain: true, WritesOverviews: true, HasModel: true, Look: &look})

	// Turning the overviews off deletes them, and one that is written meanwhile isn't kept.
	setWritesOverviews(t, f, false)
	if err := f.c.SetOverview(t.Context(), due, overviewVersion, look); err != nil {
		t.Fatal(err)
	}
	facts(f.website.ID, code.OverviewFacts{OrgID: f.acme.ID, HasMain: true, HasModel: true})
	if writes, err := f.c.WritesOverviews(t.Context(), f.acme.ID); err != nil || writes {
		t.Errorf("WritesOverviews() = %v, %v; want false", writes, err)
	}
	wantOverviewDue(t.Context(), t, f, overviewVersion, nil)
	setWritesOverviews(t, f, true)
	wantOverviewDue(t.Context(), t, f, overviewVersion, &due)

	if _, err := f.c.OverviewFacts(t.Context(), uuid.New()); !errors.Is(err, repos.ErrNotFound) {
		t.Errorf("OverviewFacts() of no repository fails with %v, want ErrNotFound", err)
	}
}

// TestCodeStoreOverviewTurnedOffMeanwhile turns the overviews off after website was claimed and before its look is
// recorded, in a transaction that doesn't see the claim's row, as when the claim began first: the look isn't kept, and
// website is due once they are turned on again. So it is when the look found them off, and is recorded once they are on.
func TestCodeStoreOverviewTurnedOffMeanwhile(t *testing.T) {
	t.Parallel()
	f := newOverviewsFixture(t)
	ctx := t.Context()
	due := code.OverviewDue{OrgID: f.acme.ID, RepoID: f.website.ID, Head: f.shaD, Model: "deepseek/flash", Last: code.OverviewLook{Needed: true}}
	wantOverviewDue(ctx, t, f, overviewVersion, &due)
	tx, err := f.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }() // a no-op once committed
	if _, err := tx.Exec(ctx, "UPDATE organizations SET writes_overviews = false WHERE id = $1", f.acme.ID); err != nil {
		t.Fatal(err)
	}
	recorded := make(chan error, 1)
	go func() {
		recorded <- f.c.SetOverview(ctx, due, overviewVersion, code.OverviewLook{Needed: true, Text: overviewText()})
	}()
	waitForLockWaiter(t, f.pool)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err := <-recorded; err != nil {
		t.Fatal(err)
	}
	if got, err := f.c.OverviewFacts(ctx, f.website.ID); err != nil || got.Look == nil || got.Look.Text != nil {
		t.Errorf("OverviewFacts() = %+v, %v; want a look without the text", got, err)
	}
	setWritesOverviews(t, f, true)
	if err := f.c.DeferOverview(ctx, due, -time.Second); err != nil { // the claim ran out
		t.Fatal(err)
	}
	wantOverviewDue(ctx, t, f, overviewVersion, &due)
	foundOff := code.OverviewLook{Needed: true, Pending: true}
	if err := f.c.SetOverview(ctx, due, overviewVersion, foundOff); err != nil {
		t.Fatal(err)
	}
	due.LastModel, due.Last = due.Model, foundOff
	wantOverviewDue(ctx, t, f, overviewVersion, &due)
}

// setWritesOverviews says whether acme has Cobranch write overviews, as its settings do.
func setWritesOverviews(t *testing.T, f *codeFixture, writes bool) {
	t.Helper()
	store := NewOrgStore(f.pool)
	acme, err := store.BySlug(t.Context(), f.acme.Slug)
	if err != nil {
		t.Fatal(err)
	}
	acme.WritesOverviews = writes
	if _, err := store.Update(t.Context(), f.olivia, acme, orgs.AnyVersion); err != nil {
		t.Fatal(err)
	}
}

// TestWrittenOverviewsNotify checks which changes wake who watches website and its organization, as website's page does:
// those it shows.
func TestWrittenOverviewsNotify(t *testing.T) {
	t.Parallel()
	f := newOverviewsFixture(t)
	website := []any{f.website.ID}
	wantWakes(t, f, []uuid.UUID{f.acme.ID, f.website.ID}, []wakeStep{
		{name: "a first look", sql: "INSERT INTO written_overviews (repo_id, org_id) VALUES ($1, $2)", args: []any{f.website.ID, f.acme.ID}, wantWake: true},
		{name: "a claim", sql: "UPDATE written_overviews SET claimed_until = now() WHERE repo_id = $1", args: website},
		{name: "an overview", sql: "UPDATE written_overviews SET body = 'It launches rockets.', written_at = now() WHERE repo_id = $1", args: website, wantWake: true},
		{name: "a newer one that failed", sql: "UPDATE written_overviews SET failed_at = now(), failure_reason = 'key_refused' WHERE repo_id = $1", args: website, wantWake: true},
		{name: "overviews turned off", sql: "UPDATE organizations SET writes_overviews = false WHERE id = $1", args: []any{f.acme.ID}, wantWake: true},
		{name: "the row gone", sql: "DELETE FROM written_overviews WHERE repo_id = $1", args: website, wantWake: true},
	})
}

// TestPublicOverview checks that a visitor of public ledger reads its overview once a look at it recorded that it was
// searched for secrets, never one of before, nor one that a Git server of the release before writes, which records no
// search; and that a visitor of private vault beside it reads none.
func TestPublicOverview(t *testing.T) {
	t.Parallel()
	f := newVisitorsFixture(t)
	ctx := auth.AsVisitor(t.Context())
	store := NewCodeStore(f.pool)
	text := overviewText()
	record := func(repoID uuid.UUID) {
		t.Helper()
		if err := store.SetOverview(t.Context(), code.OverviewDue{OrgID: f.globex, RepoID: repoID}, overviewVersion, code.OverviewLook{Needed: true, Text: text}); err != nil {
			t.Fatal(err)
		}
	}
	wantPublic := func(what string, repoID uuid.UUID, want *code.OverviewText) {
		t.Helper()
		got, err := store.PublicOverview(ctx, repoID)
		if diff := cmp.Diff(want, got); err != nil || diff != "" {
			t.Errorf("%s: PublicOverview() fails with %v, or (-want +got):\n%s", what, err, diff)
		}
	}
	public := &code.OverviewText{Markdown: text.Markdown, Commit: text.Commit, WrittenAt: text.WrittenAt}
	f.exec(t, "UPDATE written_overviews SET searched_written_at = NULL")
	wantPublic("one from before", f.ledger, nil)
	record(f.ledger)
	record(f.vault)
	wantPublic("one that was searched", f.ledger, public)
	wantPublic("a private repository's", f.vault, nil)
	f.exec(t, "UPDATE written_overviews SET body = 'Another.', written_at = now()")
	wantPublic("one of the release before", f.ledger, nil)
	record(f.ledger)
	f.exec(t, "DELETE FROM written_overviews")
	wantPublic("none", f.ledger, nil)
}
