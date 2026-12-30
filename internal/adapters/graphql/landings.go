package graphql

import (
	"context"
	"sync"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/repos"
)

// CommitBranch is the branch that brought a commit as the schema shows it, with the read its issues come with, which the
// commits of one answer share; nil where they come without them.
type CommitBranch struct {
	Number     int    `json:"number"`
	ID         string `json:"id"`
	Name       string `json:"name"`
	Archived   bool   `json:"archived"`
	readIssues func() (map[uuid.UUID][]issues.RelatedIssue, error)
}

// commitsWithIssues are list, commits of repository obj read by themselves, in a history or in a blame, as the API shows
// them: each with how it came into main, and with the issues that the branches it names work on, of those v reads. One
// read brings them all, once the query asks for a branch's.
func (r *Resolver) commitsWithIssues(ctx context.Context, v repos.Viewer, obj *Repository, list []code.Commit) ([]*Commit, error) {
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
			c.Branch.readIssues = readIssues
		}
		if c.Landing != nil && c.Landing.Branch != nil {
			c.Landing.Branch.readIssues = readIssues
		}
	}
	return commits, nil
}

// commitBranch is the branch that brought a commit as the API shows it; nil for none.
func commitBranch(b *code.CommitBranch) *CommitBranch {
	if b == nil {
		return nil
	}
	return &CommitBranch{Number: b.Number, ID: b.ID.String(), Name: b.Name, Archived: b.Archived}
}

// commitLanding is how a commit came into main as the API shows it; nil while main doesn't hold it, or for a commit read
// without it.
func commitLanding(l *code.Landing) *CommitLanding {
	if l == nil {
		return nil
	}
	out := &CommitLanding{At: l.At.UTC(), By: actor(l.By), CommitSha: l.CommitSHA, Branch: commitBranch(l.Branch), CommitCount: l.CommitCount,
		Approvals: mapAll(l.Approvals, func(a code.Approval) *CommitApproval { return &CommitApproval{By: actor(&a.By), At: a.At.UTC()} })}
	if l.LiveSince != nil {
		out.LiveSince = new(l.LiveSince.UTC())
	}
	return out
}
