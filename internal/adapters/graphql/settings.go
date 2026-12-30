package graphql

import (
	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/overview"
)

// limitedResources are what the limits cap, as the API names it.
var limitedResources = map[overview.LimitedResource]models.LimitedResource{overview.LimitedRepositories: models.LimitedResourceRepositories,
	overview.LimitedGitData: models.LimitedResourceGitData, overview.LimitedArtifacts: models.LimitedResourceArtifacts, overview.LimitedRunArtifacts: models.LimitedResourceRunArtifacts}

// settingsSummary is s as the API shows it, without the parts its viewer may not open.
func settingsSummary(s overview.SettingsSummary) *models.OrganizationSettingsSummary {
	out := &models.OrganizationSettingsSummary{Members: (*models.MembersSummary)(&s.Members), Roles: (*models.RolesSummary)(&s.Roles), APIKeys: (*models.APIKeysSummary)(s.APIKeys),
		ConnectedApps: (*models.ConnectedAppsSummary)(s.ConnectedApps), Secrets: (*models.SecretsSummary)(s.Secrets), Webhooks: (*models.WebhooksSummary)(s.Webhooks),
		Usage: &models.UsageSummary{}, Agents: (*models.AgentsSummary)(&s.Agents), Reviewers: (*models.ReviewersSummary)(&s.Reviewers), Models: (*models.ModelsSummary)(&s.Models)}
	if l := s.NearestLimit; l != nil {
		out.Usage.NearestLimit = &models.NearestLimit{Resource: limitedResources[l.Resource], Amount: l.Used, Limit: l.Limit}
	}
	if s.Publication != nil {
		out.Publication = &models.PublicationSummary{}
		if c := s.Publication.NewestCheck; c != nil {
			out.Publication.NewestCheck = publicationCheck(*c)
		}
	}
	return out
}
