-- Following a timeline: each entry says which transaction changed what it shows last, so that a client reads what
-- changed after a cursor, and a change wakes those who wait for one
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/activity.mdx).
-- +goose Up

-- The transaction that wrote the entry, or last changed its thread: a message posted, edited or deleted, or the thread
-- resolved or opened again. NULL for an entry that nothing changed since this migration, which no cursor comes before.
-- A reader takes entries in the order of these IDs and only below the oldest transaction still running, as of
-- recent_events, so that one that commits later never lands behind a cursor already past it.
ALTER TABLE timeline_entries ADD COLUMN transaction_id bigint;
ALTER TABLE timeline_entries ALTER COLUMN transaction_id SET DEFAULT pg_current_xact_id()::text::bigint;

-- +goose StatementBegin
-- mark_thread_entry has a thread's entry say that this transaction changed it. Every change to a thread's messages
-- changes the thread's version. The entry of a thread started in this transaction isn't there yet, and says it itself.
CREATE FUNCTION mark_thread_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE timeline_entries SET transaction_id = pg_current_xact_id()::text::bigint WHERE thread_id = NEW.id;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER mark_timeline AFTER UPDATE ON chat_threads FOR EACH ROW
    WHEN (NEW.conversation_id IS NULL) EXECUTE FUNCTION mark_thread_entry();

CREATE TRIGGER notify_changes AFTER INSERT OR UPDATE ON timeline_entries
    FOR EACH ROW EXECUTE FUNCTION notify_changes('issue_id', 'branch_id', 'delivery_id');

-- A visitor reads nothing of a branch's auto-merge, so they read no entry of its changes either.
CREATE POLICY public_auto_merge ON timeline_entries AS RESTRICTIVE FOR SELECT TO cobranch_public
    USING (event IS NULL OR event ->> 'kind' <> 'auto_merge.changed');

-- A reply posted by an older Cobranch while 00202 rolled out names no message it answers, though it answers its
-- thread's first. The triggers are left out, as there.
ALTER TABLE chat_messages DISABLE TRIGGER USER;
UPDATE chat_messages m SET answered_message_id = f.id
FROM (SELECT DISTINCT ON (thread_id) thread_id, id FROM chat_messages ORDER BY thread_id, created_at, id) f
WHERE f.thread_id = m.thread_id AND f.id <> m.id AND m.answered_message_id IS NULL;
ALTER TABLE chat_messages ENABLE TRIGGER USER;

-- +goose Down
DROP POLICY public_auto_merge ON timeline_entries;
DROP TRIGGER notify_changes ON timeline_entries;
DROP TRIGGER mark_timeline ON chat_threads;
DROP FUNCTION mark_thread_entry();
ALTER TABLE timeline_entries DROP COLUMN transaction_id;
