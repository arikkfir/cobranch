-- What a branch's stops say that its row didn't keep: how many commits it brought into main, for its first stop to go on
-- saying it once it merged, and when it was last pushed to, which archiving or restoring it doesn't change
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/branch-status.mdx, "The six stops"). From its
-- merge on, main lacks none of its commits, and column ahead counts none.
-- +goose Up
-- merged_commit_count is that count, of the head its last merge merged; NULL without a merge, and for one recorded
-- before this migration.
ALTER TABLE branches ADD COLUMN merged_commit_count integer;
-- pushed_at is when a push last moved the branch, to the head it is at or was archived at.
ALTER TABLE branches ADD COLUMN pushed_at timestamptz NOT NULL DEFAULT now();

-- A trigger keeps pushed_at, so that a push that a Git server of the release before records, while the new ones roll
-- out, sets it too.
-- +goose StatementBegin
CREATE FUNCTION date_branch_push() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.pushed_at := NEW.updated_at;
    RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER date_push BEFORE INSERT OR UPDATE OF head ON branches FOR EACH ROW EXECUTE FUNCTION date_branch_push();

-- The branches so far take it from the last push that moved their name to their head while they lived. The push that
-- restored a branch creates its ref again, later than the branch was created, and moved nothing. One restored under
-- another name has no such push, and takes the one that first held its head.
WITH moves AS (
    SELECT p.repo_id, substr(u.u ->> 'name', length('refs/heads/') + 1) AS name, u.u ->> 'new' AS head,
        u.u ->> 'old' = repeat('0', 40) AS created, p.committed_at
    FROM pushes p CROSS JOIN LATERAL jsonb_array_elements(p.ref_updates) AS u (u)
    WHERE starts_with(u.u ->> 'name', 'refs/heads/')
), pushed AS (
    SELECT b.id, max(m.committed_at) AS last_at
    FROM branches b JOIN moves m ON m.repo_id = b.repo_id AND m.name = b.name AND m.head = b.head
    WHERE (b.archived_at IS NULL OR m.committed_at < b.archived_at) AND NOT (m.created AND m.committed_at > b.created_at)
    GROUP BY b.id
)
UPDATE branches b SET pushed_at = coalesce(pushed.last_at, p.committed_at, b.created_at)
FROM branches o LEFT JOIN pushed ON pushed.id = o.id LEFT JOIN commits c ON c.repo_id = o.repo_id AND c.sha = o.head
    LEFT JOIN pushes p ON p.id = c.first_push_id
WHERE o.id = b.id;

-- A branch's stops also read its environments that ended, and those main had when a merge went live.
DROP INDEX environments_repo;
CREATE INDEX environments_repo ON environments (repo_id, branch);

-- +goose Down
DROP INDEX environments_repo;
CREATE INDEX environments_repo ON environments (repo_id, branch) WHERE deleted_at IS NULL;
DROP TRIGGER date_push ON branches;
DROP FUNCTION date_branch_push;
ALTER TABLE branches DROP COLUMN pushed_at, DROP COLUMN merged_commit_count;
