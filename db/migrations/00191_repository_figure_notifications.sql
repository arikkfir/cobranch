-- A repository's figures, live: an issue and an agent's task name their repository, as well as their organization, on
-- channel cobranch_changes (00066) as they change, so that what follows one repository wakes for them, as it does for
-- its branches, runs and deliveries since 00071
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/repository-home.mdx). A task in no repository
-- names its organization alone.

-- +goose Up

-- Replacing a trigger waits for the transactions that write to its table, and every later one waits behind it: give up
-- early, and let the migrate Job try again.
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE TRIGGER notify_changes AFTER INSERT OR UPDATE OR DELETE ON issues
    FOR EACH ROW EXECUTE FUNCTION notify_changes('org_id', 'repo_id');
CREATE OR REPLACE TRIGGER notify_changes AFTER INSERT OR UPDATE OR DELETE ON agent_tasks
    FOR EACH ROW EXECUTE FUNCTION notify_changes('org_id', 'repo_id');

-- +goose Down

SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE TRIGGER notify_changes AFTER INSERT OR UPDATE OR DELETE ON agent_tasks
    FOR EACH ROW EXECUTE FUNCTION notify_changes('org_id');
CREATE OR REPLACE TRIGGER notify_changes AFTER INSERT OR UPDATE OR DELETE ON issues
    FOR EACH ROW EXECUTE FUNCTION notify_changes('org_id');
