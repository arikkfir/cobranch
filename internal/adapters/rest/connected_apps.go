package rest

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"cobranch.dev/internal/adapters/rest/accountapi"
	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/orgs"
)

// ListMyConnectedApps lists the apps the viewer let act as them, newest first.
func (a api) ListMyConnectedApps(ctx context.Context, _ accountapi.ListMyConnectedAppsRequestObject) (accountapi.ListMyConnectedAppsResponseObject, error) {
	v, ok := auth.Viewer(ctx)
	if !ok {
		return nil, errUnauthenticated
	}
	grants, err := a.sessions.ConnectedApps(ctx, v.User.ID)
	if err != nil {
		return nil, fmt.Errorf("listing the connected apps: %w", err)
	}
	return accountapi.ListMyConnectedApps200JSONResponse{ConnectedApps: nonNil(mapAll(grants, connectedApp))}, nil
}

// EndMyConnectedApp ends the access the viewer gave an app; an app's own token ends none.
func (a api) EndMyConnectedApp(ctx context.Context, req accountapi.EndMyConnectedAppRequestObject) (accountapi.EndMyConnectedAppResponseObject, error) {
	v, ok := auth.Viewer(ctx)
	if !ok {
		return nil, errUnauthenticated
	}
	err := a.sessions.EndConnectedApp(ctx, v.User.ID, req.Id)
	if errors.Is(err, auth.ErrForbidden) {
		return nil, refuse(http.StatusForbidden, "app.forbidden", "An app never manages its person's access; it ends its own by revoking its token.")
	}
	if errors.Is(err, auth.ErrNotFound) {
		return nil, refuse(http.StatusNotFound, "connected_app.not_found", "You gave no such app access.")
	}
	if err != nil {
		return nil, fmt.Errorf("ending the app's access: %w", err)
	}
	return accountapi.EndMyConnectedApp204Response{}, nil
}

// ListOrganizationConnectedApps lists the apps that act in the organization as its members, each with its member; a
// client follows the list with If-None-Match and waitSeconds, as Settings · Connected apps does.
func (a api) ListOrganizationConnectedApps(ctx context.Context, req orgsapi.ListOrganizationConnectedAppsRequestObject) (orgsapi.ListOrganizationConnectedAppsResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) ([]orgs.ConnectedApp, error) {
		list, err := a.orgs.ConnectedApps(ctx, v, org.ID)
		return list, fail(err, "organization")
	}, func(ctx context.Context) (<-chan []orgs.ConnectedApp, error) {
		lists, err := a.orgs.FollowConnectedApps(ctx, v, org.ID)
		return lists, fail(err, "organization")
	}, func(list []orgs.ConnectedApp) (orgsapi.ListOrganizationConnectedAppsResponseObject, bool, error) {
		out := orgsapi.ListOrganizationConnectedApps200JSONResponse{}
		out.Body.ConnectedApps = nonNil(mapAll(list, organizationConnectedApp))
		return listAnswer("connected_apps", out.Body, req.Params.IfNoneMatch,
			func(etag string) orgsapi.ListOrganizationConnectedAppsResponseObject {
				out.Headers.ETag = etag
				return out
			},
			func(etag string) orgsapi.ListOrganizationConnectedAppsResponseObject {
				return orgsapi.ListOrganizationConnectedApps304Response{Headers: orgsapi.ListOrganizationConnectedApps304ResponseHeaders{ETag: etag}}
			})
	})
}

// organizationConnectedApp is an app that acts in the organization as the API shows it, with the member who let it.
func organizationConnectedApp(c orgs.ConnectedApp) commonapi.ConnectedApp {
	out := connectedApp(c.Grant)
	out.Person = &commonapi.Principal{Id: c.Person.ID, DisplayName: c.Person.DisplayName, Username: optional(c.Person.Username)}
	return out
}

// connectedApp is a person's grant to an app as the API shows it.
func connectedApp(g auth.OAuthGrant) commonapi.ConnectedApp {
	out := commonapi.ConnectedApp{Id: g.ID, App: commonapi.App{Id: g.Client.ID, Name: g.Client.Name}, RedirectURI: g.RedirectURI,
		Access: commonapi.ConnectedAppAccess(g.Access), CreatedAt: g.CreatedAt.UTC()}
	if g.OrgIDs != nil {
		orgIDs := g.OrgIDs
		out.OrganizationIDs = &orgIDs
	}
	if !g.LastUsedAt.IsZero() {
		usedAt := g.LastUsedAt.UTC()
		out.LastUsedAt = &usedAt
	}
	return out
}

// appOf is the app an actor acted through, as the API shows it beside them; nil for none.
func appOf(c auth.OAuthClient) *commonapi.App {
	if c.ID == "" {
		return nil
	}
	return &commonapi.App{Id: c.ID, Name: c.Name}
}
