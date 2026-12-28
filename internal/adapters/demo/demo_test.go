package demo

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"cobranch.dev/db/migrations"
	"cobranch.dev/db/seeds"
	"cobranch.dev/internal/adapters/blob"
	"cobranch.dev/internal/adapters/gitserver"
	"cobranch.dev/internal/adapters/litellm"
	"cobranch.dev/internal/adapters/postgres"
	"cobranch.dev/internal/adapters/postgres/postgrestest"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/auth/authtest"
	"cobranch.dev/internal/services/deliverer"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/modelcatalog"
)

// hookEnv marks the test binary's run as a push's hook, and quickExit stops one built with -race sleeping a second as
// it exits.
const (
	hookEnv   = "COBRANCH_TEST_GIT_HOOK"
	quickExit = "GORACE=atexit_sleep_ms=0"
)

// TestMain runs the test binary as a push's hook when the story's Git server runs it, as the cobranch binary runs as
// git-hook.
func TestMain(m *testing.M) {
	if os.Getenv(hookEnv) == "1" {
		os.Exit(gitserver.RunHook(context.Background(), gitserver.HookEnv{
			URL: os.Getenv(gitserver.HookURLEnv), Token: os.Getenv(gitserver.HookTokenEnv), Quarantine: os.Getenv("GIT_QUARANTINE_PATH"),
			ObjectDirectory: os.Getenv("GIT_OBJECT_DIRECTORY"), Alternates: os.Getenv("GIT_ALTERNATE_OBJECT_DIRECTORIES"),
		}, os.Stdin, os.Stderr))
	}
	os.Exit(postgrestest.Main(m))
}

// installation returns a pool connected to a new database as cobranch migrate leaves a demo installation's: at the
// schema, with the model catalog and the tests' seeds.
func installation(t *testing.T) *pgxpool.Pool {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("the demo data's story drives the git CLI, which isn't installed")
	}
	pool, err := postgres.Connect(t.Context(), postgrestest.FromTemplate(t, "Cobranch's schema, catalog and seeds", migrate))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

// migrate brings the database at url to the schema and adds the model catalog and the seeds.
func migrate(ctx context.Context, url string) error {
	pool, err := postgres.Connect(ctx, url)
	if err != nil {
		return fmt.Errorf("connecting to %s: %w", url, err)
	}
	defer pool.Close()
	schema, err := postgres.NewSchema(pool, migrations.FS, migrations.Go...)
	if err != nil {
		return fmt.Errorf("reading the schema's migrations: %w", err)
	}
	defer func() { _ = schema.Close() }() // holds nothing once migrated
	if err := schema.Migrate(ctx); err != nil {
		return fmt.Errorf("migrating: %w", err)
	}
	snapshot, err := litellm.Bundled()
	if err != nil {
		return fmt.Errorf("reading the release's model catalog: %w", err)
	}
	if _, err := modelcatalog.NewService(postgres.NewModelCatalogStore(pool)).Seed(ctx, snapshot); err != nil {
		return fmt.Errorf("seeding the model catalog: %w", err)
	}
	seeded, err := postgres.NewSeeds(pool, seeds.Go...)
	if err != nil {
		return fmt.Errorf("reading the seeds: %w", err)
	}
	defer func() { _ = seeded.Close() }() // holds nothing once seeded
	if err := seeded.Migrate(ctx); err != nil {
		return fmt.Errorf("seeding: %w", err)
	}
	return nil
}

// configOf is what seeds pool's installation, whose object store is its database.
func configOf(t *testing.T, pool *pgxpool.Pool) Config {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	bucket, err := blob.Open(t.Context(), "", pool)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = bucket.Close() })
	return Config{Pool: pool, Bucket: bucket, Sealer: authtest.Sealer{}, GitHook: []string{"env", hookEnv + "=1", quickExit, self}}
}

// seed adds the demo data to cfg's installation, and answers whether it did.
func seed(t *testing.T, cfg Config) bool {
	t.Helper()
	seeded, err := Seed(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	return seeded
}

// TestSeed adds the demo data beside the tests' seeds, on an installation in use, then looks at what it left.
func TestSeed(t *testing.T) {
	t.Parallel()
	pool := installation(t)
	cfg := configOf(t, pool)
	use(t, pool)
	wantOrganizations, wantRows := organizations(t, pool), rows(t, pool)
	startedAt := time.Now()
	if !seed(t, cfg) {
		t.Fatal("Seed() = false on an installation without the demo data")
	}
	endedAt := time.Now()

	t.Run("what was there is as it was", func(t *testing.T) {
		got := rows(t, pool)
		for row := range wantRows {
			if !got[row] {
				t.Errorf("the seeding changed or deleted %s", row)
			}
		}
	})
	t.Run("each time lies before the seeding", func(t *testing.T) { noTimeWithin(t, pool, startedAt, endedAt) })
	t.Run("no worker finds work", func(t *testing.T) { noWork(t, pool) })
	t.Run("all work ended", func(t *testing.T) { ended(t, pool) })
	t.Run("the tests' users are where they were", func(t *testing.T) {
		if got := organizations(t, pool); !reflect.DeepEqual(got, wantOrganizations) {
			t.Errorf("the tests' users are in %v, want %v", got, wantOrganizations)
		}
	})
	t.Run("every kind of screen has something on it", func(t *testing.T) { testScreens(t, cfg) })
	t.Run("each day counts the runs and deliveries that ended in it", func(t *testing.T) { testPerformance(t, cfg) })
	t.Run("once", func(t *testing.T) {
		if seed(t, cfg) {
			t.Error("Seed() = true on an installation that has the demo data")
		}
	})
}

// TestSeedAwaitsModel starts the seeding before the installation's model catalog is filled, as the seed Job may between
// cobranch migrate's commit of the schema and its commit of the catalog.
func TestSeedAwaitsModel(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name string
		// listed is the model the catalog is filled with while the seeding waits.
		listed  string
		timeout time.Duration
		wantErr string
	}{
		{name: "the catalog comes to list the story's model", listed: model, timeout: time.Minute},
		{name: "the catalog comes without it", listed: "another-model", timeout: 5 * time.Second, wantErr: "doesn't list model " + model + " of " + modelProvider},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			pool := installation(t)
			cfg := configOf(t, pool)
			if _, err := pool.Exec(t.Context(), "DELETE FROM model_catalog"); err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithTimeout(t.Context(), tt.timeout)
			defer cancel()
			seedErr := make(chan error, 1)
			go func() {
				_, err := Seed(ctx, cfg)
				seedErr <- err
			}()
			select {
			case err := <-seedErr:
				t.Fatalf("Seed() = %v before the catalog was filled, want it to wait", err)
			case <-time.After(2 * time.Second): // time for a story that doesn't wait to need the model
			}
			if err := postgres.NewModelCatalogStore(pool).Replace(t.Context(), []modelcatalog.Model{{Provider: modelProvider, Model: tt.listed, Prices: []byte(`{}`)}},
				modelcatalog.Origin{Source: modelcatalog.SourceBundled, SyncedAt: time.Now()}); err != nil {
				t.Fatal(err)
			}
			if err := <-seedErr; (err != nil) != (tt.wantErr != "") || (err != nil && !strings.Contains(err.Error(), tt.wantErr)) {
				t.Errorf("Seed() = %v, want an error with %q", err, tt.wantErr)
			}
		})
	}
}

// use leaves on pool's installation what people who tried it out may have: names the story would take, and a push that
// waits for the push worker.
func use(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	users := postgres.NewAuthStore(pool)
	for subject, username := range map[string]string{"guest": "builder", "newcomer": "critic", "member": "link-checker"} {
		user, err := users.SeededUser(t.Context(), subject)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := users.SetUsername(t.Context(), user.UserID, auth.AnyVersion, username); err != nil {
			t.Fatal(err)
		}
	}
	owner, err := users.SeededUser(t.Context(), "owner")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := newServices(Config{Pool: pool}, &clock{at: time.Now()}, nil).orgs.Create(t.Context(), auth.User{ID: owner.UserID, Kind: auth.KindUser}, "orchard", "Someone's own"); err != nil {
		t.Fatal(err)
	}
	var websiteID uuid.UUID
	if err := pool.QueryRow(t.Context(), "SELECT id FROM repositories WHERE slug = 'website'").Scan(&websiteID); err != nil {
		t.Fatal(err)
	}
	sha, at := strings.Repeat("a", 40), time.Now().Add(-time.Hour)
	author := git.Person{Name: owner.Name, Email: owner.Email, At: at, Zone: "+0000"}
	answer, err := git.NewService(postgres.NewGitStore(pool)).Record(t.Context(), git.Push{ID: uuid.New(), RepoID: websiteID, PusherID: owner.UserID, Transport: git.TransportHTTPS,
		Updates: []git.RefUpdate{{Name: "refs/tags/v0.1.0", Old: git.ZeroSHA, New: sha}}, Commits: []git.Commit{{SHA: sha, Tree: sha, Author: author, Committer: author}}, ReceivedAt: at})
	if err != nil || !answer.Accepted {
		t.Fatalf("pushing a tag to acme/website = %+v, %v", answer, err)
	}
}

// rows lists every row of pool's database, as its table's name and its JSON.
func rows(t *testing.T, pool *pgxpool.Pool) map[string]bool {
	t.Helper()
	tables, err := pool.Query(t.Context(), "SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'")
	if err != nil {
		t.Fatal(err)
	}
	names, err := pgx.CollectRows(tables, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]bool{}
	for _, name := range names {
		inTable, err := pool.Query(t.Context(), "SELECT to_jsonb(r)::text FROM "+pgx.Identifier{name}.Sanitize()+" r")
		if err != nil {
			t.Fatal(err)
		}
		encoded, err := pgx.CollectRows(inTable, pgx.RowTo[string])
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range encoded {
			found[name+" "+row] = true
		}
	}
	return found
}

// organizations lists the slugs of the organizations each of the tests' seeds' users is in, by their subjects.
func organizations(t *testing.T, pool *pgxpool.Pool) map[string][]string {
	t.Helper()
	slugs := map[string][]string{}
	for _, subject := range []string{"owner", "member", "guest", "newcomer", "admin"} {
		user, err := postgres.NewAuthStore(pool).SeededUser(t.Context(), subject)
		if err != nil {
			t.Fatal(err)
		}
		found, err := postgres.NewOrgStore(pool).OrganizationsOf(t.Context(), user.UserID)
		if err != nil {
			t.Fatal(err)
		}
		for _, org := range found {
			slugs[subject] = append(slugs[subject], org.Slug)
		}
	}
	return slugs
}

// noTimeWithin fails the test for each column that holds a time between startedAt and endedAt: something the story
// didn't date. The audit log's times are when the rows changed, which was then.
func noTimeWithin(t *testing.T, pool *pgxpool.Pool, startedAt, endedAt time.Time) {
	rows, err := pool.Query(t.Context(), `SELECT table_name, column_name FROM information_schema.columns JOIN information_schema.tables USING (table_schema, table_name)
		WHERE table_schema = 'public' AND data_type = 'timestamp with time zone' AND table_type = 'BASE TABLE' AND table_name <> 'audit_log'`)
	if err != nil {
		t.Fatal(err)
	}
	columns, err := pgx.CollectRows(rows, pgx.RowToStructByPos[struct{ Table, Name string }])
	if err != nil {
		t.Fatal(err)
	}
	for _, column := range columns {
		var count int
		name := pgx.Identifier{column.Name}.Sanitize()
		if err := pool.QueryRow(t.Context(), "SELECT count(*) FROM "+pgx.Identifier{column.Table}.Sanitize()+" WHERE "+name+" BETWEEN $1 AND $2", startedAt, endedAt).Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count > 0 {
			t.Errorf("%d rows of %s have the seeding's time as their %s", count, column.Table, column.Name)
		}
	}
}

// noWork fails the test for each worker that finds something to do, as the workers of a demo installation look for it,
// past the push that waited before the seeding.
func noWork(t *testing.T, pool *pgxpool.Pool) {
	until := time.Now().Add(time.Minute)
	codeStore, gitStore := postgres.NewCodeStore(pool), postgres.NewGitStore(pool)
	pushes := git.NewService(gitStore)
	if processed, err := pushes.Process(t.Context()); err != nil || !processed {
		t.Errorf("processing the push that waited before the seeding = %v, %v, want it processed", processed, err)
	}
	deliveryStore := postgres.NewDeliveryStore(pool, deliverer.Backoff{Initial: time.Second, Retries: 5})
	for work, claim := range map[string]func(ctx context.Context) (bool, error){
		"a run":               claiming(postgres.NewRunStore(pool).Claim, until),
		"a task":              claiming(postgres.NewTaskPodStore(pool).Claim, until),
		"a delivery":          claiming(deliveryStore.Claim, until),
		"a push":              pushes.Process,
		"a merge":             claiming(codeStore.ClaimQueueFront, until),
		"a merge's candidate": claiming(codeStore.ClaimCandidate, until),
		"a webhook's event":   claiming(postgres.NewWebhookStore(pool).Claim, until),
		"a mirror":            claiming(postgres.NewMirrorStore(pool).Claim, time.Minute),
		"a publication check": claiming(postgres.NewPublicationStore(pool).Claim, time.Minute),
	} {
		if found, err := claim(t.Context()); err != nil || found {
			t.Errorf("claiming %s = %v, %v, want none", work, found, err)
		}
	}
	if queuedCount, observations, err := deliveryStore.Schedule(t.Context(), time.Second); err != nil || queuedCount > 0 || len(observations) > 0 {
		t.Errorf("the controller's schedule queues %d deliveries and looks at %d environments, %v, want none", queuedCount, len(observations), err)
	}
	if due, err := gitStore.DueBranches(t.Context(), time.Now(), git.ArchivePerRun); err != nil || len(due) > 0 {
		t.Errorf("maintenance archives %v, %v, want none", due, err)
	}
	if due, err := codeStore.IconsDue(t.Context(), 100); err != nil || len(due) > 0 {
		t.Errorf("the Git server picks the icons of %v, %v, want none", due, err)
	}
}

// ended fails the test for each table that holds work a worker has yet to do or to finish, even what none could claim
// now: work that waits for an answer or for another try, or that a worker's lease holds.
func ended(t *testing.T, pool *pgxpool.Pool) {
	const ran = "state IN ('succeeded', 'failed', 'cancelled')"
	for table, done := range map[string]string{
		"job_runs": ran, "agent_tasks": ran, "deliveries": ran, "delivery_roots": "state IN ('succeeded', 'failed', 'skipped')",
		"pushes": "processed_at IS NOT NULL", "webhook_deliveries": "state IN ('delivered', 'failed')", "publication_checks": "state IN ('done', 'failed')",
		"branches": "pending_push_id IS NULL", "mirrors": "state = 'paused'", "merge_queue_candidates": "ended_at IS NOT NULL",
		"auto_merges": "false", // each waits for its branch, and goes as that merges
	} {
		var count int
		if err := pool.QueryRow(t.Context(), "SELECT count(*) FROM "+table+" WHERE NOT ("+done+")").Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count > 0 {
			t.Errorf("%d rows of %s wait or run, want none", count, table)
		}
	}
}

// claiming has a worker's store claim the work that waited longest, for as long as lease says, and answers whether any
// waited.
func claiming[Work, Lease any](claim func(ctx context.Context, lease Lease) (Work, bool, error), lease Lease) func(ctx context.Context) (bool, error) {
	return func(ctx context.Context) (bool, error) {
		_, found, err := claim(ctx, lease)
		return found, err
	}
}
