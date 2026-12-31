-- A message can be for the people it names alone, and leaves no trace for anyone else. Whoever posts one names its
-- readers, which stay as they are once it is posted, and a reply's are among those of the message it answers
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/activity.mdx, "Who reads a message").
-- +goose Up

-- Who reads a message for some people alone, its author among them. A message without rows here is for everyone who
-- reads what its chat belongs to. The rows of a message come before it, in its transaction, since whoever posts it must
-- read it: the key waits for the commit. A message whose readers are all gone is nobody's to read.
CREATE TABLE chat_message_readers (
    message_id uuid NOT NULL REFERENCES chat_messages (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
    reader_id uuid NOT NULL REFERENCES principals (id) ON DELETE CASCADE,
    org_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    PRIMARY KEY (message_id, reader_id)
);
CREATE INDEX chat_message_readers_reader ON chat_message_readers (reader_id);
CREATE INDEX chat_message_readers_org ON chat_message_readers (org_id);
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON chat_message_readers FOR EACH ROW EXECUTE FUNCTION audit();

-- The message whose readers read the row, one of its thread's: itself for a message that names its readers, and that
-- one for the replies its readers share. NULL is everyone who reads what the chat belongs to. A thread's is its first
-- message's, and its entry's the thread's. A task's is that of the message that asked for it.
ALTER TABLE chat_messages ADD COLUMN readers_message_id uuid REFERENCES chat_messages (id);
ALTER TABLE chat_threads ADD COLUMN readers_message_id uuid,
    ADD CONSTRAINT chat_threads_readers CHECK (readers_message_id IS NULL OR num_nonnulls(sha, review_id, conversation_id) = 0);
ALTER TABLE timeline_entries ADD COLUMN readers_message_id uuid;
ALTER TABLE events ADD COLUMN readers_message_id uuid REFERENCES chat_messages (id) ON DELETE CASCADE;
ALTER TABLE agent_tasks ADD COLUMN readers_message_id uuid,
    ADD CONSTRAINT agent_tasks_readers CHECK (readers_message_id IS NULL OR private);
CREATE INDEX chat_messages_readers ON chat_messages (readers_message_id) WHERE readers_message_id IS NOT NULL;
CREATE INDEX events_readers ON events (readers_message_id) WHERE readers_message_id IS NOT NULL;

-- The transaction that posted, edited or deleted a message for fewer readers than its thread's. The thread, and its
-- entry in the timeline, stay as they were for whoever doesn't read the message, so whoever does finds the change here.
-- NULL for every other message, whose thread and entry say it.
ALTER TABLE chat_messages ADD COLUMN transaction_id bigint;
CREATE INDEX chat_messages_narrower ON chat_messages (thread_id) WHERE transaction_id IS NOT NULL;

-- +goose StatementBegin
-- pin_readers says who will see what the transaction reads: whoever the request acts as, or for an agent's task, which
-- shows what it read to whoever sees the task, all of them. Without it, a transaction reads messages for everyone
-- alone.
CREATE FUNCTION pin_readers(reader_ids uuid[]) RETURNS void LANGUAGE sql AS $$
    SELECT set_config('cobranch.reader_ids', reader_ids::text, true)
$$;
-- +goose StatementEnd

-- +goose StatementBegin
-- reads_message is whether everyone pin_readers named reads what is for the readers of message readers_message_id. It
-- runs as the tables' owner, whom the policy that calls it doesn't bind.
CREATE FUNCTION reads_message(readers_message_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT coalesce(cardinality(pinned.reader_ids), 0) > 0
        AND pinned.reader_ids <@ ARRAY(SELECT r.reader_id FROM chat_message_readers r WHERE r.message_id = reads_message.readers_message_id)
    FROM (SELECT nullif(current_setting('cobranch.reader_ids', true), '')::uuid[] AS reader_ids) pinned
$$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION reads_message(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION reads_message(uuid) TO cobranch_tenant;

-- +goose StatementBegin
-- thread_version is thread thread_id's version as whoever reads it sees it: its own, which counts its changes and those
-- of the messages that all its readers read, and the versions of the narrower messages they read besides.
CREATE FUNCTION thread_version(thread_id uuid, version bigint) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT thread_version.version + coalesce((SELECT sum(m.version) FROM chat_messages m
        WHERE m.thread_id = thread_version.thread_id AND m.transaction_id IS NOT NULL), 0)::bigint
$$;
-- +goose StatementEnd

-- Whatever a query asks for, it finds no message for others, nor the thread, the entry or the event that would tell of
-- one, and writes none its writer doesn't read. No role of an organization's reads one, its owners' included, and no
-- visitor does.
CREATE POLICY readers ON chat_messages AS RESTRICTIVE TO cobranch_tenant
    USING (readers_message_id IS NULL OR reads_message(readers_message_id));
CREATE POLICY visitor_readers ON chat_messages AS RESTRICTIVE TO cobranch_public USING (readers_message_id IS NULL);
CREATE POLICY readers ON chat_threads AS RESTRICTIVE TO cobranch_tenant
    USING (readers_message_id IS NULL OR reads_message(readers_message_id));
CREATE POLICY visitor_readers ON chat_threads AS RESTRICTIVE TO cobranch_public USING (readers_message_id IS NULL);
CREATE POLICY readers ON timeline_entries AS RESTRICTIVE TO cobranch_tenant
    USING (readers_message_id IS NULL OR reads_message(readers_message_id));
CREATE POLICY visitor_readers ON timeline_entries AS RESTRICTIVE TO cobranch_public USING (readers_message_id IS NULL);
CREATE POLICY readers ON events AS RESTRICTIVE TO cobranch_tenant
    USING (readers_message_id IS NULL OR reads_message(readers_message_id));
CREATE POLICY visitor_readers ON events AS RESTRICTIVE TO cobranch_public USING (readers_message_id IS NULL);
CREATE POLICY readers ON chat_message_readers AS RESTRICTIVE FOR SELECT TO cobranch_tenant USING (reads_message(message_id));
CREATE POLICY fixed_on_update ON chat_message_readers AS RESTRICTIVE FOR UPDATE TO cobranch_tenant USING (false);
CREATE POLICY fixed_on_deletion ON chat_message_readers AS RESTRICTIVE FOR DELETE TO cobranch_tenant USING (false);

-- +goose StatementBegin
-- fix_readers refuses another reader for a message that is there already: its readers stay as it was posted.
CREATE FUNCTION fix_readers() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF EXISTS (SELECT FROM chat_messages m WHERE m.id = NEW.message_id) THEN
        RAISE EXCEPTION 'the readers of message % are fixed', NEW.message_id USING ERRCODE = 'unique_violation', CONSTRAINT = 'chat_message_readers_fixed';
    END IF;
    RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER fix_readers BEFORE INSERT ON chat_message_readers FOR EACH ROW EXECUTE FUNCTION fix_readers();

-- +goose StatementBegin
-- narrow_readers holds a posted message to the readers of the message it answers, or of its thread for the first one,
-- so that whoever reads a message reads all above it, and keeps review comments and private conversations for all who
-- read them. It marks a message for fewer readers than its thread's, and each change to one, with its transaction.
CREATE FUNCTION narrow_readers() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    thread chat_threads;
    answered_readers_id uuid;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.readers_message_id IS DISTINCT FROM OLD.readers_message_id THEN
            RAISE EXCEPTION 'the readers of message % are fixed', NEW.id USING ERRCODE = 'check_violation';
        END IF;
        IF OLD.transaction_id IS NOT NULL THEN
            NEW.transaction_id := pg_current_xact_id()::text::bigint;
        END IF;
        RETURN NEW;
    END IF;
    SELECT * INTO thread FROM chat_threads t WHERE t.id = NEW.thread_id;
    IF NEW.answered_message_id IS NULL THEN
        answered_readers_id := thread.readers_message_id;
    ELSE
        SELECT m.readers_message_id INTO answered_readers_id FROM chat_messages m WHERE m.id = NEW.answered_message_id;
    END IF;
    IF answered_readers_id IS NOT NULL AND (NEW.readers_message_id IS NULL OR EXISTS (SELECT r.reader_id FROM chat_message_readers r
            WHERE r.message_id = NEW.readers_message_id EXCEPT SELECT a.reader_id FROM chat_message_readers a WHERE a.message_id = answered_readers_id)) THEN
        RAISE EXCEPTION 'message % is for more readers than what it answers', NEW.id USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.readers_message_id IS NOT NULL THEN
        IF num_nonnulls(thread.sha, thread.review_id, thread.conversation_id) > 0 THEN
            RAISE EXCEPTION 'message % is of a thread for all who read it', NEW.id USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.readers_message_id <> NEW.id AND NOT EXISTS (SELECT FROM chat_messages m
                WHERE m.id = NEW.readers_message_id AND m.thread_id = NEW.thread_id AND m.readers_message_id = m.id) THEN
            RAISE EXCEPTION 'message % shares the readers of no message of its thread', NEW.id USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    IF NEW.readers_message_id IS DISTINCT FROM thread.readers_message_id THEN
        NEW.transaction_id := pg_current_xact_id()::text::bigint;
    END IF;
    RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER narrow_readers BEFORE INSERT OR UPDATE ON chat_messages FOR EACH ROW EXECUTE FUNCTION narrow_readers();

-- +goose StatementBegin
-- write_thread_entry as 00202 has it, with the thread's readers.
CREATE OR REPLACE FUNCTION write_thread_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO timeline_entries (org_id, issue_id, branch_id, delivery_id, type, at, actor_id, thread_id, readers_message_id)
    SELECT t.org_id, t.issue_id, t.branch_id, t.delivery_id, CASE WHEN t.sha IS NULL THEN 'message' ELSE 'review_comment' END, t.created_at, t.created_by, t.id,
        t.readers_message_id
    FROM chat_threads t WHERE t.id = NEW.id;
    RETURN NULL;
END
$$;
-- +goose StatementEnd

-- A message for fewer readers than its thread's raises the thread for them alone, as they read the timeline.
DROP TRIGGER write_timeline ON chat_messages;
CREATE CONSTRAINT TRIGGER write_timeline AFTER INSERT ON chat_messages DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    WHEN (NEW.transaction_id IS NULL) EXECUTE FUNCTION raise_thread_entry();

-- +goose StatementBegin
-- notify_narrower_message wakes those who follow the timeline of a message for fewer readers than its thread's, whose
-- entry doesn't change. Each reads what changed as itself, and one that doesn't read the message finds nothing.
CREATE FUNCTION notify_narrower_message() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('cobranch_changes', coalesce(t.issue_id, t.branch_id, t.delivery_id)::text) FROM chat_threads t WHERE t.id = NEW.thread_id;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER notify_changes AFTER INSERT OR UPDATE ON chat_messages FOR EACH ROW
    WHEN (NEW.transaction_id IS NOT NULL) EXECUTE FUNCTION notify_narrower_message();

-- An event about a message for some is told to no webhook, and to no session that waits for events. The events are
-- those of 00189.
DROP TRIGGER queue_webhooks ON events;
CREATE TRIGGER queue_webhooks AFTER INSERT ON events FOR EACH ROW
    WHEN (NEW.readers_message_id IS NULL AND NEW.org_id IS NOT NULL AND NEW.kind IN ('repo.pushed', 'review.submitted', 'chat.message.posted', 'chat.thread.started',
        'issue.created', 'issue.changed', 'issue.deleted', 'issue.branch_linked', 'issue.branch_unlinked',
        'issue.relation_added', 'issue.relation_removed', 'issue.imported',
        'issue.artifact_added', 'issue.artifact_opened', 'issue.artifact_closed', 'issue.artifact_removed',
        'issue.drive_needs_you', 'issue.drive_approved', 'issue.drive_changes_asked', 'issue.drive_paused', 'issue.drive_resumed'))
    EXECUTE FUNCTION queue_event_webhooks();

-- What a repository would publish holds no message for some, so one makes no check of it out of date.
DROP TRIGGER publication_changed ON chat_threads;
CREATE CONSTRAINT TRIGGER publication_changed AFTER DELETE ON chat_threads DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (OLD.conversation_id IS NULL AND OLD.readers_message_id IS NULL) EXECUTE FUNCTION publication_row_changed('chat');
DROP TRIGGER publication_changed ON chat_messages;
CREATE CONSTRAINT TRIGGER publication_changed AFTER INSERT OR UPDATE ON chat_messages DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (NEW.readers_message_id IS NULL) EXECUTE FUNCTION publication_row_changed('thread', 'body', 'deleted_at');
CREATE CONSTRAINT TRIGGER publication_changed_deletion AFTER DELETE ON chat_messages DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (OLD.readers_message_id IS NULL) EXECUTE FUNCTION publication_row_changed('thread', 'body', 'deleted_at');

SELECT isolate_organization('chat_message_readers');
SELECT close_to_visitors('chat_message_readers');

-- +goose Down
-- Nothing would keep the messages for some from everyone else, so rolling back deletes them, with their events; the
-- audit log keeps them. The tasks they asked for stay private to whoever asked.
DROP TRIGGER narrow_readers ON chat_messages;
DELETE FROM chat_threads WHERE readers_message_id IS NOT NULL;
DELETE FROM chat_messages WHERE readers_message_id IS NOT NULL;
DROP TRIGGER publication_changed_deletion ON chat_messages;
DROP TRIGGER publication_changed ON chat_messages;
CREATE CONSTRAINT TRIGGER publication_changed AFTER INSERT OR UPDATE OR DELETE ON chat_messages DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION publication_row_changed('thread', 'body', 'deleted_at');
DROP TRIGGER publication_changed ON chat_threads;
CREATE CONSTRAINT TRIGGER publication_changed AFTER DELETE ON chat_threads DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (OLD.conversation_id IS NULL) EXECUTE FUNCTION publication_row_changed('chat');
DROP TRIGGER queue_webhooks ON events;
CREATE TRIGGER queue_webhooks AFTER INSERT ON events FOR EACH ROW
    WHEN (NEW.org_id IS NOT NULL AND NEW.kind IN ('repo.pushed', 'review.submitted', 'chat.message.posted', 'chat.thread.started',
        'issue.created', 'issue.changed', 'issue.deleted', 'issue.branch_linked', 'issue.branch_unlinked',
        'issue.relation_added', 'issue.relation_removed', 'issue.imported',
        'issue.artifact_added', 'issue.artifact_opened', 'issue.artifact_closed', 'issue.artifact_removed',
        'issue.drive_needs_you', 'issue.drive_approved', 'issue.drive_changes_asked', 'issue.drive_paused', 'issue.drive_resumed'))
    EXECUTE FUNCTION queue_event_webhooks();
DROP TRIGGER notify_changes ON chat_messages;
DROP FUNCTION notify_narrower_message();
DROP TRIGGER write_timeline ON chat_messages;
CREATE CONSTRAINT TRIGGER write_timeline AFTER INSERT ON chat_messages DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    EXECUTE FUNCTION raise_thread_entry();
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION write_thread_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO timeline_entries (org_id, issue_id, branch_id, delivery_id, type, at, actor_id, thread_id)
    SELECT t.org_id, t.issue_id, t.branch_id, t.delivery_id, CASE WHEN t.sha IS NULL THEN 'message' ELSE 'review_comment' END, t.created_at, t.created_by, t.id
    FROM chat_threads t WHERE t.id = NEW.id;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
DROP FUNCTION narrow_readers();
DROP POLICY readers ON events;
DROP POLICY visitor_readers ON events;
DROP POLICY readers ON timeline_entries;
DROP POLICY visitor_readers ON timeline_entries;
DROP POLICY readers ON chat_threads;
DROP POLICY visitor_readers ON chat_threads;
DROP POLICY readers ON chat_messages;
DROP POLICY visitor_readers ON chat_messages;
DROP TABLE chat_message_readers;
DROP FUNCTION fix_readers();
DROP FUNCTION thread_version(uuid, bigint);
DROP FUNCTION reads_message(uuid);
DROP FUNCTION pin_readers(uuid[]);
ALTER TABLE chat_messages DROP COLUMN transaction_id, DROP COLUMN readers_message_id;
ALTER TABLE agent_tasks DROP COLUMN readers_message_id;
ALTER TABLE events DROP COLUMN readers_message_id;
ALTER TABLE timeline_entries DROP COLUMN readers_message_id;
ALTER TABLE chat_threads DROP COLUMN readers_message_id;
