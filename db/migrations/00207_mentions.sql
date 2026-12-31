-- Mentions: whom a message of an issue's, a branch's or a delivery's activity mentions, so that Today tells them until
-- they open it (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/mentions.mdx, "Telling who was
-- mentioned").
-- +goose Up

-- A mention of a principal in a message, from when the message named them, and when they opened it, once they did. An
-- edit that takes the mention out, and the message's deletion, remove it.
CREATE TABLE mentions (
    principal_id uuid NOT NULL REFERENCES principals (id) ON DELETE CASCADE,
    message_id uuid NOT NULL REFERENCES chat_messages (id) ON DELETE CASCADE,
    org_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    opened_at timestamptz,
    version bigint NOT NULL DEFAULT 1,
    PRIMARY KEY (principal_id, message_id)
);
CREATE INDEX mentions_message ON mentions (message_id);
CREATE INDEX mentions_org ON mentions (org_id);

CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON mentions FOR EACH ROW EXECUTE FUNCTION audit();
CREATE TRIGGER bump_version BEFORE UPDATE ON mentions FOR EACH ROW EXECUTE FUNCTION bump_version();
CREATE TRIGGER notify_changes AFTER INSERT OR UPDATE OR DELETE ON mentions
    FOR EACH ROW EXECUTE FUNCTION notify_changes('principal_id');

SELECT isolate_organization('mentions');
SELECT close_to_visitors('mentions');
-- Whoever doesn't read a message finds nobody that it mentions: the messages' own policies say who reads it.
CREATE POLICY readers ON mentions AS RESTRICTIVE FOR SELECT TO cobranch_tenant
    USING (EXISTS (SELECT FROM chat_messages m WHERE m.id = message_id));

-- +goose Down
-- Rolling back forgets who was told of what; the audit log keeps it.
DROP TABLE mentions;
