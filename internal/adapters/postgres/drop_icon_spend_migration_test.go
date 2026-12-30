package postgres

import (
	"context"
	"fmt"
	"testing"

	"cobranch.dev/db/migrations"
)

// TestDropIconSpendMigration checks that migration 00199 drops the view that stood in for the renamed icon_spend, and
// the purpose that a row of repository_spend took when none was given; that rolling it back gives the release before
// both again; and that migrating up again drops them again.
func TestDropIconSpendMigration(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	pool := schemaDatabase(t)
	org := insertOrganizationWithAgents(ctx, t, pool, nil)
	schema := newSchema(t, pool, migrations.FS, migrations.Go...)
	down := func(ctx context.Context) error {
		if _, err := schema.provider.DownTo(ctx, 198); err != nil {
			return fmt.Errorf("rolling 00199 back: %w", err)
		}
		return nil
	}
	for _, step := range []struct {
		name string
		// migrate takes the schema to the step's, from the step's before it.
		migrate func(context.Context) error
		// viewCount is how many views icon_spend the schema holds.
		viewCount int
		// purposeDefault is the default of repository_spend.purpose, or empty without one.
		purposeDefault string
	}{
		{name: "migrated", migrate: schema.Migrate},
		{name: "rolled back", migrate: down, viewCount: 1, purposeDefault: "'icon'::text"},
		{name: "migrated again", migrate: schema.Migrate},
	} {
		if err := step.migrate(ctx); err != nil {
			t.Fatalf("%s: %v", step.name, err)
		}
		if n := count(t, pool, "SELECT count(*) FROM pg_views WHERE schemaname = 'public' AND viewname = 'icon_spend'"); n != step.viewCount {
			t.Errorf("%s, the database has %d views icon_spend, want %d", step.name, n, step.viewCount)
		}
		var purposeDefault string
		if err := pool.QueryRow(ctx, `SELECT coalesce(column_default, '') FROM information_schema.columns
			WHERE table_schema = 'public' AND table_name = 'repository_spend' AND column_name = 'purpose'`).Scan(&purposeDefault); err != nil {
			t.Fatal(err)
		}
		if purposeDefault != step.purposeDefault {
			t.Errorf("%s, purpose defaults to %q, want %q", step.name, purposeDefault, step.purposeDefault)
		}
		_, err := pool.Exec(ctx, `INSERT INTO repository_spend (id, org_id, provider, model, input_tokens, output_tokens, cost)
			VALUES (gen_random_uuid(), $1, 'deepseek', 'flash', 1, 1, 1)`, org)
		if taken := err == nil; taken != (step.purposeDefault != "") {
			t.Errorf("%s, a row without a purpose answers %v; want it taken only with a default", step.name, err)
		}
	}
	if n := count(t, pool, "SELECT count(*) FROM repository_spend WHERE purpose = 'icon'"); n != 1 {
		t.Errorf("repository_spend holds %d rows of icons, want the one of the release before", n)
	}
}
