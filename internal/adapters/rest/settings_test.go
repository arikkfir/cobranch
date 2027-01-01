package rest

import (
	"reflect"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/limits"
	"cobranch.dev/internal/services/overview"
	"cobranch.dev/internal/services/publication"
)

// onSettings is a path once Acme's settings hold something in every part: a check of its own content that found
// nothing, and half of the repositories it may hold.
func onSettings(path string) func(*orgFixture) string {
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
		f.repos.WithLimits(fixedLimits(limits.Limits{RepositoriesPerOrganization: 2}))
		f.publicationStore.Add(publication.Check{ID: uuid.New(), OrgID: f.acme.ID, State: publication.StateDone, ScannedAt: now, ReaderVersion: publication.ReaderVersion})
		return path
	}
}

// showsSettings checks that the answer is want but for the newest check, which takes too much to write out, and that it
// has one that clears the organization, or none, as wantCheck says.
func showsSettings(want string, wantCheck bool) func(*testing.T, *orgFixture, []byte) {
	return func(t *testing.T, _ *orgFixture, body []byte) {
		got, wanted := decode[map[string]any](t, body), decode[map[string]any](t, []byte(want))
		published, _ := got["publication"].(map[string]any)
		check, hasCheck := published["newestCheck"].(map[string]any)
		if hasCheck != wantCheck || hasCheck && (check["state"] != "done" || check["cleared"] != true || check["openFindingCount"] != 0.0) {
			t.Errorf("newest check = %v; want one that clears the organization: %v", check, wantCheck)
		}
		delete(published, "newestCheck")
		if !reflect.DeepEqual(got, wanted) {
			t.Errorf("settings = %s; want %s", body, want)
		}
	}
}

// TestOrganizationSettingsSummary checks the settings' summary as the API shows it: whole to who may open every part,
// and without a trace of what a member may not open.
func TestOrganizationSettingsSummary(t *testing.T) {
	t.Parallel()
	const path = "/v1/orgs/acme/settings-summary"
	runOrgCases(t, []orgCase{
		{name: "an owner", viewer: olivia, method: "GET", path: onSettings(path), wantStatus: 200, check: showsSettings(`{"members":{"memberCount":2,"invitationCount":0,"joinRequestCount":1},
			"roles":{"roleCount":5,"ownRoleCount":1},"apiKeys":{"apiKeyCount":3,"unusedAPIKeyCount":1},"connectedApps":{"appCount":2},"secrets":{"secretCount":9},
			"webhooks":{"webhookCount":2,"failingWebhookCount":1},"usage":{"nearestLimit":{"resource":"repositories","amount":1,"limit":2}},"agents":{"agentCount":4},
			"reviewers":{"reviewerCount":2,"requiredReviewerCount":1},"publication":{},"models":{"providerCount":2,"brokenProviderCount":1,"usedModelCount":3}}`, true)},
		{name: "a member", viewer: maxim, method: "GET", path: onSettings(path), wantStatus: 200, check: showsSettings(`{"members":{"memberCount":2},"roles":{"roleCount":5,"ownRoleCount":1},
			"usage":{"nearestLimit":{"resource":"repositories","amount":1,"limit":2}},"agents":{"agentCount":4},"reviewers":{"reviewerCount":2,"requiredReviewerCount":1},
			"models":{"providerCount":2,"brokenProviderCount":1,"usedModelCount":3}}`, false)},
		{name: "before the first check, without limits", viewer: olivia, method: "GET", path: fixed(path), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				got := decode[orgsapi.OrganizationSettingsSummary](t, body)
				if got.Publication == nil || got.Publication.NewestCheck != nil || got.Usage.NearestLimit != nil {
					t.Errorf("settings = %s; want a publication without a check, and usage without a limit", body)
				}
			}},
		{name: "an outsider", viewer: nia, method: "GET", path: onSettings(path), wantStatus: 404, wantCode: "organization.not_found"},
	})
}

// TestRepositorySettingsSummary checks a repository's settings' summary as the API shows it: whole to who may open every
// part, and without a trace of what a reader may not open.
func TestRepositorySettingsSummary(t *testing.T) {
	t.Parallel()
	onRepositorySettings := func(f *orgFixture) string {
		f.withReviewer()
		weekAfterMerging(f)
		f.store.Grant(f.max.User.ID, auth.RoleReader, auth.ScopeRepository, f.website.ID)
		f.overviewStore.RepositorySettings[f.website.ID] = overview.RepositorySettingsCounts{Secrets: overview.SecretsSummary{SecretCount: 3},
			Mirrors: overview.MirrorsSummary{MirrorCount: 4, WaitingMirrorCount: 1, FailingMirrorCount: 2}, Webhooks: overview.WebhooksSummary{WebhookCount: 2, FailingWebhookCount: 1}, Labels: overview.LabelsSummary{LabelCount: 8}}
		f.publicationStore.Add(publication.Check{ID: uuid.New(), OrgID: f.acme.ID, RepoID: f.website.ID, State: publication.StateDone, ScannedAt: now, ReaderVersion: publication.ReaderVersion})
		return "/v1/orgs/acme/repos/website/settings-summary"
	}
	const everyone = `"archivePolicy":{"mergedAfterSeconds":604800},"access":{"memberCount":2,"agentCount":0,"apiKeyCount":0},"mirrors":{"mirrorCount":4,"waitingMirrorCount":1,"failingMirrorCount":2},
		"reviewers":{"reviewerCount":2,"requiredReviewerCount":1},"labels":{"labelCount":8}`
	runOrgCases(t, []orgCase{
		{name: "an owner", viewer: olivia, method: "GET", path: onRepositorySettings, wantStatus: 200,
			check: showsSettings(`{`+everyone+`,"secrets":{"secretCount":3},"webhooks":{"webhookCount":2,"failingWebhookCount":1},"publication":{}}`, true)},
		{name: "a reader", viewer: maxim, method: "GET", path: onRepositorySettings, wantStatus: 200, check: showsSettings(`{`+everyone+`}`, false)},
		{name: "an outsider", viewer: nia, method: "GET", path: onRepositorySettings, wantStatus: 404, wantCode: "repository.not_found"},
	})
}
