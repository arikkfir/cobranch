package code

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
)

// Landing is how a commit came into its repository's default branch: with the push that moved the branch to CommitSHA,
// by whom and when, as part of Branch's merge
// (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/branch-archiving.mdx, "How a commit came into
// main"). It answers why a line is there: the branch leads to the issue, the conversation and the reviews behind it.
type Landing struct {
	At time.Time
	// By is who merged it, or pushed it there; nil once they are gone.
	By *Actor
	// CommitSHA is the merge commit, or the head itself of a branch merged by a fast-forward.
	CommitSHA string
	// Branch is the branch whose merge brought the commit, which needn't be the one that held it first; nil for a commit
	// pushed to the default branch itself, and for one a push brought among several merges, when none of them names it.
	Branch *CommitBranch
	// CommitCount is how many commits the default branch gained with it, a merge commit left out.
	CommitCount int
	// Approvals are the approvals that counted at the head merged, the oldest first.
	Approvals []Approval
	// LiveSince is since when every environment that follows the default branch holds the merge; nil until one does, and
	// when nobody recorded it.
	LiveSince *time.Time
}

// Approval is a review that approved a commit: whose, and when they submitted it.
type Approval struct {
	By Actor
	At time.Time
}

// LandingFacts are what a push brought to its repository's default branch, which the landings of its commits follow
// from. CommitCount counts the commits it brought there, its merge commit included.
type LandingFacts struct {
	PushID      uuid.UUID
	At          time.Time
	By          *Actor
	CommitSHA   string
	CommitCount int
	Merges      []MergedHead
}

// MergedHead is a branch a push merged, at the head it merged: that head's reviews in the order they were submitted, and
// its authors, whose approvals don't count. Branch is nil once the branch was deleted for good.
type MergedHead struct {
	SHA       string
	Branch    *CommitBranch
	Reviews   []Review
	Authors   []uuid.UUID
	LiveSince *time.Time
}

// landingOf is how commit c came into the default branch with the push f tells of.
func landingOf(c Commit, f LandingFacts) *Landing {
	landing := &Landing{At: f.At, By: f.By, CommitSHA: f.CommitSHA, CommitCount: f.CommitCount, Approvals: []Approval{}}
	atTip := func(m MergedHead) bool { return m.SHA == f.CommitSHA }
	if len(f.Merges) > 0 && !slices.ContainsFunc(f.Merges, atTip) {
		landing.CommitCount-- // the merge commit
	}
	merged, ok := mergeOf(c, f)
	if !ok {
		return landing
	}
	landing.Branch, landing.LiveSince = merged.Branch, merged.LiveSince
	for _, r := range Latest(merged.Reviews) {
		if approvesAsOther(r, merged.Authors) {
			landing.Approvals = append(landing.Approvals, Approval{At: r.SubmittedAt,
				By: Actor{ID: r.Reviewer.ID, DisplayName: r.Reviewer.DisplayName, Username: r.Reviewer.Username, Kind: string(r.ReviewerKind)}})
		}
	}
	slices.SortStableFunc(landing.Approvals, func(a, b Approval) int { return a.At.Compare(b.At) })
	return landing
}

// mergeOf is which of the merges f tells of brought commit c, and whether one did: the one c makes, or whose head it is;
// else the one of the branch that held c first; else the only one, unless c came with the push itself, straight to the
// default branch.
func mergeOf(c Commit, f LandingFacts) (MergedHead, bool) {
	made := func(m MergedHead) bool {
		return m.SHA == c.SHA || (len(c.Parents) > 1 && slices.Contains(c.Parents[1:], m.SHA))
	}
	held := func(m MergedHead) bool { return m.Branch != nil && c.Branch != nil && m.Branch.ID == c.Branch.ID }
	for _, is := range []func(MergedHead) bool{made, held} {
		if i := slices.IndexFunc(f.Merges, is); i >= 0 {
			return f.Merges[i], true
		}
	}
	if len(f.Merges) == 1 && c.FirstPushID != f.PushID {
		return f.Merges[0], true
	}
	return MergedHead{}, false
}

// CommitBranchIDs are the IDs of the branches that commits name, as the one that held a commit first or the one whose
// merge brought it into the default branch, each once: what the commits' readers ask the branches' issues by.
func CommitBranchIDs(commits []Commit) []uuid.UUID {
	var ids []uuid.UUID
	add := func(b *CommitBranch) {
		if b != nil && !slices.Contains(ids, b.ID) {
			ids = append(ids, b.ID)
		}
	}
	for _, c := range commits {
		add(c.Branch)
		if c.Landing != nil {
			add(c.Landing.Branch)
		}
	}
	return ids
}

// readLandings gives each of commits, the repository's, how it came into the default branch, nil for one that branch
// doesn't hold.
func (s *Service) readLandings(ctx context.Context, repoID uuid.UUID, commits []Commit) error {
	var pushIDs []uuid.UUID
	for _, c := range commits {
		if c.LandingPushID != uuid.Nil && !slices.Contains(pushIDs, c.LandingPushID) {
			pushIDs = append(pushIDs, c.LandingPushID)
		}
	}
	if len(pushIDs) == 0 {
		return nil
	}
	landings, err := s.store.Landings(ctx, repoID, pushIDs)
	if err != nil {
		return fmt.Errorf("reading how the commits came into the default branch: %w", err)
	}
	for i, c := range commits {
		if f, ok := landings[c.LandingPushID]; ok {
			commits[i].Landing = landingOf(c, f)
		}
	}
	return nil
}
