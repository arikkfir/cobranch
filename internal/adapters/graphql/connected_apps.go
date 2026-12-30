package graphql

import (
	"context"
	"errors"
	"log/slog"
	"strings"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/orgs"
)

// connectedApps lists the apps the viewer let act as them, newest first.
func (r *Resolver) connectedApps(ctx context.Context) ([]*models.ConnectedApp, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	grants, err := r.Sessions.ConnectedApps(ctx, v.User.ID)
	if err != nil {
		return nil, fail(ctx, err, "connected app", "Listing the viewer's connected apps")
	}
	return nonNil(mapAll(grants, connectedApp)), nil
}

// endConnectedApp ends the access the viewer gave an app: false for an app they gave none, and FORBIDDEN under an
// app's own token.
func (r *Resolver) endConnectedApp(ctx context.Context, id string) (bool, error) {
	v, err := viewer(ctx)
	if err != nil {
		return false, err
	}
	grantID, err := uuid.Parse(id)
	if err != nil {
		return false, nil
	}
	err = r.Sessions.EndConnectedApp(ctx, v.User.ID, grantID)
	switch {
	case errors.Is(err, auth.ErrForbidden):
		return false, refuse(ctx, forbidden, "app.forbidden", "an app never manages its person's access; it ends its own by revoking its token")
	case errors.Is(err, auth.ErrNotFound):
		return false, nil
	case err != nil:
		slog.ErrorContext(ctx, "Ending an app's access failed", "error", err)
		return false, errors.New("the app's access could not be ended")
	}
	return true, nil
}

// organizationConnectedApps lists the apps that act in the organization as its members, each with its member.
func (r *Resolver) organizationConnectedApps(ctx context.Context, obj *models.Organization) ([]*models.ConnectedApp, error) {
	apps, err := resolveOrg(ctx, obj, r.Orgs.ConnectedApps, "listing the connected apps")
	if err != nil {
		return nil, err
	}
	return nonNil(mapAll(apps, func(c orgs.ConnectedApp) *models.ConnectedApp {
		out := connectedApp(c.Grant)
		out.Person = &models.Actor{ID: c.Person.ID.String(), DisplayName: c.Person.DisplayName, Username: optional(c.Person.Username), Kind: string(c.Person.Kind)}
		return out
	})), nil
}

// connectedApp is a person's grant to an app as the schema shows it.
func connectedApp(g auth.OAuthGrant) *models.ConnectedApp {
	out := &models.ConnectedApp{ID: g.ID.String(), App: &models.App{ID: g.Client.ID, Name: g.Client.Name}, RedirectURI: g.RedirectURI,
		Access: models.ConnectedAppAccess(strings.ToUpper(string(g.Access))), CreatedAt: g.CreatedAt.UTC()}
	if g.OrgIDs != nil {
		out.OrganizationIDs = mapAll(g.OrgIDs, uuid.UUID.String)
	}
	if !g.LastUsedAt.IsZero() {
		usedAt := g.LastUsedAt.UTC()
		out.LastUsedAt = &usedAt
	}
	return out
}

// appOf is the app an actor acted through; nil for none.
func appOf(c auth.OAuthClient) *models.App {
	if c.ID == "" {
		return nil
	}
	return &models.App{ID: c.ID, Name: c.Name}
}
