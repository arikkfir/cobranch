package postgres

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/code"
)

// TestCodeStoreIcons picks website's icon: due before it was ever picked, again once main moves, and again once its
// README was read and Acme's default model isn't the one that picked it; not while a failed pick waits its hour; and
// shown in its summary. Secret has no main, so it is never due. Each step builds on the one before, so they run in
// order.
func TestCodeStoreIcons(t *testing.T) {
	t.Parallel()
	f := newCodeFixture(t)
	ctx := context.Background()
	read := code.IconFound{Commit: f.shaD, README: "blob-1"}
	picked := code.IconFound{Commit: f.shaD, README: "blob-1", Icon: "rocket", PickedBy: "deepseek/flash"}
	flash := code.DefaultModel{Provider: "deepseek", Model: "flash"}

	t.Run("due before it was ever picked", func(t *testing.T) {
		wantIconsDue(ctx, t, f, []code.IconDue{{OrgID: f.acme.ID, RepoID: f.website.ID, Head: f.shaD}})
		wantWebsiteIcon(ctx, t, f, "")
	})
	t.Run("its README read without a default model", func(t *testing.T) {
		setWebsiteIcon(ctx, t, f, read)
		wantIconsDue(ctx, t, f, nil)
		wantWebsiteIcon(ctx, t, f, "")
		if _, ok, err := f.c.DefaultModel(ctx, f.acme.ID); ok || err != nil {
			t.Errorf("DefaultModel() = %v, %v; want none", ok, err)
		}
	})
	t.Run("a default model of a provider Acme doesn't have doesn't count", func(t *testing.T) {
		exec(ctx, t, f.pool, `INSERT INTO model_catalog (provider, model, input_price, output_price, prices)
			VALUES ('deepseek', 'flash', 3, 0, '{"input_cost_per_token": 3e-06}')
			ON CONFLICT (provider, model) DO UPDATE SET prices = EXCLUDED.prices, listed = true`)
		exec(ctx, t, f.pool, "UPDATE organizations SET default_provider = 'deepseek', default_model = 'flash' WHERE id = $1", f.acme.ID)
		wantIconsDue(ctx, t, f, nil)
	})
	t.Run("due once the default model counts", func(t *testing.T) {
		exec(ctx, t, f.pool, "INSERT INTO model_providers (org_id, provider) VALUES ($1, 'deepseek')", f.acme.ID)
		wantIconsDue(ctx, t, f, []code.IconDue{{OrgID: f.acme.ID, RepoID: f.website.ID, Head: f.shaD, Found: code.IconFound{README: "blob-1"},
			DefaultModel: "deepseek/flash"}})
		got, ok, err := f.c.DefaultModel(ctx, f.acme.ID)
		if err != nil || !ok || got.Provider != flash.Provider || got.Model != flash.Model || got.SecretID != uuid.Nil || len(got.Prices) == 0 {
			t.Errorf("DefaultModel() = %+v, %v, %v; want %+v without a secret", got, ok, err, flash)
		}
	})
	t.Run("picked by the default model", func(t *testing.T) {
		setWebsiteIcon(ctx, t, f, picked)
		wantIconsDue(ctx, t, f, nil)
		wantWebsiteIcon(ctx, t, f, "rocket")
	})
	t.Run("a failed pick waits an hour, keeping the icon", func(t *testing.T) {
		exec(ctx, t, f.pool, "UPDATE refs SET sha = $2 WHERE repo_id = $1 AND name = 'refs/heads/main'", f.website.ID, shaC)
		if err := f.c.MarkIconFailed(ctx, f.acme.ID, f.website.ID); err != nil {
			t.Fatal(err)
		}
		wantIconsDue(ctx, t, f, nil)
		wantWebsiteIcon(ctx, t, f, "rocket")
		exec(ctx, t, f.pool, "UPDATE repository_icons SET failed_at = now() - interval '61 minutes' WHERE repo_id = $1", f.website.ID)
		wantIconsDue(ctx, t, f, []code.IconDue{{OrgID: f.acme.ID, RepoID: f.website.ID, Head: shaC, Found: code.IconFound{README: "blob-1", Icon: "rocket",
			PickedBy: "deepseek/flash"}, DefaultModel: "deepseek/flash"}})
	})
	t.Run("a pick clears the failure", func(t *testing.T) {
		setWebsiteIcon(ctx, t, f, code.IconFound{Commit: shaC, README: "blob-1", Icon: "rocket", PickedBy: "deepseek/flash"})
		wantIconsDue(ctx, t, f, nil)
	})
	t.Run("due again once the default model changes", func(t *testing.T) {
		exec(ctx, t, f.pool, "UPDATE organizations SET default_provider = NULL, default_model = NULL WHERE id = $1", f.acme.ID)
		wantIconsDue(ctx, t, f, []code.IconDue{{OrgID: f.acme.ID, RepoID: f.website.ID, Head: shaC, Found: code.IconFound{README: "blob-1", Icon: "rocket",
			PickedBy: "deepseek/flash"}}})
	})
}

// TestCodeStoreIconFailures checks that a repository whose first pick fails gets a row that waits its hour, and that
// IconsDue gives at most its limit.
func TestCodeStoreIconFailures(t *testing.T) {
	t.Parallel()
	f := newCodeFixture(t)
	ctx := context.Background()
	t.Run("a repository failing for the first time gets a row", func(t *testing.T) {
		if err := f.c.MarkIconFailed(ctx, f.acme.ID, f.website.ID); err != nil {
			t.Fatal(err)
		}
		wantIconsDue(ctx, t, f, nil)
		wantWebsiteIcon(ctx, t, f, "")
	})
	t.Run("at most the limit", func(t *testing.T) {
		exec(ctx, t, f.pool, "DELETE FROM repository_icons")
		got, err := f.c.IconsDue(ctx, 0)
		if err != nil || len(got) != 0 {
			t.Errorf("IconsDue(0) = %+v, %v; want none", got, err)
		}
	})
}

// wantIconsDue fails t unless the icons due are want.
func wantIconsDue(ctx context.Context, t *testing.T, f *codeFixture, want []code.IconDue) {
	t.Helper()
	got, err := f.c.IconsDue(ctx, 10)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(got, want) {
		t.Errorf("IconsDue() = %+v, want %+v", got, want)
	}
}

// wantWebsiteIcon fails t unless website's summary shows icon want, and secret's none.
func wantWebsiteIcon(ctx context.Context, t *testing.T, f *codeFixture, want string) {
	t.Helper()
	got, err := NewRepoStore(f.pool).Summaries(ctx, f.acme.ID, []uuid.UUID{f.website.ID, f.secret.ID})
	if err != nil {
		t.Fatal(err)
	}
	if s := got[f.website.ID]; s.Icon != want {
		t.Errorf("website's icon = %q, want %q", s.Icon, want)
	}
	if s := got[f.secret.ID]; s.Icon != "" {
		t.Errorf("secret's icon = %q, want none", s.Icon)
	}
}

// setWebsiteIcon stores found as website's icon.
func setWebsiteIcon(ctx context.Context, t *testing.T, f *codeFixture, found code.IconFound) {
	t.Helper()
	if err := f.c.SetIcon(ctx, f.acme.ID, f.website.ID, found); err != nil {
		t.Fatal(err)
	}
}

// TestRepositorySpend checks that what Cobranch's own calls about website cost, for its icon and its overview, counts in
// Acme's spend: under their model, with no task. A pick that a pod of the release before recorded in icon_spend, which
// had no purpose, counts too, as an icon's.
func TestRepositorySpend(t *testing.T) {
	t.Parallel()
	f := newCodeFixture(t)
	ctx := context.Background()
	spend := code.RepositorySpend{OrgID: f.acme.ID, RepoID: f.website.ID, Model: code.DefaultModel{Provider: "deepseek", Model: "flash"},
		Usage: agents.Usage{InputTokens: 1000, OutputTokens: 10, CacheReadTokens: 100}, Cost: 3150}
	for _, purpose := range []code.SpendPurpose{code.SpendOnIcon, code.SpendOnOverview} {
		spend.Purpose = purpose
		if err := f.c.RecordRepositorySpend(ctx, spend); err != nil {
			t.Fatal(err)
		}
	}
	exec(ctx, t, f.pool, `INSERT INTO icon_spend (id, org_id, repo_id, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost)
		VALUES ($1, $2, $3, 'deepseek', 'flash', 500, 5, 0, 0, 100)`, uuid.New(), f.acme.ID, f.website.ID)
	report, err := NewAgentStore(f.pool).Spend(ctx, f.acme.ID, time.Now().Add(-time.Hour), time.Now().Add(time.Hour), agents.SpendVisibility{})
	if err != nil {
		t.Fatal(err)
	}
	want := agents.ModelSpend{Provider: "deepseek", Model: "flash", InputTokens: 2500, OutputTokens: 25, CacheReadTokens: 200, Spent: 6400}
	if !slices.Contains(report.Models, want) {
		t.Errorf("Spend().Models = %+v, want %+v among them", report.Models, want)
	}
	var purposes []string
	if err := f.pool.QueryRow(ctx, "SELECT array_agg(purpose ORDER BY cost, purpose) FROM repository_spend WHERE repo_id = $1", f.website.ID).Scan(&purposes); err != nil ||
		!slices.Equal(purposes, []string{"icon", "icon", "overview"}) {
		t.Errorf("repository_spend holds %q, %v; want the two icons and the overview", purposes, err)
	}
}

// TestRepositoryIconsNotify checks which changes of website's icon wake the watchers of Acme's lists: every change of
// what its summary shows, and not a later commit or pick that keeps its icon. Each step builds on the one before, so
// they run in order.
func TestRepositoryIconsNotify(t *testing.T) {
	t.Parallel()
	f := newCodeFixture(t)
	wantWakes(t, f, []uuid.UUID{f.acme.ID}, []wakeStep{
		{name: "an icon picked", sql: "INSERT INTO repository_icons (repo_id, org_id, sha, readme, icon, picked_by) VALUES ($1, $2, $3, 'blob-1', 'rocket', 'deepseek/flash')",
			args: []any{f.website.ID, f.acme.ID, f.shaD}, wantWake: true},
		{name: "the same icon at a later commit", sql: "UPDATE repository_icons SET sha = $2 WHERE repo_id = $1",
			args: []any{f.website.ID, shaC}},
		{name: "a failed pick", sql: "UPDATE repository_icons SET failed_at = now() WHERE repo_id = $1", args: []any{f.website.ID}},
		{name: "another icon", sql: "UPDATE repository_icons SET icon = 'bug' WHERE repo_id = $1", args: []any{f.website.ID}, wantWake: true},
		{name: "no icon any more", sql: "UPDATE repository_icons SET sha = $2, icon = '' WHERE repo_id = $1",
			args: []any{f.website.ID, f.shaD}, wantWake: true},
		{name: "the row gone", sql: "DELETE FROM repository_icons WHERE repo_id = $1", args: []any{f.website.ID}, wantWake: true},
	})
}

// wakeStep is a statement, and whether it wakes who watches what it changes.
type wakeStep struct {
	name     string
	sql      string
	args     []any
	wantWake bool
}

// wantWakes runs steps in order, and fails t for each that wakes who watches watched though it shouldn't, or doesn't
// though it should.
func wantWakes(t *testing.T, f *codeFixture, watched []uuid.UUID, steps []wakeStep) {
	t.Helper()
	wake, stop := ListenChanges(t.Context(), f.pool).Watch(watched...)
	defer stop()
	select {
	case <-wake: // every watcher wakes once the hub starts to listen
	case <-time.After(10 * time.Second):
		t.Fatal("no wake once the hub listened")
	}
	wokenWithin(wake, false) // once for each it watches
	for _, step := range steps {
		exec(t.Context(), t, f.pool, step.sql, step.args...)
		if woken := wokenWithin(wake, step.wantWake); woken != step.wantWake {
			t.Errorf("%s woke the watcher: %v, want %v", step.name, woken, step.wantWake)
		}
	}
}
