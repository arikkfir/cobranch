package rest

import (
	"context"

	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/services/orgs"
)

// GetPrincipal answers who holds a username, as its address shows them, with its ETag.
func (a api) GetPrincipal(ctx context.Context, req orgsapi.GetPrincipalRequestObject) (orgsapi.GetPrincipalResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	found, err := a.orgs.Principal(ctx, v, req.Username)
	if err != nil {
		return nil, fail(err, "principal")
	}
	body := profile(found)
	tag, err := bodyTag("principal", body, nil)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return orgsapi.GetPrincipal304Response{Headers: orgsapi.GetPrincipal304ResponseHeaders{ETag: tag}}, nil
	}
	return orgsapi.GetPrincipal200JSONResponse{Body: body, Headers: orgsapi.GetPrincipal200ResponseHeaders{ETag: tag}}, nil
}

// profile is p as the API shows it.
func profile(p orgs.Profile) orgsapi.Profile {
	out := orgsapi.Profile{Id: p.ID, Kind: orgsapi.ProfileKind(p.Kind), Username: p.Username, DisplayName: p.DisplayName,
		Organizations: make([]orgsapi.ProfileOrganization, 0, len(p.Organizations))}
	for _, org := range p.Organizations {
		out.Organizations = append(out.Organizations, orgsapi.ProfileOrganization{Id: org.ID, Slug: org.Slug, Name: org.Name, Roles: mapAll(org.Roles, role)})
	}
	return out
}
