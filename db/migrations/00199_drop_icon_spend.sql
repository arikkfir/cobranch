-- +goose Up

-- The release that renamed icon_spend to repository_spend (00197) kept a view of the old name, and a default purpose, for
-- the pods of the release before it. None of those runs any more.
DROP VIEW icon_spend;
ALTER TABLE repository_spend ALTER COLUMN purpose DROP DEFAULT;

-- +goose Down
ALTER TABLE repository_spend ALTER COLUMN purpose SET DEFAULT 'icon';
CREATE VIEW icon_spend WITH (security_invoker = true) AS
    SELECT id, org_id, repo_id, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost, created_at
    FROM repository_spend;
