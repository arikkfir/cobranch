-- +goose Up
-- A branch's conflict with its base, on which paths, worked out by each push that moves either; empty when Git merges the
-- two (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/branch-status.mdx, "A conflict with main").
-- Branches of before wait for the next push to main, which works out all of them.
ALTER TABLE branches ADD COLUMN conflict_paths text[] NOT NULL DEFAULT '{}';

-- +goose StatementBegin
-- record_branch_conflict records event branch.conflicted, by Cobranch, as a branch comes to conflict with its base. One
-- that still conflicts after another push says it no more.
CREATE FUNCTION record_branch_conflict() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM record_event(NEW.org_id, NEW.repo_id, 'branch.conflicted',
        webhook_event(uuidv7(), 'branch.conflicted', now(), '00000000-0000-7000-8000-000000000002', NEW.org_id, NEW.repo_id)
        || jsonb_build_object('branch', jsonb_build_object('id', NEW.id, 'name', NEW.name, 'head', NEW.head,
            'conflictPaths', to_jsonb(NEW.conflict_paths))));
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER record_conflict AFTER UPDATE OF conflict_paths ON branches FOR EACH ROW
    WHEN (OLD.conflict_paths = '{}' AND NEW.conflict_paths <> '{}') EXECUTE FUNCTION record_branch_conflict();

ALTER TABLE webhooks DROP CONSTRAINT webhooks_events_check;
ALTER TABLE webhooks ADD CONSTRAINT webhooks_events_check CHECK (cardinality(events) > 0 AND events <@ ARRAY['push', 'branch.merged',
    'branch.status_changed', 'branch.conflicted', 'review.submitted', 'message.posted', 'issue.changed', 'run.ended', 'delivery.ended',
    'auto_merge.changed', 'run.stalled', 'delivery.stalled', 'task.stalled']);

-- +goose Down
-- Webhooks stop wanting branch.conflicted, and one that wanted nothing else goes, with its deliveries.
DELETE FROM webhooks WHERE events <@ ARRAY['branch.conflicted'];
UPDATE webhooks SET events = array_remove(events, 'branch.conflicted') WHERE 'branch.conflicted' = ANY (events);
ALTER TABLE webhooks DROP CONSTRAINT webhooks_events_check;
ALTER TABLE webhooks ADD CONSTRAINT webhooks_events_check CHECK (cardinality(events) > 0 AND events <@ ARRAY['push', 'branch.merged',
    'branch.status_changed', 'review.submitted', 'message.posted', 'issue.changed', 'run.ended', 'delivery.ended', 'auto_merge.changed',
    'run.stalled', 'delivery.stalled', 'task.stalled']);
DROP TRIGGER record_conflict ON branches;
DROP FUNCTION record_branch_conflict();
ALTER TABLE branches DROP COLUMN conflict_paths;
