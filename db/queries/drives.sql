-- InsertDrive records the drive of an issue that an agent was just assigned, Planning.
-- name: InsertDrive :exec
INSERT INTO drives (id, org_id, issue_id, agent_id, assigned_by, state) VALUES (@id, @org_id, @issue_id, @agent_id, sqlc.narg(assigned_by), 'planning');

-- IssueDrives finds the live drives of the issues issue_ids names, with the number of the plan each waits on, 0 for
-- none.
-- name: IssueDrives :many
SELECT d.issue_id, d.state, d.needs, (d.paused_at IS NOT NULL)::boolean AS paused, d.version, coalesce(p.number, 0)::integer AS waiting_plan
FROM drives d LEFT JOIN drive_plans p ON p.drive_id = d.id AND p.state = 'waiting'
WHERE d.issue_id = ANY (@issue_ids::uuid[]) AND d.state <> 'ended';

-- IssueDrive finds the newest drive of an issue, an ended one too, with the names of its agent, its assigner and who
-- paused it, its newest task, null for none, the thread that the newest of its tasks that talk in one talks in, and its
-- notes as they are, null for none: the first notes_length characters of what they say, whether they are on the issue, and
-- the number of the last task that wrote them, 0 for none; and what the calls of all of its tasks cost.
-- name: IssueDrive :one
SELECT sqlc.embed(d), ag.display_name AS agent_name, ag.username AS agent_username, asg.display_name AS assigner_name,
    asg.username AS assigner_username, ps.display_name AS pauser_name, ps.username AS pauser_username, t.id AS task_id, t.number AS task_number,
    t.state AS task_state, t.repo_id AS task_repo_id,
    (SELECT th.thread_id FROM agent_tasks th WHERE th.drive_id = d.id AND th.thread_id IS NOT NULL ORDER BY th.number DESC LIMIT 1) AS thread_id,
    nv.number AS notes_head, coalesce(left(nv.body, @notes_length::integer), '')::text AS notes_body,
    EXISTS (SELECT 1 FROM issue_artifacts ia WHERE ia.issue_id = d.issue_id AND ia.artifact_id = d.notes_id) AS notes_attached,
    coalesce((SELECT max(nt.number) FROM artifact_versions w JOIN agent_tasks nt ON nt.id = w.task_id WHERE w.artifact_id = d.notes_id AND nt.drive_id = d.id), 0)::bigint AS notes_task_number,
    (SELECT coalesce(sum(s.cost), 0) FROM agent_tasks st JOIN task_spend s ON s.task_id = st.id WHERE st.drive_id = d.id)::bigint AS spent
FROM drives d JOIN principals ag ON ag.id = d.agent_id
LEFT JOIN principals asg ON asg.id = d.assigned_by LEFT JOIN principals ps ON ps.id = d.paused_by
LEFT JOIN agent_tasks t ON t.drive_id = d.id AND t.number = (SELECT max(n.number) FROM agent_tasks n WHERE n.drive_id = d.id)
LEFT JOIN artifacts na ON na.id = d.notes_id LEFT JOIN artifact_versions nv ON nv.artifact_id = na.id AND nv.number = na.head_version
WHERE d.issue_id = @issue_id
ORDER BY d.created_at DESC, d.id DESC LIMIT 1;

-- DriveQuestions finds, for the live drives of the issues issue_ids names that need an answer, the first question_length
-- characters of what each one's agent last wrote in the thread that IssueDrive names.
-- name: DriveQuestions :many
SELECT d.issue_id, left(m.body, @question_length::integer)::text AS question
FROM drives d
JOIN LATERAL (SELECT t.thread_id FROM agent_tasks t WHERE t.drive_id = d.id AND t.thread_id IS NOT NULL ORDER BY t.number DESC LIMIT 1) t ON true
JOIN LATERAL (SELECT c.body FROM chat_messages c WHERE c.thread_id = t.thread_id AND c.author_id = d.agent_id AND c.deleted_at IS NULL
    ORDER BY c.created_at DESC, c.id DESC LIMIT 1) m ON true
WHERE d.issue_id = ANY (@issue_ids::uuid[]) AND d.state = 'needs_you' AND d.needs = 'answer';

-- DrivePlans lists a drive's plans, the first first, with what each says, empty once its message was deleted, its
-- thread, the number of the task that wrote it, who answered it and what they wrote with it.
-- name: DrivePlans :many
SELECT p.number, p.state, p.message_id, m.thread_id, m.body, p.posted_at, t.number AS task_number, p.answered_by, a.display_name AS answerer_name,
    a.username AS answerer_username, p.answered_at, p.reply_id, coalesce(r.body, '')::text AS reply
FROM drive_plans p JOIN chat_messages m ON m.id = p.message_id
LEFT JOIN agent_tasks t ON t.id = p.task_id LEFT JOIN principals a ON a.id = p.answered_by LEFT JOIN chat_messages r ON r.id = p.reply_id
WHERE p.drive_id = @drive_id
ORDER BY p.number;

-- LockDrivenIssue holds an issue until the transaction ends, against another change of it or of its drive. A message
-- posted to its chat doesn't wait for it.
-- name: LockDrivenIssue :one
SELECT id FROM issues WHERE id = @issue_id FOR NO KEY UPDATE;

-- UpdateDrive writes where a live drive stands over the version it was read at: no row when it is at another now, or
-- ended.
-- name: UpdateDrive :execrows
UPDATE drives SET state = @state, needs = sqlc.narg(needs), paused_at = sqlc.narg(paused_at), paused_by = sqlc.narg(paused_by), updated_at = now()
WHERE id = @id AND version = @version AND state <> 'ended';

-- SetDriveNotes names the artifact that holds a live drive's notes, once they are written over the drive's version that
-- was read: no row when it is at another now, or ended.
-- name: SetDriveNotes :execrows
UPDATE drives SET notes_id = @notes_id, updated_at = now() WHERE id = @id AND version = @version AND state <> 'ended';

-- InsertDrivePlan records a plan of a drive, which waits for a person's answer.
-- name: InsertDrivePlan :exec
INSERT INTO drive_plans (drive_id, number, org_id, message_id, task_id) VALUES (@drive_id, @number, @org_id, @message_id, sqlc.narg(task_id));

-- AnswerDrivePlan records a person's answer to a drive's plan that waits: no row when it no longer does.
-- name: AnswerDrivePlan :execrows
UPDATE drive_plans SET state = @state, answered_by = @answered_by, answered_at = now(), reply_id = sqlc.narg(reply_id)
WHERE drive_id = @drive_id AND number = @number AND state = 'waiting';

-- CloseWaitingPlan has the plan a drive waits on wait no more, unanswered: another replaced it, or the drive ended.
-- name: CloseWaitingPlan :exec
UPDATE drive_plans SET state = @state WHERE drive_id = @drive_id AND state = 'waiting';

-- EndDrive ends the live drive of an issue, for reason, and answers its ID.
-- name: EndDrive :one
UPDATE drives SET state = 'ended', needs = NULL, paused_at = NULL, paused_by = NULL, ended_at = now(), end_reason = @reason::text, updated_at = now()
WHERE issue_id = @issue_id AND state <> 'ended'
RETURNING id;

-- CancelIssueTasks cancels the active tasks that work on an issue for its assignment, its plan's among them, for by, and
-- answers them.
-- name: CancelIssueTasks :many
UPDATE agent_tasks SET state = 'cancelled', cancelled_by = @cancelled_by, ended_at = now(), reason = @reason
WHERE issue_id = @issue_id AND kind IN ('plan', 'issue') AND state IN ('queued', 'running', 'waiting')
RETURNING id, number;

-- LockTaskDrive holds the live drive a task works in until the transaction ends, and answers where it stands, with its
-- agent's name and the task's kind.
-- name: LockTaskDrive :one
SELECT d.id, d.org_id, d.issue_id, d.state, d.needs, d.paused_at, d.paused_by, d.version, p.display_name AS agent_name, t.kind AS task_kind
FROM drives d JOIN agent_tasks t ON t.drive_id = d.id JOIN principals p ON p.id = d.agent_id
WHERE t.id = @task_id AND d.state <> 'ended'
FOR UPDATE OF d;

-- LockAgentAutoMerges locks the live branches linked to an issue whose auto-merges its live drive's agent holds, by ID,
-- as every link change locks branches.
-- name: LockAgentAutoMerges :many
SELECT b.id, b.org_id, b.repo_id, b.name FROM branches b JOIN auto_merges a ON a.branch_id = b.id
JOIN drives d ON d.agent_id = a.principal_id AND d.issue_id = @issue_id AND d.state <> 'ended'
WHERE b.archived_at IS NULL AND b.id IN (SELECT l.branch_id FROM branch_issues l WHERE l.issue_id = @issue_id AND NOT l.unlinked)
ORDER BY b.id
FOR NO KEY UPDATE OF b;

-- BranchHead answers the head of a repository's live branch.
-- name: BranchHead :one
SELECT head FROM branches WHERE repo_id = @repo_id AND name = @name AND archived_at IS NULL;

-- IsPlan reports whether a message of a chat is a plan of a drive.
-- name: IsPlan :one
SELECT EXISTS (SELECT 1 FROM drive_plans WHERE message_id = @message_id);

-- IsLivePlanReply reports whether a person answered a plan of a drive with a message of its chat, while the drive lives.
-- name: IsLivePlanReply :one
SELECT EXISTS (SELECT 1 FROM drive_plans p JOIN drives d ON d.id = p.drive_id WHERE p.reply_id = @message_id::uuid AND d.state <> 'ended');
