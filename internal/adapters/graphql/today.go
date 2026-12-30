package graphql

import (
	"github.com/google/uuid"

	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/overview"
)

// organizationToday is t of the organization orgID as the API shows it.
func organizationToday(orgID uuid.UUID, t overview.Today) *OrganizationToday {
	out := &OrganizationToday{
		Moving: &MovingBranches{Count: t.Branches.Count, NeedsViewerCount: t.Branches.NeedsViewerCount, NextCursor: optional(t.Branches.Next),
			Branches: mapAll(t.Branches.Branches, func(b code.Attention) *MovingBranch { return movingBranch(orgID, b, t.BranchIssues[b.ID]) })},
		Landed: &LandedBranches{Count: t.Landed.Count, Branches: mapAll(t.Landed.Branches, branchSummary)},
		Mains: mapAll(t.Mains, func(m overview.RepositoryMain) *RepositoryMain {
			return &RepositoryMain{Repository: m.Repo, Main: mainStanding(m.Main)}
		}),
		Answered: &Answered{ReviewCount: t.Answered.ReviewCount, PlanCount: t.Answered.PlanCount, QuestionCount: t.Answered.QuestionCount,
			MergedBranchCount: t.Answered.MergedBranchCount},
	}
	if t.Issues != nil {
		out.Issues = &WaitingIssues{Count: t.Issues.Count, Issues: mapAll(t.Issues.Issues, func(w issues.WaitingIssue) *WaitingIssue {
			return &WaitingIssue{Issue: issueOf(w.Issue), Question: optional(w.Question)}
		})}
	}
	return out
}

// movingBranch is b of the organization orgID, which works on linked, as the API shows it, the branch knowing the
// repository its issue and environments resolve from.
func movingBranch(orgID uuid.UUID, b code.Attention, linked []issues.RelatedIssue) *MovingBranch {
	out := &MovingBranch{Repository: b.Repo, Branch: branch(b.Branch), Issues: mapAll(linked, relatedIssue)}
	out.Branch.orgID, out.Branch.repoID = orgID, b.RepoID
	if b.Need != "" {
		need := attentionNeeds[b.Need]
		out.Need = &need
	}
	return out
}
