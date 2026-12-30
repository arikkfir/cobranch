package postgres

import (
	"context"
	"reflect"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/overview"
)

// settingsStep changes what an organization's settings hold, and says how that changes their counts.
type settingsStep struct {
	name string
	// change is the statement that makes the change, over args.
	change string
	args   []any
	// moved gives the counts what the change adds and takes; nil for a change that none of them counts.
	moved func(c *overview.SettingsCounts)
}

// TestSettingsCounts checks what each count of an organization's settings counts and what it leaves out, one change
// after the other.
func TestSettingsCounts(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	f.created(t, "Ranger")
	s := NewOverviewStore(f.pool)
	ctx := context.Background()
	want, err := s.SettingsCounts(ctx, f.acme.ID)
	if err != nil {
		t.Fatalf("SettingsCounts() error = %v", err)
	}
	// Acme starts with its people, its built-in roles and two agents, and nothing else.
	invitationCount, joinRequestCount := int64(0), int64(0)
	start := overview.SettingsCounts{
		Members: overview.MembersSummary{MemberCount: int64(count(t, f.pool, "SELECT count(*) FROM memberships WHERE org_id = $1", f.acme.ID)),
			InvitationCount: &invitationCount, JoinRequestCount: &joinRequestCount},
		Roles:  overview.RolesSummary{RoleCount: int64(count(t, f.pool, "SELECT count(*) FROM roles WHERE scope = 'organization' AND org_id IS NULL AND id <> $1", auth.RoleVisitor))},
		Agents: overview.AgentsSummary{AgentCount: int64(count(t, f.pool, "SELECT count(*) FROM agents WHERE org_id = $1", f.acme.ID))},
	}
	if !reflect.DeepEqual(want, start) || start.Members.MemberCount == 0 || start.Roles.RoleCount == 0 {
		t.Fatalf("SettingsCounts() = %+v, want %+v", want, start)
	}
	for _, step := range f.settingsSteps() {
		exec(ctx, t, f.pool, step.change, step.args...)
		if step.moved != nil {
			step.moved(&start)
		}
		got, err := s.SettingsCounts(ctx, f.acme.ID)
		if err != nil {
			t.Fatalf("%s: SettingsCounts() error = %v", step.name, err)
		}
		if !reflect.DeepEqual(got, start) {
			t.Fatalf("%s: SettingsCounts() = %+v with %d invited and %d asking, want %+v with %d and %d", step.name, got, *got.Members.InvitationCount, *got.Members.JoinRequestCount,
				start, *start.Members.InvitationCount, *start.Members.JoinRequestCount)
		}
	}
}

// settingsSteps are the changes TestSettingsCounts makes to Acme, in order.
func (f *agentFixture) settingsSteps() []settingsStep {
	steps := append(f.peopleSteps(), f.keySteps()...)
	return append(append(steps, f.webhookSteps()...), f.agentSteps()...)
}

// peopleSteps are the changes to who belongs to Acme or waits to, to its roles and to its secrets.
func (f *agentFixture) peopleSteps() []settingsStep {
	const invite = `INSERT INTO invitations (id, org_id, email, role_id, state, expires_at, decided_at) VALUES ($1, $2, $3, $4, $5::text, now() + $6::interval, CASE WHEN $5::text = 'pending' THEN NULL ELSE now() END)`
	const ask = `INSERT INTO join_requests (id, org_id, user_id, state, expires_at) VALUES ($1, $2, $3, 'pending', now() + $4::interval)`
	const secret = `INSERT INTO secrets (id, org_id, repo_id, name, sealed_value) VALUES ($1, $2, $3, $4, '\x00')`
	return []settingsStep{
		{name: "somebody is invited", change: invite, args: []any{uuid.New(), f.acme.ID, "pat@example.com", auth.RoleMember, "pending", "1 day"},
			moved: func(c *overview.SettingsCounts) { *c.Members.InvitationCount++ }},
		{name: "an invitation lapsed", change: invite, args: []any{uuid.New(), f.acme.ID, "lee@example.com", auth.RoleMember, "pending", "-1 day"}},
		{name: "an invitation was cancelled", change: invite, args: []any{uuid.New(), f.acme.ID, "sam@example.com", auth.RoleMember, "cancelled", "1 day"}},
		{name: "somebody asks to join", change: ask, args: []any{uuid.New(), f.acme.ID, f.nia, "1 day"}, moved: func(c *overview.SettingsCounts) { *c.Members.JoinRequestCount++ }},
		{name: "the request lapsed", change: `UPDATE join_requests SET expires_at = now() - interval '1 day' WHERE org_id = $1 AND state = 'pending'`, args: []any{f.acme.ID},
			moved: func(c *overview.SettingsCounts) { *c.Members.JoinRequestCount-- }},
		{name: "a role of its own", change: `INSERT INTO roles (id, scope, name, permissions, org_id) VALUES ($1, 'organization', 'Release manager', '{org.view}', $2)`, args: []any{uuid.New(), f.acme.ID},
			moved: func(c *overview.SettingsCounts) { c.Roles.RoleCount++; c.Roles.OwnRoleCount++ }},
		{name: "a secret", change: secret, args: []any{uuid.New(), f.acme.ID, nil, "KEY"}, moved: func(c *overview.SettingsCounts) { c.Secrets.SecretCount++ }},
		{name: "a repository's secret", change: secret, args: []any{uuid.New(), f.acme.ID, f.website.ID, "KEY"}},
	}
}

// keySteps are the changes to Acme's API keys and to the apps its members connect.
func (f *agentFixture) keySteps() []settingsStep {
	const key = `INSERT INTO principals (id, kind, display_name, created_at, org_id) VALUES ($1, 'api_key', 'CI', now(), $2)`
	const secret = `INSERT INTO credentials (id, kind, token_hash, principal_id, hint, created_at, expires_at) VALUES ($1::uuid, 'api_key', uuid_send($1::uuid), $2, 'cbk_1', now(), now() + $3::interval)`
	const app = `INSERT INTO oauth_grants (id, principal_id, client_id, client_name, redirect_uri, access, resource, created_at, org_ids)
		VALUES ($1, $2, $3, 'App', 'https://app.example.com', 'read', 'https://mcp.example.com', now(), $4)`
	ci, first, second := uuid.New(), uuid.New(), uuid.New()
	return []settingsStep{
		{name: "an API key without a secret", change: key, args: []any{ci, f.acme.ID}, moved: func(c *overview.SettingsCounts) { c.APIKeys.APIKeyCount++ }},
		{name: "a secret of its that expired", change: secret, args: []any{first, ci, "-1 day"}},
		{name: "a secret of its that works", change: secret, args: []any{second, ci, "1 day"}, moved: func(c *overview.SettingsCounts) { c.APIKeys.UnusedAPIKeyCount++ }},
		{name: "the key was used, with the secret that expired since", change: `UPDATE credentials SET last_used_at = now() WHERE id = $1`, args: []any{first},
			moved: func(c *overview.SettingsCounts) { c.APIKeys.UnusedAPIKeyCount-- }},
		{name: "an app a member lets act in Acme", change: app, args: []any{uuid.New(), f.max, "https://app.example.com/client", []uuid.UUID{f.acme.ID}},
			moved: func(c *overview.SettingsCounts) { c.ConnectedApps.AppCount++ }},
		{name: "the same app, everywhere, of another member", change: app, args: []any{uuid.New(), f.olivia, "https://app.example.com/client", nil}},
		{name: "an app that acts elsewhere alone", change: app, args: []any{uuid.New(), f.max, "https://other.example.com/client", []uuid.UUID{uuid.New()}}},
		{name: "an app of somebody who is no member", change: app, args: []any{uuid.New(), f.nia, "https://third.example.com/client", nil}},
	}
}

// webhookSteps are the changes to Acme's webhooks and to what became of their deliveries.
func (f *agentFixture) webhookSteps() []settingsStep {
	const webhook = `INSERT INTO webhooks (id, org_id, repo_id, url, events, sealed_signing_secret, signing_secret_hint) VALUES ($1, $2, $3, 'https://hooks.example.com', '{push}', '\x00', 'whsec')`
	const delivery = `INSERT INTO webhook_deliveries (id, org_id, webhook_id, event_id, event_kind, event, state, attempt_count, ended_at, queued_at)
		VALUES ($1, $2, $3, $4, 'push', '{}', $5::text, $6, CASE WHEN $5::text = 'pending' THEN NULL ELSE now() END, now() + $7::interval)`
	hook, websiteHook := uuid.New(), uuid.New()
	delivered := func(webhook uuid.UUID, state string, attemptCount int, after string) []any {
		return []any{uuid.New(), f.acme.ID, webhook, uuid.New(), state, attemptCount, after}
	}
	fails := func(c *overview.SettingsCounts) { c.Webhooks.FailingWebhookCount++ }
	recovers := func(c *overview.SettingsCounts) { c.Webhooks.FailingWebhookCount-- }
	return []settingsStep{
		{name: "a webhook nothing was posted to", change: webhook, args: []any{hook, f.acme.ID, nil}, moved: func(c *overview.SettingsCounts) { c.Webhooks.WebhookCount++ }},
		{name: "a repository's webhook", change: webhook, args: []any{websiteHook, f.acme.ID, f.website.ID}},
		{name: "a repository's webhook failing", change: delivery, args: delivered(websiteHook, "failed", 9, "1 minute")},
		{name: "an event waits for its first try", change: delivery, args: delivered(hook, "pending", 0, "1 minute")},
		{name: "an event is tried again", change: delivery, args: delivered(hook, "pending", 2, "2 minutes"), moved: fails},
		{name: "a later event waits for its first try", change: delivery, args: delivered(hook, "pending", 0, "3 minutes")},
		{name: "a later event was delivered", change: delivery, args: delivered(hook, "delivered", 1, "4 minutes"), moved: recovers},
		{name: "the latest was given up on", change: delivery, args: delivered(hook, "failed", 0, "5 minutes"), moved: fails},
	}
}

// agentSteps are the changes to Acme's agents, its reviewers and what its agents run on.
func (f *agentFixture) agentSteps() []settingsStep {
	const reviewer = `INSERT INTO org_reviewers (id, org_id, agent_id, required) VALUES ($1, $2, $3, $4)`
	return []settingsStep{
		{name: "a reviewer", change: reviewer, args: []any{uuid.New(), f.acme.ID, f.scout.ID, false}, moved: func(c *overview.SettingsCounts) { c.Reviewers.ReviewerCount++ }},
		{name: "a required reviewer", change: reviewer, args: []any{uuid.New(), f.acme.ID, f.scout.ID, true},
			moved: func(c *overview.SettingsCounts) { c.Reviewers.ReviewerCount++; c.Reviewers.RequiredReviewerCount++ }},
		{name: "a model provider with its key", change: `INSERT INTO model_providers (org_id, provider, secret_id) SELECT $1, 'anthropic', id FROM secrets WHERE org_id = $1 AND repo_id IS NULL`,
			args: []any{f.acme.ID}, moved: func(c *overview.SettingsCounts) { c.Models.ProviderCount++ }},
		{name: "an agent runs on a model", change: `UPDATE agents SET provider = 'anthropic', model = 'opus' WHERE principal_id = $1`, args: []any{f.scout.ID},
			moved: func(c *overview.SettingsCounts) { c.Models.UsedModelCount++ }},
		{name: "another runs on the same one", change: `UPDATE agents SET provider = 'anthropic', model = 'opus' WHERE org_id = $1`, args: []any{f.acme.ID}},
		{name: "the provider's key is deleted", change: `DELETE FROM secrets WHERE org_id = $1 AND repo_id IS NULL`, args: []any{f.acme.ID},
			moved: func(c *overview.SettingsCounts) { c.Secrets.SecretCount--; c.Models.BrokenProviderCount++ }},
		{name: "both are a repository's, and it no longer declares them", change: `UPDATE agents SET repo_id = $2, retired_at = now() WHERE org_id = $1`,
			args: []any{f.acme.ID, f.website.ID}, moved: func(c *overview.SettingsCounts) { c.Agents.AgentCount -= 2; c.Models.UsedModelCount-- }},
	}
}
