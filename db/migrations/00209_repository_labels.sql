-- Labels belong to repositories: each starts out with the built-in ones, which its people add to, change and delete
-- (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/issues.mdx, "Labels").
-- +goose Up

-- The deferred triggers of the rows this writes would hold up its changes to their tables.
SET CONSTRAINTS ALL IMMEDIATE;
LOCK TABLE labels, issue_labels, issues IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE labels ADD COLUMN repo_id uuid REFERENCES repositories (id) ON DELETE CASCADE,
    DROP CONSTRAINT labels_color_check,
    ADD CONSTRAINT labels_color_check CHECK (color IN ('gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'pink'));
DROP INDEX labels_name;

-- A name holds no comma, which separates names in a request, and isn't none, which stands for no label. A name that
-- breaks the rule changes, and joins the label that has the changed name already.
CREATE TEMPORARY TABLE organization_labels ON COMMIT DROP AS
    SELECT id, org_id, CASE WHEN lower(n.name) IN ('none', '') THEN 'No label' ELSE n.name END AS name, color, description, created_at
    FROM labels CROSS JOIN LATERAL (SELECT trim(regexp_replace(labels.name, '\s*,\s*', ' ', 'g')) AS name) n;

-- Every repository gets the built-in labels. One of an organization's labels named as a built-in one becomes it, with
-- its color and description. Any other goes to the repositories whose issues carry it, and to none when no issue does.
INSERT INTO labels (id, org_id, repo_id, name, color, description)
    SELECT uuidv7(), r.org_id, r.id, b.name, b.color, b.description
    FROM repositories r CROSS JOIN (VALUES
        ('Bug', 'red', 'Something is wrong, or does not work'),
        ('Documentation', 'yellow', 'Pages, guides and comments'),
        ('Enhancement', 'blue', 'Something that is there, made better'),
        ('Maintenance', 'gray', 'Upkeep that its users do not see'),
        ('New feature', 'green', 'Something that could not be done before'),
        ('Performance', 'orange', 'Speed, and what it takes to run'),
        ('Security', 'pink', 'A weakness, or a guard against one'),
        ('Testing', 'teal', 'Tests, and what runs them')) AS b (name, color, description);
INSERT INTO labels (id, org_id, repo_id, name, color, description, created_at)
    SELECT DISTINCT ON (i.repo_id, lower(o.name)) uuidv7(), o.org_id, i.repo_id, o.name, o.color, o.description, o.created_at
    FROM organization_labels o JOIN issue_labels il ON il.label_id = o.id JOIN issues i ON i.id = il.issue_id
    WHERE NOT EXISTS (SELECT 1 FROM labels l WHERE l.repo_id = i.repo_id AND lower(l.name) = lower(o.name))
    ORDER BY i.repo_id, lower(o.name), o.created_at, o.id;

-- Each issue carries its repository's labels in place of the organization's, which its version counts.
INSERT INTO issue_labels (issue_id, label_id)
    SELECT DISTINCT i.id, l.id
    FROM organization_labels o JOIN issue_labels il ON il.label_id = o.id JOIN issues i ON i.id = il.issue_id
        JOIN labels l ON l.repo_id = i.repo_id AND lower(l.name) = lower(o.name);
UPDATE issues SET version = version WHERE id IN (SELECT issue_id FROM issue_labels);

-- A saved view names the labels it filters by, whichever repository they are of.
UPDATE issue_views v SET definition = jsonb_set(v.definition, '{filter,conditions}', (
    SELECT jsonb_agg(CASE WHEN c ->> 'property' <> 'labels' OR jsonb_typeof(c -> 'values') IS DISTINCT FROM 'array' THEN c
                     ELSE c || jsonb_build_object('values', (SELECT coalesce(jsonb_agg(coalesce(o.name, value) ORDER BY m), '[]')
                         FROM jsonb_array_elements_text(c -> 'values') WITH ORDINALITY AS y (value, m) LEFT JOIN organization_labels o ON o.id::text = value)) END ORDER BY n)
    FROM jsonb_array_elements(v.definition -> 'filter' -> 'conditions') WITH ORDINALITY AS x (c, n)))
WHERE v.definition -> 'filter' -> 'conditions' @> '[{"property": "labels"}]';

DELETE FROM labels WHERE repo_id IS NULL;
ALTER TABLE labels ALTER COLUMN repo_id SET NOT NULL;
CREATE UNIQUE INDEX labels_name ON labels (repo_id, lower(name));
CREATE INDEX labels_organization ON labels (org_id, lower(name));

-- issue_values as 00189 has it, but an issue's labels are their names, in lower case, beside their IDs.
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
        WHEN 'labels' THEN RETURN ARRAY(SELECT unnest(ARRAY[l.id::text, lower(l.name)]) FROM issue_labels il JOIN labels l ON l.id = il.label_id WHERE il.issue_id = i.id);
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

-- issue_groups as 00174 has it, but the labels of one name make one group, whichever repositories they are of. Its
-- value is the name in lower case.
CREATE OR REPLACE FUNCTION issue_groups(i issues, property text, repos uuid[], issue_repos uuid[] DEFAULT '{}') RETURNS TABLE (value text, rank text) LANGUAGE sql STABLE AS $$
    SELECT lower(l.name), lower(l.name) FROM issue_labels il JOIN labels l ON l.id = il.label_id
    WHERE property = 'labels' AND il.issue_id = i.id
    UNION ALL
    SELECT 'none', NULL WHERE property = 'labels' AND NOT EXISTS (SELECT 1 FROM issue_labels il WHERE il.issue_id = i.id)
    UNION ALL
    SELECT coalesce((issue_values(i, property, repos, issue_repos))[1], 'none'),
           CASE property WHEN 'priority' THEN nullif(i.priority, 0)::text ELSE issue_sort_key(i, property, repos, issue_repos) END
    WHERE property NOT IN ('labels', '')
    UNION ALL
    SELECT '', NULL WHERE property = ''
$$;

-- issue_group_info as 00174 has it, but a group of labels names one of them: the listed repository's if it has one,
-- and otherwise the oldest of those in issue_repos, repositories and single issues.
DROP FUNCTION issue_group_info(text, text, uuid);
CREATE FUNCTION issue_group_info(property text, value text, org_id uuid, issue_repos uuid[], listed_repo_id uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN value IS NULL OR value = 'none' THEN NULL
        WHEN property IN ('assignee', 'creator') THEN
            (SELECT jsonb_build_object('id', p.id, 'display_name', p.display_name, 'username', p.username, 'kind', p.kind)
             FROM principals p WHERE p.id = value::uuid)
        WHEN property = 'labels' THEN
            (SELECT jsonb_build_object('id', l.id, 'name', l.name, 'color', l.color)
             FROM labels l WHERE l.org_id = issue_group_info.org_id AND lower(l.name) = value
               AND (issue_repos IS NULL OR l.repo_id = ANY (issue_repos)
                    OR EXISTS (SELECT 1 FROM issues i WHERE i.id = ANY (issue_repos) AND i.repo_id = l.repo_id))
             ORDER BY l.repo_id IS DISTINCT FROM listed_repo_id, l.created_at, l.id LIMIT 1)
        WHEN property = 'repository' THEN
            (SELECT jsonb_build_object('id', r.id, 'slug', r.slug, 'name', r.name) FROM repositories r WHERE r.id = value::uuid)
        WHEN property = 'epic' THEN
            (SELECT jsonb_build_object('id', e.id, 'number', e.number, 'title', e.title, 'status', e.status, 'key', o.issue_key)
             FROM issues e JOIN organizations o ON o.id = e.org_id WHERE e.org_id = issue_group_info.org_id AND e.number = value::integer)
    END
$$;

-- +goose Down
-- Rolling back gives each organization one label of each name that an issue carries, in the five colors, and forgets the
-- others. The audit log keeps them.
SET CONSTRAINTS ALL IMMEDIATE;
LOCK TABLE labels, issue_labels, issues IN SHARE ROW EXCLUSIVE MODE;
DROP INDEX labels_name;
DROP INDEX labels_organization;
CREATE TEMPORARY TABLE merged_labels ON COMMIT DROP AS
    SELECT l.id, first_value(l.id) OVER (PARTITION BY l.org_id, lower(l.name) ORDER BY l.created_at, l.id) AS kept_id, l.org_id, l.name
    FROM labels l WHERE EXISTS (SELECT 1 FROM issue_labels il WHERE il.label_id = l.id);
INSERT INTO issue_labels (issue_id, label_id)
    SELECT il.issue_id, m.kept_id FROM issue_labels il JOIN merged_labels m ON m.id = il.label_id ON CONFLICT DO NOTHING;
UPDATE issues SET version = version WHERE id IN (SELECT issue_id FROM issue_labels);
UPDATE issue_views v SET definition = jsonb_set(v.definition, '{filter,conditions}', (
    SELECT jsonb_agg(CASE WHEN c ->> 'property' <> 'labels' OR jsonb_typeof(c -> 'values') IS DISTINCT FROM 'array' THEN c
                     ELSE c || jsonb_build_object('values', (SELECT coalesce(jsonb_agg(value ORDER BY m), '[]') FROM (
                         SELECT coalesce((SELECT o.kept_id::text FROM merged_labels o WHERE o.org_id = v.org_id AND lower(o.name) = lower(y.value) LIMIT 1),
                                         CASE WHEN y.value = 'none' OR y.value ~ '^[0-9a-f]{8}-' THEN y.value ELSE gen_random_uuid()::text END) AS value, y.m
                         FROM jsonb_array_elements_text(c -> 'values') WITH ORDINALITY AS y (value, m)) z)) END ORDER BY n)
    FROM jsonb_array_elements(v.definition -> 'filter' -> 'conditions') WITH ORDINALITY AS x (c, n)))
WHERE v.definition -> 'filter' -> 'conditions' @> '[{"property": "labels"}]';
DELETE FROM labels WHERE id NOT IN (SELECT kept_id FROM merged_labels);
UPDATE labels SET color = CASE color WHEN 'orange' THEN 'yellow' WHEN 'teal' THEN 'green' ELSE 'red' END WHERE color IN ('orange', 'teal', 'pink');
ALTER TABLE labels DROP COLUMN repo_id,
    DROP CONSTRAINT labels_color_check,
    ADD CONSTRAINT labels_color_check CHECK (color IN ('gray', 'blue', 'green', 'yellow', 'red'));
CREATE UNIQUE INDEX labels_name ON labels (org_id, lower(name));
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
CREATE OR REPLACE FUNCTION issue_groups(i issues, property text, repos uuid[], issue_repos uuid[] DEFAULT '{}') RETURNS TABLE (value text, rank text) LANGUAGE sql STABLE AS $$
    SELECT l.id::text, lower(l.name) FROM issue_labels il JOIN labels l ON l.id = il.label_id
    WHERE property = 'labels' AND il.issue_id = i.id
    UNION ALL
    SELECT 'none', NULL WHERE property = 'labels' AND NOT EXISTS (SELECT 1 FROM issue_labels il WHERE il.issue_id = i.id)
    UNION ALL
    SELECT coalesce((issue_values(i, property, repos, issue_repos))[1], 'none'),
           CASE property WHEN 'priority' THEN nullif(i.priority, 0)::text ELSE issue_sort_key(i, property, repos, issue_repos) END
    WHERE property NOT IN ('labels', '')
    UNION ALL
    SELECT '', NULL WHERE property = ''
$$;
DROP FUNCTION issue_group_info(text, text, uuid, uuid[], uuid);
CREATE FUNCTION issue_group_info(property text, value text, org_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN value IS NULL OR value = 'none' THEN NULL
        WHEN property IN ('assignee', 'creator') THEN
            (SELECT jsonb_build_object('id', p.id, 'display_name', p.display_name, 'username', p.username, 'kind', p.kind)
             FROM principals p WHERE p.id = value::uuid)
        WHEN property = 'labels' THEN
            (SELECT jsonb_build_object('id', l.id, 'name', l.name, 'color', l.color) FROM labels l WHERE l.id = value::uuid)
        WHEN property = 'repository' THEN
            (SELECT jsonb_build_object('id', r.id, 'slug', r.slug, 'name', r.name) FROM repositories r WHERE r.id = value::uuid)
        WHEN property = 'epic' THEN
            (SELECT jsonb_build_object('id', e.id, 'number', e.number, 'title', e.title, 'status', e.status, 'key', o.issue_key)
             FROM issues e JOIN organizations o ON o.id = e.org_id WHERE e.org_id = issue_group_info.org_id AND e.number = value::integer)
    END
$$;
