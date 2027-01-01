package postgres

import (
	"context"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/db/migrations"
)

// TestRepositoryLabelsMigration moves an organization's labels to its repositories and back. Before, ACME-1 of website
// carries bug and "ui, ux", ACME-2 of secret carries "ui, ux" alone, no issue carries Unused, and a view filters by bug.
func TestRepositoryLabelsMigration(t *testing.T) {
	t.Parallel()
	f := newIssueFixture(t)
	ctx := context.Background()
	schema := newSchema(t, f.pool, migrations.FS, migrations.Go...)
	if _, err := schema.provider.DownTo(ctx, 208); err != nil {
		t.Fatalf("DownTo(208) = %v", err)
	}
	if n := count(t, f.pool, "SELECT count(*) FROM labels"); n != 0 {
		t.Errorf("%d labels after rolling back, want none: no issue carried one", n)
	}
	bug, ux, unused, view := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	website, secret := uuid.New(), uuid.New()
	exec(ctx, t, f.pool, "INSERT INTO labels (id, org_id, name, color, description) VALUES ($1, $4, 'bug', 'gray', 'Mine'), ($2, $4, 'ui, ux', 'blue', 'Looks'), ($3, $4, 'Unused', 'red', '')",
		bug, ux, unused, f.acme.ID)
	exec(ctx, t, f.pool, "INSERT INTO issues (id, org_id, repo_id, number, title) VALUES ($1, $5, $3, 1, 'One'), ($2, $5, $4, 2, 'Two')", website, secret, f.website.ID, f.secret.ID, f.acme.ID)
	exec(ctx, t, f.pool, "INSERT INTO issue_labels (issue_id, label_id) VALUES ($1, $3), ($1, $4), ($2, $4)", website, secret, bug, ux)
	exec(ctx, t, f.pool, `INSERT INTO issue_views (id, org_id, owner_id, name, definition) VALUES ($1, $2, $3, 'Bugs', jsonb_build_object('layout', 'list', 'filter', jsonb_build_object(
		'match', 'all', 'conditions', jsonb_build_array(jsonb_build_object('property', 'status', 'operator', 'is', 'values', jsonb_build_array('todo')),
			jsonb_build_object('property', 'labels', 'operator', 'any_of', 'values', jsonb_build_array($4::text, 'none'))))))`, view, f.acme.ID, f.olivia, bug.String())
	text := func(query string, args ...any) string {
		t.Helper()
		var out string
		if err := f.pool.QueryRow(ctx, query, args...).Scan(&out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	const labelsOf = `SELECT coalesce(string_agg(l.name || ' ' || l.color, '; ' ORDER BY lower(l.name)), '') FROM issue_labels il JOIN labels l ON l.id = il.label_id WHERE il.issue_id = $1`
	const builtIn = "Bug red; Documentation yellow; Enhancement blue; Maintenance gray; New feature green; Performance orange; Security pink; Testing teal"
	const labelsIn = `SELECT string_agg(name || ' ' || color, '; ' ORDER BY lower(name)) FROM labels WHERE repo_id = $1`
	const filtered = "SELECT (definition -> 'filter' -> 'conditions' -> 1 -> 'values')::text FROM issue_views WHERE id = $1"
	check := func(name, got, want string) {
		t.Helper()
		if got != want {
			t.Errorf("%s = %s, want %s", name, got, want)
		}
	}
	if _, err := schema.provider.UpTo(ctx, 209); err != nil {
		t.Fatalf("UpTo(209) = %v", err)
	}
	check("website's labels", text(labelsIn, f.website.ID), builtIn+"; ui ux blue")
	check("secret's labels", text(labelsIn, f.secret.ID), builtIn+"; ui ux blue")
	check("ACME-1's labels", text(labelsOf, website), "Bug red; ui ux blue")
	check("ACME-2's labels", text(labelsOf, secret), "ui ux blue")
	check("the view's labels", text(filtered, view), `["bug", "none"]`)
	if n := count(t, f.pool, "SELECT count(*) FROM issue_labels il JOIN labels l ON l.id = il.label_id JOIN issues i ON i.id = il.issue_id WHERE l.repo_id <> i.repo_id"); n != 0 {
		t.Errorf("%d labels on issues of other repositories, want none", n)
	}

	exec(ctx, t, f.pool, "INSERT INTO issue_labels (issue_id, label_id) SELECT $1, id FROM labels WHERE repo_id = $2 AND name = 'Security'", secret, f.secret.ID)
	if _, err := schema.provider.DownTo(ctx, 208); err != nil {
		t.Fatalf("DownTo(208) = %v", err)
	}
	check("the organization's labels", text("SELECT string_agg(name || ' ' || color, '; ' ORDER BY lower(name)) FROM labels"), "Bug red; Security red; ui ux blue")
	check("ACME-1's labels, rolled back", text(labelsOf, website), "Bug red; ui ux blue")
	check("ACME-2's labels, rolled back", text(labelsOf, secret), "Security red; ui ux blue")
	check("the view's labels, rolled back", text(filtered, view), text("SELECT jsonb_build_array(id::text, 'none')::text FROM labels WHERE name = 'Bug'"))
}
