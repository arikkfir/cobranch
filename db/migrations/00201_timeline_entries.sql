-- What happened to each issue, branch and delivery, in one table that a page of any of them reads in one order
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/activity.mdx).
-- +goose Up

-- An entry of the timeline of one issue, branch or delivery: an action or a change, which event holds; a thread of its
-- chat, a review comment when it is anchored to a commit; or a review. Threads and reviews stay in their own tables. at
-- is when it happened, and for a thread when its newest message was posted. actor_id is who did it, NULL once they are
-- gone. event has the kind of what happened, named as events names it, and its details: IDs, commits, numbers and
-- states, and of a text only what events holds of it. pushed_head is the commit a push brought the branch to, by which a
-- review of the commit finds its branches: a column, since row-level security keeps a tenant's query from an index on
-- event. Triggers alone write entries, so they aren't audited.
CREATE TABLE timeline_entries (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    org_id uuid NOT NULL,
    issue_id uuid,
    branch_id uuid,
    delivery_id uuid,
    type text NOT NULL CHECK (type IN ('action', 'change', 'message', 'review_comment', 'review')),
    at timestamptz NOT NULL,
    actor_id uuid,
    thread_id uuid,
    review_id uuid,
    event jsonb,
    pushed_head text GENERATED ALWAYS AS (CASE event ->> 'kind' WHEN 'branch.pushed' THEN event ->> 'head' END) STORED,
    CONSTRAINT timeline_entries_subject CHECK (num_nonnulls(issue_id, branch_id, delivery_id) = 1),
    CONSTRAINT timeline_entries_thread CHECK ((thread_id IS NOT NULL) = (type IN ('message', 'review_comment'))),
    CONSTRAINT timeline_entries_review CHECK ((review_id IS NOT NULL) = (type = 'review')),
    CONSTRAINT timeline_entries_event CHECK ((event ->> 'kind' IS NOT NULL) = (type IN ('action', 'change')))
);

-- +goose StatementBegin
-- timeline_branch finds the branch of a repository that had a name at a time: the one that is live, or was archived
-- after it, else the last that was archived before it, as a teardown follows its branch's archiving. NULL for a hidden
-- branch, such as a merge queue's candidate, which has no timeline.
CREATE FUNCTION timeline_branch(repo_id uuid, name text, at timestamptz) RETURNS uuid LANGUAGE sql STABLE AS $$
SELECT b.id
FROM (SELECT l.id, l.number, l.created_at, timestamptz 'infinity' AS archived_at FROM branches l
        WHERE l.repo_id = timeline_branch.repo_id AND l.name = timeline_branch.name AND l.archived_at IS NULL
    UNION ALL
    SELECT a.id, a.number, a.created_at, a.archived_at FROM branches a
        WHERE a.repo_id = timeline_branch.repo_id AND a.name = timeline_branch.name AND a.archived_at IS NOT NULL) b
WHERE b.number IS NOT NULL
ORDER BY b.archived_at >= timeline_branch.at DESC, CASE WHEN b.archived_at >= timeline_branch.at THEN b.created_at END, b.archived_at DESC
LIMIT 1
$$;
-- +goose StatementEnd

-- Views timeline_of_… say which entries each row of a table gives, so that the triggers, for one row, and this
-- migration, for those already there, write the same. They read as whoever queries them, and so keep to an
-- organization's rows. Each finds its branch in a subquery that OFFSET 0 keeps apart: row-level security lets only such a
-- found ID use the index of branches.

-- What the entries of an event are: an issue's, on the issue; its link to a branch, on the branch too; a push, on each
-- branch it brought to a commit, with how many commits the whole push was the first to bring; what happened to a branch or
-- its auto-merge, on the branch; and a waiting delivery's start by a member, on the delivery. An issue shared or unshared
-- gives none, as its subject is whom it is shared with: who may read an issue takes a permission of its own to see. A push
-- that restored a branch gives none beside branch.restored.
CREATE VIEW timeline_of_events WITH (security_invoker = true) AS
SELECT e.id AS event_id, i.org_id, i.id AS issue_id, NULL::uuid AS branch_id, NULL::uuid AS delivery_id,
    CASE WHEN e.kind IN ('issue.created', 'issue.imported') OR e.kind LIKE 'issue.drive\_%' THEN 'action' ELSE 'change' END AS type,
    e.at, p.id AS actor_id, e.details || jsonb_build_object('kind', e.kind)
        || jsonb_strip_nulls(jsonb_build_object('clientID', e.client_id, 'clientName', e.client_name)) AS event
FROM events e JOIN issues i ON i.id = e.subject_id LEFT JOIN principals p ON p.id = e.actor_id
WHERE e.kind LIKE 'issue.%'
UNION ALL
SELECT e.id, b.org_id, NULL, b.id, NULL, 'change', e.at, p.id, e.details || jsonb_build_object('kind', e.kind, 'issueID', e.subject_id)
        || jsonb_strip_nulls(jsonb_build_object('clientID', e.client_id, 'clientName', e.client_name))
FROM events e CROSS JOIN LATERAL (SELECT timeline_branch((e.details ->> 'repoId')::uuid, e.details ->> 'branch', e.at) AS id OFFSET 0) f
JOIN branches b ON b.id = f.id
LEFT JOIN principals p ON p.id = e.actor_id
WHERE e.kind IN ('issue.branch_linked', 'issue.branch_unlinked')
UNION ALL
SELECT e.id, b.org_id, NULL, b.id, NULL, 'action', e.at, p.id, jsonb_strip_nulls(jsonb_build_object('kind', 'branch.pushed',
    'push', e.details -> 'push', 'head', r.ref ->> 'new', 'previousHead', nullif(r.ref ->> 'old', repeat('0', 40)),
    'commitCount', n.commit_count, 'clientID', e.client_id, 'clientName', e.client_name))
FROM events e CROSS JOIN LATERAL (SELECT count(*) AS commit_count FROM commits c WHERE c.first_push_id = (e.details ->> 'push')::uuid) n
CROSS JOIN LATERAL jsonb_array_elements(e.details -> 'refs') r (ref)
CROSS JOIN LATERAL (SELECT timeline_branch(e.subject_id, substr(r.ref ->> 'name', length('refs/heads/') + 1), e.at) AS id OFFSET 0) f
JOIN branches b ON b.id = f.id
LEFT JOIN principals p ON p.id = e.actor_id
WHERE e.kind = 'repo.pushed' AND NOT e.details ? 'restoredBranchID' AND starts_with(r.ref ->> 'name', 'refs/heads/')
    AND r.ref ->> 'new' <> repeat('0', 40)
UNION ALL
SELECT e.id, b.org_id, NULL, b.id, NULL, 'action', e.at, p.id, e.details || jsonb_build_object('kind', e.kind)
        || jsonb_strip_nulls(jsonb_build_object('clientID', e.client_id, 'clientName', e.client_name))
FROM events e CROSS JOIN LATERAL (SELECT CASE WHEN e.details ? 'branchID' THEN (e.details ->> 'branchID')::uuid
    ELSE timeline_branch(e.subject_id, e.details ->> 'branch', e.at) END AS id OFFSET 0) f
JOIN branches b ON b.id = f.id
LEFT JOIN principals p ON p.id = e.actor_id
WHERE e.kind IN ('branch.archived', 'branch.restored', 'branch.bypassed', 'auto_merge.changed')
UNION ALL
SELECT e.id, d.org_id, NULL, NULL, d.id, 'action', e.at, p.id, jsonb_build_object('kind', 'delivery.approved')
FROM events e JOIN deliveries d ON d.id = e.subject_id LEFT JOIN principals p ON p.id = e.actor_id
WHERE e.kind = 'delivery.started';

-- The commits that pushes brought branches to, and when.
CREATE VIEW timeline_pushes WITH (security_invoker = true) AS
SELECT b.org_id, b.id AS branch_id, b.repo_id, e.pushed_head AS sha, e.at, coalesce(b.archived_at, 'infinity') AS archived_at
FROM timeline_entries e JOIN branches b ON b.id = e.branch_id
WHERE e.pushed_head IS NOT NULL;

-- A review's entries: one on each branch that a push had brought to its commit and that wasn't archived.
CREATE VIEW timeline_of_reviews WITH (security_invoker = true) AS
SELECT DISTINCT r.id AS review_id, h.org_id, h.branch_id, r.submitted_at AS at, r.reviewer_id AS actor_id
FROM reviews r JOIN timeline_pushes h ON h.repo_id = r.repo_id AND h.sha = r.sha AND h.at <= r.submitted_at AND h.archived_at >= r.submitted_at;

-- The entries of a check that a person, an agent or an API key set, once it ended: one on each branch that was at its
-- commit. A job's and a delivery target's are the run's and the delivery's.
CREATE VIEW timeline_of_annotations WITH (security_invoker = true) AS
SELECT DISTINCT a.id AS annotation_id, h.org_id, h.branch_id, coalesce(a.completed_at, a.updated_at) AS at, a.created_by AS actor_id,
    jsonb_build_object('kind', 'check.ended', 'annotationID', a.id, 'status', a.status, 'sha', a.sha) AS event
FROM annotations a JOIN principals p ON p.id = a.created_by AND p.kind NOT IN ('job', 'target')
JOIN timeline_pushes h ON h.repo_id = a.repo_id AND h.sha = a.sha AND h.at <= coalesce(a.completed_at, a.updated_at)
    AND h.archived_at >= coalesce(a.completed_at, a.updated_at)
WHERE a.status IN ('successful', 'failed');

-- The entries of a branch's last merge, by whoever merged it, and of its delivery, by Cobranch.
CREATE VIEW timeline_of_branches WITH (security_invoker = true) AS
SELECT b.id AS branch_id, 'merged' AS moment, b.org_id, coalesce(b.merged_at, b.updated_at) AS at, b.merged_by AS actor_id,
    jsonb_build_object('kind', 'branch.merged', 'head', b.merged_head) AS event
FROM branches b WHERE b.number IS NOT NULL AND b.merged_head IS NOT NULL
UNION ALL
SELECT b.id, 'delivered', b.org_id, b.delivered_at, '00000000-0000-7000-8000-000000000002'::uuid,
    jsonb_strip_nulls(jsonb_build_object('kind', 'branch.delivered', 'head', b.merged_head))
FROM branches b WHERE b.number IS NOT NULL AND b.delivered_at IS NOT NULL;

-- A run's entry, on the branch it ran on, once it ended.
CREATE VIEW timeline_of_runs WITH (security_invoker = true) AS
SELECT r.id AS run_id, b.org_id, b.id AS branch_id, r.ended_at AS at, r.job_id AS actor_id,
    jsonb_build_object('kind', 'run.ended', 'runID', r.id, 'number', r.number, 'state', r.state, 'sha', r.sha) AS event
FROM job_runs r CROSS JOIN LATERAL (SELECT timeline_branch(r.repo_id, substr(r.ref, length('refs/heads/') + 1), r.queued_at) AS id OFFSET 0) f
JOIN branches b ON b.id = f.id
WHERE r.ended_at IS NOT NULL AND starts_with(r.ref, 'refs/heads/');

-- +goose StatementBegin
-- delivery_moments lists a delivery's being queued, its start and its end, those that came, each with its time and the
-- event an entry holds of it.
CREATE FUNCTION delivery_moments(d deliveries) RETURNS TABLE (moment text, at timestamptz, event jsonb) LANGUAGE sql IMMUTABLE AS $$
SELECT m.moment, m.at, jsonb_strip_nulls(jsonb_build_object('kind', 'delivery.' || m.moment, 'deliveryID', d.id, 'number', d.number,
    'deliveryKind', d.kind, 'trigger', d.trigger, 'sha', d.sha, 'dryRun', d.dry_run, 'state', CASE m.moment WHEN 'ended' THEN d.state END))
FROM (VALUES ('queued', d.queued_at), ('started', d.started_at), ('ended', d.ended_at)) m (moment, at)
WHERE m.at IS NOT NULL
$$;
-- +goose StatementEnd

-- A delivery's entries as it is queued, starts and ends: each on its own timeline, by whoever asked for it or else its
-- target; and its start and end on its environment's branch's too, but for a resync's, which brings no commit. A member
-- who lets one start that waited moves its queued_at and becomes its started_by, though their own entry is
-- delivery.approved: it was queued when its ID, a UUIDv7, says, and by its target.
CREATE VIEW timeline_of_deliveries WITH (security_invoker = true) AS
SELECT d.id AS source_id, m.moment, d.org_id, NULL::uuid AS branch_id, d.id AS delivery_id,
    CASE WHEN m.moment = 'queued' AND a.approved THEN coalesce(uuid_extract_timestamp(d.id), m.at) ELSE m.at END AS at,
    CASE WHEN m.moment = 'queued' AND NOT a.approved THEN coalesce(d.started_by, e.target_id) ELSE e.target_id END AS actor_id, m.event
FROM deliveries d JOIN environments e ON e.id = d.environment_id CROSS JOIN LATERAL delivery_moments(d) m (moment, at, event)
CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM events v WHERE v.subject_id = d.id AND v.kind = 'delivery.started') AS approved) a
UNION ALL
SELECT d.id, m.moment, b.org_id, b.id, NULL, m.at, e.target_id, m.event
FROM deliveries d JOIN environments e ON e.id = d.environment_id
CROSS JOIN LATERAL (SELECT timeline_branch(d.repo_id, e.branch, d.queued_at) AS id OFFSET 0) f JOIN branches b ON b.id = f.id
CROSS JOIN LATERAL delivery_moments(d) m (moment, at, event)
WHERE d.kind <> 'resync' AND m.moment <> 'queued';

-- The entry of one of a delivery's roots, once it ended, on the delivery's timeline, by its target.
CREATE VIEW timeline_of_roots WITH (security_invoker = true) AS
SELECT r.id AS root_id, d.org_id, d.id AS delivery_id, r.ended_at AS at, e.target_id AS actor_id, jsonb_strip_nulls(jsonb_build_object(
    'kind', 'delivery.root_ended', 'rootID', r.id, 'root', r.name, 'state', r.state, 'startedAt', r.started_at)) AS event
FROM delivery_roots r JOIN deliveries d ON d.id = r.delivery_id JOIN environments e ON e.id = d.environment_id
WHERE r.ended_at IS NOT NULL;

-- The entry of an agent's start on an issue, as its assignment asked, on the issue's timeline.
CREATE VIEW timeline_of_tasks WITH (security_invoker = true) AS
SELECT t.id AS task_id, i.org_id, i.id AS issue_id, t.started_at AS at, t.agent_id AS actor_id,
    jsonb_build_object('kind', 'issue.task_started', 'taskID', t.id, 'number', t.number) AS event
FROM agent_tasks t JOIN issues i ON i.id = t.issue_id
WHERE t.started_at IS NOT NULL AND t.kind IN ('plan', 'issue');

-- The triggers that write entries run as the transaction commits. An entry holds its issue, branch or delivery, and one
-- written at once would hold a branch before the run queue and the annotations, which every transaction locks before the
-- branches: two could then wait for each other.

-- +goose StatementBegin
CREATE FUNCTION write_event_entries() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO timeline_entries (org_id, issue_id, branch_id, delivery_id, type, at, actor_id, event)
    SELECT o.org_id, o.issue_id, o.branch_id, o.delivery_id, o.type, o.at, o.actor_id, o.event FROM timeline_of_events o WHERE o.event_id = NEW.id;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER write_timeline AFTER INSERT ON events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    WHEN (NEW.kind LIKE 'issue.%'
        OR NEW.kind IN ('repo.pushed', 'branch.archived', 'branch.restored', 'branch.bypassed', 'auto_merge.changed', 'delivery.started'))
    EXECUTE FUNCTION write_event_entries();

-- +goose StatementBegin
-- write_thread_entry adds the entry of a thread of an issue's or a branch's chat, unless it is gone by now.
CREATE FUNCTION write_thread_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO timeline_entries (org_id, issue_id, branch_id, type, at, actor_id, thread_id)
    SELECT t.org_id, t.issue_id, t.branch_id, CASE WHEN t.sha IS NULL THEN 'message' ELSE 'review_comment' END, t.created_at, t.created_by, t.id
    FROM chat_threads t WHERE t.id = NEW.id;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER write_timeline AFTER INSERT ON chat_threads DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    WHEN (NEW.conversation_id IS NULL) EXECUTE FUNCTION write_thread_entry();

-- +goose StatementBegin
-- raise_thread_entry moves a thread's entry to when a message was posted in it. An edit, a deletion and the thread's
-- resolving leave it where it is.
CREATE FUNCTION raise_thread_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE timeline_entries SET at = NEW.created_at WHERE thread_id = NEW.thread_id AND at < NEW.created_at;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER write_timeline AFTER INSERT ON chat_messages DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    EXECUTE FUNCTION raise_thread_entry();

-- +goose StatementBegin
CREATE FUNCTION write_review_entries() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO timeline_entries (org_id, branch_id, type, at, actor_id, review_id)
    SELECT o.org_id, o.branch_id, 'review', o.at, o.actor_id, o.review_id FROM timeline_of_reviews o WHERE o.review_id = NEW.id;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER write_timeline AFTER INSERT ON reviews DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    EXECUTE FUNCTION write_review_entries();

-- +goose StatementBegin
CREATE FUNCTION write_check_entries() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' OR NEW.status <> OLD.status THEN
        INSERT INTO timeline_entries (org_id, branch_id, type, at, actor_id, event)
        SELECT o.org_id, o.branch_id, 'action', o.at, o.actor_id, o.event FROM timeline_of_annotations o WHERE o.annotation_id = NEW.id;
    END IF;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER write_timeline AFTER INSERT OR UPDATE OF status ON annotations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    WHEN (NEW.status IN ('successful', 'failed')) EXECUTE FUNCTION write_check_entries();

-- +goose StatementBegin
-- write_branch_entries adds the entries of what no event says of a branch: its merge and its delivery, and what nothing
-- keeps the time of, its conflict with main, by Cobranch, and its description's change, without the text, by whoever the
-- transaction acts for.
CREATE FUNCTION write_branch_entries() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO timeline_entries (org_id, branch_id, type, at, actor_id, event)
    SELECT o.org_id, o.branch_id, 'action', o.at, o.actor_id, o.event FROM timeline_of_branches o
    WHERE o.branch_id = NEW.id AND CASE o.moment WHEN 'merged' THEN NEW.merged_head IS DISTINCT FROM OLD.merged_head
        ELSE OLD.delivered_at IS NULL AND NEW.delivered_at IS NOT NULL END;
    INSERT INTO timeline_entries (org_id, branch_id, type, at, actor_id, event)
    SELECT b.org_id, b.id, w.type, now(), w.actor_id, w.event
    FROM branches b, (VALUES
        (NEW.conflict_paths <> '{}' AND OLD.conflict_paths = '{}', 'action', '00000000-0000-7000-8000-000000000002'::uuid,
            jsonb_build_object('kind', 'branch.conflicted', 'head', NEW.head)),
        (NEW.description <> OLD.description, 'change', nullif(current_setting('cobranch.principal_id', true), '')::uuid,
            jsonb_build_object('kind', 'branch.description_changed'))
    ) w (happened, type, actor_id, event)
    WHERE b.id = NEW.id AND w.happened;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER write_timeline AFTER UPDATE OF merged_head, delivered_at, conflict_paths, description ON branches
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.number IS NOT NULL) EXECUTE FUNCTION write_branch_entries();

-- +goose StatementBegin
CREATE FUNCTION write_run_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' OR OLD.ended_at IS NULL THEN
        INSERT INTO timeline_entries (org_id, branch_id, type, at, actor_id, event)
        SELECT o.org_id, o.branch_id, 'action', o.at, o.actor_id, o.event FROM timeline_of_runs o WHERE o.run_id = NEW.id;
    END IF;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER write_timeline AFTER INSERT OR UPDATE OF ended_at ON job_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    WHEN (NEW.ended_at IS NOT NULL) EXECUTE FUNCTION write_run_entry();

-- +goose StatementBegin
CREATE FUNCTION write_delivery_entries() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO timeline_entries (org_id, branch_id, delivery_id, type, at, actor_id, event)
    SELECT o.org_id, o.branch_id, o.delivery_id, 'action', o.at, o.actor_id, o.event FROM timeline_of_deliveries o
    WHERE o.source_id = NEW.id AND CASE o.moment WHEN 'queued' THEN TG_OP = 'INSERT'
        WHEN 'started' THEN NEW.started_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.started_at IS NULL)
        ELSE NEW.ended_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.ended_at IS NULL) END;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER write_timeline AFTER INSERT OR UPDATE OF started_at, ended_at ON deliveries DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION write_delivery_entries();

-- +goose StatementBegin
CREATE FUNCTION write_root_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' OR OLD.ended_at IS NULL THEN
        INSERT INTO timeline_entries (org_id, delivery_id, type, at, actor_id, event)
        SELECT o.org_id, o.delivery_id, 'action', o.at, o.actor_id, o.event FROM timeline_of_roots o WHERE o.root_id = NEW.id;
    END IF;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER write_timeline AFTER INSERT OR UPDATE OF ended_at ON delivery_roots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    WHEN (NEW.ended_at IS NOT NULL) EXECUTE FUNCTION write_root_entry();

-- +goose StatementBegin
-- write_retry_entry adds, to the timeline of an environment's last failed delivery, that Cobranch tries again, and when.
CREATE FUNCTION write_retry_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO timeline_entries (org_id, delivery_id, type, at, actor_id, event)
    SELECT d.org_id, d.id, 'action', now(), NEW.target_id, jsonb_build_object('kind', 'delivery.retry_due', 'retryAt', NEW.retry_at)
    FROM deliveries d WHERE d.environment_id = NEW.id AND d.state = 'failed' ORDER BY d.number DESC LIMIT 1;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER write_timeline AFTER UPDATE OF failure_count ON environments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    WHEN (NEW.failure_count > OLD.failure_count AND NEW.retry_at IS NOT NULL) EXECUTE FUNCTION write_retry_entry();

-- +goose StatementBegin
CREATE FUNCTION write_task_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' OR OLD.started_at IS NULL THEN
        INSERT INTO timeline_entries (org_id, issue_id, type, at, actor_id, event)
        SELECT o.org_id, o.issue_id, 'action', o.at, o.actor_id, o.event FROM timeline_of_tasks o WHERE o.task_id = NEW.id;
    END IF;
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER write_timeline AFTER INSERT OR UPDATE OF started_at ON agent_tasks DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    WHEN (NEW.started_at IS NOT NULL AND NEW.issue_id IS NOT NULL) EXECUTE FUNCTION write_task_entry();

-- What happened so far. The triggers above keep other transactions from writing these tables until this one commits, so
-- each thing is either here or written by its trigger. Pushes come first, since a review finds its branches by them.
INSERT INTO timeline_entries (org_id, issue_id, branch_id, delivery_id, type, at, actor_id, event)
SELECT org_id, issue_id, branch_id, delivery_id, type, at, actor_id, event FROM timeline_of_events ORDER BY at, event_id;
INSERT INTO timeline_entries (org_id, issue_id, branch_id, type, at, actor_id, thread_id)
SELECT t.org_id, t.issue_id, t.branch_id, CASE WHEN t.sha IS NULL THEN 'message' ELSE 'review_comment' END, greatest(t.created_at, max(m.created_at)),
    t.created_by, t.id
FROM chat_threads t LEFT JOIN chat_messages m ON m.thread_id = t.id
WHERE t.conversation_id IS NULL GROUP BY t.id ORDER BY 5;
INSERT INTO timeline_entries (org_id, branch_id, type, at, actor_id, review_id)
SELECT org_id, branch_id, 'review', at, actor_id, review_id FROM timeline_of_reviews ORDER BY at;
INSERT INTO timeline_entries (org_id, branch_id, type, at, actor_id, event)
SELECT org_id, branch_id, 'action', at, actor_id, event FROM timeline_of_annotations ORDER BY at;
INSERT INTO timeline_entries (org_id, branch_id, type, at, actor_id, event)
SELECT org_id, branch_id, 'action', at, actor_id, event FROM timeline_of_branches ORDER BY at;
INSERT INTO timeline_entries (org_id, branch_id, type, at, actor_id, event)
SELECT org_id, branch_id, 'action', at, actor_id, event FROM timeline_of_runs ORDER BY at;
INSERT INTO timeline_entries (org_id, delivery_id, type, at, actor_id, event)
SELECT org_id, delivery_id, 'action', at, actor_id, event FROM timeline_of_roots ORDER BY at;
INSERT INTO timeline_entries (org_id, branch_id, delivery_id, type, at, actor_id, event)
SELECT org_id, branch_id, delivery_id, 'action', at, actor_id, event FROM timeline_of_deliveries ORDER BY at;
INSERT INTO timeline_entries (org_id, issue_id, type, at, actor_id, event)
SELECT org_id, issue_id, 'action', at, actor_id, event FROM timeline_of_tasks ORDER BY at;

-- The keys and the indexes come after the rows, which halves how long the backfill takes.
ALTER TABLE timeline_entries
    ADD UNIQUE (thread_id),
    ADD UNIQUE (review_id, branch_id),
    ADD FOREIGN KEY (org_id) REFERENCES organizations (id) ON DELETE CASCADE,
    ADD FOREIGN KEY (issue_id) REFERENCES issues (id) ON DELETE CASCADE,
    ADD FOREIGN KEY (branch_id) REFERENCES branches (id) ON DELETE CASCADE,
    ADD FOREIGN KEY (delivery_id) REFERENCES deliveries (id) ON DELETE CASCADE,
    ADD FOREIGN KEY (actor_id) REFERENCES principals (id) ON DELETE SET NULL,
    ADD FOREIGN KEY (thread_id) REFERENCES chat_threads (id) ON DELETE CASCADE,
    ADD FOREIGN KEY (review_id) REFERENCES reviews (id) ON DELETE CASCADE;
CREATE INDEX timeline_entries_issue ON timeline_entries (issue_id, at DESC, id DESC) WHERE issue_id IS NOT NULL;
CREATE INDEX timeline_entries_branch ON timeline_entries (branch_id, at DESC, id DESC) WHERE branch_id IS NOT NULL;
CREATE INDEX timeline_entries_delivery ON timeline_entries (delivery_id, at DESC, id DESC) WHERE delivery_id IS NOT NULL;
CREATE INDEX timeline_entries_actor ON timeline_entries (actor_id) WHERE actor_id IS NOT NULL;
CREATE INDEX timeline_entries_org ON timeline_entries (org_id);
CREATE INDEX timeline_entries_pushed ON timeline_entries (pushed_head) WHERE pushed_head IS NOT NULL;

SELECT isolate_organization('timeline_entries');
-- Visitors read the entries of the issues, branches and deliveries they read, but for what is hidden from them there: an
-- agent's drive and its tasks, a delivery's roots, an artifact or an issue they don't read.
SELECT open_to_visitors('timeline_entries', $$org_id = (SELECT current_org())
    AND (issue_id IN (SELECT id FROM issues) OR branch_id IN (SELECT id FROM branches) OR delivery_id IN (SELECT id FROM deliveries))
    AND (event IS NULL OR (event ->> 'kind' NOT LIKE 'issue.drive\_%' AND event ->> 'kind' NOT IN ('issue.task_started', 'delivery.root_ended')
        AND (event ->> 'kind' NOT LIKE 'issue.artifact\_%' OR (issue_id, (event ->> 'artifactID')::uuid) IN (SELECT a.issue_id, a.artifact_id FROM issue_artifacts a))
        AND (NOT event ? 'issueID' OR (event ->> 'issueID')::uuid IN (SELECT id FROM issues))))$$);

-- +goose Down
DROP TRIGGER write_timeline ON events;
DROP TRIGGER write_timeline ON chat_threads;
DROP TRIGGER write_timeline ON chat_messages;
DROP TRIGGER write_timeline ON reviews;
DROP TRIGGER write_timeline ON annotations;
DROP TRIGGER write_timeline ON branches;
DROP TRIGGER write_timeline ON job_runs;
DROP TRIGGER write_timeline ON deliveries;
DROP TRIGGER write_timeline ON delivery_roots;
DROP TRIGGER write_timeline ON environments;
DROP TRIGGER write_timeline ON agent_tasks;
DROP FUNCTION write_event_entries();
DROP FUNCTION write_thread_entry();
DROP FUNCTION raise_thread_entry();
DROP FUNCTION write_review_entries();
DROP FUNCTION write_check_entries();
DROP FUNCTION write_branch_entries();
DROP FUNCTION write_run_entry();
DROP FUNCTION write_delivery_entries();
DROP FUNCTION write_root_entry();
DROP FUNCTION write_retry_entry();
DROP FUNCTION write_task_entry();
DROP VIEW timeline_of_events, timeline_of_reviews, timeline_of_annotations, timeline_of_branches, timeline_of_runs, timeline_of_deliveries,
    timeline_of_roots, timeline_of_tasks, timeline_pushes;
DROP FUNCTION delivery_moments(deliveries);
DROP FUNCTION timeline_branch(uuid, text, timestamptz);
DROP TABLE timeline_entries;
