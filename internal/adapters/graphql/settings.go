package graphql

import (
	"cobranch.dev/internal/services/overview"
)

// limitedResources are what the limits cap, as the API names it.
var limitedResources = map[overview.LimitedResource]LimitedResource{overview.LimitedRepositories: LimitedResourceRepositories,
	overview.LimitedGitData: LimitedResourceGitData, overview.LimitedArtifacts: LimitedResourceArtifacts, overview.LimitedRunArtifacts: LimitedResourceRunArtifacts}

// settingsSummary is s as the API shows it, without the parts its viewer may not open.
func settingsSummary(s overview.SettingsSummary) *OrganizationSettingsSummary {
	out := &OrganizationSettingsSummary{Members: (*MembersSummary)(&s.Members), Roles: (*RolesSummary)(&s.Roles), APIKeys: (*APIKeysSummary)(s.APIKeys),
		ConnectedApps: (*ConnectedAppsSummary)(s.ConnectedApps), Secrets: (*SecretsSummary)(s.Secrets), Webhooks: (*WebhooksSummary)(s.Webhooks),
		Usage: &UsageSummary{}, Agents: (*AgentsSummary)(&s.Agents), Reviewers: (*ReviewersSummary)(&s.Reviewers), Models: (*ModelsSummary)(&s.Models)}
	if l := s.NearestLimit; l != nil {
		out.Usage.NearestLimit = &NearestLimit{Resource: limitedResources[l.Resource], Amount: l.Used, Limit: l.Limit}
	}
	if s.Publication != nil {
		out.Publication = &PublicationSummary{}
		if c := s.Publication.NewestCheck; c != nil {
			out.Publication.NewestCheck = publicationCheck(*c)
		}
	}
	return out
}
