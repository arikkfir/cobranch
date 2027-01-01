-- OverviewCounts counts, as they stand, the organization's members and agents, its open issues and those opened from
-- since until until, among those of the scopes of issue_scope_ids, repositories and single issues, or among all of them
-- without it, the live branches but main of the repositories of repo_ids that are Ready and Blocked, and those that
-- aren't merged whose head moved from moved_since on, the agents with a task running, and the tasks queued.
-- name: OverviewCounts :one
SELECT
    (SELECT count(*) FROM memberships m WHERE m.org_id = @org_id)::bigint AS member_count,
    (SELECT count(*) FROM agents a WHERE a.org_id = @org_id)::bigint AS agent_count,
    (SELECT count(*) FROM issues i WHERE i.org_id = @org_id AND i.kind = 'issue' AND i.closed_at IS NULL
        AND (sqlc.narg(issue_scope_ids)::uuid[] IS NULL OR i.repo_id = ANY (sqlc.narg(issue_scope_ids)::uuid[]) OR i.id = ANY (sqlc.narg(issue_scope_ids)::uuid[])))::bigint AS open_issue_count,
    (SELECT count(*) FROM issues i WHERE i.org_id = @org_id AND i.kind = 'issue' AND i.created_at >= @since AND i.created_at < @until
        AND (sqlc.narg(issue_scope_ids)::uuid[] IS NULL OR i.repo_id = ANY (sqlc.narg(issue_scope_ids)::uuid[]) OR i.id = ANY (sqlc.narg(issue_scope_ids)::uuid[])))::bigint AS opened_issue_count,
    (SELECT count(*) FROM branches b
     WHERE b.repo_id = ANY (@repo_ids::uuid[]) AND b.archived_at IS NULL AND b.name <> 'main' AND NOT starts_with(b.name, 'cobranch/') AND b.status = 'ready')::bigint AS ready_branch_count,
    (SELECT count(*) FROM branches b
     WHERE b.repo_id = ANY (@repo_ids::uuid[]) AND b.archived_at IS NULL AND b.name <> 'main' AND NOT starts_with(b.name, 'cobranch/') AND b.status = 'blocked')::bigint AS blocked_branch_count,
    (SELECT count(*) FROM branches b
     WHERE b.repo_id = ANY (@repo_ids::uuid[]) AND b.archived_at IS NULL AND b.name <> 'main' AND NOT starts_with(b.name, 'cobranch/')
       AND b.status IS DISTINCT FROM 'merged' AND b.updated_at >= @moved_since)::bigint AS moving_branch_count,
    (SELECT count(DISTINCT t.agent_id) FROM agent_tasks t WHERE t.org_id = @org_id AND t.state = 'running')::bigint AS working_agent_count,
    (SELECT count(*) FROM agent_tasks t WHERE t.org_id = @org_id AND t.state = 'queued')::bigint AS queued_task_count;

-- OverviewDays sums up, by day in the IANA time zone zone, what the organization did from since until until: the tasks
-- queued, what its tasks' calls and Cobranch's own about its repositories cost, and its job runs that ended, with the minutes each ran, rounded up. Days without
-- any are left out.
-- name: OverviewDays :many
SELECT x.day::date AS day, sum(x.tasks)::bigint AS tasks, sum(x.spent)::bigint AS spent,
    sum(x.job_minutes)::bigint AS job_minutes, sum(x.jobs)::bigint AS jobs
FROM (
    SELECT (t.created_at AT TIME ZONE @zone::text)::date AS day, 1 AS tasks, 0 AS spent, 0 AS job_minutes, 0 AS jobs
    FROM agent_tasks t
    WHERE t.org_id = @org_id AND t.created_at >= @since AND t.created_at < @until
    UNION ALL
    SELECT (s.created_at AT TIME ZONE @zone::text)::date, 0, s.cost, 0, 0
    FROM task_spend s
    WHERE s.org_id = @org_id AND s.created_at >= @since AND s.created_at < @until
    UNION ALL
    SELECT (i.created_at AT TIME ZONE @zone::text)::date, 0, i.cost, 0, 0
    FROM repository_spend i
    WHERE i.org_id = @org_id AND i.created_at >= @since AND i.created_at < @until
    UNION ALL
    SELECT (r.ended_at AT TIME ZONE @zone::text)::date, 0, 0, ceil(extract(epoch FROM r.ended_at - coalesce(r.started_at, r.ended_at)) / 60), 1
    FROM job_runs r
    WHERE r.org_id = @org_id AND r.ended_at >= @since AND r.ended_at < @until
) x
GROUP BY x.day
ORDER BY x.day;

-- OverviewOutcomes counts how the organization's tasks queued from since until until stand now: those that succeeded,
-- failed, of them those that reached their agent's cap, were cancelled, and have yet to end.
-- name: OverviewOutcomes :one
SELECT count(*) FILTER (WHERE t.state = 'succeeded')::bigint AS succeeded, count(*) FILTER (WHERE t.state = 'failed')::bigint AS failed,
    count(*) FILTER (WHERE t.cap_reached)::bigint AS capped, count(*) FILTER (WHERE t.state = 'cancelled')::bigint AS cancelled,
    count(*) FILTER (WHERE t.state IN ('queued', 'running', 'waiting'))::bigint AS active
FROM agent_tasks t
WHERE t.org_id = @org_id AND t.created_at >= @since AND t.created_at < @until;

-- OverviewAgents sums up what each of the organization's agents did from since until until, the busiest first: its tasks
-- queued, and what its tasks' calls cost. It leaves out agents that did nothing then, and those that a repository out of
-- repo_ids declares.
-- name: OverviewAgents :many
WITH queued AS (
    SELECT t.agent_id, count(*) AS tasks FROM agent_tasks t
    WHERE t.org_id = @org_id AND t.created_at >= @since AND t.created_at < @until GROUP BY t.agent_id
), calls AS (
    SELECT s.agent_id, sum(s.cost) AS spent FROM task_spend s
    WHERE s.org_id = @org_id AND s.created_at >= @since AND s.created_at < @until GROUP BY s.agent_id
)
SELECT ag.principal_id, ag.name, p.username, coalesce(q.tasks, 0)::bigint AS tasks, coalesce(c.spent, 0)::bigint AS spent
FROM agents ag JOIN principals p ON p.id = ag.principal_id
    LEFT JOIN queued q ON q.agent_id = ag.principal_id LEFT JOIN calls c ON c.agent_id = ag.principal_id
WHERE ag.org_id = @org_id AND (ag.repo_id IS NULL OR ag.repo_id = ANY (@repo_ids::uuid[])) AND (q.tasks > 0 OR c.spent > 0)
ORDER BY tasks DESC, spent DESC, lower(ag.name), ag.principal_id;

-- OverviewJobs sums up the lim jobs of the repositories of repo_ids whose runs that ended from since until until ran
-- longest, the longest first: the minutes each run took, rounded up, and the runs.
-- name: OverviewJobs :many
SELECT r.slug AS repo_slug, j.name, sum(ceil(extract(epoch FROM n.ended_at - coalesce(n.started_at, n.ended_at)) / 60))::bigint AS job_minutes,
    count(*)::bigint AS jobs
FROM job_runs n JOIN jobs j ON j.principal_id = n.job_id JOIN repositories r ON r.id = n.repo_id
WHERE n.org_id = @org_id AND n.repo_id = ANY (@repo_ids::uuid[]) AND n.ended_at >= @since::timestamptz AND n.ended_at < @until::timestamptz
GROUP BY j.principal_id, r.slug
ORDER BY job_minutes DESC, jobs DESC, r.slug, j.name
LIMIT @lim;

-- OverviewRepositories sums up what happened from since until until in each of the repositories of repo_ids that saw
-- anything then: the commits first pushed to it, the branches merged into its main, the tasks queued in it, what its
-- tasks' calls and Cobranch's own about it cost, and its job runs that ended, with the minutes each ran, rounded up.
-- name: OverviewRepositories :many
SELECT r.id, r.slug, x.commits, x.merged, x.tasks, x.spent, x.job_minutes, x.jobs
FROM repositories r
CROSS JOIN LATERAL (
    SELECT
        (SELECT count(*) FROM pushes p JOIN commits c ON c.first_push_id = p.id
         WHERE p.repo_id = r.id AND p.committed_at >= @since AND p.committed_at < @until)::bigint AS commits,
        (SELECT coalesce(sum(jsonb_array_length(p.merged_heads)), 0) FROM pushes p
         WHERE p.repo_id = r.id AND p.committed_at >= @since AND p.committed_at < @until)::bigint AS merged,
        (SELECT count(*) FROM agent_tasks t
         WHERE t.org_id = @org_id AND t.repo_id = r.id AND t.created_at >= @since AND t.created_at < @until)::bigint AS tasks,
        ((SELECT coalesce(sum(s.cost), 0) FROM task_spend s JOIN agent_tasks t ON t.id = s.task_id
         WHERE s.org_id = @org_id AND t.repo_id = r.id AND s.created_at >= @since AND s.created_at < @until)
        + (SELECT coalesce(sum(i.cost), 0) FROM repository_spend i
         WHERE i.org_id = @org_id AND i.repo_id = r.id AND i.created_at >= @since AND i.created_at < @until))::bigint AS spent,
        (SELECT coalesce(sum(ceil(extract(epoch FROM j.ended_at - coalesce(j.started_at, j.ended_at)) / 60)), 0) FROM job_runs j
         WHERE j.org_id = @org_id AND j.repo_id = r.id AND j.ended_at >= @since AND j.ended_at < @until)::bigint AS job_minutes,
        (SELECT count(*) FROM job_runs j
         WHERE j.org_id = @org_id AND j.repo_id = r.id AND j.ended_at >= @since AND j.ended_at < @until)::bigint AS jobs
) x
WHERE r.id = ANY (@repo_ids::uuid[])
  AND (x.commits > 0 OR x.merged > 0 OR x.tasks > 0 OR x.spent > 0 OR x.jobs > 0)
ORDER BY x.spent DESC, x.job_minutes DESC, x.commits DESC, r.slug;

-- SettingsCounts counts what each part of the organization's settings holds as it stands at now: its members, its
-- invitations and requests to join that wait, the roles it grants but those Anonymous alone holds, its own among them,
-- its API keys, those with a secret that works and none that was used among them, the apps its members let act in it,
-- its own secrets and webhooks, the webhooks whose newest event that was tried wasn't delivered among them, its agents
-- but the retired, its reviewers, the required among them, its model providers, those without a secret among them, and
-- the models its agents run on.
-- name: SettingsCounts :one
SELECT
    (SELECT count(*) FROM memberships m WHERE m.org_id = @org_id)::bigint AS member_count,
    (SELECT count(*) FROM invitations i WHERE i.org_id = @org_id AND i.state = 'pending' AND i.expires_at > @now::timestamptz)::bigint AS invitation_count,
    (SELECT count(*) FROM join_requests j WHERE j.org_id = @org_id AND j.state = 'pending' AND j.expires_at > @now::timestamptz)::bigint AS join_request_count,
    (SELECT count(*) FROM roles r
     WHERE r.scope = 'organization' AND (r.org_id IS NULL OR r.org_id = @org_id) AND NOT r.id = ANY (@anonymous_role_ids::uuid[]))::bigint AS role_count,
    (SELECT count(*) FROM roles r WHERE r.scope = 'organization' AND r.org_id = @org_id)::bigint AS own_role_count,
    (SELECT count(*) FROM principals p WHERE p.kind = 'api_key' AND p.org_id = @org_id)::bigint AS api_key_count,
    (SELECT count(*) FROM principals p
     WHERE p.kind = 'api_key' AND p.org_id = @org_id
       AND EXISTS (SELECT FROM credentials c WHERE c.principal_id = p.id AND c.revoked_at IS NULL AND (c.expires_at IS NULL OR c.expires_at > @now::timestamptz))
       AND NOT EXISTS (SELECT FROM credentials c WHERE c.principal_id = p.id AND c.last_used_at IS NOT NULL))::bigint AS unused_api_key_count,
    (SELECT count(DISTINCT g.client_id) FROM oauth_grants g JOIN memberships m ON m.user_id = g.principal_id AND m.org_id = @org_id
     WHERE g.org_ids IS NULL OR @org_id = ANY (g.org_ids))::bigint AS connected_app_count,
    (SELECT count(*) FROM secrets s WHERE s.org_id = @org_id AND s.repo_id IS NULL)::bigint AS secret_count,
    (SELECT count(*) FROM webhooks w WHERE w.org_id = @org_id AND w.repo_id IS NULL)::bigint AS webhook_count,
    (SELECT count(*) FROM webhooks w
     CROSS JOIN LATERAL (
         SELECT d.state FROM webhook_deliveries d
         WHERE d.webhook_id = w.id AND (d.state <> 'pending' OR d.attempt_count > 0)
         ORDER BY d.queued_at DESC, d.id DESC LIMIT 1
     ) newest
     WHERE w.org_id = @org_id AND w.repo_id IS NULL AND newest.state <> 'delivered')::bigint AS failing_webhook_count,
    (SELECT count(*) FROM agents a WHERE a.org_id = @org_id AND a.retired_at IS NULL)::bigint AS agent_count,
    (SELECT count(*) FROM org_reviewers r WHERE r.org_id = @org_id)::bigint AS reviewer_count,
    (SELECT count(*) FROM org_reviewers r WHERE r.org_id = @org_id AND r.required)::bigint AS required_reviewer_count,
    (SELECT count(*) FROM model_providers p WHERE p.org_id = @org_id)::bigint AS model_provider_count,
    (SELECT count(*) FROM model_providers p WHERE p.org_id = @org_id AND p.secret_id IS NULL)::bigint AS broken_model_provider_count,
    (SELECT count(DISTINCT (a.provider, a.model)) FROM agents a WHERE a.org_id = @org_id AND a.retired_at IS NULL AND a.model IS NOT NULL)::bigint AS used_model_count;

-- RepositorySettingsCounts counts what the parts of the repository's settings hold of its own: its secrets, its mirrors but
-- those being deleted, those waiting for someone to confirm their first sync and the active ones that failed or whose
-- remote takes others' writes among them, its webhooks, those whose newest event that was tried wasn't delivered
-- among them, and its issues' labels.
-- name: RepositorySettingsCounts :one
SELECT
    (SELECT count(*) FROM secrets s WHERE s.repo_id = @repo_id::uuid)::bigint AS secret_count,
    (SELECT count(*) FROM mirrors m WHERE m.repo_id = @repo_id::uuid AND m.state <> 'deleting')::bigint AS mirror_count,
    (SELECT count(*) FROM mirrors m WHERE m.repo_id = @repo_id::uuid AND m.state = 'waiting')::bigint AS waiting_mirror_count,
    (SELECT count(*) FROM mirrors m
     WHERE m.repo_id = @repo_id::uuid AND m.state = 'active' AND (m.sync = 'failed' OR m.protection = 'broken'))::bigint AS failing_mirror_count,
    (SELECT count(*) FROM webhooks w WHERE w.repo_id = @repo_id::uuid)::bigint AS webhook_count,
    (SELECT count(*) FROM webhooks w
     CROSS JOIN LATERAL (
         SELECT d.state FROM webhook_deliveries d
         WHERE d.webhook_id = w.id AND (d.state <> 'pending' OR d.attempt_count > 0)
         ORDER BY d.queued_at DESC, d.id DESC LIMIT 1
     ) newest
     WHERE w.repo_id = @repo_id::uuid AND newest.state <> 'delivered')::bigint AS failing_webhook_count,
    (SELECT count(*) FROM labels l WHERE l.repo_id = @repo_id::uuid)::bigint AS label_count;
