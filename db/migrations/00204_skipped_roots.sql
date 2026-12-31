-- A delivery's timeline says which of its roots failed or finished. The entry of a root that failed, on the delivery's page,
-- names those that didn't run for it, so a skipped root has none of its own. Entries written before stay.

-- +goose Up
CREATE OR REPLACE VIEW timeline_of_roots WITH (security_invoker = true) AS
SELECT r.id AS root_id, d.org_id, d.id AS delivery_id, r.ended_at AS at, e.target_id AS actor_id, jsonb_strip_nulls(jsonb_build_object(
    'kind', 'delivery.root_ended', 'rootID', r.id, 'root', r.name, 'state', r.state, 'startedAt', r.started_at)) AS event
FROM delivery_roots r JOIN deliveries d ON d.id = r.delivery_id JOIN environments e ON e.id = d.environment_id
WHERE r.ended_at IS NOT NULL AND r.state <> 'skipped';

-- +goose Down
CREATE OR REPLACE VIEW timeline_of_roots WITH (security_invoker = true) AS
SELECT r.id AS root_id, d.org_id, d.id AS delivery_id, r.ended_at AS at, e.target_id AS actor_id, jsonb_strip_nulls(jsonb_build_object(
    'kind', 'delivery.root_ended', 'rootID', r.id, 'root', r.name, 'state', r.state, 'startedAt', r.started_at)) AS event
FROM delivery_roots r JOIN deliveries d ON d.id = r.delivery_id JOIN environments e ON e.id = d.environment_id
WHERE r.ended_at IS NOT NULL;
