package overview

import (
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/limits"
	"cobranch.dev/internal/services/live"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/publication"
	"cobranch.dev/internal/services/repos"
	"cobranch.dev/internal/services/secrets"
	"cobranch.dev/internal/services/webhooks"
)

// Repositories answers what an organization takes of what its limits cap, for a viewer with org.read, who holds the
// roles that reach a repository, for a viewer with repo.read, and the repositories the installation's home lists: the
// repositories' service.
type Repositories interface {
	Usage(ctx context.Context, v Viewer, orgID uuid.UUID) (repos.Usage, error)
	Access(ctx context.Context, v Viewer, repoID uuid.UUID) ([]repos.Access, error)
	Home(ctx context.Context, v Viewer, yoursAfter, publicAfter string) (repos.Home, error)
}

// CheckLister lists the publication checks of a repository, for a viewer with repo.manage, or of an organization's own
// content, with the zero repoID, for a viewer with org.manage, newest first; the publication's service is one.
type CheckLister interface {
	List(ctx context.Context, v Viewer, orgID, repoID uuid.UUID, before publication.Cursor, limit int) (publication.Page, error)
}

// SettingsCounts counts what each part of an organization's settings holds, whoever may open it.
type SettingsCounts struct {
	Members       MembersSummary
	Roles         RolesSummary
	APIKeys       APIKeysSummary
	ConnectedApps ConnectedAppsSummary
	Secrets       SecretsSummary
	Webhooks      WebhooksSummary
	Agents        AgentsSummary
	Reviewers     ReviewersSummary
	Models        ModelsSummary
}

// SettingsSummary is how each part of an organization's settings stands, in a few counts each, for a viewer: a part
// that takes a permission of its own is nil for a viewer without it, so that nothing hidden reads as none.
type SettingsSummary struct {
	Members       MembersSummary
	Roles         RolesSummary
	APIKeys       *APIKeysSummary
	ConnectedApps *ConnectedAppsSummary
	Secrets       *SecretsSummary
	Webhooks      *WebhooksSummary
	// NearestLimit is the limit the organization has used the largest share of; nil where no limit applies.
	NearestLimit *NearestLimit
	Agents       AgentsSummary
	Reviewers    ReviewersSummary
	Publication  *PublicationSummary
	Models       ModelsSummary
}

// MembersSummary counts an organization's members, and the invitations and the requests to join that wait: both nil
// for a viewer without org.members.manage.
type MembersSummary struct {
	MemberCount      int64
	InvitationCount  *int64
	JoinRequestCount *int64
}

// RolesSummary counts the roles an organization grants, and its own among them.
type RolesSummary struct {
	RoleCount    int64
	OwnRoleCount int64
}

// APIKeysSummary counts an organization's API keys, and among them the unused: those with a secret that still works,
// though none of theirs was ever used.
type APIKeysSummary struct {
	APIKeyCount       int64
	UnusedAPIKeyCount int64
}

// ConnectedAppsSummary counts the apps an organization's members let act as them in it, each once.
type ConnectedAppsSummary struct{ AppCount int64 }

// SecretsSummary counts an organization's own secrets.
type SecretsSummary struct{ SecretCount int64 }

// WebhooksSummary counts an organization's own webhooks, and among them the failing: those whose newest event that was
// tried wasn't delivered.
type WebhooksSummary struct {
	WebhookCount        int64
	FailingWebhookCount int64
}

// LimitedResource is what a limit of an organization caps.
type LimitedResource string

// What an organization's limits cap.
const (
	LimitedRepositories LimitedResource = "repositories"
	LimitedGitData      LimitedResource = "gitData"
	LimitedArtifacts    LimitedResource = "artifacts"
	LimitedRunArtifacts LimitedResource = "runArtifacts"
)

// NearestLimit is a limit, what it caps, and what an organization takes of it.
type NearestLimit struct {
	Resource LimitedResource
	limits.Quota
}

// AgentsSummary counts an organization's agents, its repositories' included.
type AgentsSummary struct{ AgentCount int64 }

// ReviewersSummary counts an organization's own reviewers, or a repository's, its organization's included, and among
// them those whose approval is required.
type ReviewersSummary struct {
	ReviewerCount         int64
	RequiredReviewerCount int64
}

// PublicationSummary is the newest check of an organization's own content, or of a repository; nil before the first.
type PublicationSummary struct{ NewestCheck *publication.Check }

// ModelsSummary counts an organization's model providers, those that lost their secret among them, and the models its
// agents run on.
type ModelsSummary struct {
	ProviderCount       int64
	BrokenProviderCount int64
	UsedModelCount      int64
}

// SettingsSummary answers how each part of the organization's settings stands, as v may open it. It takes org.read,
// and answers orgs.ErrNotFound without it.
func (s *Service) SettingsSummary(ctx context.Context, v Viewer, orgID uuid.UUID) (SettingsSummary, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.SettingsSummary", trace.WithAttributes(attribute.String("cobranch.organization.id", orgID.String())))
	defer span.End()
	summary, err := s.settingsSummary(ctx, v, orgID)
	if err != nil {
		return SettingsSummary{}, recordFailure(span, "summing up the settings", err)
	}
	return summary, nil
}

// settingsSummary is SettingsSummary within its span.
func (s *Service) settingsSummary(ctx context.Context, v Viewer, orgID uuid.UUID) (SettingsSummary, error) {
	permissions, err := s.authz.Holds(ctx, v.ID, auth.ScopeOrganization, orgID)
	if err != nil {
		return SettingsSummary{}, fmt.Errorf("reading the viewer's permissions: %w", err)
	}
	if !slices.Contains(permissions, orgs.PermRead) {
		return SettingsSummary{}, orgs.ErrNotFound
	}
	counts, err := s.store.SettingsCounts(ctx, orgID)
	if err != nil {
		return SettingsSummary{}, fmt.Errorf("counting what the settings hold: %w", err)
	}
	summary := counts.open(permissions)
	usage, err := s.repositories.Usage(ctx, v, orgID)
	if err != nil {
		return SettingsSummary{}, fmt.Errorf("reading the organization's usage: %w", err)
	}
	summary.NearestLimit = nearestLimit(usage)
	if slices.Contains(permissions, orgs.PermManage) {
		if summary.Publication, err = s.publicationSummary(ctx, v, orgID, uuid.Nil); err != nil {
			return SettingsSummary{}, err
		}
	}
	return summary, nil
}

// publicationSummary is the newest check of the repository, or of the organization's own content with the zero repoID,
// for a viewer who may publish it.
func (s *Service) publicationSummary(ctx context.Context, v Viewer, orgID, repoID uuid.UUID) (*PublicationSummary, error) {
	page, err := s.checks.List(ctx, v, orgID, repoID, publication.Cursor{}, 1)
	if err != nil {
		return nil, fmt.Errorf("reading the newest publication check: %w", err)
	}
	if len(page.Checks) == 0 {
		return &PublicationSummary{}, nil
	}
	return &PublicationSummary{NewestCheck: &page.Checks[0]}, nil
}

// open is c for a viewer holding permissions at the organization, org.read among them: the parts they may open.
func (c SettingsCounts) open(permissions []string) SettingsSummary {
	summary := SettingsSummary{Members: c.Members, Roles: c.Roles, Agents: c.Agents, Reviewers: c.Reviewers, Models: c.Models}
	if !slices.Contains(permissions, orgs.PermMembersManage) {
		summary.Members.InvitationCount, summary.Members.JoinRequestCount = nil, nil
	}
	if slices.Contains(permissions, orgs.PermPrincipalsManage) {
		summary.APIKeys, summary.ConnectedApps = &c.APIKeys, &c.ConnectedApps
	}
	if slices.Contains(permissions, secrets.PermManage) {
		summary.Secrets = &c.Secrets
	}
	if slices.Contains(permissions, webhooks.PermManage) {
		summary.Webhooks = &c.Webhooks
	}
	return summary
}

// nearestLimit is the limit of usage's that the organization has used the largest share of, the first of equals; nil
// where none applies, a limit of 0 capping nothing.
func nearestLimit(usage repos.Usage) *NearestLimit {
	var nearest *NearestLimit
	for _, l := range []NearestLimit{{LimitedRepositories, usage.Repositories}, {LimitedGitData, usage.GitData}, {LimitedArtifacts, usage.Artifacts}, {LimitedRunArtifacts, usage.RunArtifacts}} {
		if l.Limit > 0 && (nearest == nil || l.share() > nearest.share()) {
			nearest = &l
		}
	}
	return nearest
}

// share is how much of the limit is used, 1 being all of it.
func (l NearestLimit) share() float64 { return float64(l.Used) / float64(l.Limit) }

// FollowSettingsSummary sends the organization's SettingsSummary at once, then again each time it changes, until ctx
// ends or a read fails, and then closes the channel. The settings' pages follow it.
func (s *Service) FollowSettingsSummary(ctx context.Context, v Viewer, orgID uuid.UUID) (<-chan SettingsSummary, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.FollowSettingsSummary", trace.WithAttributes(attribute.String("cobranch.organization.id", orgID.String())))
	defer span.End()
	summaries, err := live.Follow(ctx, s.notifier, live.Poll, func(ctx context.Context) (SettingsSummary, error) { return s.SettingsSummary(ctx, v, orgID) }, orgID)
	if err != nil {
		return nil, recordFailure(span, "following the settings' summary", err)
	}
	return summaries, nil
}
