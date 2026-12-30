package rest

import (
	"context"
	"net/url"
	"strconv"

	"cobranch.dev/internal/adapters/rest/jobsapi"
	"cobranch.dev/internal/services/code"
)

// runArtifactLocation is where one of a run's artifacts is read, and written by its run.
func runArtifactLocation(org, repo string, number int64, name string) string {
	return "/v1/orgs/" + url.PathEscape(org) + "/repos/" + url.PathEscape(repo) + "/runs/" + strconv.FormatInt(number, 10) + "/artifacts/" + url.PathEscape(name)
}

// ListRunArtifacts answers the artifacts one of the repository's runs kept.
func (a api) ListRunArtifacts(ctx context.Context, req jobsapi.ListRunArtifactsRequestObject) (jobsapi.ListRunArtifactsResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	artifacts, err := a.code.RunArtifacts(ctx, v, repo.ID, req.Number)
	if err != nil {
		return nil, fail(err, "run")
	}
	return jobsapi.ListRunArtifacts200JSONResponse{Artifacts: mapAll(artifacts, runArtifact)}, nil
}

// RegisterRunArtifact registers an artifact the run the request comes from is about to upload, and answers where.
func (a api) RegisterRunArtifact(ctx context.Context, req jobsapi.RegisterRunArtifactRequestObject) (jobsapi.RegisterRunArtifactResponseObject, error) {
	if _, err := viewer(ctx); err != nil {
		return nil, err
	}
	// Not codeRepo: a job that declares no repo.read still keeps its run's artifacts.
	repo, err := a.repos.OfRun(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, fail(err, "run")
	}
	uploadURL, err := a.code.RegisterRunArtifact(ctx, repo.ID, req.Number, req.Body.Name, req.Body.SizeBytes)
	if err != nil {
		return nil, fail(err, "run")
	}
	out := jobsapi.RegisterRunArtifact201JSONResponse{Headers: jobsapi.RegisterRunArtifact201ResponseHeaders{
		Location: runArtifactLocation(req.Org, req.Repo, req.Number, req.Body.Name)}}
	if uploadURL != "" {
		out.Body.UploadURL = &uploadURL
	}
	return out, nil
}

// UploadRunArtifact writes the archive of an artifact the run the request comes from registered.
func (a api) UploadRunArtifact(ctx context.Context, req jobsapi.UploadRunArtifactRequestObject) (jobsapi.UploadRunArtifactResponseObject, error) {
	if _, err := viewer(ctx); err != nil {
		return nil, err
	}
	repo, err := a.repos.OfRun(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, fail(err, "artifact")
	}
	if err := a.code.WriteRunArtifact(ctx, repo.ID, req.Number, req.Artifact, req.Body); err != nil {
		return nil, fail(err, "artifact")
	}
	return jobsapi.UploadRunArtifact204Response{}, nil
}

// GetRunArtifact answers an artifact a run kept, with a URL of the object store that answers its archive, if it signs one.
func (a api) GetRunArtifact(ctx context.Context, req jobsapi.GetRunArtifactRequestObject) (jobsapi.GetRunArtifactResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	artifact, signedURL, err := a.code.RunArtifact(ctx, v, repo.ID, req.Number, req.Artifact)
	if err != nil {
		return nil, fail(err, "artifact")
	}
	out := runArtifact(artifact)
	if signedURL != "" {
		out.DownloadURL = &signedURL
	}
	return jobsapi.GetRunArtifact200JSONResponse(out), nil
}

// GetRunArtifactContent answers the archive of an artifact a run kept: a redirect to the object store, or the archive.
func (a api) GetRunArtifactContent(ctx context.Context, req jobsapi.GetRunArtifactContentRequestObject) (jobsapi.GetRunArtifactContentResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	artifact, signedURL, err := a.code.RunArtifact(ctx, v, repo.ID, req.Number, req.Artifact)
	if err != nil {
		return nil, fail(err, "artifact")
	}
	if signedURL != "" {
		return jobsapi.GetRunArtifactContent302Response{Headers: jobsapi.GetRunArtifactContent302ResponseHeaders{Location: signedURL}}, nil
	}
	_, body, err := a.code.OpenRunArtifact(ctx, v, repo.ID, req.Number, req.Artifact)
	if err != nil {
		return nil, fail(err, "artifact")
	}
	return jobsapi.GetRunArtifactContent200ApplicationxTarResponse{Body: body, ContentLength: artifact.Size,
		Headers: jobsapi.GetRunArtifactContent200ResponseHeaders{ContentDisposition: `attachment; filename="` + artifact.Name + `.tar"`}}, nil
}

// runArtifact is a as the API shows it.
func runArtifact(a code.RunArtifact) jobsapi.RunArtifact {
	return jobsapi.RunArtifact{Name: a.Name, SizeBytes: a.Size, CreatedAt: a.CreatedAt.UTC(), ExpiresAt: utc(a.ExpiresAt), Held: a.Held}
}
