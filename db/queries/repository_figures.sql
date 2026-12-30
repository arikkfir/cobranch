-- StandingCounts reads how a repository's code stands: the commit main is at, empty before its first; its live
-- branches but main that aren't merged, and those of them that moved from moved_since on; and its job runs that run now.
-- name: StandingCounts :one
SELECT
    coalesce((SELECT m.head FROM branches m WHERE m.repo_id = @repo_id AND m.name = 'main' AND m.archived_at IS NULL), '')::text AS main_head,
    count(b.id) AS open_branch_count,
    count(b.id) FILTER (WHERE b.updated_at >= @moved_since) AS moving_branch_count,
    (SELECT count(*) FROM job_runs r WHERE r.repo_id = @repo_id AND r.state = 'running') AS running_run_count
FROM branches b
WHERE b.repo_id = @repo_id AND b.archived_at IS NULL AND b.name <> 'main' AND NOT starts_with(b.name, 'cobranch/')
  AND b.status IS DISTINCT FROM 'merged';

-- QueuedBranchCount counts the branches of a repository that its merge queue holds.
-- name: QueuedBranchCount :one
SELECT count(*) FROM auto_merges a WHERE a.repo_id = @repo_id AND a.queued_head IS NOT NULL;

-- RepositoryIssues counts a repository's open issues, epics left out, and those of them that are Blocked.
-- name: RepositoryIssues :one
SELECT count(*) AS open_issue_count, count(*) FILTER (WHERE i.status = 'blocked') AS blocked_issue_count
FROM issues i
WHERE i.repo_id = @repo_id AND i.kind = 'issue' AND i.closed_at IS NULL;

-- EnvironmentsOfMain lists a repository's live environments that follow main and don't run dry, by target, each with
-- its newest delivery that wasn't cancelled and applied what it found, and since when it holds its commit: the end of
-- the first delivery that brought it there after the last one that brought another. A resync brings nothing, so it
-- moves no time. A resync is dry once its target is in /cobranch.yaml, though the environment isn't before its next
-- delivery.
-- name: EnvironmentsOfMain :many
SELECT e.id, t.principal_id AS target_id, t.name AS target_name, coalesce(e.revision, '')::text AS revision, e.health, e.paused,
    held.ended_at AS held_since, coalesce(newest.number, 0)::bigint AS delivery_number, coalesce(newest.kind, '')::text AS delivery_kind,
    coalesce(newest.state, '')::text AS delivery_state, coalesce(newest.sha, '')::text AS delivery_sha, newest.ended_at AS delivery_ended_at
FROM environments e JOIN delivery_targets t ON t.principal_id = e.target_id
LEFT JOIN LATERAL (
    SELECT d.number, d.kind, d.state, d.sha, d.ended_at FROM deliveries d
    WHERE d.environment_id = e.id AND d.state <> 'cancelled' AND NOT d.dry_run
    ORDER BY d.number DESC LIMIT 1
) newest ON true
LEFT JOIN LATERAL (
    SELECT d.ended_at FROM deliveries d
    WHERE d.environment_id = e.id AND d.kind = 'deliver' AND d.state = 'succeeded' AND NOT d.dry_run AND d.sha = e.revision
      AND d.number > coalesce((SELECT max(o.number) FROM deliveries o
          WHERE o.environment_id = e.id AND o.kind = 'deliver' AND o.state = 'succeeded' AND NOT o.dry_run AND o.sha <> e.revision), 0)
    ORDER BY d.number LIMIT 1
) held ON true
WHERE e.repo_id = @repo_id AND e.branch = 'main' AND e.deleted_at IS NULL AND NOT e.dry_run
ORDER BY t.name;

-- RepositoryTotals sums up a repository's span: the branches merged into its main from since until until; its runs and
-- its deliveries that ended on the days first_day to last_day, in UTC, and succeeded or failed; and, as it stands, the
-- bytes of its Git data.
-- name: RepositoryTotals :one
SELECT
    (SELECT coalesce(sum(jsonb_array_length(p.merged_heads)), 0) FROM pushes p
     WHERE p.repo_id = @repo_id AND p.committed_at >= @since AND p.committed_at < @until)::bigint AS merged_branch_count,
    coalesce(sum(d.success_count) FILTER (WHERE a.kind = 'job'), 0)::bigint AS run_success_count,
    coalesce(sum(d.failure_count) FILTER (WHERE a.kind = 'job'), 0)::bigint AS run_failure_count,
    coalesce(sum(d.success_count) FILTER (WHERE a.kind = 'target'), 0)::bigint AS delivery_success_count,
    coalesce(sum(d.failure_count) FILTER (WHERE a.kind = 'target'), 0)::bigint AS delivery_failure_count,
    (SELECT coalesce(sum(k.size), 0) FROM packs k WHERE k.repo_id = @repo_id AND k.state = 'active')::bigint AS git_data_bytes
FROM performance_days d JOIN principals a ON a.id = d.principal_id
WHERE d.repo_id = @repo_id AND d.day >= @first_day::date AND d.day <= @last_day::date;

-- PushToLive finds how long a repository's merges took to go live, the median of those that did from since until until,
-- in seconds, and how many they are: from the push that brought the head merged until every environment that follows
-- main held it. With no such environment nothing goes live. A branch merged while there was none (since DeliverMerges
-- writes it so), or before Cobranch kept that time, carries its merge's, and doesn't count.
-- name: PushToLive :one
SELECT count(*) AS merge_count,
    coalesce(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM b.delivered_at - p.committed_at)), 0)::double precision AS median_seconds
FROM branches b JOIN commits c ON c.repo_id = b.repo_id AND c.sha = b.merged_head JOIN pushes p ON p.id = c.first_push_id
WHERE b.repo_id = @repo_id AND b.merged_head IS NOT NULL AND b.delivered_at >= @since::timestamptz AND b.delivered_at < @until::timestamptz AND b.delivered_at <> b.merged_at
  AND EXISTS (SELECT 1 FROM environments e WHERE e.repo_id = @repo_id AND e.branch = 'main' AND e.deleted_at IS NULL AND NOT e.dry_run);

-- AuthorDays counts the commits a repository got from since until until, by day in the IANA time zone zone and by who
-- wrote them, each day's latest last. It counts those that a live branch or tag holds, which are all a visitor reads,
-- so what a rewrite left behind and what was never merged before its branch went aren't. An annotated tag's
-- ref is at the tag itself, so the last push that moved it says which commit it holds; a tag last moved before since
-- holds nothing pushed later. The walk from the refs stops at a commit pushed before since, whose ancestors were too. A commit is of
-- the day it was made, or pushed when its own clock says later, so an import's history stays in its past. A merge isn't
-- counted, and copies of one commit, which a rebase leaves, count once. An author the push worker hasn't matched yet, or
-- whom the reader may not see, has no principal.
-- name: AuthorDays :many
WITH RECURSIVE tips (sha) AS (
    SELECT f.sha FROM refs f WHERE f.repo_id = @repo_id AND NOT starts_with(f.name, 'refs/heads/cobranch/')
    UNION
    (SELECT DISTINCT ON (t.key) t.value FROM pushes p CROSS JOIN LATERAL jsonb_each_text(p.peeled) t JOIN refs f ON f.repo_id = p.repo_id AND f.name = t.key
     WHERE p.repo_id = @repo_id AND p.committed_at >= @since::timestamptz AND p.peeled <> '{}' ORDER BY t.key, p.committed_at DESC)
), held (sha, parents, pushed_at) AS (
    SELECT c.sha, c.parents, p.committed_at FROM tips JOIN commits c ON c.repo_id = @repo_id AND c.sha = tips.sha JOIN pushes p ON p.id = c.first_push_id
    WHERE p.committed_at >= @since::timestamptz
    UNION
    SELECT c.sha, c.parents, p.committed_at FROM held JOIN commits c ON c.repo_id = @repo_id AND c.sha = ANY (held.parents) JOIN pushes p ON p.id = c.first_push_id
    WHERE p.committed_at >= @since::timestamptz
), authored AS (
    SELECT DISTINCT ON (c.author_email, c.authored_at, c.message) c.author_id,
        (CASE WHEN c.author_id IS NULL THEN lower(c.author_email) ELSE '' END)::text AS unmatched_email,
        least(c.committed_at, held.pushed_at)::timestamptz AS made_at
    FROM held JOIN commits c ON c.repo_id = @repo_id AND c.sha = held.sha
    WHERE held.pushed_at < @until::timestamptz AND cardinality(c.parents) < 2 AND least(c.committed_at, held.pushed_at) >= @since::timestamptz
    ORDER BY c.author_email, c.authored_at, c.message, held.pushed_at, c.sha
)
SELECT (w.made_at AT TIME ZONE @zone::text)::date AS day, w.author_id, w.unmatched_email, a.kind, a.display_name, a.username,
    count(*) AS commit_count, max(w.made_at)::timestamptz AS latest_at
FROM authored w LEFT JOIN principals a ON a.id = w.author_id
GROUP BY 1, w.author_id, w.unmatched_email, a.id
ORDER BY 1, latest_at, w.author_id, w.unmatched_email;
