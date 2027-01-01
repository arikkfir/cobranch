-- +goose Up
-- A run whose pod was lost to its machine, which was shut down, was removed, ran low or turned the pod away, goes back
-- to its queue and starts again in a new pod: how often it did
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/jobs.mdx, "A machine that goes away").
ALTER TABLE job_runs ADD COLUMN lost_pod_count integer NOT NULL DEFAULT 0;

-- +goose Down
ALTER TABLE job_runs DROP COLUMN lost_pod_count;
