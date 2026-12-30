-- BranchStopFacts reads what the stops of the branches ids names follow from, live or archived but main: each branch as
-- a request to merge and its last merge, and its head's authors, annotations and reviews, in the order they were
-- submitted. delivered_somewhere is whether an environment that doesn't run dry followed main when its merge was
-- recorded delivered, and in_main whether main holds its head. push_pending is whether a push that moved the branch or
-- its base waits to be worked out.
-- name: BranchStopFacts :many
SELECT b.id, b.repo_id, b.name, b.head, b.status, b.checks, (b.pending_push_id IS NOT NULL)::boolean AS push_pending, b.ahead, b.created_at, b.pushed_at, b.archived_at, coalesce(b.merged_head = b.head, false)::boolean AS merged,
    b.merged_at, b.merged_commit_count, b.merged_by, m.display_name AS merged_by_name, m.username AS merged_by_username, b.delivered_at,
    EXISTS (SELECT 1 FROM environments e WHERE e.repo_id = b.repo_id AND e.branch = 'main' AND NOT e.dry_run
        AND e.created_at <= b.delivered_at AND (e.deleted_at IS NULL OR e.deleted_at > b.delivered_at))::boolean AS delivered_somewhere,
    c.author_id, p.pusher_id, (c.landing_push_id IS NOT NULL)::boolean AS in_main,
    coalesce((SELECT jsonb_agg(jsonb_build_object('name', a.name, 'status', a.status) ORDER BY a.name)
        FROM annotations a WHERE a.repo_id = b.repo_id AND a.sha = b.head), '[]')::jsonb AS annotations,
    coalesce((SELECT jsonb_agg(jsonb_build_object('state', rv.state, 'at', rv.submitted_at, 'id', w.id, 'kind', w.kind, 'name', w.display_name, 'username', w.username)
            ORDER BY rv.submitted_at, rv.id)
        FROM reviews rv JOIN principals w ON w.id = rv.reviewer_id WHERE rv.repo_id = b.repo_id AND rv.sha = b.head), '[]')::jsonb AS reviews
FROM branches b
LEFT JOIN principals m ON m.id = b.merged_by
LEFT JOIN commits c ON c.repo_id = b.repo_id AND c.sha = b.head
LEFT JOIN pushes p ON p.id = c.first_push_id
WHERE b.id = ANY (@ids::uuid[]) AND b.name <> 'main'
ORDER BY b.id;

-- StopEnvironments lists the environments that the stops of the branches ids names follow from, by repository, target
-- and age: each one a commit of one of those branches went to, with that branch, those that ended included, and the live
-- ones of main in their repositories. A name's next branch may take the environment over, so a commit is of the latest
-- of its namesakes that lived when its delivery was queued, or else of the latest there was; and ended is whether the
-- environment is gone, a teardown is about to end it, or it took a commit since the branch was archived, another
-- branch's. It leaves out one that runs dry, which applies nothing.
-- name: StopEnvironments :many
WITH namesakes AS MATERIALIZED (SELECT n.id, n.repo_id, n.name, n.created_at, n.archived_at FROM branches n
    WHERE n.name <> 'main' AND (n.repo_id, n.name) IN (SELECT i.repo_id, i.name FROM branches i WHERE i.id = ANY (@ids::uuid[])))
SELECT b.id AS branch_id, e.repo_id, t.name AS target_name, e.branch::text AS branch, e.namespace, coalesce(e.revision, '')::text AS revision,
    e.sync_status, e.health, e.paused,
    (e.deleted_at IS NOT NULL
        OR EXISTS (SELECT 1 FROM deliveries d WHERE d.environment_id = e.id AND d.kind = 'teardown' AND d.ended_at IS NULL)
        OR EXISTS (SELECT 1 FROM deliveries d WHERE d.environment_id = e.id AND d.kind = 'deliver' AND d.queued_at > b.archived_at))::boolean AS ended
FROM environments e JOIN delivery_targets t ON t.principal_id = e.target_id
LEFT JOIN namesakes b ON b.id = ANY (@ids::uuid[]) AND b.repo_id = e.repo_id AND b.name = e.branch
WHERE e.repo_id IN (SELECT i.repo_id FROM branches i WHERE i.id = ANY (@ids::uuid[])) AND NOT e.dry_run
  AND ((e.branch = 'main' AND e.deleted_at IS NULL)
      OR (b.id IS NOT NULL AND EXISTS (SELECT 1 FROM deliveries d WHERE d.environment_id = e.id AND d.kind = 'deliver'
          AND b.id = (SELECT n.id FROM namesakes n WHERE n.repo_id = e.repo_id AND n.name = e.branch AND n.created_at <= d.queued_at
              ORDER BY (n.archived_at IS NULL OR n.archived_at >= d.queued_at) DESC, n.created_at DESC LIMIT 1))))
ORDER BY e.repo_id, t.name, e.created_at, e.id;

-- MainsSettings reads main of each of the repositories repo_ids names: its tip, what the /cobranch.yaml there says, NULL
-- without one that parses, and the slugs of the repository and its organization.
-- name: MainsSettings :many
SELECT b.repo_id, b.head, f.settings, r.slug AS repo_slug, o.slug AS org_slug
FROM branches b JOIN repositories r ON r.id = b.repo_id JOIN organizations o ON o.id = r.org_id
LEFT JOIN settings_files f ON f.repo_id = b.repo_id AND f.blob = b.settings_blob
WHERE b.repo_id = ANY (@repo_ids::uuid[]) AND b.name = 'main' AND b.archived_at IS NULL;

-- StopQueues reads what auto-merge and the merge queue say of those of the live branches ids names that they say
-- anything of: whether the branch's auto-merge is on, its place in the queue, 0 outside it, since when it has it, whether
-- the queue tests it now, and why its auto-merge last went off.
-- name: StopQueues :many
SELECT b.id, (a.branch_id IS NOT NULL)::boolean AS auto_merge_on, a.queued_at,
    CASE WHEN a.queued_head IS NULL THEN 0 ELSE (SELECT count(*) FROM auto_merges q
        WHERE q.repo_id = a.repo_id AND q.queued_head IS NOT NULL AND (q.queued_at, q.branch_id) <= (a.queued_at, a.branch_id)) END::integer AS position,
    EXISTS (SELECT 1 FROM merge_queue_candidates x WHERE x.branch_id = b.id AND x.ended_at IS NULL)::boolean AS testing,
    b.auto_merge_ended
FROM branches b LEFT JOIN auto_merges a ON a.branch_id = b.id
WHERE b.id = ANY (@ids::uuid[]) AND b.archived_at IS NULL AND (a.branch_id IS NOT NULL OR b.auto_merge_ended IS NOT NULL);
