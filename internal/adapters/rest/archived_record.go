package rest

import (
	"context"

	"cobranch.dev/internal/adapters/rest/codeapi"
	"cobranch.dev/internal/adapters/rest/deliveryapi"
	"cobranch.dev/internal/services/code"
)

// GetArchivedBranchDiff answers an archived branch's change as it was when archived, or 304 while the caller holds it.
func (a api) GetArchivedBranchDiff(ctx context.Context, req codeapi.GetArchivedBranchDiffRequestObject) (codeapi.GetArchivedBranchDiffResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	filter, err := diffFilter(req.Params.Path, (*string)(req.Params.Whitespace))
	if err != nil {
		return nil, err
	}
	d, err := a.code.ArchivedBranchDiff(ctx, v, repo.ID, req.ArchivedBranchID, filter)
	if err != nil {
		return nil, diffFail(err, "branch")
	}
	tag := diffTag(d, filter)
	if matches(req.Params.IfNoneMatch, tag) {
		return codeapi.GetArchivedBranchDiff304Response{Headers: codeapi.GetArchivedBranchDiff304ResponseHeaders{ETag: tag}}, nil
	}
	return codeapi.GetArchivedBranchDiff200JSONResponse{Body: diff(d), Headers: codeapi.GetArchivedBranchDiff200ResponseHeaders{ETag: tag}}, nil
}

// GetArchivedBranchDiffCounts answers how much an archived branch's change changes, without its files, or 304 while
// the caller holds it.
func (a api) GetArchivedBranchDiffCounts(ctx context.Context, req codeapi.GetArchivedBranchDiffCountsRequestObject) (codeapi.GetArchivedBranchDiffCountsResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	c, err := a.code.ArchivedBranchDiffCounts(ctx, v, repo.ID, req.ArchivedBranchID)
	if err != nil {
		return nil, diffFail(err, "branch")
	}
	tag := etag("diff-counts", c.Head, c.Base, c.BaseTip, "", "")
	if matches(req.Params.IfNoneMatch, tag) {
		return codeapi.GetArchivedBranchDiffCounts304Response{Headers: codeapi.GetArchivedBranchDiffCounts304ResponseHeaders{ETag: tag}}, nil
	}
	return codeapi.GetArchivedBranchDiffCounts200JSONResponse{Body: codeapi.DiffCounts{Base: optional(c.Base), BaseTip: optional(c.BaseTip), Head: c.Head,
		FileCount: c.Files, Additions: c.Additions, Deletions: c.Deletions}, Headers: codeapi.GetArchivedBranchDiffCounts200ResponseHeaders{ETag: tag}}, nil
}

// ListArchivedBranchDeliveries lists a page of an archived branch's deliveries, of the kinds the query names, and
// links the next, or answers 304 while the caller holds the page, after waiting for it to change as wait asks.
func (a api) ListArchivedBranchDeliveries(ctx context.Context, req deliveryapi.ListArchivedBranchDeliveriesRequestObject) (deliveryapi.ListArchivedBranchDeliveriesResponseObject, error) {
	v, repo, waits, err := a.codeList(ctx, req.Org, req.Repo, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	before, limit, kinds, err := deliveriesQuery(req.Params.Cursor, req.Params.Limit, req.Params.Kind)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) (code.DeliveryPage, error) {
		page, err := a.code.ArchivedBranchDeliveries(ctx, v, repo.ID, req.ArchivedBranchID, kinds, before, limit)
		return page, fail(err, "branch")
	}, func(ctx context.Context) (<-chan code.DeliveryPage, error) {
		pages, err := a.code.FollowArchivedBranchDeliveries(ctx, v, repo.ID, req.ArchivedBranchID, kinds, before, limit)
		return pages, fail(err, "branch")
	}, func(page code.DeliveryPage) (deliveryapi.ListArchivedBranchDeliveriesResponseObject, bool, error) {
		out := deliveryapi.ListArchivedBranchDeliveries200JSONResponse{}
		out.Body.Deliveries = mapAll(page.Deliveries, delivery)
		if page.Next != 0 {
			link := `<?` + deliveriesNext(page.Next, kinds, limit).Encode() + `>; rel="next"`
			out.Headers.Link = &link
		}
		etag, err := bodyTag("deliveries", out.Body, out.Headers.Link)
		if err != nil {
			return nil, false, err
		}
		if matches(req.Params.IfNoneMatch, etag) {
			return deliveryapi.ListArchivedBranchDeliveries304Response{Headers: deliveryapi.ListArchivedBranchDeliveries304ResponseHeaders{ETag: etag}}, true, nil
		}
		out.Headers.ETag = etag
		return out, false, nil
	})
}
