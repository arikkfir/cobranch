-- A GitHub mirror may keep its repository's GitHub Actions on, for a repository that must release from GitHub; any other
-- keeps them off (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/remote-mirrors.mdx, "GitHub
-- Actions").
-- +goose Up
ALTER TABLE mirrors ADD COLUMN actions_enabled boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT mirrors_actions_on_github CHECK (host = 'github' OR NOT actions_enabled);

-- +goose Down
ALTER TABLE mirrors DROP COLUMN actions_enabled;
