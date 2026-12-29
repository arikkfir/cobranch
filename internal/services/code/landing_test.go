package code

import (
	"reflect"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
)

// The branches that the tests of landings merge, with the head each merged at.
var (
	loginBranch, searchBranch = &CommitBranch{ID: uuid.New(), Number: 7, Name: "login"}, &CommitBranch{ID: uuid.New(), Number: 8, Name: "search", Archived: true}
	landingPushID             = uuid.New()
)

// loginMerged is loginBranch as a push merged it: Alice's, approved by Dana and then the reviewer, and by Alice herself.
func loginMerged() MergedHead {
	return MergedHead{SHA: "login", Branch: loginBranch, Authors: []uuid.UUID{stopPeople.alice.ID}, LiveSince: stopTime(30), Reviews: []Review{
		submittedReview(stopPeople.reviewer, auth.KindAgent, ReviewChangesRequested, 1), submittedReview(stopPeople.dana, auth.KindUser, ReviewApproved, 2),
		submittedReview(stopPeople.reviewer, auth.KindAgent, ReviewApproved, 3), submittedReview(stopPeople.alice, auth.KindUser, ReviewApproved, 4)}}
}

// approvalBy is the approval that by submitted so many minutes after the branch's push.
func approvalBy(by Principal, kind auth.Kind, minutes int) Approval {
	return Approval{By: Actor{ID: by.ID, DisplayName: by.DisplayName, Kind: string(kind)}, At: *stopTime(minutes)}
}

// landingCases are commits and what the push that brought them to the default branch, at tip, says of each.
var landingCases = []struct {
	name       string
	commit     Commit
	tip        string
	count      int
	merges     []MergedHead
	wantBranch *CommitBranch
	wantCount  int
	wantLive   *time.Time
}{
	{name: "a branch's commit, with its merge commit", commit: Commit{SHA: "c1", Branch: loginBranch}, tip: "m", count: 4, merges: []MergedHead{loginMerged()},
		wantBranch: loginBranch, wantCount: 3, wantLive: stopTime(30)},
	{name: "the merge commit itself", commit: Commit{SHA: "m", Parents: []string{"old", "login"}}, tip: "m", count: 4, merges: []MergedHead{loginMerged()},
		wantBranch: loginBranch, wantCount: 3, wantLive: stopTime(30)},
	{name: "a merge by a fast-forward counts every commit", commit: Commit{SHA: "login", Branch: loginBranch}, tip: "login", count: 3, merges: []MergedHead{loginMerged()},
		wantBranch: loginBranch, wantCount: 3, wantLive: stopTime(30)},
	{name: "a commit that another branch held first", commit: Commit{SHA: "c1", Branch: searchBranch}, tip: "m", count: 4, merges: []MergedHead{loginMerged()},
		wantBranch: loginBranch, wantCount: 3, wantLive: stopTime(30)},
	{name: "two merges, by the branch that held it", commit: Commit{SHA: "c1", Branch: searchBranch}, tip: "m", count: 5,
		merges: []MergedHead{loginMerged(), {SHA: "search", Branch: searchBranch}}, wantBranch: searchBranch, wantCount: 4},
	{name: "two merges, by the merge it makes", commit: Commit{SHA: "m1", Parents: []string{"old", "login"}, Branch: searchBranch}, tip: "m2", count: 5,
		merges: []MergedHead{{SHA: "search", Branch: searchBranch}, loginMerged()}, wantBranch: loginBranch, wantCount: 4, wantLive: stopTime(30)},
	{name: "two merges, neither of which tells", commit: Commit{SHA: "c1"}, tip: "m", count: 5,
		merges: []MergedHead{loginMerged(), {SHA: "search", Branch: searchBranch}}, wantCount: 4},
	{name: "a push to the default branch itself", commit: Commit{SHA: "c1", FirstPushID: landingPushID}, tip: "c1", count: 1, wantCount: 1},
	{name: "a commit pushed there together with a merge", commit: Commit{SHA: "c1", Parents: []string{"m"}, FirstPushID: landingPushID}, tip: "c1", count: 5,
		merges: []MergedHead{loginMerged()}, wantCount: 4},
	{name: "a merge of a branch deleted for good", commit: Commit{SHA: "c1"}, tip: "m", count: 2, merges: []MergedHead{{SHA: "login"}}, wantCount: 1},
}

func TestLandingOf(t *testing.T) {
	by := &Actor{ID: stopPeople.alice.ID, DisplayName: "Alice"}
	for _, tt := range landingCases {
		t.Run(tt.name, func(t *testing.T) {
			want := &Landing{At: *stopTime(20), By: by, CommitSHA: tt.tip, Branch: tt.wantBranch, CommitCount: tt.wantCount, LiveSince: tt.wantLive, Approvals: []Approval{}}
			if tt.wantBranch == loginBranch {
				want.Approvals = []Approval{approvalBy(stopPeople.dana, auth.KindUser, 2), approvalBy(stopPeople.reviewer, auth.KindAgent, 3)}
			}
			facts := LandingFacts{PushID: landingPushID, At: *stopTime(20), By: by, CommitSHA: tt.tip, CommitCount: tt.count, Merges: tt.merges}
			if got := landingOf(tt.commit, facts); !reflect.DeepEqual(got, want) {
				t.Errorf("landingOf() = %+v, want %+v", got, want)
			}
		})
	}
}

func TestLiveSince(t *testing.T) {
	for _, tt := range []struct {
		name              string
		merged, delivered *time.Time
		want              *time.Time
	}{
		{name: "delivered after its merge", merged: stopTime(1), delivered: stopTime(5), want: stopTime(5)},
		{name: "not delivered", merged: stopTime(1)},
		{name: "merged before Cobranch recorded deliveries", merged: stopTime(1), delivered: stopTime(1)},
		{name: "a merge whose time nobody recorded", delivered: stopTime(5), want: stopTime(5)},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if got := LiveSince(tt.merged, tt.delivered); !reflect.DeepEqual(got, tt.want) {
				t.Errorf("LiveSince() = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestCommitBranchIDs(t *testing.T) {
	commits := []Commit{{SHA: "a"}, {SHA: "b", Branch: searchBranch}, {SHA: "c", Branch: searchBranch, Landing: &Landing{Branch: loginBranch}}, {SHA: "d", Landing: &Landing{}}}
	if got, want := CommitBranchIDs(commits), []uuid.UUID{searchBranch.ID, loginBranch.ID}; !reflect.DeepEqual(got, want) {
		t.Errorf("CommitBranchIDs() = %v, want %v", got, want)
	}
}
