package rest

import (
	"context"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/repos"
)

// commitsWithIssues are list, commits of repo read by themselves, in a history or in a blame, as the API shows them: each
// with how it came into main, and with the issues that the branches it names work on, of those v reads.
func (a api) commitsWithIssues(ctx context.Context, v repos.Viewer, repo repos.Repository, list []code.Commit) ([]commonapi.Commit, error) {
	linked, err := a.issues.OfBranches(ctx, v, repo.OrgID, []uuid.UUID{repo.ID}, code.CommitBranchIDs(list))
	if err != nil {
		return nil, failIssue(err)
	}
	withIssues := func(b *commonapi.CommitBranch) {
		if b != nil {
			b.Issues = new(mapAll(linked[b.Id], relatedIssue))
		}
	}
	commits := mapAll(list, commit)
	for _, c := range commits {
		withIssues(c.Branch)
		if c.Landing != nil {
			withIssues(c.Landing.Branch)
		}
	}
	return commits, nil
}

// commitBranch is the branch that brought a commit as the API shows it; nil for none.
func commitBranch(b *code.CommitBranch) *commonapi.CommitBranch {
	if b == nil {
		return nil
	}
	return &commonapi.CommitBranch{Number: int32(b.Number), Id: b.ID, Name: b.Name, Archived: b.Archived}
}

// commitLanding is how a commit came into main as the API shows it; nil while main doesn't hold it, or for a commit read
// without it.
func commitLanding(l *code.Landing) *commonapi.CommitLanding {
	if l == nil {
		return nil
	}
	out := &commonapi.CommitLanding{At: l.At.UTC(), By: actor(l.By), CommitSHA: l.CommitSHA, Branch: commitBranch(l.Branch), CommitCount: l.CommitCount,
		Approvals: mapAll(l.Approvals, func(a code.Approval) commonapi.CommitApproval {
			return commonapi.CommitApproval{By: *actor(&a.By), At: a.At.UTC()}
		})}
	if l.LiveSince != nil {
		out.LiveSince = new(l.LiveSince.UTC())
	}
	return out
}
