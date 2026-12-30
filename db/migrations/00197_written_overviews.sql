-- The overview that Cobranch writes of each repository without a README, with its organization's default model
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/written-overviews.mdx).
-- +goose Up

-- What the Git servers last found of a repository, and the overview they wrote. A row is there once they looked at the
-- repository. Rows are Cobranch's own findings, not data people manage, so they aren't audited.
CREATE TABLE written_overviews (
    repo_id uuid PRIMARY KEY REFERENCES repositories (id) ON DELETE CASCADE,
    org_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    -- What the last look was at: main's commit, the organization's default model, as provider/model, '' for none that
    -- counts, and the version of how overviews are written. A repository is due once any is another.
    sha text NOT NULL DEFAULT '',
    model text NOT NULL DEFAULT '',
    version integer NOT NULL DEFAULT 0,
    -- False with a README, or without a file.
    needed boolean NOT NULL DEFAULT true,
    -- The overview in Markdown, '' for none; the commit it was written from; the hash of what the model read; and when
    -- it was written.
    body text NOT NULL DEFAULT '',
    body_sha text NOT NULL DEFAULT '',
    digest text NOT NULL DEFAULT '',
    written_at timestamptz,
    -- When and why the last try wrote nothing; both null once one did.
    failed_at timestamptz,
    failure_reason text CHECK (failure_reason IN ('key_missing', 'key_refused', 'provider_failed', 'answer_unusable')),
    -- The model isn't asked again before ask_after, null for at once. Pending says that it is to be then, though nothing
    -- else changes.
    ask_after timestamptz,
    pending boolean NOT NULL DEFAULT false,
    -- Until when nobody else looks at the repository: one Git server does, or doing so failed.
    claimed_until timestamptz,
    CHECK ((failed_at IS NULL) = (failure_reason IS NULL)),
    CHECK ((body = '') = (written_at IS NULL))
);
-- A claim changes nothing that a page shows.
CREATE TRIGGER notify_changes AFTER INSERT OR DELETE OR UPDATE OF needed, body, written_at, failed_at ON written_overviews
    FOR EACH ROW EXECUTE FUNCTION notify_changes('repo_id');
SELECT isolate_organization('written_overviews');
SELECT close_to_visitors('written_overviews');

-- A repository's page shows why it has no overview, so the organization's switch wakes it, as its default model does.
DROP TRIGGER notify_changes ON organizations;
CREATE TRIGGER notify_changes AFTER UPDATE OF default_provider, default_model, writes_overviews ON organizations FOR EACH ROW
    WHEN (OLD.default_provider IS DISTINCT FROM NEW.default_provider OR OLD.default_model IS DISTINCT FROM NEW.default_model
        OR OLD.writes_overviews IS DISTINCT FROM NEW.writes_overviews)
    EXECUTE FUNCTION notify_changes('id');

-- What Cobranch's own calls about a repository cost has another purpose now than its icon. The release before this one
-- still reads and writes icon_spend, so that stays as a view, and purpose has a default, until none of its pods runs:
-- KFIRS-997 drops both.
ALTER TABLE icon_spend RENAME TO repository_spend;
ALTER INDEX icon_spend_org RENAME TO repository_spend_org;
ALTER TABLE repository_spend ADD COLUMN purpose text NOT NULL DEFAULT 'icon' CHECK (purpose IN ('icon', 'overview'));
CREATE VIEW icon_spend WITH (security_invoker = true) AS
    SELECT id, org_id, repo_id, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost, created_at
    FROM repository_spend;

-- +goose Down
DROP VIEW icon_spend;
ALTER TABLE repository_spend DROP COLUMN purpose;
ALTER INDEX repository_spend_org RENAME TO icon_spend_org;
ALTER TABLE repository_spend RENAME TO icon_spend;
DROP TRIGGER notify_changes ON organizations;
CREATE TRIGGER notify_changes AFTER UPDATE OF default_provider, default_model ON organizations FOR EACH ROW
    WHEN (OLD.default_provider IS DISTINCT FROM NEW.default_provider OR OLD.default_model IS DISTINCT FROM NEW.default_model)
    EXECUTE FUNCTION notify_changes('id');
DROP TABLE written_overviews;
