package overview

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/repos"
)

// HomeRow is a repository as the installation's home lists it, with how it stands.
type HomeRow struct {
	repos.HomeEntry
	Standing RepositoryStanding
}

// HomeGroup is a page of one of the home's groups, with the cursor of the page after it: empty on the last.
type HomeGroup struct {
	Rows []HomeRow
	Next string
}

// Home is the installation's home as a viewer sees it (repos.Home), each repository with how it stands: the viewer's own
// as they see it, and the public ones as a visitor does.
type Home struct {
	Yours  HomeGroup
	Public HomeGroup
}

// Home answers the installation's home for v, a page of each group, as the repositories' service pages it, whose
// refusals it passes on. A repository deleted meanwhile is left out.
func (s *Service) Home(ctx context.Context, v Viewer, yoursAfter, publicAfter string) (Home, error) {
	ctx, span := tracer.Start(ctx, "overview.Service.Home", trace.WithAttributes(attribute.String("enduser.id", v.ID.String())))
	defer span.End()
	home, err := s.repositories.Home(ctx, v, yoursAfter, publicAfter)
	if err != nil {
		return Home{}, fmt.Errorf("listing the home's repositories: %w", err)
	}
	yours, err := s.homeGroup(ctx, v, home.Yours)
	if err != nil {
		return Home{}, recordFailure(span, "reading how the viewer's repositories stand", err)
	}
	public, err := s.homeGroup(auth.AsVisitor(ctx), v, home.Public)
	if err != nil {
		return Home{}, recordFailure(span, "reading how the public repositories stand", err)
	}
	return Home{Yours: yours, Public: public}, nil
}

// homeGroup is g with how each of its repositories stands, read organization by organization.
func (s *Service) homeGroup(ctx context.Context, v Viewer, g repos.HomeGroup) (HomeGroup, error) {
	repoIDs := map[uuid.UUID][]uuid.UUID{}
	for _, e := range g.Entries {
		repoIDs[e.OrgID] = append(repoIDs[e.OrgID], e.RepoID)
	}
	standingOf := map[uuid.UUID]RepositoryStanding{}
	for orgID, ids := range repoIDs {
		standings, err := s.standings(ctx, v, orgID, ids)
		if err != nil {
			return HomeGroup{}, fmt.Errorf("reading the standings of organization %s: %w", orgID, err)
		}
		for _, st := range standings {
			standingOf[st.RepoID] = st
		}
	}
	out := HomeGroup{Next: g.Next}
	for _, e := range g.Entries {
		if st, ok := standingOf[e.RepoID]; ok {
			out.Rows = append(out.Rows, HomeRow{HomeEntry: e, Standing: st})
		}
	}
	return out, nil
}
