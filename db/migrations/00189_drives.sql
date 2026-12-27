-- Drives: an agent assigned an issue writes a plan, waits for a person's yes and works
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/issues.mdx, "Agents").
-- +goose Up

INSERT INTO task_kinds (kind) VALUES ('plan') ON CONFLICT DO NOTHING;

-- One agent's work on one issue, from the assignment until the issue closes or leaves the agent. needs says what it
-- waits for a person to do, while it does. A pause leaves the state as it is.
CREATE TABLE drives (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    issue_id uuid NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
    agent_id uuid NOT NULL REFERENCES agents (principal_id) ON DELETE CASCADE,
    assigned_by uuid REFERENCES principals (id) ON DELETE SET NULL,
    state text NOT NULL CHECK (state IN ('planning', 'needs_you', 'working', 'asleep', 'ended')),
    needs text CHECK (needs IN ('approval', 'answer', 'resume')),
    paused_at timestamptz,
    paused_by uuid REFERENCES principals (id) ON DELETE SET NULL,
    ended_at timestamptz,
    end_reason text CHECK (end_reason IN ('reassigned', 'issue_closed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    version bigint NOT NULL DEFAULT 1,
    CHECK ((state = 'needs_you') = (needs IS NOT NULL)),
    CHECK ((state = 'ended') = (ended_at IS NOT NULL)),
    CHECK ((state = 'ended') = (end_reason IS NOT NULL)),
    CHECK (state <> 'ended' OR paused_at IS NULL)
);
-- An issue has one drive at a time.
CREATE UNIQUE INDEX drives_live ON drives (issue_id) WHERE state <> 'ended';
CREATE INDEX drives_issue ON drives (issue_id, created_at);
CREATE INDEX drives_org ON drives (org_id);
CREATE INDEX drives_agent ON drives (agent_id);
CREATE INDEX drives_assigned_by ON drives (assigned_by) WHERE assigned_by IS NOT NULL;
CREATE INDEX drives_paused_by ON drives (paused_by) WHERE paused_by IS NOT NULL;

ALTER TABLE agent_tasks ADD COLUMN drive_id uuid REFERENCES drives (id) ON DELETE SET NULL;
CREATE INDEX agent_tasks_drive ON agent_tasks (drive_id, number) WHERE drive_id IS NOT NULL;

-- The plans of a drive, each a message of the issue's chat, which holds what it says. reply_id is the message that asks
-- for changes to it.
CREATE TABLE drive_plans (
    drive_id uuid NOT NULL REFERENCES drives (id) ON DELETE CASCADE,
    number integer NOT NULL CHECK (number > 0),
    org_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    message_id uuid NOT NULL UNIQUE REFERENCES chat_messages (id) ON DELETE CASCADE,
    task_id uuid REFERENCES agent_tasks (id) ON DELETE SET NULL,
    state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'approved', 'changes_asked', 'replaced', 'closed')),
    answered_by uuid REFERENCES principals (id) ON DELETE SET NULL,
    answered_at timestamptz,
    reply_id uuid REFERENCES chat_messages (id) ON DELETE SET NULL,
    posted_at timestamptz NOT NULL DEFAULT now(),
    version bigint NOT NULL DEFAULT 1,
    PRIMARY KEY (drive_id, number),
    CHECK ((state IN ('approved', 'changes_asked')) = (answered_at IS NOT NULL))
);
-- A drive has one plan that waits at a time.
CREATE UNIQUE INDEX drive_plans_waiting ON drive_plans (drive_id) WHERE state = 'waiting';
CREATE INDEX drive_plans_org ON drive_plans (org_id);
CREATE INDEX drive_plans_task ON drive_plans (task_id) WHERE task_id IS NOT NULL;
CREATE INDEX drive_plans_answered_by ON drive_plans (answered_by) WHERE answered_by IS NOT NULL;
CREATE INDEX drive_plans_reply ON drive_plans (reply_id) WHERE reply_id IS NOT NULL;

CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON drives FOR EACH ROW EXECUTE FUNCTION audit();
CREATE TRIGGER bump_version BEFORE UPDATE ON drives FOR EACH ROW EXECUTE FUNCTION bump_version();
CREATE TRIGGER notify_changes AFTER INSERT OR UPDATE OR DELETE ON drives
    FOR EACH ROW EXECUTE FUNCTION notify_changes('org_id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON drive_plans FOR EACH ROW EXECUTE FUNCTION audit();
CREATE TRIGGER bump_version BEFORE UPDATE ON drive_plans FOR EACH ROW EXECUTE FUNCTION bump_version();

-- +goose StatementBegin
-- issue_agent_state is where the agent that works on an issue stands, paused over any state, for the lists' property
-- agent. It is null for an issue no agent works on, and for a visitor, whose role reads no agent's work.
CREATE FUNCTION issue_agent_state(issue uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
BEGIN
    IF NOT has_table_privilege('drives', 'SELECT') THEN
        RETURN NULL;
    END IF;
    RETURN (SELECT CASE WHEN d.paused_at IS NOT NULL THEN 'paused' ELSE d.state END FROM drives d WHERE d.issue_id = issue AND d.state <> 'ended');
END
$$;
-- +goose StatementEnd

-- issue_values and issue_sort_key as 00185 has them, with property agent.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION issue_values(i issues, property text, repos uuid[], issue_repos uuid[]) RETURNS text[] LANGUAGE plpgsql STABLE AS $$
BEGIN
    CASE property
        WHEN 'identifier' THEN RETURN ARRAY[i.number::text];
        WHEN 'kind' THEN RETURN ARRAY[i.kind];
        WHEN 'epic' THEN RETURN ARRAY(SELECT e.number::text FROM issues e WHERE e.id = i.epic_id AND (issue_repos IS NULL OR e.repo_id = ANY (issue_repos) OR e.id = ANY (issue_repos)));
        WHEN 'status' THEN RETURN ARRAY[i.status];
        WHEN 'priority' THEN RETURN CASE WHEN i.priority > 0 THEN ARRAY[(ARRAY['urgent', 'high', 'medium', 'low'])[i.priority]] ELSE '{}' END;
        WHEN 'estimate' THEN RETURN CASE WHEN i.estimate IS NOT NULL THEN ARRAY[i.estimate] ELSE '{}' END;
        WHEN 'assignee' THEN RETURN CASE WHEN i.assignee_id IS NOT NULL THEN ARRAY[i.assignee_id::text] ELSE '{}' END;
        WHEN 'agent' THEN RETURN array_remove(ARRAY[issue_agent_state(i.id)], NULL);
        WHEN 'creator' THEN RETURN CASE WHEN i.created_by IS NOT NULL THEN ARRAY[i.created_by::text] ELSE '{}' END;
        WHEN 'repository' THEN RETURN CASE WHEN i.repo_id = ANY (repos) THEN ARRAY[i.repo_id::text] ELSE '{}' END;
        WHEN 'labels' THEN RETURN ARRAY(SELECT il.label_id::text FROM issue_labels il WHERE il.issue_id = i.id);
        WHEN 'branches' THEN RETURN ARRAY(SELECT b.id::text FROM branch_issues bl JOIN branches b ON b.id = bl.branch_id
                                          WHERE bl.issue_id = i.id AND NOT bl.unlinked AND b.repo_id = ANY (repos));
        WHEN 'relations' THEN RETURN ARRAY(SELECT o.id::text FROM issues o
                                           WHERE o.id IN (SELECT ir.to_issue_id FROM issue_relations ir WHERE ir.from_issue_id = i.id
                                                          UNION ALL SELECT ir.from_issue_id FROM issue_relations ir WHERE ir.to_issue_id = i.id)
                                             AND (issue_repos IS NULL OR o.repo_id = ANY (issue_repos) OR o.id = ANY (issue_repos)));
        WHEN 'closed' THEN RETURN CASE WHEN i.closed_at IS NOT NULL THEN ARRAY['closed'] ELSE '{}' END;
        ELSE RETURN '{}';
    END CASE;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION issue_sort_key(i issues, property text, repos uuid[], issue_repos uuid[] DEFAULT '{}') RETURNS text LANGUAGE plpgsql STABLE AS $$
BEGIN
    CASE property
        WHEN 'identifier' THEN RETURN lpad(i.number::text, 10, '0');
        WHEN 'title' THEN RETURN lower(i.title);
        WHEN 'status' THEN RETURN lpad(array_position(ARRAY['backlog', 'todo', 'in_progress', 'blocked', 'in_review', 'merged', 'delivered', 'canceled', 'duplicate'], i.status)::text, 2, '0');
        WHEN 'priority' THEN RETURN nullif(5 - i.priority, 5)::text;
        WHEN 'estimate' THEN RETURN array_position(ARRAY['xs', 's', 'm', 'l', 'xl'], i.estimate)::text;
        WHEN 'assignee' THEN RETURN (SELECT lower(p.display_name) FROM principals p WHERE p.id = i.assignee_id);
        WHEN 'agent' THEN RETURN array_position(ARRAY['needs_you', 'planning', 'working', 'asleep', 'paused'], issue_agent_state(i.id))::text;
        WHEN 'creator' THEN RETURN (SELECT lower(p.display_name) FROM principals p WHERE p.id = i.created_by);
        WHEN 'repository' THEN RETURN (SELECT lower(r.name) FROM repositories r WHERE r.id = i.repo_id AND r.id = ANY (repos));
        WHEN 'epic' THEN RETURN (SELECT lower(e.title) FROM issues e WHERE e.id = i.epic_id AND (issue_repos IS NULL OR e.repo_id = ANY (issue_repos) OR e.id = ANY (issue_repos)));
        WHEN 'created' THEN RETURN to_char(i.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US');
        WHEN 'updated' THEN RETURN to_char(i.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US');
        WHEN 'closed' THEN RETURN to_char(i.closed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US');
        ELSE RETURN NULL;
    END CASE;
END
$$;
-- +goose StatementEnd

-- What happens to a drive is an event of its issue, which visitors don't read, as they read no agent's work. It is
-- issue.changed for webhooks, with actions drive_needs_you, drive_approved, drive_changes_asked, drive_paused and
-- drive_resumed.
ALTER POLICY public ON events USING (org_id = (SELECT current_org()) AND (
    (kind LIKE 'issue.%' AND kind NOT LIKE 'issue.drive\_%' AND subject_id IN (SELECT id FROM issues)
        AND (kind NOT LIKE 'issue.artifact\_%' OR (subject_id, (details ->> 'artifactID')::uuid) IN (SELECT issue_id, artifact_id FROM issue_artifacts)))
    OR (kind LIKE 'chat.%' AND (subject_id IN (SELECT id FROM branches) OR subject_id IN (SELECT id FROM issues)))));
DROP TRIGGER queue_webhooks ON events;
CREATE TRIGGER queue_webhooks AFTER INSERT ON events FOR EACH ROW
    WHEN (NEW.org_id IS NOT NULL AND NEW.kind IN ('repo.pushed', 'review.submitted', 'chat.message.posted', 'chat.thread.started',
        'issue.created', 'issue.changed', 'issue.deleted', 'issue.branch_linked', 'issue.branch_unlinked',
        'issue.relation_added', 'issue.relation_removed', 'issue.imported',
        'issue.artifact_added', 'issue.artifact_opened', 'issue.artifact_closed', 'issue.artifact_removed',
        'issue.drive_needs_you', 'issue.drive_approved', 'issue.drive_changes_asked', 'issue.drive_paused', 'issue.drive_resumed'))
    EXECUTE FUNCTION queue_event_webhooks();

SELECT isolate_organization('drives');
SELECT close_to_visitors('drives');
SELECT isolate_organization('drive_plans');
SELECT close_to_visitors('drive_plans');

-- +goose Down
-- Rolling back forgets every drive, its planning tasks and its events: the audit log keeps them, and the plans stay
-- messages of their issues' chats. The saved views forget the property.
UPDATE issue_views v SET definition = v.definition || jsonb_build_object(
    'groupBy', coalesce(v.definition -> 'groupBy', '[]') - 'agent',
    'sort', coalesce(v.definition -> 'sort', '[]') - 'agent' - '-agent',
    'properties', coalesce(v.definition -> 'properties', '[]') - 'agent',
    'filter', coalesce(v.definition -> 'filter', '{}') || jsonb_build_object('conditions', (
        SELECT coalesce(jsonb_agg(c ORDER BY n), '[]') FROM jsonb_array_elements(coalesce(v.definition -> 'filter' -> 'conditions', '[]')) WITH ORDINALITY AS x (c, n)
        WHERE c ->> 'property' <> 'agent')))
WHERE v.definition::text LIKE '%"agent"%' OR v.definition::text LIKE '%"-agent"%';
DROP TRIGGER queue_webhooks ON events;
CREATE TRIGGER queue_webhooks AFTER INSERT ON events FOR EACH ROW
    WHEN (NEW.org_id IS NOT NULL AND NEW.kind IN ('repo.pushed', 'review.submitted', 'chat.message.posted', 'chat.thread.started',
        'issue.created', 'issue.changed', 'issue.deleted', 'issue.branch_linked', 'issue.branch_unlinked',
        'issue.relation_added', 'issue.relation_removed', 'issue.imported',
        'issue.artifact_added', 'issue.artifact_opened', 'issue.artifact_closed', 'issue.artifact_removed'))
    EXECUTE FUNCTION queue_event_webhooks();
ALTER POLICY public ON events USING (org_id = (SELECT current_org()) AND (
    (kind LIKE 'issue.%' AND subject_id IN (SELECT id FROM issues)
        AND (kind NOT LIKE 'issue.artifact\_%' OR (subject_id, (details ->> 'artifactID')::uuid) IN (SELECT issue_id, artifact_id FROM issue_artifacts)))
    OR (kind LIKE 'chat.%' AND (subject_id IN (SELECT id FROM branches) OR subject_id IN (SELECT id FROM issues)))));
DELETE FROM events WHERE kind LIKE 'issue.drive\_%';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION issue_sort_key(i issues, property text, repos uuid[], issue_repos uuid[] DEFAULT '{}') RETURNS text LANGUAGE plpgsql STABLE AS $$
BEGIN
    CASE property
        WHEN 'identifier' THEN RETURN lpad(i.number::text, 10, '0');
        WHEN 'title' THEN RETURN lower(i.title);
        WHEN 'status' THEN RETURN lpad(array_position(ARRAY['backlog', 'todo', 'in_progress', 'blocked', 'in_review', 'merged', 'delivered', 'canceled', 'duplicate'], i.status)::text, 2, '0');
        WHEN 'priority' THEN RETURN nullif(5 - i.priority, 5)::text;
        WHEN 'estimate' THEN RETURN array_position(ARRAY['xs', 's', 'm', 'l', 'xl'], i.estimate)::text;
        WHEN 'assignee' THEN RETURN (SELECT lower(p.display_name) FROM principals p WHERE p.id = i.assignee_id);
        WHEN 'creator' THEN RETURN (SELECT lower(p.display_name) FROM principals p WHERE p.id = i.created_by);
        WHEN 'repository' THEN RETURN (SELECT lower(r.name) FROM repositories r WHERE r.id = i.repo_id AND r.id = ANY (repos));
        WHEN 'epic' THEN RETURN (SELECT lower(e.title) FROM issues e WHERE e.id = i.epic_id AND (issue_repos IS NULL OR e.repo_id = ANY (issue_repos) OR e.id = ANY (issue_repos)));
        WHEN 'created' THEN RETURN to_char(i.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US');
        WHEN 'updated' THEN RETURN to_char(i.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US');
        WHEN 'closed' THEN RETURN to_char(i.closed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US');
        ELSE RETURN NULL;
    END CASE;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION issue_values(i issues, property text, repos uuid[], issue_repos uuid[]) RETURNS text[] LANGUAGE plpgsql STABLE AS $$
BEGIN
    CASE property
        WHEN 'identifier' THEN RETURN ARRAY[i.number::text];
        WHEN 'kind' THEN RETURN ARRAY[i.kind];
        WHEN 'epic' THEN RETURN ARRAY(SELECT e.number::text FROM issues e WHERE e.id = i.epic_id AND (issue_repos IS NULL OR e.repo_id = ANY (issue_repos) OR e.id = ANY (issue_repos)));
        WHEN 'status' THEN RETURN ARRAY[i.status];
        WHEN 'priority' THEN RETURN CASE WHEN i.priority > 0 THEN ARRAY[(ARRAY['urgent', 'high', 'medium', 'low'])[i.priority]] ELSE '{}' END;
        WHEN 'estimate' THEN RETURN CASE WHEN i.estimate IS NOT NULL THEN ARRAY[i.estimate] ELSE '{}' END;
        WHEN 'assignee' THEN RETURN CASE WHEN i.assignee_id IS NOT NULL THEN ARRAY[i.assignee_id::text] ELSE '{}' END;
        WHEN 'creator' THEN RETURN CASE WHEN i.created_by IS NOT NULL THEN ARRAY[i.created_by::text] ELSE '{}' END;
        WHEN 'repository' THEN RETURN CASE WHEN i.repo_id = ANY (repos) THEN ARRAY[i.repo_id::text] ELSE '{}' END;
        WHEN 'labels' THEN RETURN ARRAY(SELECT il.label_id::text FROM issue_labels il WHERE il.issue_id = i.id);
        WHEN 'branches' THEN RETURN ARRAY(SELECT b.id::text FROM branch_issues bl JOIN branches b ON b.id = bl.branch_id
                                          WHERE bl.issue_id = i.id AND NOT bl.unlinked AND b.repo_id = ANY (repos));
        WHEN 'relations' THEN RETURN ARRAY(SELECT o.id::text FROM issues o
                                           WHERE o.id IN (SELECT ir.to_issue_id FROM issue_relations ir WHERE ir.from_issue_id = i.id
                                                          UNION ALL SELECT ir.from_issue_id FROM issue_relations ir WHERE ir.to_issue_id = i.id)
                                             AND (issue_repos IS NULL OR o.repo_id = ANY (issue_repos) OR o.id = ANY (issue_repos)));
        WHEN 'closed' THEN RETURN CASE WHEN i.closed_at IS NOT NULL THEN ARRAY['closed'] ELSE '{}' END;
        ELSE RETURN '{}';
    END CASE;
END
$$;
-- +goose StatementEnd
DROP FUNCTION issue_agent_state(uuid);
DROP TABLE drive_plans;
DROP INDEX agent_tasks_drive;
ALTER TABLE agent_tasks DROP COLUMN drive_id;
DROP TABLE drives;
DELETE FROM agent_tasks WHERE kind = 'plan';
DELETE FROM task_kinds WHERE kind = 'plan';
