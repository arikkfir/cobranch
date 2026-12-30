package rest

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
)

// ListOrganizationAttention lists the branches of the organization that need the viewer, and why, or, with
// If-None-Match and wait, once they change.
func (a api) ListOrganizationAttention(ctx context.Context, req orgsapi.ListOrganizationAttentionRequestObject) (orgsapi.ListOrganizationAttentionResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) ([]code.Attention, error) {
		list, err := a.code.Attention(ctx, v, org.ID)
		return list, fail(err, "organization")
	}, func(ctx context.Context) (<-chan []code.Attention, error) {
		lists, err := a.code.FollowAttention(ctx, v, org.ID)
		return lists, fail(err, "organization")
	}, func(list []code.Attention) (orgsapi.ListOrganizationAttentionResponseObject, bool, error) {
		out := orgsapi.ListOrganizationAttention200JSONResponse{}
		out.Body.Branches = mapAll(list, func(b code.Attention) orgsapi.AttentionBranch {
			return orgsapi.AttentionBranch{Repository: b.Repo, Branch: branch(b.Branch), Need: orgsapi.AttentionBranchNeed(b.Need)}
		})
		return listAnswer("attention", out.Body, req.Params.IfNoneMatch,
			func(etag string) orgsapi.ListOrganizationAttentionResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) orgsapi.ListOrganizationAttentionResponseObject {
				return orgsapi.ListOrganizationAttention304Response{Headers: orgsapi.ListOrganizationAttention304ResponseHeaders{ETag: etag}}
			})
	})
}

// ListOrganizationActivity lists a page of what happened in the organization's repositories the viewer reads, and
// links the next; with If-None-Match and wait, once the page changes.
func (a api) ListOrganizationActivity(ctx context.Context, req orgsapi.ListOrganizationActivityRequestObject) (orgsapi.ListOrganizationActivityResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	var before code.ActivityCursor
	if req.Params.Cursor != nil {
		if before.At, before.ID, err = pageCursor(*req.Params.Cursor); err != nil {
			return nil, err
		}
	}
	limit := 0
	if req.Params.Limit != nil {
		limit = *req.Params.Limit
	}
	return readList(ctx, waits, func(ctx context.Context) (code.ActivityPage, error) {
		page, err := a.code.Activity(ctx, v, org.ID, before, limit)
		return page, fail(err, "organization")
	}, func(ctx context.Context) (<-chan code.ActivityPage, error) {
		pages, err := a.code.FollowActivity(ctx, v, org.ID, before, limit)
		return pages, fail(err, "organization")
	}, func(page code.ActivityPage) (orgsapi.ListOrganizationActivityResponseObject, bool, error) {
		out := orgsapi.ListOrganizationActivity200JSONResponse{}
		out.Body.Activity = mapAll(page.Activity, activity)
		if page.Next != (code.ActivityCursor{}) {
			next := url.Values{"cursor": {strconv.FormatInt(page.Next.At.UnixMicro(), 10) + "." + page.Next.ID.String()}}
			if req.Params.Limit != nil {
				next.Set("limit", strconv.Itoa(*req.Params.Limit))
			}
			link := `<?` + next.Encode() + `>; rel="next"`
			out.Headers.Link = &link
		}
		return listAnswer("activity", out.Body, req.Params.IfNoneMatch,
			func(etag string) orgsapi.ListOrganizationActivityResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) orgsapi.ListOrganizationActivityResponseObject {
				return orgsapi.ListOrganizationActivity304Response{Headers: orgsapi.ListOrganizationActivity304ResponseHeaders{ETag: etag}}
			})
	})
}

// pageCursor reads a cursor a page's Link named: the microseconds since the epoch of the entry the next page starts
// before, then a dot and its ID. Activity and archived branches page so.
func pageCursor(cursor string) (time.Time, uuid.UUID, error) {
	invalid := refuse(http.StatusBadRequest, "cursor.invalid", "Start from the cursor the previous page's Link names.")
	at, id, ok := strings.Cut(cursor, ".")
	if !ok {
		return time.Time{}, uuid.Nil, invalid
	}
	micros, err := strconv.ParseInt(at, 10, 64)
	if err != nil || micros < 1 {
		return time.Time{}, uuid.Nil, invalid
	}
	parsedID, err := uuid.Parse(id)
	if err != nil {
		return time.Time{}, uuid.Nil, invalid
	}
	return time.UnixMicro(micros), parsedID, nil
}

// activity is x as the API shows it, with only what its kind names.
func activity(x code.Activity) orgsapi.Activity {
	out := orgsapi.Activity{Id: x.ID, At: x.At.UTC(), Kind: orgsapi.ActivityKind(x.Kind), Repository: x.Repo,
		Actor: commonapi.Actor{Id: x.Actor.ID, DisplayName: x.Actor.DisplayName, Username: optional(x.Actor.Username), Kind: x.Actor.Kind},
		App:   appOf(x.Actor.App)}
	switch x.Kind {
	case code.ActivityPushed, code.ActivityMerged:
		refs := mapAll(x.Refs, func(u git.RefUpdate) orgsapi.RefUpdate {
			return orgsapi.RefUpdate{Name: u.Name, OldSHA: u.Old, NewSHA: u.New}
		})
		out.Refs, out.Commits = &refs, &x.CommitCount
		if x.RestoredBranchID != uuid.Nil {
			out.RestoredBranchID = &x.RestoredBranchID
		}
		if x.Kind == code.ActivityMerged {
			mergedHeads := mapAll(x.MergedHeads, func(h git.Head) orgsapi.MergedHead { return orgsapi.MergedHead{Branch: h.Branch, Sha: h.SHA} })
			out.MergedHeads = &mergedHeads
		}
	case code.ActivityReviewed:
		state := commonapi.ReviewState(x.Review)
		out.Sha, out.ReviewState = &x.SHA, &state
		if x.Branch != "" {
			out.Branch = &x.Branch
		}
	case code.ActivityBranchDeleted:
		out.Sha, out.Branch = &x.SHA, &x.Branch
	case code.ActivityDelivered:
		if x.SHA != "" {
			out.Sha = &x.SHA
		}
		d := x.Delivery
		out.Delivery = &orgsapi.ActivityDelivery{Number: d.Number, Kind: string(d.Kind), EnvironmentBranch: optional(d.Environment), Tag: optional(d.Tag),
			State: commonapi.DeliveryState(d.State)}
	case code.ActivityMirrorDrifted, code.ActivityMirrorFailed:
		out.Mirror = activityMirror(x)
	case code.ActivityCreated:
	}
	return out
}

// activityMirror is what x says of its mirror as the API shows it: a drift its count and how the sync that found it
// ended, a failure its reason.
func activityMirror(x code.Activity) *orgsapi.ActivityMirror {
	out := &orgsapi.ActivityMirror{Url: x.Mirror.URL}
	if x.Kind == code.ActivityMirrorDrifted {
		result := orgsapi.ActivityMirrorSyncResult(x.Mirror.SyncResult)
		out.DriftedRefCount, out.SyncResult = &x.Mirror.DriftedRefCount, &result
	} else {
		out.Reason = &x.Mirror.Reason
	}
	return out
}
