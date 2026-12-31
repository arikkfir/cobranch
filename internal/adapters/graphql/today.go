package graphql

import (
	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/overview"
)

// organizationToday is t of the organization orgID as the API shows it.
func organizationToday(orgID uuid.UUID, t overview.Today) *models.OrganizationToday {
	out := &models.OrganizationToday{
		Moving: &models.MovingBranches{Count: t.Branches.Count, NeedsViewerCount: t.Branches.NeedsViewerCount, NextCursor: optional(t.Branches.Next),
			Branches: mapAll(t.Branches.Branches, func(b code.Attention) *models.MovingBranch { return movingBranch(orgID, b, t.BranchIssues[b.ID]) })},
		Mentions: &models.Mentions{Count: t.Mentions.Count, Mentions: mapAll(t.Mentions.Mentions, mention)},
		Landed:   &models.LandedBranches{Count: t.Landed.Count, Branches: mapAll(t.Landed.Branches, branchSummary)},
		Mains: mapAll(t.Mains, func(m overview.RepositoryMain) *models.RepositoryMain {
			return &models.RepositoryMain{Repository: m.Repo, Main: mainStanding(m.Main)}
		}),
		Answered: &models.Answered{ReviewCount: t.Answered.ReviewCount, PlanCount: t.Answered.PlanCount, QuestionCount: t.Answered.QuestionCount,
			MergedBranchCount: t.Answered.MergedBranchCount},
	}
	if t.Issues != nil {
		out.Issues = &models.WaitingIssues{Count: t.Issues.Count, Issues: mapAll(t.Issues.Issues, func(w issues.WaitingIssue) *models.WaitingIssue {
			return &models.WaitingIssue{Issue: issueOf(w.Issue), Question: optional(w.Question)}
		})}
	}
	return out
}

// mention is m as the API shows it, with what its message is on.
func mention(m chats.Mention) *models.Mention {
	out := &models.Mention{MessageID: m.Message.ID.String(), URL: m.Message.URL, Author: commitPrincipal(m.Message.Author), Text: m.Message.Body, MentionedAt: m.At.UTC()}
	switch m.Subject.Kind() {
	case chats.KindIssue:
		out.Issue = &models.MentionIssue{Identifier: m.Subject.IssueIdentifier, Title: m.IssueTitle}
	case chats.KindDelivery:
		out.Delivery = &models.MentionDelivery{Repository: m.Subject.RepoSlug, Number: int64(m.Subject.Number), Target: m.TargetName}
	default:
		out.Branch = &models.MentionBranch{Repository: m.Subject.RepoSlug, Number: int(m.BranchNumber), Name: m.Subject.Branch}
	}
	return out
}

// movingBranch is b of the organization orgID, which works on linked, as the API shows it, the branch knowing the
// repository its issue and environments resolve from.
func movingBranch(orgID uuid.UUID, b code.Attention, linked []issues.RelatedIssue) *models.MovingBranch {
	out := &models.MovingBranch{Repository: b.Repo, Branch: branch(b.Branch), Issues: mapAll(linked, relatedIssue)}
	out.Branch.OrgID, out.Branch.RepoID = orgID, b.RepoID
	if b.Need != "" {
		need := attentionNeeds[b.Need]
		out.Need = &need
	}
	return out
}
