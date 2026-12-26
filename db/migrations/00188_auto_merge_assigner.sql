-- An agent's auto-merge stays within the rights of whoever assigned the task it turned it on in, as every call of that
-- task does (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/auto-merge.mdx): the merge comes later,
-- when the task may have ended, so the auto-merge itself says who caps it.
-- +goose Up
-- assigner_id is that assigner, NULL for a holder nobody caps. It references nothing, on purpose: an assigner who is
-- deleted holds nothing, which refuses the merge, where a NULL left behind would lift the cap.
ALTER TABLE auto_merges ADD COLUMN assigner_id uuid;

-- +goose Down
ALTER TABLE auto_merges DROP COLUMN assigner_id;
