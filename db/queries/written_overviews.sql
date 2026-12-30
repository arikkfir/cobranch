-- ClaimWrittenOverview finds a repository whose overview is to be looked at, and holds it until claimed_until, so that no
-- other Git server works on it. It answers main's head, the organization's default model now, '' for none that counts or
-- while the organization writes no overviews, and what the last look left. A repository is due when main, the model or
-- the version is another than at that look, or when it is time to ask the model again. Without a model, only one with an
-- overview is, once main moved: its commit may have left main. For the same reason, those with an overview whose main
-- moved come before the rest, which may wait for the model for long. An overview that wasn't searched for secrets makes
-- its repository due too, with a model or without. No row when none is due, or when another Git server
-- took it just now. It reads across organizations, for the Git servers.
-- name: ClaimWrittenOverview :one
WITH defaults AS (
    SELECT o.id AS org_id, o.default_provider || '/' || o.default_model AS model
    FROM organizations o
    JOIN model_providers p ON p.org_id = o.id AND p.provider = o.default_provider
    JOIN model_catalog c ON c.provider = o.default_provider AND c.model = o.default_model AND c.listed
    WHERE o.writes_overviews
), due AS (
    SELECT r.id AS repo_id, r.org_id, m.sha AS head, coalesce(d.model, '')::text AS default_model
    FROM repositories r
    JOIN refs m ON m.repo_id = r.id AND m.name = 'refs/heads/main'
    LEFT JOIN defaults d ON d.org_id = r.org_id
    LEFT JOIN written_overviews w ON w.repo_id = r.id
    WHERE r.deleting_at IS NULL AND (w.claimed_until IS NULL OR w.claimed_until < now())
      AND CASE WHEN w.searched_written_at IS DISTINCT FROM w.written_at THEN true
          WHEN d.model IS NULL THEN w.body <> '' AND w.sha <> m.sha
          ELSE w.repo_id IS NULL OR w.sha <> m.sha OR w.model <> d.model OR w.version <> @version OR (w.pending AND coalesce(w.ask_after, '-infinity') < now()) END
    ORDER BY coalesce(w.body <> '' AND w.sha <> m.sha, false) DESC, r.id
    LIMIT 1
), claimed AS (
    INSERT INTO written_overviews AS w (repo_id, org_id, claimed_until)
    SELECT d.repo_id, d.org_id, @claimed_until FROM due d
    ON CONFLICT (repo_id) DO UPDATE SET claimed_until = EXCLUDED.claimed_until
        WHERE w.claimed_until IS NULL OR w.claimed_until < now()
    RETURNING w.*
)
SELECT sqlc.embed(written_overviews), d.head, d.default_model FROM claimed written_overviews JOIN due d ON d.repo_id = written_overviews.repo_id;

-- SetWrittenOverview records what a look at the organization's repository left, claimed before, and lets it go. The look
-- searched the overview for secrets. It writes nothing once the organization turned its overviews off. That deletes the rows there are, and a claim that began before
-- may add one after: so this waits for whoever changes the organization, and leaves such a row as the claim made it.
-- name: SetWrittenOverview :exec
UPDATE written_overviews SET sha = @sha, model = @model, version = @version, needed = @needed, body = @body, body_sha = @body_sha,
    digest = @digest, written_at = @written_at, searched_written_at = @written_at, failed_at = @failed_at, failure_reason = @failure_reason,
    ask_after = @ask_after, pending = @pending, claimed_until = NULL
FROM (SELECT id FROM organizations WHERE id = @org_id AND writes_overviews FOR SHARE) o
WHERE repo_id = @repo_id AND org_id = o.id;

-- DeferWrittenOverview holds the organization's repository until claimed_until: looking at it failed.
-- name: DeferWrittenOverview :exec
UPDATE written_overviews SET claimed_until = @claimed_until WHERE repo_id = @repo_id;

-- DeleteWrittenOverviews deletes every overview of the organization's repositories, which it turned off.
-- name: DeleteWrittenOverviews :exec
DELETE FROM written_overviews WHERE org_id = @org_id;

-- WritesOverviews answers whether the organization has Cobranch write overviews.
-- name: WritesOverviews :one
SELECT writes_overviews FROM organizations WHERE id = @org_id;

-- WrittenOverviewFacts answers what a repository's overview takes: whether main has a commit, and whether its
-- organization writes overviews and has a default model that counts.
-- name: WrittenOverviewFacts :one
SELECT r.org_id, EXISTS (SELECT FROM refs m WHERE m.repo_id = r.id AND m.name = 'refs/heads/main') AS has_main,
    o.writes_overviews, (p.provider IS NOT NULL AND c.model IS NOT NULL)::boolean AS has_model
FROM repositories r
JOIN organizations o ON o.id = r.org_id
LEFT JOIN model_providers p ON p.org_id = o.id AND p.provider = o.default_provider
LEFT JOIN model_catalog c ON c.provider = o.default_provider AND c.model = o.default_model AND c.listed
WHERE r.id = @repo_id;

-- WrittenOverview answers what the last look at a repository left; no row before the first.
-- name: WrittenOverview :one
SELECT * FROM written_overviews WHERE repo_id = @repo_id;

-- PublicOverview answers the overview that a visitor of a repository reads: one that was searched for secrets. No row
-- without one.
-- name: PublicOverview :one
SELECT body, body_sha, written_at FROM written_overviews WHERE repo_id = @repo_id AND searched_written_at = written_at;
