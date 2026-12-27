-- The notes an agent keeps of its work in a drive: an artifact on the issue, with a version for each time the agent wrote
-- them (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/issues.mdx).

-- +goose Up
ALTER TABLE drives ADD COLUMN notes_id uuid REFERENCES artifacts (id) ON DELETE SET NULL;
CREATE INDEX drives_notes ON drives (notes_id) WHERE notes_id IS NOT NULL;

-- +goose Down
-- The notes stay artifacts on their issues.
ALTER TABLE drives DROP COLUMN notes_id;
