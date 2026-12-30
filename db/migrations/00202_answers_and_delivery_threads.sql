-- Each message names the message it answers, deliveries have threads of messages as branches and issues do, and posting
-- anywhere takes messages.post and deleting others' messages messages.moderate
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/activity.mdx).
-- +goose Up

-- The message that a message answers, of the same thread: NULL for a thread's first message alone. Those posted before
-- answer their thread's first. Its triggers would audit each of them and give it a new version, though nobody changed it.
ALTER TABLE chat_messages ADD COLUMN answered_message_id uuid;
ALTER TABLE chat_messages DISABLE TRIGGER USER;
UPDATE chat_messages m SET answered_message_id = f.id
FROM (SELECT DISTINCT ON (thread_id) thread_id, id FROM chat_messages ORDER BY thread_id, created_at, id) f
WHERE f.thread_id = m.thread_id AND f.id <> m.id;
ALTER TABLE chat_messages ENABLE TRIGGER USER;
ALTER TABLE chat_messages ADD FOREIGN KEY (answered_message_id) REFERENCES chat_messages (id);
CREATE INDEX chat_messages_answered ON chat_messages (answered_message_id) WHERE answered_message_id IS NOT NULL;
-- An activity narrowed to what some people wrote finds their messages in each of its threads.
CREATE INDEX chat_messages_thread_author ON chat_messages (thread_id, author_id);

-- A thread of a delivery, in the delivery's repository, points at no file.
ALTER TABLE chat_threads
    ADD COLUMN delivery_id uuid REFERENCES deliveries (id) ON DELETE CASCADE,
    DROP CONSTRAINT chat_threads_subject,
    DROP CONSTRAINT chat_threads_branch_repo,
    ADD CONSTRAINT chat_threads_subject CHECK (num_nonnulls(branch_id, issue_id, conversation_id, delivery_id) = 1),
    ADD CONSTRAINT chat_threads_repo CHECK ((branch_id IS NULL AND delivery_id IS NULL) = (repo_id IS NULL)),
    ADD CONSTRAINT chat_threads_delivery_unanchored CHECK (delivery_id IS NULL OR sha IS NULL);
CREATE INDEX chat_threads_delivery ON chat_threads (delivery_id, id) WHERE delivery_id IS NOT NULL;

-- +goose StatementBegin
-- write_thread_entry adds the entry of a thread of an issue's, a branch's or a delivery's, unless it is gone by now.
CREATE OR REPLACE FUNCTION write_thread_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO timeline_entries (org_id, issue_id, branch_id, delivery_id, type, at, actor_id, thread_id)
    SELECT t.org_id, t.issue_id, t.branch_id, t.delivery_id, CASE WHEN t.sha IS NULL THEN 'message' ELSE 'review_comment' END, t.created_at, t.created_by, t.id
    FROM chat_threads t WHERE t.id = NEW.id;
    RETURN NULL;
END
$$;
-- +goose StatementEnd

-- Visitors read the threads of the deliveries they read, and follow them.
ALTER POLICY public ON chat_threads USING (org_id = (SELECT current_org()) AND conversation_id IS NULL
    AND (branch_id IN (SELECT id FROM branches) OR issue_id IN (SELECT id FROM issues) OR delivery_id IN (SELECT id FROM deliveries)));
ALTER POLICY public ON events USING (org_id = (SELECT current_org()) AND (
    (kind LIKE 'issue.%' AND kind NOT LIKE 'issue.drive\_%' AND subject_id IN (SELECT id FROM issues)
        AND (kind NOT LIKE 'issue.artifact\_%' OR (subject_id, (details ->> 'artifactID')::uuid) IN (SELECT issue_id, artifact_id FROM issue_artifacts)))
    OR (kind LIKE 'chat.%' AND (subject_id IN (SELECT id FROM branches) OR subject_id IN (SELECT id FROM issues)
        OR subject_id IN (SELECT id FROM deliveries)))));

-- +goose StatementBegin
-- queue_event_webhooks as 00129 has it, with a message posted on a delivery, which names the delivery as it stands.
CREATE OR REPLACE FUNCTION queue_event_webhooks() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    kind text;
    repo uuid;
    issue uuid;
    fields jsonb;
BEGIN
    CASE
    WHEN NEW.kind = 'repo.pushed' THEN
        kind := 'push';
        repo := NEW.subject_id;
    WHEN NEW.kind = 'review.submitted' THEN
        kind := 'review.submitted';
        repo := (NEW.details ->> 'repo')::uuid;
    WHEN NEW.kind IN ('chat.message.posted', 'chat.thread.started') THEN
        IF NEW.details ? 'conversation' OR NEW.details ->> 'message' IS NULL THEN
            RETURN NULL;
        END IF;
        kind := 'message.posted';
        IF NEW.details ? 'issue' THEN
            issue := (NEW.details ->> 'issue')::uuid;
            repo := (SELECT i.repo_id FROM issues i WHERE i.id = issue);
        ELSE
            repo := (NEW.details ->> 'repo')::uuid;
        END IF;
    ELSE
        kind := 'issue.changed';
        IF NEW.kind = 'issue.deleted' THEN
            repo := (NEW.details ->> 'repo')::uuid;
        ELSE
            issue := NEW.subject_id;
            repo := (SELECT i.repo_id FROM issues i WHERE i.id = issue);
        END IF;
    END CASE;
    CASE kind
    WHEN 'push' THEN
        fields := jsonb_build_object('push', jsonb_build_object('id', NEW.details -> 'push', 'commitCount', NEW.details -> 'commits',
            'refCount', jsonb_array_length(NEW.details -> 'refs'),
            'refs', coalesce((SELECT jsonb_agg(r.value ORDER BY r.n) FROM jsonb_array_elements(NEW.details -> 'refs') WITH ORDINALITY r (value, n) WHERE r.n <= 50), '[]')));
    WHEN 'review.submitted' THEN
        fields := jsonb_build_object('review', jsonb_build_object('id', NEW.subject_id, 'sha', NEW.details -> 'sha', 'state', NEW.details -> 'state',
            'branches', coalesce((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) ORDER BY b.name) FROM branches b
                WHERE b.repo_id = repo AND b.head = NEW.details ->> 'sha' AND b.archived_at IS NULL), '[]')));
    WHEN 'message.posted' THEN
        fields := jsonb_build_object('thread', jsonb_build_object('id', NEW.details -> 'thread'), 'message', jsonb_build_object('id', NEW.details -> 'message'));
        IF issue IS NOT NULL THEN
            fields := fields || jsonb_build_object('issue', webhook_issue(issue));
        ELSIF NEW.details ? 'delivery' THEN
            fields := fields || jsonb_build_object('delivery', (SELECT jsonb_strip_nulls(jsonb_build_object('id', d.id, 'number', d.number, 'kind', d.kind,
                'state', d.state, 'sha', d.sha, 'tag', d.tag, 'dryRun', nullif(d.dry_run, false), 'environment', jsonb_build_object('id', e.id, 'branch', e.branch)))
                FROM deliveries d JOIN environments e ON e.id = d.environment_id WHERE d.id = NEW.subject_id));
        ELSE
            fields := fields || jsonb_build_object('branch', (SELECT jsonb_build_object('id', b.id, 'name', b.name) FROM branches b WHERE b.id = NEW.subject_id));
        END IF;
    ELSE
        fields := jsonb_build_object('action', substr(NEW.kind, length('issue.') + 1), 'issue', coalesce(webhook_issue(issue),
            jsonb_build_object('id', NEW.details -> 'issue', 'number', NEW.details -> 'number', 'title', NEW.details -> 'title')));
    END CASE;
    PERFORM record_event(NEW.org_id, repo, kind,
        webhook_event(NEW.id, kind, NEW.at, NEW.actor_id, NEW.org_id, repo) || jsonb_strip_nulls(fields));
    RETURN NULL;
END
$$;
-- +goose StatementEnd

-- Whoever writes issues comments on them, and whoever manages them deletes others' comments: their roles, tokens, agents
-- and runs keep both, now by the messages' own permissions.
UPDATE roles SET permissions = permissions || '{messages.post}' WHERE permissions @> '{issues.write}' AND NOT permissions @> '{messages.post}';
UPDATE credentials SET permissions = permissions || '{messages.post}' WHERE permissions @> '{issues.write}' AND NOT permissions @> '{messages.post}';
UPDATE agents SET permissions = permissions || '{messages.post}' WHERE permissions @> '{issues.write}' AND NOT permissions @> '{messages.post}';
UPDATE job_runs SET definition = jsonb_set(definition, '{permissions}', definition -> 'permissions' || '["messages.post"]')
WHERE state IN ('waiting', 'queued', 'running') AND definition -> 'permissions' ? 'issues.write' AND NOT definition -> 'permissions' ? 'messages.post';
UPDATE roles SET permissions = permissions || '{messages.moderate}' WHERE permissions @> '{issues.manage}' AND NOT permissions @> '{messages.moderate}';
UPDATE credentials SET permissions = permissions || '{messages.moderate}' WHERE permissions @> '{issues.manage}' AND NOT permissions @> '{messages.moderate}';
UPDATE agents SET permissions = permissions || '{messages.moderate}' WHERE permissions @> '{issues.manage}' AND NOT permissions @> '{messages.moderate}';
UPDATE job_runs SET definition = jsonb_set(definition, '{permissions}', definition -> 'permissions' || '["messages.moderate"]')
WHERE state IN ('waiting', 'queued', 'running') AND definition -> 'permissions' ? 'issues.manage' AND NOT definition -> 'permissions' ? 'messages.moderate';

-- +goose Down
-- Rolling back forgets the deliveries' threads and their events, which the audit log keeps, and which message each one
-- answers. The permissions stay, but for the built-in role that had none of the messages' own: nothing tells those given
-- here from those that were there.
UPDATE roles SET permissions = array_remove(permissions, 'messages.post') WHERE id = '00000000-0000-7000-8000-000000000402';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION queue_event_webhooks() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    kind text;
    repo uuid;
    issue uuid;
    fields jsonb;
BEGIN
    CASE
    WHEN NEW.kind = 'repo.pushed' THEN
        kind := 'push';
        repo := NEW.subject_id;
    WHEN NEW.kind = 'review.submitted' THEN
        kind := 'review.submitted';
        repo := (NEW.details ->> 'repo')::uuid;
    WHEN NEW.kind IN ('chat.message.posted', 'chat.thread.started') THEN
        IF NEW.details ? 'conversation' OR NEW.details ->> 'message' IS NULL THEN
            RETURN NULL;
        END IF;
        kind := 'message.posted';
        IF NEW.details ? 'issue' THEN
            issue := (NEW.details ->> 'issue')::uuid;
            repo := (SELECT i.repo_id FROM issues i WHERE i.id = issue);
        ELSE
            repo := (NEW.details ->> 'repo')::uuid;
        END IF;
    ELSE
        kind := 'issue.changed';
        IF NEW.kind = 'issue.deleted' THEN
            repo := (NEW.details ->> 'repo')::uuid;
        ELSE
            issue := NEW.subject_id;
            repo := (SELECT i.repo_id FROM issues i WHERE i.id = issue);
        END IF;
    END CASE;
    CASE kind
    WHEN 'push' THEN
        fields := jsonb_build_object('push', jsonb_build_object('id', NEW.details -> 'push', 'commitCount', NEW.details -> 'commits',
            'refCount', jsonb_array_length(NEW.details -> 'refs'),
            'refs', coalesce((SELECT jsonb_agg(r.value ORDER BY r.n) FROM jsonb_array_elements(NEW.details -> 'refs') WITH ORDINALITY r (value, n) WHERE r.n <= 50), '[]')));
    WHEN 'review.submitted' THEN
        fields := jsonb_build_object('review', jsonb_build_object('id', NEW.subject_id, 'sha', NEW.details -> 'sha', 'state', NEW.details -> 'state',
            'branches', coalesce((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) ORDER BY b.name) FROM branches b
                WHERE b.repo_id = repo AND b.head = NEW.details ->> 'sha' AND b.archived_at IS NULL), '[]')));
    WHEN 'message.posted' THEN
        fields := jsonb_build_object('thread', jsonb_build_object('id', NEW.details -> 'thread'), 'message', jsonb_build_object('id', NEW.details -> 'message'));
        IF issue IS NOT NULL THEN
            fields := fields || jsonb_build_object('issue', webhook_issue(issue));
        ELSE
            fields := fields || jsonb_build_object('branch', (SELECT jsonb_build_object('id', b.id, 'name', b.name) FROM branches b WHERE b.id = NEW.subject_id));
        END IF;
    ELSE
        fields := jsonb_build_object('action', substr(NEW.kind, length('issue.') + 1), 'issue', coalesce(webhook_issue(issue),
            jsonb_build_object('id', NEW.details -> 'issue', 'number', NEW.details -> 'number', 'title', NEW.details -> 'title')));
    END CASE;
    PERFORM record_event(NEW.org_id, repo, kind,
        webhook_event(NEW.id, kind, NEW.at, NEW.actor_id, NEW.org_id, repo) || jsonb_strip_nulls(fields));
    RETURN NULL;
END
$$;
-- +goose StatementEnd
ALTER POLICY public ON events USING (org_id = (SELECT current_org()) AND (
    (kind LIKE 'issue.%' AND kind NOT LIKE 'issue.drive\_%' AND subject_id IN (SELECT id FROM issues)
        AND (kind NOT LIKE 'issue.artifact\_%' OR (subject_id, (details ->> 'artifactID')::uuid) IN (SELECT issue_id, artifact_id FROM issue_artifacts)))
    OR (kind LIKE 'chat.%' AND (subject_id IN (SELECT id FROM branches) OR subject_id IN (SELECT id FROM issues)))));
DELETE FROM events WHERE kind LIKE 'chat.%' AND subject_id IN (SELECT id FROM deliveries);
DELETE FROM timeline_entries WHERE delivery_id IS NOT NULL AND thread_id IS NOT NULL;
DELETE FROM chat_threads WHERE delivery_id IS NOT NULL;
ALTER POLICY public ON chat_threads USING (org_id = (SELECT current_org()) AND conversation_id IS NULL
    AND (branch_id IN (SELECT id FROM branches) OR issue_id IN (SELECT id FROM issues)));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION write_thread_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO timeline_entries (org_id, issue_id, branch_id, type, at, actor_id, thread_id)
    SELECT t.org_id, t.issue_id, t.branch_id, CASE WHEN t.sha IS NULL THEN 'message' ELSE 'review_comment' END, t.created_at, t.created_by, t.id
    FROM chat_threads t WHERE t.id = NEW.id;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
DROP INDEX chat_threads_delivery;
ALTER TABLE chat_threads
    DROP CONSTRAINT chat_threads_delivery_unanchored,
    DROP CONSTRAINT chat_threads_repo,
    DROP CONSTRAINT chat_threads_subject,
    DROP COLUMN delivery_id,
    ADD CONSTRAINT chat_threads_subject CHECK (num_nonnulls(branch_id, issue_id, conversation_id) = 1),
    ADD CONSTRAINT chat_threads_branch_repo CHECK ((branch_id IS NULL) = (repo_id IS NULL));
DROP INDEX chat_messages_thread_author;
ALTER TABLE chat_messages DROP COLUMN answered_message_id;
