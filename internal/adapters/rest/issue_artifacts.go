package rest

import (
	"context"
	"strconv"

	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/adapters/rest/issuesapi"
	"cobranch.dev/internal/services/issues"
)

// ListIssueArtifacts lists the artifacts on one of the organization's issues, or 304 while the caller holds that list,
// after waiting for it to change as wait asks.
func (a api) ListIssueArtifacts(ctx context.Context, req issuesapi.ListIssueArtifactsRequestObject) (issuesapi.ListIssueArtifactsResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) ([]issues.AttachedArtifact, error) {
		list, err := a.issues.Artifacts(ctx, v, org.ID, req.Number)
		return list, failIssue(err)
	}, func(ctx context.Context) (<-chan []issues.AttachedArtifact, error) {
		list, err := a.issues.FollowArtifacts(ctx, v, org.ID, req.Number)
		return list, failIssue(err)
	}, func(list []issues.AttachedArtifact) (issuesapi.ListIssueArtifactsResponseObject, bool, error) {
		out := issuesapi.ListIssueArtifacts200JSONResponse{}
		out.Body.Artifacts = mapAll(list, issueArtifact)
		return listAnswer("issue artifacts", out.Body, req.Params.IfNoneMatch,
			func(etag string) issuesapi.ListIssueArtifactsResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) issuesapi.ListIssueArtifactsResponseObject {
				return issuesapi.ListIssueArtifacts304Response{Headers: issuesapi.ListIssueArtifacts304ResponseHeaders{ETag: etag}}
			})
	})
}

// issueArtifact is an artifact on an issue as the API shows it.
func issueArtifact(a issues.AttachedArtifact) issuesapi.IssueArtifact {
	out := issuesapi.IssueArtifact{Id: a.ID, Title: a.Title, Kind: commonapi.ArtifactKind(a.Kind), Head: a.Head, MediaType: a.MediaType, Size: a.Size,
		OpenToReaders: a.OpenToReaders, Readable: a.Readable, Manageable: a.Manageable, AttachedAt: a.AttachedAt.UTC(), Version: a.Version}
	if a.AttachedBy != nil {
		out.AttachedBy = &commonapi.Principal{Id: a.AttachedBy.ID, DisplayName: a.AttachedBy.DisplayName, Username: optional(a.AttachedBy.Username)}
	}
	return out
}

// issueArtifactTag is a's ETag as an artifact on its issue: its version there, quoted.
func issueArtifactTag(a issues.AttachedArtifact) string {
	return `"` + strconv.FormatInt(a.Version, 10) + `"`
}

// AttachIssueArtifact puts one of the organization's artifacts on one of its issues.
func (a api) AttachIssueArtifact(ctx context.Context, req issuesapi.AttachIssueArtifactRequestObject) (issuesapi.AttachIssueArtifactResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	attachedArtifact, err := a.issues.Attach(ctx, v, org.ID, req.Number, req.Body.ArtifactID, req.Body.OpenToReaders)
	if err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.AttachIssueArtifact201JSONResponse{Body: issueArtifact(attachedArtifact), Headers: issuesapi.AttachIssueArtifact201ResponseHeaders{
		ETag: issueArtifactTag(attachedArtifact), Location: artifactLocation(org.Slug, attachedArtifact.ID)}}, nil
}

// UpdateIssueArtifact opens an artifact on one of the organization's issues to the issue's readers, or closes it.
func (a api) UpdateIssueArtifact(ctx context.Context, req issuesapi.UpdateIssueArtifactRequestObject) (issuesapi.UpdateIssueArtifactResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	version, err := artifactMatch(req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	changedArtifact, err := a.issues.SetArtifactOpen(ctx, v, org.ID, req.Number, req.ArtifactID, version, req.Body.OpenToReaders)
	if err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.UpdateIssueArtifact200JSONResponse{Body: issueArtifact(changedArtifact),
		Headers: issuesapi.UpdateIssueArtifact200ResponseHeaders{ETag: issueArtifactTag(changedArtifact)}}, nil
}

// DetachIssueArtifact takes an artifact off one of the organization's issues.
func (a api) DetachIssueArtifact(ctx context.Context, req issuesapi.DetachIssueArtifactRequestObject) (issuesapi.DetachIssueArtifactResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	version, err := artifactMatch(req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	if err := a.issues.Detach(ctx, v, org.ID, req.Number, req.ArtifactID, version); err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.DetachIssueArtifact204Response{}, nil
}
