-- OrganizationLabels lists the labels of an organization's repositories by name, whatever its case, or those of repo_id
-- alone. Each comes with how many issues carry it. With issue_scope_ids, repositories and single issues, only the labels
-- of those repositories and of those issues' come, and only the issues of the scopes count.
-- name: OrganizationLabels :many
SELECT sqlc.embed(l), (SELECT count(*) FROM issue_labels il JOIN issues i ON i.id = il.issue_id WHERE il.label_id = l.id
    AND (sqlc.narg(issue_scope_ids)::uuid[] IS NULL OR i.repo_id = ANY (sqlc.narg(issue_scope_ids)::uuid[]) OR i.id = ANY (sqlc.narg(issue_scope_ids)::uuid[]))) AS issues
FROM labels l
WHERE l.org_id = @org_id
  AND (sqlc.narg(repo_id)::uuid IS NULL OR l.repo_id = sqlc.narg(repo_id)::uuid)
  AND (sqlc.narg(issue_scope_ids)::uuid[] IS NULL OR l.repo_id = ANY (sqlc.narg(issue_scope_ids)::uuid[])
       OR l.repo_id IN (SELECT i.repo_id FROM issues i WHERE i.id = ANY (sqlc.narg(issue_scope_ids)::uuid[])))
ORDER BY lower(l.name), l.repo_id;

-- LabelByID finds one label of an organization's repositories, as OrganizationLabels answers it.
-- name: LabelByID :one
SELECT sqlc.embed(l), (SELECT count(*) FROM issue_labels il JOIN issues i ON i.id = il.issue_id WHERE il.label_id = l.id
    AND (sqlc.narg(issue_scope_ids)::uuid[] IS NULL OR i.repo_id = ANY (sqlc.narg(issue_scope_ids)::uuid[]) OR i.id = ANY (sqlc.narg(issue_scope_ids)::uuid[]))) AS issues
FROM labels l
WHERE l.org_id = @org_id AND l.id = @id
  AND (sqlc.narg(issue_scope_ids)::uuid[] IS NULL OR l.repo_id = ANY (sqlc.narg(issue_scope_ids)::uuid[])
       OR l.repo_id IN (SELECT i.repo_id FROM issues i WHERE i.id = ANY (sqlc.narg(issue_scope_ids)::uuid[])));

-- RepositoryLabelsOf finds those of the IDs that are a repository's labels.
-- name: RepositoryLabelsOf :many
SELECT id, name, color FROM labels WHERE org_id = @org_id AND repo_id = @repo_id AND id = ANY (@ids::uuid[]) ORDER BY lower(name);

-- RepositoryLabelsNamedAs finds a repository's labels that have the names of the labels of the IDs, whichever
-- repository those are of.
-- name: RepositoryLabelsNamedAs :many
SELECT l.id, l.name, l.color FROM labels l
WHERE l.org_id = @org_id AND l.repo_id = @repo_id AND lower(l.name) IN (SELECT lower(o.name) FROM labels o WHERE o.org_id = @org_id AND o.id = ANY (@ids::uuid[]))
ORDER BY lower(l.name);

-- name: InsertLabel :exec
INSERT INTO labels (id, org_id, repo_id, name, color, description, created_at, updated_at)
VALUES (@id, @org_id, @repo_id, @name, @color, @description, @created_at, @created_at);

-- UpdateLabel writes a label's fields over the version it was read at: no row when it is at another now.
-- name: UpdateLabel :one
UPDATE labels SET name = @name, color = @color, description = @description, updated_at = now()
WHERE id = @id AND version = @version
RETURNING version, updated_at;

-- DeleteLabel deletes a label at the version it was read at, and so takes it off its issues: no row when it is at
-- another now.
-- name: DeleteLabel :execrows
DELETE FROM labels WHERE id = @id AND version = @version;

-- RenewLabelledIssues counts a change on every issue that carries the label, which shows its name and colour, so
-- that their ETags change with them.
-- name: RenewLabelledIssues :exec
UPDATE issues SET version = version WHERE id IN (SELECT issue_id FROM issue_labels WHERE label_id = @label_id);

-- LabelIssue puts the labels on an issue, those of its repository alone; those it carries already stay.
-- name: LabelIssue :exec
INSERT INTO issue_labels (issue_id, label_id)
SELECT i.id, l.id FROM issues i JOIN labels l ON l.repo_id = i.repo_id WHERE i.id = @issue_id AND l.id = ANY (@label_ids::uuid[])
ON CONFLICT DO NOTHING;

-- UnlabelIssue takes every label but those named off an issue.
-- name: UnlabelIssue :exec
DELETE FROM issue_labels WHERE issue_id = @issue_id AND NOT (label_id = ANY (@label_ids::uuid[]));
