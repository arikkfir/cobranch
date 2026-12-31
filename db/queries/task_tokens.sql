-- InsertTaskToken records a token of the task while it hasn't ended: no row for a task that isn't there or ended.
-- name: InsertTaskToken :execrows
INSERT INTO agent_task_tokens (token_hash, task_id, expires_at)
SELECT @token_hash::bytea, t.id, @expires_at::timestamptz FROM agent_tasks t
WHERE t.id = @task_id AND t.state IN ('queued', 'running', 'waiting');

-- TaskToken finds a token of a task that hasn't ended, with the task's organization, its assigner and whether they
-- are suspended, whether it was asked in their private conversation, the thread it talks in, who sees it when not
-- everyone does, whether it is a job's run's or a review, whether it works at one commit, as one that plans always
-- does, the repository and permissions of that run while it runs, and its agent.
-- name: TaskToken :one
SELECT k.task_id, k.created_at, k.expires_at, t.org_id, t.assigned_by, a.suspended AS assigner_suspended,
    (t.private AND t.readers_message_id IS NULL)::boolean AS in_conversation, t.thread_id,
    CASE WHEN t.readers_message_id IS NOT NULL THEN (SELECT coalesce(array_agg(r.reader_id), '{}') FROM chat_message_readers r WHERE r.message_id = t.readers_message_id)
        WHEN t.private THEN array_remove(ARRAY[t.assigned_by, t.agent_id], NULL) ELSE '{}' END::uuid[] AS reader_ids,
    (t.kind = 'job')::boolean AS of_job, (t.kind = 'review')::boolean AS of_review, (t.sha IS NOT NULL OR t.kind = 'plan')::boolean AS at_commit, r.repo_id AS run_repo_id, (r.definition -> 'permissions')::jsonb AS run_permissions, sqlc.embed(p)
FROM agent_task_tokens k JOIN agent_tasks t ON t.id = k.task_id JOIN principals p ON p.id = t.agent_id
LEFT JOIN principals a ON a.id = t.assigned_by
LEFT JOIN job_runs r ON r.id = t.run_id AND r.state = 'running'
WHERE k.token_hash = @token_hash AND t.state IN ('queued', 'running', 'waiting');

-- DeleteExpiredTaskTokens deletes the tokens that expired before now, and those of tasks that ended.
-- name: DeleteExpiredTaskTokens :execrows
DELETE FROM agent_task_tokens k USING agent_tasks t
WHERE t.id = k.task_id AND (k.expires_at < @now::timestamptz OR t.state NOT IN ('queued', 'running', 'waiting'));
