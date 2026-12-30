package rest

import (
	"context"
	"net/url"

	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/overview"
)

// GetOrganizationToday answers what the organization's work comes to right now, or 304 while the caller holds that
// answer, after waiting for it to change as wait asks.
func (a api) GetOrganizationToday(ctx context.Context, req GetOrganizationTodayRequestObject) (GetOrganizationTodayResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	q := overview.TodayQuery{Zone: orEmpty(req.Params.Zone), After: orEmpty(req.Params.Cursor)}
	if req.Params.PrincipalID != nil {
		q.AuthorID = *req.Params.PrincipalID
	}
	return readList(ctx, waits, func(ctx context.Context) (overview.Today, error) {
		today, err := a.overview.Today(ctx, v, org.ID, q)
		return today, fail(err, "organization")
	}, func(ctx context.Context) (<-chan overview.Today, error) {
		todays, err := a.overview.FollowToday(ctx, v, org.ID, q)
		return todays, fail(err, "organization")
	}, func(today overview.Today) (GetOrganizationTodayResponseObject, bool, error) {
		out := GetOrganizationToday200JSONResponse{Body: organizationToday(today)}
		if today.Branches.Next != "" {
			link := todayLink(req.Params, today.Branches.Next)
			out.Headers.Link = &link
		}
		return listAnswer("today", out.Body, req.Params.IfNoneMatch,
			func(etag string) GetOrganizationTodayResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) GetOrganizationTodayResponseObject {
				return GetOrganizationToday304Response{Headers: GetOrganizationToday304ResponseHeaders{ETag: etag}}
			})
	})
}

// todayLink is the Link header that names the page after next of what params asked for.
func todayLink(params GetOrganizationTodayParams, next string) string {
	query := url.Values{"cursor": {next}}
	if params.Zone != nil {
		query.Set("zone", *params.Zone)
	}
	if params.PrincipalID != nil {
		query.Set("principal", params.PrincipalID.String())
	}
	return `<?` + query.Encode() + `>; rel="next"`
}

// organizationToday is t as the API shows it.
func organizationToday(t overview.Today) OrganizationToday {
	out := OrganizationToday{
		Moving: MovingBranches{Count: t.Branches.Count, NeedsViewerCount: t.Branches.NeedsViewerCount,
			Branches: mapAll(t.Branches.Branches, func(b code.Attention) MovingBranch { return movingBranch(b, t.BranchIssues[b.ID]) })},
		Landed: LandedBranches{Count: t.Landed.Count, Branches: mapAll(t.Landed.Branches, branchSummary)},
		Mains: mapAll(t.Mains, func(m overview.RepositoryMain) RepositoryMain {
			return RepositoryMain{Repository: m.Repo, Main: mainStanding(m.Main)}
		}),
		Answered: Answered{ReviewCount: t.Answered.ReviewCount, PlanCount: t.Answered.PlanCount, QuestionCount: t.Answered.QuestionCount,
			MergedBranchCount: t.Answered.MergedBranchCount},
	}
	if t.Issues != nil {
		out.Issues = &WaitingIssues{Count: t.Issues.Count, Issues: mapAll(t.Issues.Issues, func(w issues.WaitingIssue) WaitingIssue {
			return WaitingIssue{Issue: issueOf(w.Issue), Question: optional(w.Question)}
		})}
	}
	return out
}

// movingBranch is b, which works on linked, as the API shows it.
func movingBranch(b code.Attention, linked []issues.RelatedIssue) MovingBranch {
	out := MovingBranch{Repository: b.Repo, Branch: branch(b.Branch), Issues: mapAll(linked, relatedIssue)}
	if b.Need != "" {
		need := MovingBranchNeed(b.Need)
		out.Need = &need
	}
	return out
}
