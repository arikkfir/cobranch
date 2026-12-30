package graphql

import (
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/overview"
	"cobranch.dev/internal/services/publication"
)

// onSettings is a document once Acme's settings hold something in every part, and its own content was checked.
func onSettings(document func(*orgFixture) string) func(*orgFixture) string {
	return func(f *orgFixture) string {
		invitationCount, joinRequestCount := int64(0), int64(1)
		f.overviewStore.Settings[f.acme.ID] = overview.SettingsCounts{
			Members:       overview.MembersSummary{MemberCount: 2, InvitationCount: &invitationCount, JoinRequestCount: &joinRequestCount},
			Roles:         overview.RolesSummary{RoleCount: 5, OwnRoleCount: 1},
			APIKeys:       overview.APIKeysSummary{APIKeyCount: 3, UnusedAPIKeyCount: 1},
			ConnectedApps: overview.ConnectedAppsSummary{AppCount: 2},
			Secrets:       overview.SecretsSummary{SecretCount: 9},
			Webhooks:      overview.WebhooksSummary{WebhookCount: 2, FailingWebhookCount: 1},
			Agents:        overview.AgentsSummary{AgentCount: 4},
			Reviewers:     overview.ReviewersSummary{ReviewerCount: 2, RequiredReviewerCount: 1},
			Models:        overview.ModelsSummary{ProviderCount: 2, BrokenProviderCount: 1, UsedModelCount: 3},
		}
		f.repos.WithLimits(fixedLimits{RepositoriesPerOrganization: 2})
		f.publicationStore.Add(publication.Check{ID: uuid.New(), OrgID: f.acme.ID, State: publication.StateDone, ScannedAt: now, ReaderVersion: publication.ReaderVersion})
		return document(f)
	}
}

func TestSettingsSummaryQueries(t *testing.T) {
	ask := ofAcme(`settingsSummary { members { memberCount invitationCount joinRequestCount } roles { roleCount ownRoleCount } apiKeys { apiKeyCount unusedAPIKeyCount } ` +
		`connectedApps { appCount } secrets { secretCount } webhooks { webhookCount failingWebhookCount } usage { nearestLimit { resource amount limit } } agents { agentCount } ` +
		`reviewers { reviewerCount requiredReviewerCount } publication { newestCheck { state openFindingCount cleared } } models { providerCount brokenProviderCount usedModelCount } }`)
	const everyMembers = `"usage":{"nearestLimit":{"resource":"REPOSITORIES","amount":1,"limit":2}},"agents":{"agentCount":4},"reviewers":{"reviewerCount":2,"requiredReviewerCount":1}`
	const models = `"models":{"providerCount":2,"brokenProviderCount":1,"usedModelCount":3}`
	runOrgCases(t, []orgCase{
		{name: "an owner", viewer: olivia, document: onSettings(ask), want: []string{`"settingsSummary":{"members":{"memberCount":2,"invitationCount":0,"joinRequestCount":1},"roles":{"roleCount":5,"ownRoleCount":1}`,
			`"apiKeys":{"apiKeyCount":3,"unusedAPIKeyCount":1},"connectedApps":{"appCount":2},"secrets":{"secretCount":9},"webhooks":{"webhookCount":2,"failingWebhookCount":1}`, everyMembers,
			`"publication":{"newestCheck":{"state":"DONE","openFindingCount":0,"cleared":true}},` + models}},
		{name: "a member", viewer: maxim, document: onSettings(ask), want: []string{`"settingsSummary":{"members":{"memberCount":2,"invitationCount":null,"joinRequestCount":null},"roles":{"roleCount":5,"ownRoleCount":1}`,
			`"apiKeys":null,"connectedApps":null,"secrets":null,"webhooks":null`, everyMembers, `"publication":null,` + models}},
		{name: "before the first check, without limits", viewer: olivia, document: ask, want: []string{`"usage":{"nearestLimit":null}`, `"publication":{"newestCheck":null}`}},
		{name: "an outsider", viewer: nia, document: onSettings(ask), want: []string{`"organization":null`}},
	})
}
