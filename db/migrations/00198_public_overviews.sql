-- Visitors of a public repository read the overview that Cobranch wrote of it, once it was searched for secrets
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/written-overviews.mdx, "What visitors read").
-- +goose Up

-- The written_at of the overview that was last searched for secrets, null before the first: an overview was searched
-- while the two are equal. A Git server of the release before this one writes another overview without setting it, which
-- so stays hidden until one of this release looks at it.
ALTER TABLE written_overviews ADD COLUMN searched_written_at timestamptz;
DROP POLICY public ON written_overviews;
SELECT open_to_visitors('written_overviews',
    'org_id = (SELECT current_org()) AND repo_id IN (SELECT id FROM repositories WHERE public OR id IN (SELECT previewed_repositories()))
        AND searched_written_at = written_at');

-- A publication check reads the overview from now on, and a change to it makes the repository's checks stale.
CREATE CONSTRAINT TRIGGER publication_changed AFTER INSERT OR UPDATE OR DELETE ON written_overviews DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION publication_row_changed('repo', 'body');

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION publication_reader_version() RETURNS integer LANGUAGE sql IMMUTABLE AS $$
SELECT 5
$$;
-- +goose StatementEnd

-- Every check made so far read no overview, which a check reads now: each scope that has one changed.
SELECT publication_changed(scope.org_id, scope.repo_id) FROM (SELECT DISTINCT org_id, repo_id FROM publication_checks) scope;

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION publication_reader_version() RETURNS integer LANGUAGE sql IMMUTABLE AS $$
SELECT 4
$$;
-- +goose StatementEnd
DROP TRIGGER publication_changed ON written_overviews;
DROP POLICY public ON written_overviews;
SELECT close_to_visitors('written_overviews');
ALTER TABLE written_overviews DROP COLUMN searched_written_at;
