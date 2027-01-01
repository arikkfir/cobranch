package rest

import (
	"context"

	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/adapters/rest/reposapi"
	"cobranch.dev/internal/services/overview"
)

// GetOrganizationSettingsSummary answers how each part of the organization's settings stands, as the caller may open
// it, or 304 while the caller holds that answer, after waiting for it to change as wait asks.
func (a api) GetOrganizationSettingsSummary(ctx context.Context, req orgsapi.GetOrganizationSettingsSummaryRequestObject) (orgsapi.GetOrganizationSettingsSummaryResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) (overview.SettingsSummary, error) {
		s, err := a.overview.SettingsSummary(ctx, v, org.ID)
		return s, fail(err, "organization")
	}, func(ctx context.Context) (<-chan overview.SettingsSummary, error) {
		s, err := a.overview.FollowSettingsSummary(ctx, v, org.ID)
		return s, fail(err, "organization")
	}, func(s overview.SettingsSummary) (orgsapi.GetOrganizationSettingsSummaryResponseObject, bool, error) {
		body := settingsSummary(s)
		return listAnswer("settings summary", body, req.Params.IfNoneMatch,
			func(etag string) orgsapi.GetOrganizationSettingsSummaryResponseObject {
				return orgsapi.GetOrganizationSettingsSummary200JSONResponse{Body: body, Headers: orgsapi.GetOrganizationSettingsSummary200ResponseHeaders{ETag: etag}}
			},
			func(etag string) orgsapi.GetOrganizationSettingsSummaryResponseObject {
				return orgsapi.GetOrganizationSettingsSummary304Response{Headers: orgsapi.GetOrganizationSettingsSummary304ResponseHeaders{ETag: etag}}
			})
	})
}

// settingsSummary is s as the API shows it, without the parts its viewer may not open.
func settingsSummary(s overview.SettingsSummary) orgsapi.OrganizationSettingsSummary {
	out := orgsapi.OrganizationSettingsSummary{
		Members:       orgsapi.MembersSummary{MemberCount: s.Members.MemberCount, InvitationCount: s.Members.InvitationCount, JoinRequestCount: s.Members.JoinRequestCount},
		Roles:         orgsapi.RolesSummary{RoleCount: s.Roles.RoleCount, OwnRoleCount: s.Roles.OwnRoleCount},
		ConnectedApps: (*orgsapi.ConnectedAppsSummary)(s.ConnectedApps), Secrets: (*commonapi.SecretsSummary)(s.Secrets), Agents: orgsapi.AgentsSummary(s.Agents),
		Reviewers: commonapi.ReviewersSummary{ReviewerCount: s.Reviewers.ReviewerCount, RequiredReviewerCount: s.Reviewers.RequiredReviewerCount},
		Models:    orgsapi.ModelsSummary{ProviderCount: s.Models.ProviderCount, BrokenProviderCount: s.Models.BrokenProviderCount, UsedModelCount: s.Models.UsedModelCount},
		Webhooks:  webhooksSummary(s.Webhooks), Publication: publicationSummary(s.Publication)}
	if k := s.APIKeys; k != nil {
		out.ApiKeys = &orgsapi.APIKeysSummary{ApiKeyCount: k.APIKeyCount, UnusedAPIKeyCount: k.UnusedAPIKeyCount}
	}
	if l := s.NearestLimit; l != nil {
		out.Usage.NearestLimit = &orgsapi.NearestLimit{Resource: orgsapi.NearestLimitResource(l.Resource), Amount: l.Used, Limit: l.Limit}
	}
	return out
}

// webhooksSummary is w as the API shows it; nil for a viewer who may not open it.
func webhooksSummary(w *overview.WebhooksSummary) *commonapi.WebhooksSummary {
	if w == nil {
		return nil
	}
	return &commonapi.WebhooksSummary{WebhookCount: w.WebhookCount, FailingWebhookCount: w.FailingWebhookCount}
}

// publicationSummary is p as the API shows it; nil for a viewer who may not open it.
func publicationSummary(p *overview.PublicationSummary) *commonapi.PublicationSummary {
	if p == nil {
		return nil
	}
	out := &commonapi.PublicationSummary{}
	if p.NewestCheck != nil {
		check := publicationCheck(*p.NewestCheck)
		out.NewestCheck = &check
	}
	return out
}

// GetRepositorySettingsSummary answers how each part of the repository's settings stands, as the caller may open it, or
// 304 while the caller holds that answer, after waiting for it to change as wait asks.
func (a api) GetRepositorySettingsSummary(ctx context.Context, req reposapi.GetRepositorySettingsSummaryRequestObject) (reposapi.GetRepositorySettingsSummaryResponseObject, error) {
	v, repo, waits, err := a.codeList(ctx, req.Org, req.Repo, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) (overview.RepositorySettingsSummary, error) {
		s, err := a.overview.RepositorySettingsSummary(ctx, v, repo.OrgID, repo.ID)
		return s, fail(err, "repository")
	}, func(ctx context.Context) (<-chan overview.RepositorySettingsSummary, error) {
		s, err := a.overview.FollowRepositorySettingsSummary(ctx, v, repo.OrgID, repo.ID)
		return s, fail(err, "repository")
	}, func(s overview.RepositorySettingsSummary) (reposapi.GetRepositorySettingsSummaryResponseObject, bool, error) {
		out := reposapi.GetRepositorySettingsSummary200JSONResponse{Body: repositorySettingsSummary(s)}
		return listAnswer("repository-settings-summary", out.Body, req.Params.IfNoneMatch,
			func(etag string) reposapi.GetRepositorySettingsSummaryResponseObject {
				out.Headers.ETag = etag
				return out
			},
			func(etag string) reposapi.GetRepositorySettingsSummaryResponseObject {
				return reposapi.GetRepositorySettingsSummary304Response{Headers: reposapi.GetRepositorySettingsSummary304ResponseHeaders{ETag: etag}}
			})
	})
}

// repositorySettingsSummary is s as the API shows it, without the parts its viewer may not open.
func repositorySettingsSummary(s overview.RepositorySettingsSummary) reposapi.RepositorySettingsSummary {
	return reposapi.RepositorySettingsSummary{
		ArchivePolicy: archivePolicy(s.ArchivePolicy),
		Access:        reposapi.AccessSummary{MemberCount: s.Access.MemberCount, AgentCount: s.Access.AgentCount, ApiKeyCount: s.Access.APIKeyCount},
		Secrets:       (*commonapi.SecretsSummary)(s.Secrets),
		Mirrors:       reposapi.MirrorsSummary{MirrorCount: s.Mirrors.MirrorCount, WaitingMirrorCount: s.Mirrors.WaitingMirrorCount, FailingMirrorCount: s.Mirrors.FailingMirrorCount},
		Webhooks:      webhooksSummary(s.Webhooks),
		Reviewers:     commonapi.ReviewersSummary{ReviewerCount: s.Reviewers.ReviewerCount, RequiredReviewerCount: s.Reviewers.RequiredReviewerCount},
		Publication:   publicationSummary(s.Publication),
		Labels:        (*reposapi.LabelsSummary)(s.Labels),
	}
}
