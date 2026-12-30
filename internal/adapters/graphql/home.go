package graphql

import (
	"context"
	"errors"

	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/overview"
)

// home reads the installation's home as the viewer sees it, a page of each group after the cursors given.
func (r *Resolver) home(ctx context.Context, yoursAfter, publicAfter *string) (*models.Home, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	var yoursCursor, publicCursor string
	if yoursAfter != nil {
		yoursCursor = *yoursAfter
	}
	if publicAfter != nil {
		publicCursor = *publicAfter
	}
	home, err := r.Overview.Home(ctx, v.User, yoursCursor, publicCursor)
	if errors.Is(err, auth.ErrUnauthenticated) {
		return nil, signInFirst(ctx)
	}
	if err != nil {
		return nil, fail(ctx, err, "home", "reading the home")
	}
	return &models.Home{Yours: homeGroup(home.Yours), Public: homeGroup(home.Public)}, nil
}

// homeGroup is g as the API shows it: each row's names, description, visibility, last push and standing, and nothing
// else.
func homeGroup(g overview.HomeGroup) *models.HomeGroup {
	out := &models.HomeGroup{Repositories: make([]*models.HomeRow, 0, len(g.Rows))}
	if g.Next != "" {
		out.Next = &g.Next
	}
	for _, e := range g.Rows {
		row := &models.HomeRow{
			Organization: &models.HomeOrganization{Slug: e.OrganizationSlug, Name: e.OrganizationName},
			Repository: &models.HomeRepository{Slug: e.Slug, Name: e.Name, Description: e.Description,
				Visibility: models.RepositoryVisibility(upper(e.Visibility))},
			Standing: repositoryStanding(e.Standing),
		}
		if !e.PushedAt.IsZero() {
			pushedAt := e.PushedAt.UTC()
			row.PushedAt = &pushedAt
		}
		out.Repositories = append(out.Repositories, row)
	}
	return out
}
