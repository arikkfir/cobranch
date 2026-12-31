-- InsertMentions has a message mention those of the principals of principal_ids who are there, but its author, and
-- leaves whom it mentions already as they are. A message of a private conversation mentions nobody.
-- name: InsertMentions :exec
INSERT INTO mentions (principal_id, message_id, org_id)
SELECT p.id, m.id, m.org_id
FROM chat_messages m JOIN chat_threads t ON t.id = m.thread_id JOIN principals p ON p.id = ANY (@principal_ids::uuid[])
WHERE m.id = @message_id AND t.conversation_id IS NULL AND p.id IS DISTINCT FROM m.author_id
ON CONFLICT DO NOTHING;

-- DeleteMentionsBut removes a message's mentions of everyone but the principals of principal_ids.
-- name: DeleteMentionsBut :exec
DELETE FROM mentions WHERE message_id = @message_id AND principal_id <> ALL (@principal_ids::uuid[]);

-- UnopenedMentions lists the latest lim of a principal's mentions in an organization that they haven't opened, with the
-- count of them all, each with its message, its author, and the issue, the branch or the delivery it is on: those on
-- issues in the scopes of issue_scope_ids, repositories and single issues, or on any issue for null, and those on
-- branches and deliveries of the repositories of repo_ids.
-- name: UnopenedMentions :many
SELECT n.created_at, m.id AS message_id, m.body, m.author_id, a.display_name AS author_name, a.username AS author_username,
    (t.sha IS NOT NULL)::boolean AS thread_anchored, o.slug AS org_slug, o.issue_key, r.id AS repo_id, r.slug AS repo_slug,
    t.issue_id, i.number AS issue_number, i.title AS issue_title,
    t.branch_id, b.name AS branch, b.number AS branch_number, (b.archived_at IS NOT NULL)::boolean AS archived,
    t.delivery_id, d.number AS delivery_number, d.environment_id, dt.name AS target_name,
    count(*) OVER () AS total_count
FROM mentions n JOIN chat_messages m ON m.id = n.message_id JOIN chat_threads t ON t.id = m.thread_id JOIN organizations o ON o.id = n.org_id
    LEFT JOIN issues i ON i.id = t.issue_id LEFT JOIN branches b ON b.id = t.branch_id
    LEFT JOIN deliveries d ON d.id = t.delivery_id LEFT JOIN environments e ON e.id = d.environment_id LEFT JOIN delivery_targets dt ON dt.principal_id = e.target_id
    LEFT JOIN repositories r ON r.id = coalesce(i.repo_id, b.repo_id, d.repo_id) LEFT JOIN principals a ON a.id = m.author_id
WHERE n.org_id = @org_id AND n.principal_id = @principal_id AND n.opened_at IS NULL
    AND CASE WHEN t.issue_id IS NULL THEN r.id = ANY (@repo_ids::uuid[])
        ELSE sqlc.narg(issue_scope_ids)::uuid[] IS NULL OR i.repo_id = ANY (sqlc.narg(issue_scope_ids)::uuid[]) OR i.id = ANY (sqlc.narg(issue_scope_ids)::uuid[]) END
ORDER BY n.created_at DESC, m.id DESC LIMIT @lim;

-- OpenMention marks a message's mention of a principal as opened, unless it is, or there is none.
-- name: OpenMention :exec
UPDATE mentions SET opened_at = now() WHERE principal_id = @principal_id AND message_id = @message_id AND org_id = @org_id AND opened_at IS NULL;
