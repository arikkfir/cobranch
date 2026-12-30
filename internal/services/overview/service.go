package overview

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/live"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
)

var tracer = otel.Tracer("cobranch.dev/internal/services/overview")

// Store reads the figures of an organization and of its repositories.
type Store interface {
	// Overview reads how the organization's work stands and what it did from p's first moment until the moment after
	// its last: its counts, beside Ready and Blocked over the repositories of repoIDs, and its issues over those in
	// the scopes of issueScopeIDs, repositories and single issues, or over every issue for nil; the days of p that saw anything,
	// in p's zone, first to last; how the tasks queued in p stand now; the agents that did anything in p, but those that
	// a repository out of repoIDs declares; the MaxJobs jobs of the repositories of repoIDs that ran longest in p; and
	// those of these repositories that saw anything, each with its share. It leaves Period, Repositories and Totals
	// unset, and every day of p's without a figure out.
	Overview(ctx context.Context, orgID uuid.UUID, repoIDs, issueScopeIDs []uuid.UUID, p Period) (Overview, error)
	// SettingsCounts counts what each part of the organization's settings holds now, every count set.
	SettingsCounts(ctx context.Context, orgID uuid.UUID) (SettingsCounts, error)
	// RepositorySettingsCounts counts what the parts of the repository's settings hold of its own now.
	RepositorySettingsCounts(ctx context.Context, repoID uuid.UUID) (RepositorySettingsCounts, error)
	// RepositoryStanding reads how the repository stands: main's commit and the environments that follow it, its open
	// branches, those whose head moved since movedSince as moving, and its running runs. It leaves every Liveness and
	// the counts that not every viewer sees unset.
	RepositoryStanding(ctx context.Context, repoID uuid.UUID, movedSince time.Time) (RepositoryStanding, error)
	// RepositoryIssues counts the repository's open and Blocked issues.
	RepositoryIssues(ctx context.Context, repoID uuid.UUID) (*RepositoryIssues, error)
	// QueuedBranchCount counts the branches the repository's merge queue holds, which no visitor may read.
	QueuedBranchCount(ctx context.Context, repoID uuid.UUID) (*int64, error)
	// RepositoryStatistics sums up what the repository did over p. It leaves Period, Days, People, Agents and
	// Facts unset.
	RepositoryStatistics(ctx context.Context, repoID uuid.UUID, p Period) (RepositoryStatistics, error)
	// RepositoryFacts finds what the repository's code says of itself; nil before the Git servers worked it out.
	RepositoryFacts(ctx context.Context, repoID uuid.UUID) (*code.RepositoryFacts, error)
	// AuthorDays lists, by day of p in its zone, who wrote the commits the repository got then, and how many.
	AuthorDays(ctx context.Context, repoID uuid.UUID, p Period) ([]AuthorDay, error)
}

// Branches says which branches need a viewer: the service of the repositories' code (code.Service).
type Branches interface {
	// AttentionCount counts the repository's branches that wait for v to act.
	AttentionCount(ctx context.Context, v Viewer, repoID uuid.UUID) (int64, error)
}

// Service answers the figures of an organization and of its repositories.
type Service struct {
	store Store
	authz *auth.Authorizer
	// repositories, checks and reviewers answer the parts of the settings' summaries that other services know.
	repositories Repositories
	checks       CheckLister
	reviewers    ReviewerLister
	// branches says which of a repository's branches need whoever reads its standing.
	branches Branches
	// notifier says when an organization's figures may have changed, for those who follow them; nil, which never says,
	// leaves followers to read again once a minute.
	notifier live.Notifier
}

// NewService returns a Service over store, checking permissions with authz, which takes an organization's usage and who
// reaches a repository from repositories, their publication checks from checks, a repository's reviewers from reviewers,
// and what its branches need from branches.
func NewService(store Store, authz *auth.Authorizer, repositories Repositories, checks CheckLister, reviewers ReviewerLister, branches Branches) *Service {
	return &Service{store: store, authz: authz, repositories: repositories, checks: checks, reviewers: reviewers, branches: branches}
}

// Viewer is who an operation runs for: a signed-in user, or the user or API key a credential acts as.
type Viewer = auth.User

// Overview answers how the organization's work stands, and what it did over p, as v sees it. It takes org.read, and
// answers orgs.ErrNotFound without it. Its branches and repositories are those v reads, and its issues are counted
// among those v reads, and not at all for a viewer who reads none; its days and outcomes count every task and job run,
// as Overview says. Every day of p has its entry, and ByRepository is costliest first.
func (s *Service) Overview(ctx context.Context, v Viewer, orgID uuid.UUID, p Period) (Overview, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.Overview", trace.WithAttributes(
		attribute.String("cobranch.organization.id", orgID.String()),
		attribute.String("cobranch.overview.from", p.From.Format(dateLayout)),
		attribute.String("cobranch.overview.to", p.To.Format(dateLayout)),
		attribute.String("cobranch.overview.zone", p.Zone)))
	defer span.End()
	permissions, err := s.authz.Holds(ctx, v.ID, auth.ScopeOrganization, orgID)
	if err != nil {
		return Overview{}, recordFailure(span, "reading the overview", fmt.Errorf("reading the viewer's permissions: %w", err))
	}
	if !slices.Contains(permissions, orgs.PermRead) {
		return Overview{}, recordFailure(span, "reading the overview", orgs.ErrNotFound)
	}
	readable, err := s.authz.Repositories(ctx, v.ID, orgID, repos.PermRead)
	if err != nil {
		return Overview{}, recordFailure(span, "reading the overview", fmt.Errorf("listing the repositories the viewer reads: %w", err))
	}
	var issueScopeIDs []uuid.UUID // nil counts every issue
	if !slices.Contains(permissions, issues.PermRead) {
		if issueScopeIDs, err = s.authz.IssueScopes(ctx, v.ID, orgID, issues.PermRead); err != nil {
			return Overview{}, recordFailure(span, "reading the overview", fmt.Errorf("listing the scopes whose issues the viewer reads: %w", err))
		}
		issueScopeIDs = append([]uuid.UUID{}, issueScopeIDs...)
	}
	o, err := s.store.Overview(ctx, orgID, readable, issueScopeIDs, p)
	if err != nil {
		return Overview{}, recordFailure(span, "reading the overview", err)
	}
	o.Period, o.RepositoryCount = p, int64(len(readable))
	if issueScopeIDs != nil && len(issueScopeIDs) == 0 {
		o.Issues = nil
	}
	o.Days = everyDay(p, o.Days)
	o.Totals = Figures{}
	for _, d := range o.Days {
		o.Totals = o.Totals.add(d.Figures)
	}
	return o, nil
}

// everyDay is days with an entry for each of p's days, first to last: those days names, and none for the rest.
func everyDay(p Period, days []Day) []Day {
	byDate := make(map[string]Figures, len(days))
	for _, d := range days {
		byDate[d.Date.Format(dateLayout)] = d.Figures
	}
	all := p.Days()
	out := make([]Day, len(all))
	for i, d := range all {
		out[i] = Day{Date: d, Figures: byDate[d.Format(dateLayout)]}
	}
	return out
}

// recordFailure records err on span as the failure of what, and wraps it, unless it is an answer the viewer's request earns.
func recordFailure(span trace.Span, what string, err error) error {
	var verr *orgs.ValidationError
	if errors.Is(err, orgs.ErrNotFound) || errors.Is(err, repos.ErrNotFound) || errors.As(err, &verr) {
		return err
	}
	span.RecordError(err)
	span.SetStatus(codes.Error, what)
	return fmt.Errorf("%s: %w", what, err)
}
