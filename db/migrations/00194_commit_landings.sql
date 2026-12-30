-- The push that brought each commit into main, by which a commit names the merge behind it: the branch, who approved it
-- and since when it is live (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/branch-archiving.mdx,
-- "How a commit came into main"). The branch that first held a commit can't say so: another branch may have merged it, and
-- a branch rewritten before its merge holds commits that never came to main.

-- +goose Up
-- landing_push_id is that push; NULL for a commit that main doesn't hold.
-- Its index leaves those out, or land_commits would read them all through it at every push of main.
ALTER TABLE commits ADD COLUMN landing_push_id uuid REFERENCES pushes (id) ON DELETE SET NULL;
CREATE INDEX commits_landing_push ON commits (landing_push_id) WHERE landing_push_id IS NOT NULL;

-- land_commits records that push moved main of repository repo from old_tip to new_tip, and so brought it each commit that
-- new_tip reaches and main didn't hold. Where new_tip no longer reaches old_tip, main was rewritten: what it lost has
-- landed no more. Going fast-forward, old_tip is a parent of a commit that lands, since what lands stops at what main
-- held, all of which old_tip reaches.
-- +goose StatementBegin
CREATE FUNCTION land_commits(repo uuid, old_tip text, new_tip text, push uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    rewritten boolean;
BEGIN
    WITH RECURSIVE landing (sha, parents) AS (
        SELECT c.sha, c.parents FROM commits c WHERE c.repo_id = repo AND c.sha = new_tip AND c.landing_push_id IS NULL
        UNION
        SELECT c.sha, c.parents FROM landing l JOIN commits c ON c.repo_id = repo AND c.sha = ANY (l.parents) AND c.landing_push_id IS NULL
    ), landed AS (
        UPDATE commits c SET landing_push_id = push FROM landing l WHERE c.repo_id = repo AND c.sha = l.sha RETURNING l.parents
    )
    SELECT old_tip <> repeat('0', 40) AND NOT EXISTS (SELECT 1 FROM landed WHERE old_tip = ANY (landed.parents)) INTO rewritten;
    IF rewritten THEN
        WITH RECURSIVE held (sha, parents) AS (
            SELECT c.sha, c.parents FROM commits c WHERE c.repo_id = repo AND c.sha = new_tip
            UNION
            SELECT c.sha, c.parents FROM held h JOIN commits c ON c.repo_id = repo AND c.sha = ANY (h.parents)
        )
        UPDATE commits c SET landing_push_id = NULL
        WHERE c.repo_id = repo AND c.landing_push_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM held h WHERE h.sha = c.sha);
    END IF;
END
$$;
-- +goose StatementEnd

-- Each push lands its commits as its transaction commits, which has written them by then. A trigger does it, so that a
-- push that a Git server of the release before records, while the new ones roll out, lands too.
-- +goose StatementBegin
CREATE FUNCTION land_push() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM land_commits(NEW.repo_id, u.u ->> 'old', u.u ->> 'new', NEW.id)
    FROM jsonb_array_elements(NEW.ref_updates) AS u (u)
    WHERE u.u ->> 'name' = 'refs/heads/main';
    RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER commits_land AFTER INSERT ON pushes DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION land_push();

-- The pushes recorded so far land their commits in the order main took them.
-- +goose StatementBegin
DO $$
DECLARE
    move record;
BEGIN
    FOR move IN
        SELECT p.repo_id, u.u ->> 'old' AS old_tip, u.u ->> 'new' AS new_tip, p.id
        FROM pushes p CROSS JOIN LATERAL jsonb_array_elements(p.ref_updates) AS u (u)
        WHERE u.u ->> 'name' = 'refs/heads/main'
        ORDER BY p.repo_id, p.committed_at, p.id
    LOOP
        PERFORM land_commits(move.repo_id, move.old_tip, move.new_tip, move.id);
    END LOOP;
END
$$;
-- +goose StatementEnd

-- +goose Down
DROP TRIGGER commits_land ON pushes;
DROP FUNCTION land_push;
DROP FUNCTION land_commits;
DROP INDEX commits_landing_push;
ALTER TABLE commits DROP COLUMN landing_push_id;
