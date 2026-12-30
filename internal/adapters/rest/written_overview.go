package rest

import (
	"context"

	"cobranch.dev/internal/services/code"
)

// GetWrittenOverview answers the overview that Cobranch wrote of the repository, or why there is none, or 304 while the
// caller holds that answer, after waiting for it to change as wait asks.
func (a api) GetWrittenOverview(ctx context.Context, req GetWrittenOverviewRequestObject) (GetWrittenOverviewResponseObject, error) {
	v, repo, waits, err := a.codeList(ctx, req.Org, req.Repo, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) (code.WrittenOverview, error) {
		o, err := a.code.WrittenOverview(ctx, v, repo.ID)
		return o, fail(err, "repository")
	}, func(ctx context.Context) (<-chan code.WrittenOverview, error) {
		overviews, err := a.code.FollowWrittenOverview(ctx, v, repo.OrgID, repo.ID)
		return overviews, fail(err, "repository")
	}, func(o code.WrittenOverview) (GetWrittenOverviewResponseObject, bool, error) {
		out := GetWrittenOverview200JSONResponse{Body: writtenOverview(o)}
		return listAnswer("written-overview", out.Body, req.Params.IfNoneMatch,
			func(etag string) GetWrittenOverviewResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) GetWrittenOverviewResponseObject {
				return GetWrittenOverview304Response{Headers: GetWrittenOverview304ResponseHeaders{ETag: etag}}
			})
	})
}

// writtenOverview is o as the API shows it.
func writtenOverview(o code.WrittenOverview) WrittenOverview {
	out := WrittenOverview{State: WrittenOverviewState(o.State)}
	if o.Text != "" {
		at := o.WrittenAt.UTC()
		out.Text, out.Html, out.Commit, out.WrittenAt = &o.Text, &o.HTML, &o.Commit, &at
	}
	if f := o.Failure; f != nil {
		out.Failure = &WrittenOverviewFailure{FailedAt: f.FailedAt.UTC(), Reason: WrittenOverviewFailureReason(f.Reason), Provider: f.Provider}
	}
	return out
}
