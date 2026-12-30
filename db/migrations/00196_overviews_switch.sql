-- Whether Cobranch writes overviews of an organization's repositories that have no README, for which it sends parts of
-- their code to the organization's default model
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/flow.mdx, "The written overview"). Nothing
-- writes one yet: the organization can say no before anything is sent.
-- +goose Up
ALTER TABLE organizations ADD COLUMN writes_overviews boolean NOT NULL DEFAULT true;

-- +goose Down
ALTER TABLE organizations DROP COLUMN writes_overviews;
