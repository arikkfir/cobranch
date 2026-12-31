package overview

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/live"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
)

// Today is what an organization's work comes to right now, as a viewer sees it: what waits for them, what moves, what
// landed since the day began, and where each repository's main runs.
type Today struct {
	// Branches are a page of those that wait for the viewer, then of those that move.
	Branches code.MovingPage
	// BranchIssues are the issues the page's branches work on, by the branch's ID, of those the viewer reads: the ones it
	// fixes first.
	BranchIssues map[uuid.UUID][]issues.RelatedIssue
	// Issues are those whose agents wait for the viewer; nil for one who reads none.
	Issues *issues.WaitingIssues
	// Mentions are the messages that mention the viewer, who hasn't opened them.
	Mentions chats.Mentions
	// Landed are the branches that merged since the day began.
	Landed code.LandedBranches
	// Mains are the mains of the repositories the viewer reads, by the repository's slug.
	Mains []RepositoryMain
	// Answered counts what the viewer did since the day began.
	Answered Answered
}

// RepositoryMain is where the main of a repository runs, which its slug names.
type RepositoryMain struct {
	Repo string
	Main Main
}

// Answered counts what one principal did that others waited for: the reviews they gave, the agents' plans they approved
// or asked to change, their messages that answered an agent in the thread of its task, and the branches they merged.
type Answered struct {
	ReviewCount       int64
	PlanCount         int64
	QuestionCount     int64
	MergedBranchCount int64
}

// TodayQuery is which Today to answer: the day as Zone has it, an IANA name, UTC when empty; the page of its branches
// that After names, the first when empty; and with AuthorID, only the branches whose head that principal wrote.
type TodayQuery struct {
	Zone     string
	AuthorID uuid.UUID
	After    string
}

// IssueReader answers the issues that Today shows; the issues' service is one.
type IssueReader interface {
	Waiting(ctx context.Context, v Viewer, orgID uuid.UUID) (issues.WaitingIssues, error)
	OfBranches(ctx context.Context, v Viewer, orgID uuid.UUID, repoIDs, branchIDs []uuid.UUID) (map[uuid.UUID][]issues.RelatedIssue, error)
}

// MentionReader answers the mentions that Today shows; the chats' service is one.
type MentionReader interface {
	Mentions(ctx context.Context, v Viewer, orgID uuid.UUID) (chats.Mentions, error)
}

// Today answers what the organization's work comes to right now, as v sees it. It takes org.read, and answers
// orgs.ErrNotFound without it; its branches and mains are those of the repositories v reads, and its issues those v
// reads, and absent for a v who reads none.
func (s *Service) Today(ctx context.Context, v Viewer, orgID uuid.UUID, q TodayQuery) (Today, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.Today", trace.WithAttributes(attribute.String("cobranch.organization.id", orgID.String()),
		attribute.String("cobranch.overview.zone", q.Zone)))
	defer span.End()
	today, err := s.today(ctx, v, orgID, q)
	return today, recordFailure(span, "reading today", err)
}

func (s *Service) today(ctx context.Context, v Viewer, orgID uuid.UUID, q TodayQuery) (Today, error) {
	permissions, err := s.authz.Holds(ctx, v.ID, auth.ScopeOrganization, orgID)
	if err != nil {
		return Today{}, fmt.Errorf("reading the viewer's permissions: %w", err)
	}
	if !slices.Contains(permissions, orgs.PermRead) {
		return Today{}, orgs.ErrNotFound
	}
	day, err := PeriodIn("", "", q.Zone, time.Now())
	if err != nil {
		return Today{}, err
	}
	var today Today
	if today.Branches, err = s.branches.MovingBranches(ctx, v, orgID, code.MovingQuery{AuthorID: q.AuthorID, After: q.After}); err != nil {
		return Today{}, fmt.Errorf("listing the moving branches: %w", err)
	}
	if today.BranchIssues, err = s.branchIssues(ctx, v, orgID, today.Branches.Branches); err != nil {
		return Today{}, err
	}
	waiting, err := s.issues.Waiting(ctx, v, orgID)
	switch {
	case err == nil:
		today.Issues = &waiting
	case !errors.Is(err, auth.ErrForbidden): // who reads no issue is told of none
		return Today{}, fmt.Errorf("listing the issues that wait: %w", err)
	}
	if today.Mentions, err = s.mentions.Mentions(ctx, v, orgID); err != nil {
		return Today{}, fmt.Errorf("listing the mentions: %w", err)
	}
	if today.Landed, err = s.branches.LandedBranches(ctx, v, orgID, q.AuthorID, day.To); err != nil {
		return Today{}, fmt.Errorf("listing the landed branches: %w", err)
	}
	readIDs, err := s.authz.Repositories(ctx, v.ID, orgID, repos.PermRead)
	if err != nil {
		return Today{}, fmt.Errorf("listing the repositories the viewer reads: %w", err)
	}
	standings, err := s.store.RepositoryStandings(ctx, readIDs)
	if err != nil {
		return Today{}, fmt.Errorf("reading the mains: %w", err)
	}
	for _, st := range standings {
		st.Main.weigh()
		today.Mains = append(today.Mains, RepositoryMain{Repo: st.Repo, Main: st.Main})
	}
	if today.Answered, err = s.store.Answered(ctx, orgID, v.ID, day.To); err != nil {
		return Today{}, fmt.Errorf("counting what the viewer answered: %w", err)
	}
	return today, nil
}

// branchIssues are the issues that branches work on, by the branch's ID.
func (s *Service) branchIssues(ctx context.Context, v Viewer, orgID uuid.UUID, branches []code.Attention) (map[uuid.UUID][]issues.RelatedIssue, error) {
	repoIDs, ids := make([]uuid.UUID, 0, len(branches)), make([]uuid.UUID, 0, len(branches))
	for _, b := range branches {
		if ids = append(ids, b.ID); !slices.Contains(repoIDs, b.RepoID) {
			repoIDs = append(repoIDs, b.RepoID)
		}
	}
	linked, err := s.issues.OfBranches(ctx, v, orgID, repoIDs, ids)
	if err != nil {
		return nil, fmt.Errorf("reading the issues of the moving branches: %w", err)
	}
	return linked, nil
}

// FollowToday sends the organization's Today, as Today answers it, at once, then again each time it changes, until ctx
// ends or a read fails, and then closes the channel. The page Today follows it.
func (s *Service) FollowToday(ctx context.Context, v Viewer, orgID uuid.UUID, q TodayQuery) (<-chan Today, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.FollowToday", trace.WithAttributes(attribute.String("cobranch.organization.id", orgID.String())))
	defer span.End()
	today, err := live.Follow(ctx, s.notifier, live.Poll, func(ctx context.Context) (Today, error) { return s.Today(ctx, v, orgID, q) }, orgID, v.ID)
	return today, recordFailure(span, "following today", err)
}
