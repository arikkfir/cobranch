-- TimelineEntries lists at most lim of the entries of one issue's, branch's or delivery's timeline, newest first, from
-- before (before_at, before_id): of types, when it names any; written by authors, when it names any, which are the
-- threads where one of them has a message and their reviews; and with open_only, without the review comments that are
-- resolved. Each comes with who did it. The threads of the two filters are found once, not for each entry: a visitor's
-- policies would run again each time.
-- name: TimelineEntries :many
SELECT e.id, e.type, e.at, e.actor_id, e.thread_id, e.review_id, e.event, p.display_name AS actor_name, p.username AS actor_username
FROM (SELECT * FROM timeline_entries WHERE issue_id = sqlc.narg(issue_id)::uuid
    UNION ALL
    SELECT * FROM timeline_entries WHERE branch_id = sqlc.narg(branch_id)::uuid
    UNION ALL
    SELECT * FROM timeline_entries WHERE delivery_id = sqlc.narg(delivery_id)::uuid) e
LEFT JOIN principals p ON p.id = e.actor_id
WHERE (e.at, e.id) < (@before_at::timestamptz, @before_id::uuid)
  AND (cardinality(@types::text[]) = 0 OR e.type = ANY (@types::text[]))
  AND (cardinality(@authors::uuid[]) = 0 OR (e.type = 'review' AND e.actor_id = ANY (@authors::uuid[]))
      OR e.thread_id IN (SELECT m.thread_id FROM chat_threads t JOIN chat_messages m ON m.thread_id = t.id
          WHERE (t.issue_id = sqlc.narg(issue_id)::uuid OR t.branch_id = sqlc.narg(branch_id)::uuid OR t.delivery_id = sqlc.narg(delivery_id)::uuid)
            AND m.author_id = ANY (@authors::uuid[]) AND m.deleted_at IS NULL))
  AND (NOT @open_only::boolean OR e.type <> 'review_comment'
      OR e.thread_id IN (SELECT t.id FROM chat_threads t WHERE t.branch_id = sqlc.narg(branch_id)::uuid AND t.resolved_at IS NULL))
ORDER BY e.at DESC, e.id DESC
LIMIT @lim;

-- ChangedTimelineEntries lists at most lim of the entries of one issue's, branch's or delivery's timeline that changed
-- after the position (after_transaction_id, after_id), in the order they changed. Those that aren't settled come after
-- every settled one: a transaction older than theirs still runs, and may yet change an entry before them.
-- name: ChangedTimelineEntries :many
SELECT e.id, e.type, e.at, e.actor_id, e.thread_id, e.review_id, e.event, e.transaction_id::bigint AS transaction_id,
    (e.transaction_id < pg_snapshot_xmin(pg_current_snapshot())::text::bigint)::boolean AS settled,
    p.display_name AS actor_name, p.username AS actor_username
FROM (SELECT * FROM timeline_entries WHERE issue_id = sqlc.narg(issue_id)::uuid
    UNION ALL
    SELECT * FROM timeline_entries WHERE branch_id = sqlc.narg(branch_id)::uuid
    UNION ALL
    SELECT * FROM timeline_entries WHERE delivery_id = sqlc.narg(delivery_id)::uuid) e
LEFT JOIN principals p ON p.id = e.actor_id
WHERE (e.transaction_id, e.id) > (@after_transaction_id::bigint, @after_id::uuid)
ORDER BY e.transaction_id, e.id
LIMIT @lim;

-- TimelineChecks finds the names of the checks that ids name.
-- name: TimelineChecks :many
SELECT id, name FROM annotations WHERE id = ANY (@ids::uuid[]);

-- TimelineDeliveries finds the environments of the deliveries that ids name, each with the branch it delivers.
-- name: TimelineDeliveries :many
SELECT d.id, e.id AS environment_id, e.branch FROM deliveries d JOIN environments e ON e.id = d.environment_id WHERE d.id = ANY (@ids::uuid[]);
