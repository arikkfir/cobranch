-- A GitHub mirror may keep its repository's GitHub Actions on, for a repository that must release from GitHub; any other
-- keeps them off (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/remote-mirrors.mdx, "GitHub
-- Actions").
-- +goose Up
ALTER TABLE mirrors ADD COLUMN actions_enabled boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT mirrors_actions_on_github CHECK (host = 'github' OR NOT actions_enabled);
DROP TRIGGER audit ON mirrors;
CREATE TRIGGER audit AFTER INSERT OR DELETE
    OR UPDATE OF url, username, secret_id, ssh_host_key, ca_certificate, visibility, on_drift, actions_enabled, state ON mirrors
    FOR EACH ROW EXECUTE FUNCTION audit();

-- +goose Down
DROP TRIGGER audit ON mirrors;
CREATE TRIGGER audit AFTER INSERT OR DELETE
    OR UPDATE OF url, username, secret_id, ssh_host_key, ca_certificate, visibility, on_drift, state ON mirrors
    FOR EACH ROW EXECUTE FUNCTION audit();
ALTER TABLE mirrors DROP COLUMN actions_enabled;
