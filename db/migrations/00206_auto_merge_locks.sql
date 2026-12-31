-- Deleting a principal no longer holds up what refers to the branches whose auto-merges it holds
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/activity.mdx).
-- +goose Up

-- +goose StatementBegin
-- end_auto_merges_of ends the auto-merges a principal holds before it is deleted, as 00114 says. It locks their branches
-- FOR NO KEY UPDATE now, as every change of a branch that stays does: whoever posts on a branch holds it against its
-- deletion, and would wait in a circle with the deletion of the message's author.
CREATE OR REPLACE FUNCTION end_auto_merges_of() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    actor uuid := coalesce(nullif(current_setting('cobranch.principal_id', true), '')::uuid, '00000000-0000-7000-8000-000000000002');
    message text := OLD.display_name || ' is gone';
    ended record;
BEGIN
    IF actor = OLD.id THEN
        actor := '00000000-0000-7000-8000-000000000002';
    END IF;
    -- The branches first, in the order a push locks them, then their auto-merges, as every other change of them does.
    PERFORM 1 FROM branches b WHERE b.id IN (SELECT a.branch_id FROM auto_merges a WHERE a.principal_id = OLD.id) ORDER BY b.id
        FOR NO KEY UPDATE OF b;
    FOR ended IN DELETE FROM auto_merges a WHERE a.principal_id = OLD.id RETURNING a.branch_id, a.method LOOP
        WITH b AS (
            UPDATE branches b SET auto_merge_ended = jsonb_build_object('reason', 'holder_cannot_merge', 'at', now(), 'head', b.head,
                'message', message)
            WHERE b.id = ended.branch_id
            RETURNING b.id, b.name, b.head, b.org_id, b.repo_id)
        INSERT INTO events (actor_id, kind, subject_id, details, org_id)
        SELECT actor, 'auto_merge.changed', b.repo_id, jsonb_strip_nulls(jsonb_build_object('branch', b.name, 'branchID', b.id,
            'action', 'off', 'holder', OLD.id, 'method', ended.method, 'reason', 'holder_cannot_merge', 'head', b.head, 'message', message)),
            b.org_id
        FROM b;
    END LOOP;
    RETURN OLD;
END
$$;
-- +goose StatementEnd

-- +goose Down

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION end_auto_merges_of() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    actor uuid := coalesce(nullif(current_setting('cobranch.principal_id', true), '')::uuid, '00000000-0000-7000-8000-000000000002');
    message text := OLD.display_name || ' is gone';
    ended record;
BEGIN
    IF actor = OLD.id THEN
        actor := '00000000-0000-7000-8000-000000000002';
    END IF;
    -- The branches first, in the order a push locks them, then their auto-merges, as every other change of them does.
    PERFORM 1 FROM branches b WHERE b.id IN (SELECT a.branch_id FROM auto_merges a WHERE a.principal_id = OLD.id) ORDER BY b.id
        FOR UPDATE OF b;
    FOR ended IN DELETE FROM auto_merges a WHERE a.principal_id = OLD.id RETURNING a.branch_id, a.method LOOP
        WITH b AS (
            UPDATE branches b SET auto_merge_ended = jsonb_build_object('reason', 'holder_cannot_merge', 'at', now(), 'head', b.head,
                'message', message)
            WHERE b.id = ended.branch_id
            RETURNING b.id, b.name, b.head, b.org_id, b.repo_id)
        INSERT INTO events (actor_id, kind, subject_id, details, org_id)
        SELECT actor, 'auto_merge.changed', b.repo_id, jsonb_strip_nulls(jsonb_build_object('branch', b.name, 'branchID', b.id,
            'action', 'off', 'holder', OLD.id, 'method', ended.method, 'reason', 'holder_cannot_merge', 'head', b.head, 'message', message)),
            b.org_id
        FROM b;
    END LOOP;
    RETURN OLD;
END
$$;
-- +goose StatementEnd
