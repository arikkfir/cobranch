-- ClaimRepositoryFacts finds the repository whose facts are due that was pushed to last, and holds it until
-- claimed_until, so that no other Git server works on it: one pushed to since its facts were worked out, or whose facts
-- are of another version. It answers main's head, the newest push, and the facts it has, of commit sha. No row when none
-- is due, or when another Git server took it just now. It reads across organizations, for the Git servers.
-- name: ClaimRepositoryFacts :one
WITH due AS (
    SELECT r.id AS repo_id, r.org_id, m.sha AS head, p.id AS push_id
    FROM repositories r
    JOIN refs m ON m.repo_id = r.id AND m.name = 'refs/heads/main'
    JOIN LATERAL (SELECT n.id, n.committed_at FROM pushes n WHERE n.repo_id = r.id ORDER BY n.committed_at DESC, n.id DESC LIMIT 1) p ON true
    LEFT JOIN repository_facts f ON f.repo_id = r.id
    WHERE r.deleting_at IS NULL AND (f.push_id IS DISTINCT FROM p.id OR f.version <> @version)
      AND (f.claimed_until IS NULL OR f.claimed_until < now())
    ORDER BY p.committed_at DESC
    LIMIT 1
), claimed AS (
    INSERT INTO repository_facts AS f (repo_id, org_id, claimed_until)
    SELECT d.repo_id, d.org_id, @claimed_until FROM due d
    ON CONFLICT (repo_id) DO UPDATE SET claimed_until = EXCLUDED.claimed_until
        WHERE f.claimed_until IS NULL OR f.claimed_until < now()
    RETURNING f.*
)
SELECT c.repo_id, c.org_id, d.head, d.push_id, c.version, c.sha, c.languages, c.licenses, c.commit_count, c.first_commit_at
FROM claimed c JOIN due d ON d.repo_id = c.repo_id;

-- SetRepositoryFacts records the facts worked out for the organization's repository, claimed before, and lets it go.
-- name: SetRepositoryFacts :exec
UPDATE repository_facts SET push_id = @push_id, version = @version, sha = @sha, languages = @languages, licenses = @licenses,
    commit_count = @commit_count, first_commit_at = @first_commit_at, latest_tag = @latest_tag, latest_tag_at = @latest_tag_at,
    claimed_until = NULL
WHERE repo_id = @repo_id;

-- DeferRepositoryFacts holds the organization's repository until claimed_until: working out its facts failed.
-- name: DeferRepositoryFacts :exec
UPDATE repository_facts SET claimed_until = @claimed_until WHERE repo_id = @repo_id;

-- RepositoryFacts finds what a repository's code says of itself; no row before the Git servers worked it out.
-- name: RepositoryFacts :one
SELECT f.sha, f.languages, f.licenses, f.commit_count, f.first_commit_at, f.latest_tag, f.latest_tag_at
FROM repository_facts f WHERE f.repo_id = @repo_id AND f.push_id IS NOT NULL;
