package rest

import (
	"context"
	"net/url"

	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/overview"
)

// GetOrganizationToday answers what the organization's work comes to right now, or 304 while the caller holds that
// answer, after waiting for it to change as wait asks.
func (a api) GetOrganizationToday(ctx context.Context, req orgsapi.GetOrganizationTodayRequestObject) (orgsapi.GetOrganizationTodayResponseObject, error) {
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
	}, func(today overview.Today) (orgsapi.GetOrganizationTodayResponseObject, bool, error) {
		out := orgsapi.GetOrganizationToday200JSONResponse{Body: organizationToday(today)}
		if today.Branches.Next != "" {
			link := todayLink(req.Params, today.Branches.Next)
			out.Headers.Link = &link
		}
		return listAnswer("today", out.Body, req.Params.IfNoneMatch,
			func(etag string) orgsapi.GetOrganizationTodayResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) orgsapi.GetOrganizationTodayResponseObject {
				return orgsapi.GetOrganizationToday304Response{Headers: orgsapi.GetOrganizationToday304ResponseHeaders{ETag: etag}}
			})
	})
}

// todayLink is the Link header that names the page after next of what params asked for.
func todayLink(params orgsapi.GetOrganizationTodayParams, next string) string {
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
func organizationToday(t overview.Today) orgsapi.OrganizationToday {
	out := orgsapi.OrganizationToday{
		Moving: orgsapi.MovingBranches{Count: t.Branches.Count, NeedsViewerCount: t.Branches.NeedsViewerCount,
			Branches: mapAll(t.Branches.Branches, func(b code.Attention) orgsapi.MovingBranch { return movingBranch(b, t.BranchIssues[b.ID]) })},
		Mentions: orgsapi.Mentions{Count: t.Mentions.Count, Mentions: mapAll(t.Mentions.Mentions, mention)},
		Landed:   orgsapi.LandedBranches{Count: t.Landed.Count, Branches: mapAll(t.Landed.Branches, branchSummary)},
		Mains: mapAll(t.Mains, func(m overview.RepositoryMain) orgsapi.RepositoryMain {
			return orgsapi.RepositoryMain{Repository: m.Repo, Main: mainStanding(m.Main)}
		}),
		Answered: orgsapi.Answered{ReviewCount: t.Answered.ReviewCount, PlanCount: t.Answered.PlanCount, QuestionCount: t.Answered.QuestionCount,
			MergedBranchCount: t.Answered.MergedBranchCount},
	}
	if t.Issues != nil {
		out.Issues = &orgsapi.WaitingIssues{Count: t.Issues.Count, Issues: mapAll(t.Issues.Issues, func(w issues.WaitingIssue) orgsapi.WaitingIssue {
			return orgsapi.WaitingIssue{Issue: issueOf(w.Issue), Question: optional(w.Question)}
		})}
	}
	return out
}

// mention is m as the API shows it, with what its message is on.
func mention(m chats.Mention) orgsapi.Mention {
	out := orgsapi.Mention{MessageID: m.Message.ID, Url: m.Message.URL, Author: principal(m.Message.Author), Text: m.Message.Body, MentionedAt: m.At.UTC()}
	switch m.Subject.Kind() {
	case chats.KindIssue:
		out.Issue = &orgsapi.MentionIssue{Identifier: m.Subject.IssueIdentifier, Title: m.IssueTitle}
	case chats.KindDelivery:
		out.Delivery = &orgsapi.MentionDelivery{Repository: m.Subject.RepoSlug, Number: int64(m.Subject.Number), Target: m.TargetName}
	default:
		out.Branch = &orgsapi.MentionBranch{Repository: m.Subject.RepoSlug, Number: m.BranchNumber, Name: m.Subject.Branch}
	}
	return out
}

// OpenMention takes the viewer's mention in a message off their mentions.
func (a api) OpenMention(ctx context.Context, req orgsapi.OpenMentionRequestObject) (orgsapi.OpenMentionResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	if err := a.chats.OpenMention(ctx, v, org.ID, req.MessageID); err != nil {
		return nil, fail(err, "organization")
	}
	return orgsapi.OpenMention204Response{}, nil
}

// movingBranch is b, which works on linked, as the API shows it.
func movingBranch(b code.Attention, linked []issues.RelatedIssue) orgsapi.MovingBranch {
	out := orgsapi.MovingBranch{Repository: b.Repo, Branch: branch(b.Branch), Issues: mapAll(linked, relatedIssue)}
	if b.Need != "" {
		need := orgsapi.MovingBranchNeed(b.Need)
		out.Need = &need
	}
	return out
}
