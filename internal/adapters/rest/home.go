package rest

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"time"

	"github.com/oapi-codegen/nullable"

	"cobranch.dev/internal/adapters/rest/accountapi"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/overview"
)

// GetHome answers the installation's home as the viewer sees it, or 304 while it is what If-None-Match names.
func (a api) GetHome(ctx context.Context, req accountapi.GetHomeRequestObject) (accountapi.GetHomeResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	var yoursAfter, publicAfter string
	if req.Params.YoursAfter != nil {
		yoursAfter = *req.Params.YoursAfter
	}
	if req.Params.PublicAfter != nil {
		publicAfter = *req.Params.PublicAfter
	}
	home, err := a.overview.Home(ctx, v, yoursAfter, publicAfter)
	if errors.Is(err, auth.ErrUnauthenticated) {
		return nil, errUnauthenticated
	}
	if err != nil {
		return nil, fail(err, "home")
	}
	out := accountapi.GetHome200JSONResponse{Body: accountapi.Home{Yours: homeGroup(home.Yours), Public: homeGroup(home.Public)}}
	if link := homeLinks(req.Params, home); link != "" {
		out.Headers.Link = &link
	}
	answer, _, err := listAnswer("home", out.Body, req.Params.IfNoneMatch,
		func(etag string) accountapi.GetHomeResponseObject { out.Headers.ETag = etag; return out },
		func(etag string) accountapi.GetHomeResponseObject {
			return accountapi.GetHome304Response{Headers: accountapi.GetHome304ResponseHeaders{ETag: etag}}
		})
	return answer, err
}

// homeGroup is g as the API shows it: each row's names, description, visibility, last push and standing, and nothing
// else.
func homeGroup(g overview.HomeGroup) accountapi.HomeGroup {
	out := accountapi.HomeGroup{Repositories: make([]accountapi.HomeRow, 0, len(g.Rows)), Next: nullable.NewNullNullable[string]()}
	if g.Next != "" {
		out.Next = nullable.NewNullableWithValue(g.Next)
	}
	for _, e := range g.Rows {
		row := accountapi.HomeRow{PushedAt: nullable.NewNullNullable[time.Time](), Standing: repositoryStanding(e.Standing)}
		row.Organization.Slug, row.Organization.Name = e.OrganizationSlug, e.OrganizationName
		row.Repository.Slug, row.Repository.Name, row.Repository.Description = e.Slug, e.Name, e.Description
		row.Repository.Visibility = accountapi.HomeRowRepositoryVisibility(e.Visibility)
		if !e.PushedAt.IsZero() {
			row.PushedAt = nullable.NewNullableWithValue(e.PushedAt.UTC())
		}
		out.Repositories = append(out.Repositories, row)
	}
	return out
}

// homeLinks is the Link header of a page of the home: each group's next page, titled with the group, on the other
// group's page as params asked for it; empty when both groups are on their last.
func homeLinks(params accountapi.GetHomeParams, home overview.Home) string {
	var links []string
	for _, group := range []struct {
		title, parameter, next string
		other                  string
		otherAfter             *string
	}{
		{title: "yours", parameter: "yoursAfter", next: home.Yours.Next, other: "publicAfter", otherAfter: params.PublicAfter},
		{title: "public", parameter: "publicAfter", next: home.Public.Next, other: "yoursAfter", otherAfter: params.YoursAfter},
	} {
		if group.next == "" {
			continue
		}
		query := url.Values{group.parameter: {group.next}}
		if group.otherAfter != nil {
			query.Set(group.other, *group.otherAfter)
		}
		links = append(links, `<?`+query.Encode()+`>; rel="next"; title="`+group.title+`"`)
	}
	return strings.Join(links, ", ")
}
