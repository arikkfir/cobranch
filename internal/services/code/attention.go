package code

import (
	"cmp"
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
)

// RepoBranch is a branch with the repository it is of, by its ID and slug.
type RepoBranch struct {
	RepoID uuid.UUID
	Repo   string
	Branch
}

// Need is why a branch needs a viewer.
type Need string

// The needs, in the order Attention lists them.
const (
	// NeedFix is a Blocked branch whose head the viewer wrote: only they move it on.
	NeedFix Need = "fix"
	// NeedReview is a branch that waits for an approval the viewer may give, of a head they neither wrote nor
	// reviewed.
	NeedReview Need = "review"
	// NeedMerge is a Ready branch the viewer may merge, which the merge queue isn't merging already.
	NeedMerge Need = "merge"
	// NeedWatch is a Processing branch whose head the viewer wrote: its jobs and reviews are still running.
	NeedWatch Need = "watch"
)

// needOrder ranks the needs as Attention lists them.
var needOrder = []Need{NeedFix, NeedReview, NeedMerge, NeedWatch}

// acts reports whether n waits for the viewer to act, as every need does but NeedWatch and none.
func (n Need) acts() bool { return n != "" && n != NeedWatch }

// Attention is a branch that needs a viewer, and why.
type Attention struct {
	RepoBranch
	Need Need
}

// attentionListed is the most branches Attention lists.
const attentionListed = 20

// Attention lists the branches of the organization that need v, at most 20: those of the repositories v reads that
// are Blocked with a head v wrote, wait for an approval v may give (reviews.submit) of a head v neither wrote nor
// reviewed, are Ready, v may merge them (repo.merge) and the merge queue doesn't hold them already, or are Processing with a head v wrote; by need in that order,
// then the latest moved first. It takes org.read, and answers orgs.ErrNotFound without it.
func (s *Service) Attention(ctx context.Context, v Viewer, orgID uuid.UUID) ([]Attention, error) {
	ctx, span := tracer.Start(ctx, "code.Service.Attention")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.organization.id", orgID.String()))
	weighed, readIDs, err := s.weighed(ctx, v, orgID)
	if err != nil {
		return nil, recordFailure(span, "listing what needs the viewer", err)
	}
	needed := slices.DeleteFunc(weighed, func(b weighedBranch) bool { return b.need == "" })
	slices.SortFunc(needed, compareWeighed)
	listed, err := s.attentionOf(ctx, readIDs, needed[:min(len(needed), attentionListed)])
	return listed, recordFailure(span, "listing what needs the viewer", err)
}

// weighedBranch is an open branch with why it needs the viewer; "" when it doesn't.
type weighedBranch struct {
	BranchState
	need Need
}

// compareWeighed orders branches by need, those that need nobody last, then the latest moved first.
func compareWeighed(a, b weighedBranch) int {
	rank := func(n Need) int {
		if n == "" {
			return len(needOrder)
		}
		return slices.Index(needOrder, n)
	}
	return cmp.Or(cmp.Compare(rank(a.need), rank(b.need)), b.UpdatedAt.Compare(a.UpdatedAt), slices.Compare(a.ID[:], b.ID[:]))
}

// weighed weighs every open branch of the organization's repositories v reads, which it answers too: orgs.ErrNotFound
// without org.read.
func (s *Service) weighed(ctx context.Context, v Viewer, orgID uuid.UUID) ([]weighedBranch, []uuid.UUID, error) {
	may, err := s.repositoriesOfMember(ctx, v, orgID, repos.PermRead, repos.PermMerge, PermReview)
	if err != nil {
		return nil, nil, err
	}
	states, err := s.store.OpenBranchStates(ctx, v.ID, may[repos.PermRead])
	if err != nil {
		return nil, nil, fmt.Errorf("reading the open branches: %w", err)
	}
	weighed := make([]weighedBranch, 0, len(states))
	for _, b := range states {
		weighed = append(weighed, weighedBranch{BranchState: b, need: needOf(v.ID, b, may)})
	}
	return weighed, may[repos.PermRead], nil
}

// attentionOf reads the branches of weighed, which are of the repositories of repoIDs, in full and in order, each with
// its repository's archive policy. One that merged or was archived meanwhile is left out.
func (s *Service) attentionOf(ctx context.Context, repoIDs []uuid.UUID, weighed []weighedBranch) ([]Attention, error) {
	ids := make([]uuid.UUID, 0, len(weighed))
	for _, b := range weighed {
		ids = append(ids, b.ID)
	}
	branches, err := s.store.BranchesAmong(ctx, repoIDs, ids)
	if err != nil {
		return nil, fmt.Errorf("reading the branches: %w", err)
	}
	listed := make([]Attention, 0, len(weighed))
	for _, w := range weighed {
		if i := slices.IndexFunc(branches, func(b RepoBranch) bool { return b.ID == w.ID }); i >= 0 {
			listed = append(listed, Attention{RepoBranch: branches[i], Need: w.need})
		}
	}
	return listed, s.applyArchivePolicies(ctx, listed)
}

// applyArchivePolicies gives each listed branch its repository's archive policy as it applies to it, as Branches does,
// reading each repository's policy once.
func (s *Service) applyArchivePolicies(ctx context.Context, listed []Attention) error {
	policies := map[uuid.UUID]*ArchivePolicy{}
	for i, a := range listed {
		policy, ok := policies[a.RepoID]
		if !ok {
			var err error
			if policy, err = s.store.ArchivePolicy(ctx, a.RepoID); err != nil {
				return fmt.Errorf("reading the archive policy of repository %s: %w", a.RepoID, err)
			}
			policies[a.RepoID] = policy
		}
		listed[i].ArchivePolicy = policyFor(policy, a.Branch)
	}
	return nil
}

// repositoriesOfMember is repositoriesWith for a v who holds org.read; orgs.ErrNotFound without it.
func (s *Service) repositoriesOfMember(ctx context.Context, v Viewer, orgID uuid.UUID, permissions ...string) (map[string][]uuid.UUID, error) {
	held, err := s.authz.Holds(ctx, v.ID, auth.ScopeOrganization, orgID)
	if err != nil {
		return nil, fmt.Errorf("reading the viewer's permissions: %w", err)
	}
	if !slices.Contains(held, orgs.PermRead) {
		return nil, orgs.ErrNotFound
	}
	return s.repositoriesWith(ctx, v, orgID, permissions...)
}

// repositoriesWith lists, for each of permissions, the organization's repositories where v holds it.
func (s *Service) repositoriesWith(ctx context.Context, v Viewer, orgID uuid.UUID, permissions ...string) (map[string][]uuid.UUID, error) {
	out := make(map[string][]uuid.UUID, len(permissions))
	for _, p := range permissions {
		ids, err := s.authz.Repositories(ctx, v.ID, orgID, p)
		if err != nil {
			return nil, fmt.Errorf("listing the repositories where the viewer holds %s: %w", p, err)
		}
		out[p] = ids
	}
	return out, nil
}

// needOf is why b needs viewer, who holds each permission on the repositories may lists for it, and "" when it doesn't.
func needOf(viewer uuid.UUID, b BranchState, may map[string][]uuid.UUID) Need {
	wrote := b.AuthorID == viewer
	switch {
	case b.Status == StatusBlocked && wrote:
		return NeedFix
	case !wrote && !b.Reviewed && waitsForApproval(viewer, b) && slices.Contains(may[PermReview], b.RepoID):
		return NeedReview
	case b.Status == StatusReady && !b.Queued && slices.Contains(may[repos.PermMerge], b.RepoID):
		return NeedMerge
	case b.Status == StatusProcessing && wrote:
		return NeedWatch
	}
	return ""
}

// waitsForApproval reports whether b waits for an approval viewer may give: its approvals check is unmet, or its check
// of viewer as a required reviewer is.
func waitsForApproval(viewer uuid.UUID, b BranchState) bool {
	return slices.ContainsFunc(b.Checks, func(c Check) bool {
		return !c.Met && (c.Kind == CheckApprovals || (c.Kind == CheckReviewer && c.PrincipalID == viewer))
	})
}
