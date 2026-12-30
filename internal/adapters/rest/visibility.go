package rest

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"cobranch.dev/internal/adapters/rest/installationapi"
	"cobranch.dev/internal/adapters/rest/publicationapi"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
)

// WithConsoleURL answers getInstallation with consoleURL, the Console's public URL, as where the Console serves; nil
// answers none.
func WithConsoleURL(consoleURL *url.URL) Option {
	return func(o *options) { o.consoleURL = consoleURL }
}

// WithGitSSHURL answers getInstallation with gitSSHURL, the Git server's SSH address, as where Git clients reach it
// over SSH; empty answers none.
func WithGitSSHURL(gitSSHURL string) Option {
	return func(o *options) { o.gitSSHURL = gitSSHURL }
}

// WithTaskLimits answers getInstallation with what ends an agent's task: turnCount turns of its model, or timeout. It
// answers none unless both are there, and rounds the timeout up to a whole second, so that none reads as 0.
func WithTaskLimits(turnCount int, timeout time.Duration) Option {
	return func(o *options) {
		if turnCount > 0 && timeout > 0 {
			o.taskLimits = &installationapi.TaskLimits{TurnCount: turnCount, TimeoutSeconds: int64((timeout + time.Second - 1) / time.Second)}
		}
	}
}

// GetInstallation answers what the installation allows of public access, where its Console and Git server answer and
// what ends its agents' tasks, or 304 while it is what If-None-Match names.
func (a api) GetInstallation(ctx context.Context, req installationapi.GetInstallationRequestObject) (installationapi.GetInstallationResponseObject, error) {
	if _, err := viewer(ctx); err != nil {
		return nil, err
	}
	installation, err := a.orgs.Installation(ctx)
	if err != nil {
		return nil, fmt.Errorf("reading what the installation allows: %w", err)
	}
	out := installationapi.GetInstallation200JSONResponse{Body: installationapi.Installation{PublicAccess: installationapi.InstallationPublicAccess(installation.PublicAccess),
		ConsoleURL: urlText(a.consoleURL), GitURL: urlText(a.gitURL), TaskLimits: a.taskLimits}}
	if a.gitURL != nil && a.gitSSHURL != "" {
		out.Body.GitSSHURL = &a.gitSSHURL
	}
	answer, _, err := listAnswer("installation", out.Body, req.Params.IfNoneMatch,
		func(etag string) installationapi.GetInstallationResponseObject { out.Headers.ETag = etag; return out },
		func(etag string) installationapi.GetInstallationResponseObject {
			return installationapi.GetInstallation304Response{Headers: installationapi.GetInstallation304ResponseHeaders{ETag: etag}}
		})
	return answer, err
}

// urlText is u written out, or nil without u.
func urlText(u *url.URL) *string {
	if u == nil {
		return nil
	}
	text := u.String()
	return &text
}

// SetOrganizationVisibility turns the organization public or private, from the version If-Match names.
func (a api) SetOrganizationVisibility(ctx context.Context, req publicationapi.SetOrganizationVisibilityRequestObject) (publicationapi.SetOrganizationVisibilityResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	match, err := versionMatch(req.Params.IfMatch, orgs.AnyVersion)
	if err != nil {
		return nil, err
	}
	org, err = a.orgs.SetVisibility(ctx, v, org.ID, match, orgs.Visibility(req.Body.Visibility))
	if err != nil {
		return nil, fail(err, "organization")
	}
	apiOrganization, err := a.withPermissions(ctx, v, org)
	if err != nil {
		return nil, err
	}
	tag, err := versionTag(org.Version, apiOrganization)
	if err != nil {
		return nil, err
	}
	return publicationapi.SetOrganizationVisibility200JSONResponse{Body: apiOrganization, Headers: publicationapi.SetOrganizationVisibility200ResponseHeaders{ETag: tag}}, nil
}

// SetRepositoryVisibility turns the repository public or private, while it is still the one If-Match names: its ETag
// as GetRepository answers it to the same viewer.
func (a api) SetRepositoryVisibility(ctx context.Context, req publicationapi.SetRepositoryVisibilityRequestObject) (publicationapi.SetRepositoryVisibilityResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	repo, permissions, err := a.repo(ctx, v, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	current, err := bodyTag("repository", repository(repo, permissions), nil)
	if err != nil {
		return nil, err
	}
	if err := tagMatch(req.Params.IfMatch, current, "repository"); err != nil {
		return nil, err
	}
	repo, err = a.repos.SetVisibility(ctx, v, repo.ID, repos.Visibility(req.Body.Visibility))
	if err != nil {
		return nil, fail(err, "repository")
	}
	_, permissions, err = a.repos.ByID(ctx, v, repo.ID)
	if err != nil {
		return nil, fail(err, "repository")
	}
	body := repository(repo, permissions)
	tag, err := bodyTag("repository", body, nil)
	if err != nil {
		return nil, err
	}
	return publicationapi.SetRepositoryVisibility200JSONResponse{Body: body, Headers: publicationapi.SetRepositoryVisibility200ResponseHeaders{ETag: tag}}, nil
}

// tagMatch answers nil while If-Match names current, the ETag of what kind names as the caller reads it now, or *: a
// refusal with 428 without the header, and with 412 for any other tag, a weak one included, since If-Match compares
// strongly.
func tagMatch(header *string, current, kind string) error {
	if header == nil || strings.TrimSpace(*header) == "" {
		return refuse(http.StatusPreconditionRequired, "precondition.required", "Name the "+kind+"'s ETag in If-Match, or * for whichever is there.")
	}
	for _, tag := range strings.Split(*header, ",") {
		if tag = strings.TrimSpace(tag); tag == "*" || tag == current {
			return nil
		}
	}
	return refuse(http.StatusPreconditionFailed, "precondition.failed", "The "+kind+" changed since you read it: read it again.")
}
