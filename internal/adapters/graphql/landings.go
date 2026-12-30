package graphql

import (
	"context"
	"sync"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/repos"
)

// commitsWithIssues are list, commits of repository obj read by themselves, in a history or in a blame, as the API shows
// them: each with how it came into main, and with the issues that the branches it names work on, of those v reads. One
// read brings them all, once the query asks for a branch's.
func (r *Resolver) commitsWithIssues(ctx context.Context, v repos.Viewer, obj *models.Repository, list []code.Commit) ([]*models.Commit, error) {
	orgID, err := parseID(ctx, obj.OrganizationID, "organization")
	if err != nil {
		return nil, err
	}
	repoID, err := parseID(ctx, obj.ID, "repository")
	if err != nil {
		return nil, err
	}
	readIssues := sync.OnceValues(func() (map[uuid.UUID][]issues.RelatedIssue, error) {
		return r.IssueService.OfBranches(ctx, v, orgID, []uuid.UUID{repoID}, code.CommitBranchIDs(list))
	})
	commits := mapAll(list, commit)
	for _, c := range commits {
		if c.Branch != nil {
			c.Branch.ReadIssues = readIssues
		}
		if c.Landing != nil && c.Landing.Branch != nil {
			c.Landing.Branch.ReadIssues = readIssues
		}
	}
	return commits, nil
}

// commitBranch is the branch that brought a commit as the API shows it; nil for none.
func commitBranch(b *code.CommitBranch) *models.CommitBranch {
	if b == nil {
		return nil
	}
	return &models.CommitBranch{Number: b.Number, ID: b.ID.String(), Name: b.Name, Archived: b.Archived}
}

// commitLanding is how a commit came into main as the API shows it; nil while main doesn't hold it, or for a commit read
// without it.
func commitLanding(l *code.Landing) *models.CommitLanding {
	if l == nil {
		return nil
	}
	out := &models.CommitLanding{At: l.At.UTC(), By: actor(l.By), CommitSha: l.CommitSHA, Branch: commitBranch(l.Branch), CommitCount: l.CommitCount,
		Approvals: mapAll(l.Approvals, func(a code.Approval) *models.CommitApproval {
			return &models.CommitApproval{By: actor(&a.By), At: a.At.UTC()}
		})}
	if l.LiveSince != nil {
		out.LiveSince = new(l.LiveSince.UTC())
	}
	return out
}
