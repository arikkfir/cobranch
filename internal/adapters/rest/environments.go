package rest

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"strconv"

	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/adapters/rest/deliveryapi"
	"cobranch.dev/internal/services/code"
)

// environment is e as the API shows it.
func environment(e code.Environment) deliveryapi.Environment {
	out := deliveryapi.Environment{Id: e.ID, Target: commonapi.Principal{Id: e.Target.ID, DisplayName: e.Target.DisplayName}, Branch: optional(e.Branch), Tag: optional(e.Tag),
		ClusterSecretID: e.ClusterSecretID, ClusterName: optional(e.ClusterName), Namespace: e.Namespace, Url: optional(e.URL),
		Renders: make([]deliveryapi.Render, 0, len(e.Renders)), SyncedAt: utc(e.SyncedAt), Sync: deliveryapi.EnvironmentSync(e.Sync),
		Health: commonapi.EnvironmentHealth(e.Health), Paused: e.Paused, DryRun: e.DryRun, CreatedAt: e.CreatedAt.UTC(), Version: e.Version}
	for _, r := range e.Renders {
		render := deliveryapi.Render{Kind: deliveryapi.RenderKind(r.Kind), Path: r.Path}
		if r.Chart != nil {
			render.Chart = &deliveryapi.RenderChart{Name: r.Chart.Name, Repository: optional(r.Chart.Repository), Version: r.Chart.Version}
		}
		out.Renders = append(out.Renders, render)
	}
	if e.BranchNumber != 0 {
		out.BranchNumber = new(int32(e.BranchNumber))
	}
	out.State, out.FailureReason = deliveryapi.EnvironmentState(e.State), optional(e.FailureReason)
	out.RetryAt, out.ObservedAt = utc(e.RetryAt), utc(e.ObservedAt)
	if e.Revision != "" {
		out.Revision = &e.Revision
	}
	if c := e.Candidate; c != nil {
		out.Candidate = &commonapi.CandidateRef{Number: c.Number, Branch: c.Branch}
	}
	if e.Latest != nil {
		latest := delivery(*e.Latest)
		out.LatestDelivery = &latest
	}
	return out
}

// delivery is d as the API shows it.
func delivery(d code.Delivery) deliveryapi.Delivery {
	out := deliveryapi.Delivery{Id: d.ID, Number: d.Number, EnvironmentID: d.EnvironmentID, Target: d.Target, Branch: optional(d.Branch), Tag: optional(d.Tag),
		Kind: commonapi.DeliveryKind(d.Kind), Subject: d.Subject, Trigger: deliveryapi.DeliveryTrigger(d.Trigger), Push: d.PushID, State: commonapi.DeliveryState(d.State),
		Reason: d.Reason, StartProblem: startProblem(d.StartProblem), DryRun: d.DryRun, StartedBy: principal(d.StartedBy), QueuedAt: d.QueuedAt.UTC(), StartedAt: utc(d.StartedAt),
		EndedAt: utc(d.EndedAt), Version: d.Version}
	if d.SHA != "" {
		out.Sha = &d.SHA
	}
	out.Estimate, out.Performance = estimate(d.Estimate), performances(d.Performance)
	return out
}

// environmentObject is o as the API shows it.
func environmentObject(o code.EnvironmentObject) deliveryapi.EnvironmentObject {
	out := deliveryapi.EnvironmentObject{Group: optional(o.Group), Version: o.Version, Kind: o.Kind, Namespace: o.Namespace, Name: o.Name,
		Health: commonapi.EnvironmentHealth(o.Health), Message: o.Message, Readiness: optional(o.Ready), CreatedAt: utc(o.CreatedAt), Root: optional(o.Root)}
	if o.DeliveryNumber != 0 {
		out.Delivery = &o.DeliveryNumber
	}
	return out
}

// deliveryTarget is t as the API shows it.
func deliveryTarget(t code.DeliveryTarget) deliveryapi.DeliveryTarget {
	return deliveryapi.DeliveryTarget{Name: t.Name, Branches: nonNil(t.Branches), Tags: nonNil(t.Tags), ReachableFrom: optional(t.ReachableFrom),
		ClusterSecretID: t.ClusterSecretID, ClusterName: optional(t.ClusterName), Namespace: t.Namespace, Url: optional(t.URL)}
}

// taggedEnvironment is e as the API shows it, with its ETag, which digests how it reads: its newest delivery, its
// target's name and its revision change without its version.
func taggedEnvironment(e code.Environment) (deliveryapi.Environment, string, error) {
	body := environment(e)
	tag, err := versionTag(e.Version, body)
	return body, tag, err
}

// taggedDelivery is d as the API shows it, with its ETag, which digests how it reads: the names of its target and of
// who started it, and how its target did, change without its version.
func taggedDelivery(d code.Delivery) (deliveryapi.Delivery, string, error) {
	body := delivery(d)
	tag, err := versionTag(d.Version, body)
	return body, tag, err
}

// deliveryLocation is the URL of the repository's delivery numbered number.
func deliveryLocation(org, repo string, number int64) string {
	return "/v1/orgs/" + url.PathEscape(org) + "/repos/" + url.PathEscape(repo) + "/deliveries/" + strconv.FormatInt(number, 10)
}

// ListEnvironments lists the repository's environments, of one branch when the query names it, or 304 while the caller
// holds them, after waiting for them to change as wait asks.
func (a api) ListEnvironments(ctx context.Context, req deliveryapi.ListEnvironmentsRequestObject) (deliveryapi.ListEnvironmentsResponseObject, error) {
	v, repo, waits, err := a.codeList(ctx, req.Org, req.Repo, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	branch := orEmpty(req.Params.Branch)
	return readList(ctx, waits, func(ctx context.Context) ([]code.Environment, error) {
		list, err := a.code.Environments(ctx, v, repo.ID, branch)
		return list, fail(err, "repository")
	}, func(ctx context.Context) (<-chan []code.Environment, error) {
		lists, err := a.code.FollowEnvironments(ctx, v, repo.ID, branch)
		return lists, fail(err, "repository")
	}, func(list []code.Environment) (deliveryapi.ListEnvironmentsResponseObject, bool, error) {
		out := deliveryapi.ListEnvironments200JSONResponse{}
		out.Body.Environments = mapAll(list, environment)
		return listAnswer("environments", out.Body, req.Params.IfNoneMatch,
			func(etag string) deliveryapi.ListEnvironmentsResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) deliveryapi.ListEnvironmentsResponseObject {
				return deliveryapi.ListEnvironments304Response{Headers: deliveryapi.ListEnvironments304ResponseHeaders{ETag: etag}}
			})
	})
}

// GetEnvironment answers one of the repository's environments, or 304 while the caller holds how it reads, after
// waiting for it to change as wait asks.
func (a api) GetEnvironment(ctx context.Context, req deliveryapi.GetEnvironmentRequestObject) (deliveryapi.GetEnvironmentResponseObject, error) {
	v, repo, waits, err := a.codeList(ctx, req.Org, req.Repo, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) (code.Environment, error) {
		e, err := a.code.Environment(ctx, v, repo.ID, req.Environment)
		return e, fail(err, "environment")
	}, func(ctx context.Context) (<-chan code.Environment, error) {
		e, err := a.code.FollowEnvironment(ctx, v, repo.ID, req.Environment)
		return e, fail(err, "environment")
	}, func(e code.Environment) (deliveryapi.GetEnvironmentResponseObject, bool, error) {
		body, tag, err := taggedEnvironment(e)
		if err != nil {
			return nil, false, err
		}
		if matches(req.Params.IfNoneMatch, tag) {
			return deliveryapi.GetEnvironment304Response{Headers: deliveryapi.GetEnvironment304ResponseHeaders{ETag: tag}}, true, nil
		}
		return deliveryapi.GetEnvironment200JSONResponse{Body: body, Headers: deliveryapi.GetEnvironment200ResponseHeaders{ETag: tag}}, false, nil
	})
}

// ListEnvironmentObjects lists what one of the repository's environments holds, in order, or 304 while the caller
// holds it, after waiting for it to change as wait asks.
func (a api) ListEnvironmentObjects(ctx context.Context, req deliveryapi.ListEnvironmentObjectsRequestObject) (deliveryapi.ListEnvironmentObjectsResponseObject, error) {
	v, repo, waits, err := a.codeList(ctx, req.Org, req.Repo, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) ([]code.EnvironmentObject, error) {
		list, err := a.code.EnvironmentObjects(ctx, v, repo.ID, req.Environment)
		return list, fail(err, "environment")
	}, func(ctx context.Context) (<-chan []code.EnvironmentObject, error) {
		lists, err := a.code.FollowEnvironmentObjects(ctx, v, repo.ID, req.Environment)
		return lists, fail(err, "environment")
	}, func(list []code.EnvironmentObject) (deliveryapi.ListEnvironmentObjectsResponseObject, bool, error) {
		out := deliveryapi.ListEnvironmentObjects200JSONResponse{}
		out.Body.Objects = mapAll(list, environmentObject)
		return listAnswer("objects", out.Body, req.Params.IfNoneMatch,
			func(etag string) deliveryapi.ListEnvironmentObjectsResponseObject {
				out.Headers.ETag = etag
				return out
			},
			func(etag string) deliveryapi.ListEnvironmentObjectsResponseObject {
				return deliveryapi.ListEnvironmentObjects304Response{Headers: deliveryapi.ListEnvironmentObjects304ResponseHeaders{ETag: etag}}
			})
	})
}

// ListDeliveryTargets lists the targets the repository's default branch declares, or 304 while the caller holds them,
// after waiting for them to change as wait asks.
func (a api) ListDeliveryTargets(ctx context.Context, req deliveryapi.ListDeliveryTargetsRequestObject) (deliveryapi.ListDeliveryTargetsResponseObject, error) {
	v, repo, waits, err := a.codeList(ctx, req.Org, req.Repo, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) ([]code.DeliveryTarget, error) {
		list, err := a.code.DeliveryTargets(ctx, v, repo.ID)
		return list, fail(err, "repository")
	}, func(ctx context.Context) (<-chan []code.DeliveryTarget, error) {
		lists, err := a.code.FollowDeliveryTargets(ctx, v, repo.ID)
		return lists, fail(err, "repository")
	}, func(list []code.DeliveryTarget) (deliveryapi.ListDeliveryTargetsResponseObject, bool, error) {
		out := deliveryapi.ListDeliveryTargets200JSONResponse{}
		out.Body.Targets = mapAll(list, deliveryTarget)
		return listAnswer("targets", out.Body, req.Params.IfNoneMatch,
			func(etag string) deliveryapi.ListDeliveryTargetsResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) deliveryapi.ListDeliveryTargetsResponseObject {
				return deliveryapi.ListDeliveryTargets304Response{Headers: deliveryapi.ListDeliveryTargets304ResponseHeaders{ETag: etag}}
			})
	})
}

// ListDeliveries lists a page of one of the repository's environments' deliveries, of the kinds the query names, and
// links the next, or answers 304 while the caller holds the page, after waiting for it to change as wait asks.
func (a api) ListDeliveries(ctx context.Context, req deliveryapi.ListDeliveriesRequestObject) (deliveryapi.ListDeliveriesResponseObject, error) {
	v, repo, waits, err := a.codeList(ctx, req.Org, req.Repo, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	before, limit, kinds, err := deliveriesQuery(req.Params.Cursor, req.Params.Limit, req.Params.Kind)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) (code.DeliveryPage, error) {
		page, err := a.code.Deliveries(ctx, v, repo.ID, req.Environment, kinds, before, limit)
		return page, fail(err, "environment")
	}, func(ctx context.Context) (<-chan code.DeliveryPage, error) {
		pages, err := a.code.FollowDeliveries(ctx, v, repo.ID, req.Environment, kinds, before, limit)
		return pages, fail(err, "environment")
	}, func(page code.DeliveryPage) (deliveryapi.ListDeliveriesResponseObject, bool, error) {
		out := deliveryapi.ListDeliveries200JSONResponse{}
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
			return deliveryapi.ListDeliveries304Response{Headers: deliveryapi.ListDeliveries304ResponseHeaders{ETag: etag}}, true, nil
		}
		out.Headers.ETag = etag
		return out, false, nil
	})
}

// deliveriesQuery is the page of deliveries a query asks for: where it starts, how long it is and the kinds it holds.
func deliveriesQuery(cursor *string, pageLimit *int, kind *[]commonapi.DeliveryKind) (int64, int, []code.DeliveryKind, error) {
	before, limit := int64(0), 0
	if cursor != nil {
		var err error
		if before, err = strconv.ParseInt(*cursor, 10, 64); err != nil || before < 1 {
			return 0, 0, nil, refuse(http.StatusBadRequest, "cursor.invalid", "Start from the cursor the previous page's Link names.")
		}
	}
	if pageLimit != nil {
		limit = *pageLimit
	}
	var kinds []code.DeliveryKind
	if kind != nil {
		for _, k := range *kind {
			kinds = append(kinds, code.DeliveryKind(k))
		}
	}
	return before, limit, kinds, nil
}

// deliveriesNext is the query of the page of deliveries of kinds, limit long, after the one that ends at next.
func deliveriesNext(next int64, kinds []code.DeliveryKind, limit int) url.Values {
	q := url.Values{"cursor": {strconv.FormatInt(next, 10)}}
	for _, k := range kinds {
		q.Add("kind", string(k))
	}
	if limit != 0 {
		q.Set("limit", strconv.Itoa(limit))
	}
	return q
}

// Redeliver queues a delivery of the head of one of the repository's environments' branch for the viewer, and names
// it in Location.
func (a api) Redeliver(ctx context.Context, req deliveryapi.RedeliverRequestObject) (deliveryapi.RedeliverResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	repo, err := a.codeRepo(ctx, v, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	d, err := a.code.Redeliver(ctx, v, repo.ID, req.Environment)
	if err != nil {
		return nil, fail(err, "environment")
	}
	body, tag, err := taggedDelivery(d)
	if err != nil {
		return nil, err
	}
	headers := deliveryapi.Redeliver202ResponseHeaders{ETag: tag, Location: deliveryLocation(req.Org, req.Repo, d.Number)}
	return deliveryapi.Redeliver202JSONResponse{Body: body, Headers: headers}, nil
}

// PauseEnvironment pauses one of the repository's environments for the viewer.
func (a api) PauseEnvironment(ctx context.Context, req deliveryapi.PauseEnvironmentRequestObject) (deliveryapi.PauseEnvironmentResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	repo, err := a.codeRepo(ctx, v, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	e, err := a.code.PauseEnvironment(ctx, v, repo.ID, req.Environment)
	if err != nil {
		return nil, fail(err, "environment")
	}
	body, tag, err := taggedEnvironment(e)
	if err != nil {
		return nil, err
	}
	return deliveryapi.PauseEnvironment200JSONResponse{Body: body, Headers: deliveryapi.PauseEnvironment200ResponseHeaders{ETag: tag}}, nil
}

// ResumeEnvironment resumes one of the repository's paused environments for the viewer.
func (a api) ResumeEnvironment(ctx context.Context, req deliveryapi.ResumeEnvironmentRequestObject) (deliveryapi.ResumeEnvironmentResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	repo, err := a.codeRepo(ctx, v, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	e, err := a.code.ResumeEnvironment(ctx, v, repo.ID, req.Environment)
	if err != nil {
		return nil, fail(err, "environment")
	}
	body, tag, err := taggedEnvironment(e)
	if err != nil {
		return nil, err
	}
	return deliveryapi.ResumeEnvironment200JSONResponse{Body: body, Headers: deliveryapi.ResumeEnvironment200ResponseHeaders{ETag: tag}}, nil
}

// GetDelivery answers one of the repository's deliveries, or 304 while the caller holds how it reads.
func (a api) GetDelivery(ctx context.Context, req deliveryapi.GetDeliveryRequestObject) (deliveryapi.GetDeliveryResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	repo, err := a.codeRepo(ctx, v, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	d, err := a.code.Delivery(ctx, v, repo.ID, req.Number)
	if err != nil {
		return nil, fail(err, "delivery")
	}
	body, tag, err := taggedDelivery(d)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return deliveryapi.GetDelivery304Response{Headers: deliveryapi.GetDelivery304ResponseHeaders{ETag: tag}}, nil
	}
	return deliveryapi.GetDelivery200JSONResponse{Body: body, Headers: deliveryapi.GetDelivery200ResponseHeaders{ETag: tag}}, nil
}

// StartDelivery queues one of the repository's waiting deliveries for the viewer, and names it in Location.
func (a api) StartDelivery(ctx context.Context, req deliveryapi.StartDeliveryRequestObject) (deliveryapi.StartDeliveryResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	repo, err := a.codeRepo(ctx, v, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	d, err := a.code.StartDelivery(ctx, v, repo.ID, req.Number)
	if err != nil {
		return nil, fail(err, "delivery")
	}
	body, tag, err := taggedDelivery(d)
	if err != nil {
		return nil, err
	}
	headers := deliveryapi.StartDelivery202ResponseHeaders{ETag: tag, Location: deliveryLocation(req.Org, req.Repo, d.Number)}
	return deliveryapi.StartDelivery202JSONResponse{Body: body, Headers: headers}, nil
}

// UploadManifests keeps the render of one of a delivery's roots, which its pod uploads with the delivery's own
// token, and names it in Location. It reads one byte past the most a render may be, so that a larger one is refused as such.
func (a api) UploadManifests(ctx context.Context, req deliveryapi.UploadManifestsRequestObject) (deliveryapi.UploadManifestsResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	repo, err := a.codeRepo(ctx, v, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	manifests, err := io.ReadAll(io.LimitReader(req.Body, code.MaxRender+1))
	if err != nil {
		return nil, refuse(http.StatusBadRequest, "request.invalid", "Reading the render failed: "+err.Error())
	}
	root := ""
	if req.Params.Root != nil {
		root = *req.Params.Root
	}
	if err := a.code.UploadRender(ctx, v, repo.ID, req.Number, root, manifests); err != nil {
		return nil, fail(err, "delivery")
	}
	location := deliveryLocation(req.Org, req.Repo, req.Number) + "/manifests"
	return deliveryapi.UploadManifests201Response{Headers: deliveryapi.UploadManifests201ResponseHeaders{Location: location}}, nil
}
