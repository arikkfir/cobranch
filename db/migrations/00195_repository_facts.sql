-- Repository facts: what the code of a repository's main says of itself, its languages, licenses and history, and its
-- latest tag (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/repository-home.mdx). The Git
-- servers work them out again after each push.
-- +goose Up

-- What the Git servers last found for a repository. Rows are Cobranch's own findings, not data people manage, so they
-- aren't audited. The page that shows them reads them as it opens, so a change notifies nobody.
CREATE TABLE repository_facts (
    repo_id uuid PRIMARY KEY REFERENCES repositories (id) ON DELETE CASCADE,
    org_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    -- The newest push they take in, null before the first ones, and the version of how they were worked out: facts are
    -- due once either is another.
    push_id uuid,
    version integer NOT NULL DEFAULT 0,
    -- The commit of main they are of.
    sha text NOT NULL DEFAULT '',
    -- [{"name", "bytes"}], the most bytes first.
    languages jsonb NOT NULL DEFAULT '[]',
    -- [{"path", "spdxID"}], by path, without spdxID for a text that isn't recognized.
    licenses jsonb NOT NULL DEFAULT '[]',
    commit_count bigint NOT NULL DEFAULT 0,
    first_commit_at timestamptz,
    -- Both null in a repository without tags.
    latest_tag text,
    latest_tag_at timestamptz,
    -- Until when nobody else works them out: one Git server does, or doing so failed. Null once they are worked out.
    claimed_until timestamptz
);
SELECT isolate_organization('repository_facts');
SELECT open_to_visitors('repository_facts');

-- +goose Down
DROP TABLE repository_facts;
