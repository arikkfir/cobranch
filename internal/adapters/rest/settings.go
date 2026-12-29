package rest

import (
	"context"

	"cobranch.dev/internal/services/overview"
)

// GetOrganizationSettingsSummary answers how each part of the organization's settings stands, as the caller may open
// it, or 304 while the caller holds that answer, after waiting for it to change as wait asks.
func (a api) GetOrganizationSettingsSummary(ctx context.Context, req GetOrganizationSettingsSummaryRequestObject) (GetOrganizationSettingsSummaryResponseObject, error) {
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
	}, func(s overview.SettingsSummary) (GetOrganizationSettingsSummaryResponseObject, bool, error) {
		body := settingsSummary(s)
		return listAnswer("settings summary", body, req.Params.IfNoneMatch,
			func(etag string) GetOrganizationSettingsSummaryResponseObject {
				return GetOrganizationSettingsSummary200JSONResponse{Body: body, Headers: GetOrganizationSettingsSummary200ResponseHeaders{ETag: etag}}
			},
			func(etag string) GetOrganizationSettingsSummaryResponseObject {
				return GetOrganizationSettingsSummary304Response{Headers: GetOrganizationSettingsSummary304ResponseHeaders{ETag: etag}}
			})
	})
}

// settingsSummary is s as the API shows it, without the parts its viewer may not open.
func settingsSummary(s overview.SettingsSummary) OrganizationSettingsSummary {
	out := OrganizationSettingsSummary{
		Members:       MembersSummary{MemberCount: s.Members.MemberCount, InvitationCount: s.Members.InvitationCount, JoinRequestCount: s.Members.JoinRequestCount},
		Roles:         RolesSummary{RoleCount: s.Roles.RoleCount, OwnRoleCount: s.Roles.OwnRoleCount},
		ConnectedApps: (*ConnectedAppsSummary)(s.ConnectedApps), Secrets: (*SecretsSummary)(s.Secrets), Agents: AgentsSummary(s.Agents),
		Reviewers: ReviewersSummary{ReviewerCount: s.Reviewers.ReviewerCount, RequiredReviewerCount: s.Reviewers.RequiredReviewerCount}}
	if k := s.APIKeys; k != nil {
		out.ApiKeys = &APIKeysSummary{ApiKeyCount: k.APIKeyCount, UnusedAPIKeyCount: k.UnusedAPIKeyCount}
	}
	if w := s.Webhooks; w != nil {
		out.Webhooks = &WebhooksSummary{WebhookCount: w.WebhookCount, FailingWebhookCount: w.FailingWebhookCount}
	}
	if l := s.NearestLimit; l != nil {
		out.Usage.NearestLimit = &NearestLimit{Resource: NearestLimitResource(l.Resource), Amount: l.Used, Limit: l.Limit}
	}
	if m := s.Models; m != nil {
		out.Models = &ModelsSummary{ProviderCount: m.ProviderCount, BrokenProviderCount: m.BrokenProviderCount, UsedModelCount: m.UsedModelCount}
	}
	if s.Publication != nil {
		out.Publication = &PublicationSummary{}
		if c := s.Publication.NewestCheck; c != nil {
			check := publicationCheck(*c)
			out.Publication.NewestCheck = &check
		}
	}
	return out
}
