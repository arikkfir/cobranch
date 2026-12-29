-- How many commits a branch brought into main, for its first stop to go on saying it once it merged
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/branch-status.mdx, "The six stops"): from its
-- merge on, main lacks none of them, and column ahead counts none.
-- +goose Up
-- merged_commit_count is that count, of the head its last merge merged; NULL without a merge, and for one recorded
-- before this migration.
ALTER TABLE branches ADD COLUMN merged_commit_count integer;
-- A branch's stops also read its environments that ended, and those main had when a merge went live.
DROP INDEX environments_repo;
CREATE INDEX environments_repo ON environments (repo_id, branch);

-- +goose Down
DROP INDEX environments_repo;
CREATE INDEX environments_repo ON environments (repo_id, branch) WHERE deleted_at IS NULL;
ALTER TABLE branches DROP COLUMN merged_commit_count;
