-- SetDemoTime sets, for the rest of the transaction, the time Backdate moves its rows to, in RFC 3339.
-- name: SetDemoTime :exec
SELECT set_config('cobranch.demo_time', @at::text, true);

-- Backdate moves each time the transaction wrote as its now() to the one SetDemoTime set, so what the product's own
-- queries just recorded reads as if it happened then, once what waits for a commit is done. It takes every table there
-- is, so a new one needs nothing here, but the audit log's, which says when a row really changed. Each move is an update
-- like any other: it bumps its row's version, the ETag, and the audit log keeps it, since a trigger that could be told
-- to skip one could skip a real change.
-- name: Backdate :exec
DO $$
DECLARE
    stamped record;
BEGIN
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    FOR stamped IN
        SELECT attrelid::regclass AS name, string_agg(quote_ident(attname), ', ') AS columns,
            string_agg(format('%1$I = CASE %1$I WHEN now() THEN current_setting(''cobranch.demo_time'')::timestamptz ELSE %1$I END', attname), ', ') AS moves
        FROM pg_attribute JOIN pg_class ON pg_class.oid = attrelid
        WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname <> 'audit_log'
            AND atttypid = 'timestamptz'::regtype AND NOT attisdropped
        GROUP BY attrelid
    LOOP
        EXECUTE format('UPDATE %s SET %s WHERE now() IN (%s)', stamped.name, stamped.moves, stamped.columns);
    END LOOP;
END;
$$;

-- BackdatePushes moves the times that what a push of the repository started takes from the clock rather than from now()
-- to at: when it was received, when its branches were pushed to and archived, and when its runs were queued. The clock is
-- past at, and the pushes before it are before at.
-- name: BackdatePushes :exec
WITH dated_pushes AS (
    UPDATE pushes SET received_at = @at WHERE pushes.repo_id = @repo_id AND received_at > @at
), dated_branches AS (
    UPDATE branches SET created_at = least(created_at, @at), updated_at = @at, pushed_at = least(pushed_at, @at),
        archived_at = CASE WHEN archived_at IS NOT NULL THEN least(archived_at, @at) END
    WHERE branches.repo_id = @repo_id AND updated_at > @at
)
UPDATE job_runs SET queued_at = @at WHERE job_runs.repo_id = @repo_id AND queued_at > @at;

-- ForgetPerformance deletes the days the triggers counted an organization's runs and deliveries into. They counted each
-- as it ended, at now(), before Backdate moved its times.
-- name: ForgetPerformance :exec
DELETE FROM performance_days WHERE org_id = @org_id;

-- CountPerformance counts an organization's runs and deliveries that ended into the days they ended in, as triggers
-- keep_performance count each that ends.
-- name: CountPerformance :exec
SELECT add_performance(o.principal_id, o.org_id, o.repo_id, o.state, o.queued_at, o.began_at, o.ended_at)
FROM (
    SELECT r.job_id AS principal_id, r.org_id, r.repo_id, r.state, r.queued_at, coalesce(r.steps_started_at, r.started_at) AS began_at, r.ended_at
    FROM job_runs r
    WHERE r.org_id = @org_id
    UNION ALL
    SELECT e.target_id, d.org_id, d.repo_id, d.state, d.queued_at, d.started_at, d.ended_at
    FROM deliveries d JOIN environments e ON e.id = d.environment_id
    WHERE d.org_id = @org_id AND d.kind = 'deliver' AND NOT d.dry_run
) o
WHERE o.state IN ('succeeded', 'failed') AND o.ended_at IS NOT NULL;
