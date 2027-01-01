package overview

import (
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/live"
	"cobranch.dev/internal/services/repos"
	"cobranch.dev/internal/services/reviewers"
	"cobranch.dev/internal/services/secrets"
	"cobranch.dev/internal/services/webhooks"
)

// ReviewerLister lists the reviewers of a repository's pushes, its organization's among them, for a viewer with
// repo.read of their own; the reviewers' service is one.
type ReviewerLister interface {
	OfRepository(ctx context.Context, v Viewer, orgID, repoID uuid.UUID) ([]reviewers.RepositoryReviewer, error)
}

// RepositorySettingsCounts counts what the parts of a repository's settings hold of its own, whoever may open them.
type RepositorySettingsCounts struct {
	Secrets  SecretsSummary
	Mirrors  MirrorsSummary
	Webhooks WebhooksSummary
	Labels   LabelsSummary
}

// RepositorySettingsSummary is how each part of a repository's settings stands, in a few counts each, for a viewer: a
// part that takes a permission of its own is nil for a viewer without it, so that nothing hidden reads as none.
type RepositorySettingsSummary struct {
	// ArchivePolicy is when Cobranch archives its branches by itself; nil before the first push to main, and
	// while main's /cobranch.yaml doesn't parse.
	ArchivePolicy *code.ArchivePolicy
	Access        AccessSummary
	Secrets       *SecretsSummary
	Mirrors       MirrorsSummary
	Webhooks      *WebhooksSummary
	Reviewers     ReviewersSummary
	Publication   *PublicationSummary
	Labels        *LabelsSummary
}

// LabelsSummary counts the labels that a repository's issues are tagged with, its built-in ones among them.
type LabelsSummary struct {
	LabelCount int64
}

// AccessSummary counts who holds a role that reaches a repository, there or at its organization, by kind.
type AccessSummary struct {
	MemberCount int64
	AgentCount  int64
	APIKeyCount int64
}

// MirrorsSummary counts a repository's mirrors but those being deleted, and among them the waiting, for someone to
// confirm what their first sync would overwrite, and the failing: the active ones whose last sync failed, or whose
// remote takes others' writes.
type MirrorsSummary struct {
	MirrorCount        int64
	WaitingMirrorCount int64
	FailingMirrorCount int64
}

// RepositorySettingsSummary answers how each part of the settings of the organization's repository stands, as v may
// open it. It takes repo.read of the viewer's own: a visitor gets auth.ErrForbidden, and someone who can't see the
// repository repos.ErrNotFound.
func (s *Service) RepositorySettingsSummary(ctx context.Context, v Viewer, orgID, repoID uuid.UUID) (RepositorySettingsSummary, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.RepositorySettingsSummary", trace.WithAttributes(
		attribute.String("cobranch.organization.id", orgID.String()), attribute.String("cobranch.repository.id", repoID.String())))
	defer span.End()
	summary, err := s.repositorySettingsSummary(ctx, v, orgID, repoID)
	if err != nil {
		return RepositorySettingsSummary{}, recordFailure(span, "summing up the repository's settings", err)
	}
	return summary, nil
}

// repositorySettingsSummary is RepositorySettingsSummary within its span.
func (s *Service) repositorySettingsSummary(ctx context.Context, v Viewer, orgID, repoID uuid.UUID) (RepositorySettingsSummary, error) {
	permissions, visiting, err := s.reads(ctx, v, repoID)
	if err != nil {
		return RepositorySettingsSummary{}, err
	}
	if visiting {
		return RepositorySettingsSummary{}, fmt.Errorf("%w: a repository's settings are its readers' of their own", auth.ErrForbidden)
	}
	counts, err := s.store.RepositorySettingsCounts(ctx, repoID)
	if err != nil {
		return RepositorySettingsSummary{}, fmt.Errorf("counting what the settings hold: %w", err)
	}
	policy, err := s.branches.ArchivePolicy(ctx, v, repoID)
	if err != nil {
		return RepositorySettingsSummary{}, fmt.Errorf("reading when its branches are archived: %w", err)
	}
	access, err := s.repositories.Access(ctx, v, repoID)
	if err != nil {
		return RepositorySettingsSummary{}, fmt.Errorf("listing who reaches the repository: %w", err)
	}
	list, err := s.reviewers.OfRepository(ctx, v, orgID, repoID)
	if err != nil {
		return RepositorySettingsSummary{}, fmt.Errorf("listing the repository's reviewers: %w", err)
	}
	summary := RepositorySettingsSummary{ArchivePolicy: policy, Access: accessSummary(access), Mirrors: counts.Mirrors, Reviewers: reviewersSummary(list)}
	if slices.Contains(permissions, secrets.PermManage) {
		summary.Secrets = &counts.Secrets
	}
	if slices.Contains(permissions, webhooks.PermManage) {
		summary.Webhooks = &counts.Webhooks
	}
	if slices.Contains(permissions, issues.PermRead) {
		summary.Labels = &counts.Labels
	}
	if slices.Contains(permissions, repos.PermManage) {
		if summary.Publication, err = s.publicationSummary(ctx, v, orgID, repoID); err != nil {
			return RepositorySettingsSummary{}, err
		}
	}
	return summary, nil
}

// accessSummary counts access by the kind of who holds it.
func accessSummary(access []repos.Access) AccessSummary {
	var out AccessSummary
	for _, a := range access {
		switch a.Principal.Kind {
		case auth.KindUser:
			out.MemberCount++
		case auth.KindAgent:
			out.AgentCount++
		case auth.KindAPIKey:
			out.APIKeyCount++
		}
	}
	return out
}

// reviewersSummary counts list, and those whose approval is required.
func reviewersSummary(list []reviewers.RepositoryReviewer) ReviewersSummary {
	out := ReviewersSummary{ReviewerCount: int64(len(list))}
	for _, r := range list {
		if r.Required {
			out.RequiredReviewerCount++
		}
	}
	return out
}

// FollowRepositorySettingsSummary sends the repository's RepositorySettingsSummary at once, then again each time it
// changes, until ctx ends or a read fails, and then closes the channel. The settings' pages follow it.
func (s *Service) FollowRepositorySettingsSummary(ctx context.Context, v Viewer, orgID, repoID uuid.UUID) (<-chan RepositorySettingsSummary, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.FollowRepositorySettingsSummary", trace.WithAttributes(
		attribute.String("cobranch.organization.id", orgID.String()), attribute.String("cobranch.repository.id", repoID.String())))
	defer span.End()
	summaries, err := live.Follow(ctx, s.notifier, live.Poll, func(ctx context.Context) (RepositorySettingsSummary, error) {
		return s.RepositorySettingsSummary(ctx, v, orgID, repoID)
	}, orgID, repoID)
	if err != nil {
		return nil, recordFailure(span, "following the repository's settings' summary", err)
	}
	return summaries, nil
}
