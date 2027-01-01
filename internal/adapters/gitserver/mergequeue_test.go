package gitserver_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/postgres"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
)

// queueSetup is a repository whose main requires ci/build, with feature a commit ahead of where main was, Ready and
// queued by Olivia's auto-merge: the stack, the clone, feature's head and main's tip.
type queueSetup struct {
	s       *stack
	dir     string
	feature string
	main    string
}

// queueFeature sets up a queueSetup. When mainMoves is true, main gets a commit of its own after feature branched, of
// mainFile, so that feature's candidate holds files its head lacks.
func queueFeature(t *testing.T, mainMoves bool, mainFile string) queueSetup {
	t.Helper()
	return queueFeatureFor(t, newStack(t), oliviaHolder, mainMoves, mainFile)
}

// queueFeatureFor sets up a queueSetup on s whose auto-merge is holder's, as queueFeature does for Olivia.
func queueFeatureFor(t *testing.T, s *stack, holder code.MergeHolder, mainMoves bool, mainFile string) queueSetup {
	t.Helper()
	dir := clone(t, s.websiteURL(s.base, olivia))
	mustGit(t, dir, "checkout", "-q", "-b", "main")
	commit(t, dir, "README.md", "# Website\n")
	commit(t, dir, "cobranch.yaml", requireAnnotation)
	mustGit(t, dir, "push", "-q", "origin", "main")
	mustGit(t, dir, "checkout", "-q", "-b", "feature")
	feature := commit(t, dir, "feature.txt", "a feature\n")
	mustGit(t, dir, "push", "-q", "origin", "feature")
	if mainMoves {
		mustGit(t, dir, "checkout", "-q", "main")
		commit(t, dir, mainFile, "main moved on\n")
		mustGit(t, dir, "push", "-q", s.bypassURL(), "main")
	}
	s.process()
	main := mainTip(t, s)
	store := postgres.NewCodeStore(s.pool)
	if _, _, err := store.EnableAutoMerge(t.Context(), holder, website, "feature", 0, code.MethodMerge); err != nil {
		t.Fatal(err)
	}
	annotate(t, s, feature, code.AnnotationSuccessful) // feature stands Ready, which queues it
	return queueSetup{s: s, dir: dir, feature: feature, main: main}
}

// oliviaHolder is Olivia as she holds an auto-merge.
var oliviaHolder = code.MergeHolder{Principal: auth.Principal{ID: olivia, Kind: auth.KindUser, DisplayName: "Olivia"}}

// mainTip reads main's tip in Acme's website.
func mainTip(t *testing.T, s *stack) string {
	t.Helper()
	return query[string](t, s.pool, "SELECT sha FROM refs WHERE repo_id = $1 AND name = 'refs/heads/main'", website)
}

// next takes the merge queue's next step, which must find one, and processes the pushes it made.
func (q queueSetup) next(t *testing.T) {
	t.Helper()
	queuer := code.NewMergeQueuer(postgres.NewCodeStore(q.s.pool), q.s.server(t.TempDir()))
	if claimed, err := queuer.Next(t.Context()); !claimed || err != nil {
		t.Fatalf("Next() = %v, %v; want a step taken", claimed, err)
	}
	q.s.process()
}

// candidate reads candidate #number's commit, outcome and message, and whether its hidden branch is live.
func (q queueSetup) candidate(t *testing.T, number int) (sha, outcome, message string, live bool) {
	t.Helper()
	var ended *string
	if err := q.s.pool.QueryRow(context.Background(), "SELECT sha, outcome, message FROM merge_queue_candidates WHERE repo_id = $1 AND number = $2",
		website, number).Scan(&sha, &ended, &message); err != nil {
		t.Fatalf("reading candidate #%d: %v", number, err)
	}
	if ended != nil {
		outcome = *ended
	}
	live = query[bool](t, q.s.pool, "SELECT EXISTS (SELECT 1 FROM branches WHERE repo_id = $1 AND name = $2)", website,
		git.CandidateBranch(int64(number)))
	return sha, outcome, message, live
}

// TestMergeQueue checks a branch's way through the merge queue: its candidate is built on a hidden branch, which has
// no status, and lands once ci/build passes on it, or is ejected once ci/build fails, leaving main where it was.
func TestMergeQueue(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name        string
		status      code.AnnotationStatus
		wantOutcome string
		wantEnded   code.AutoMergeReason
		wantMessage string
	}{
		{name: "lands once ci/build passes", status: code.AnnotationSuccessful, wantOutcome: "landed", wantEnded: code.AutoMergeMerged},
		{name: "ejected once ci/build fails", status: code.AnnotationFailed, wantOutcome: "ejected", wantEnded: code.AutoMergeEjected,
			wantMessage: "ci/build failed on candidate #1"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			q := queueFeature(t, true, "news.txt")
			q.next(t) // builds candidate #1
			sha := checkOpenCandidate(t, q)
			q.next(t) // finds ci/build not yet on it: waits
			if _, outcome, _, _ := q.candidate(t, 1); outcome != "" {
				t.Fatalf("candidate #1 ended %q before ci/build was set on it", outcome)
			}
			annotate(t, q.s, sha, tt.status)
			q.next(t)
			_, outcome, message, live := q.candidate(t, 1)
			landed := mainTip(t, q.s) == sha
			if outcome != tt.wantOutcome || live || landed != (tt.wantOutcome == "landed") || message != tt.wantMessage {
				t.Errorf("candidate #1 = %q (%q), live %v, landed %v; want %q (%q), gone", outcome, message, live, landed, tt.wantOutcome, tt.wantMessage)
			}
			checkQueueEnded(t, q, tt.wantEnded, tt.wantMessage, sha)
			if brought, want := broughtBy(t, q, sha), map[bool]string{true: "main"}[landed]; brought != want {
				t.Errorf("candidate #1's commit came with %q, want %q", brought, want)
			}
		})
	}
}

// checkOpenCandidate checks that candidate #1 is open on a live hidden branch, which has no status, while main stays
// where it was, and that no branch brought its commit yet. It answers the candidate's commit.
func checkOpenCandidate(t *testing.T, q queueSetup) string {
	t.Helper()
	sha, outcome, _, live := q.candidate(t, 1)
	if outcome != "" || !live || mainTip(t, q.s) != q.main {
		t.Fatalf("candidate #1 = %s, %q, live %v, main moved %v; want open on a live hidden branch", sha, outcome, live, mainTip(t, q.s) != q.main)
	}
	parents := strings.Fields(mustGit(t, q.dir, "ls-remote", q.s.bypassURL(), "refs/heads/cobranch/queue/1"))
	if len(parents) == 0 || parents[0] != sha {
		t.Errorf("refs/heads/cobranch/queue/1 = %v, want %s", parents, sha)
	}
	if status := query[*string](t, q.s.pool, "SELECT status FROM branches WHERE repo_id = $1 AND name = 'cobranch/queue/1'", website); status != nil {
		t.Errorf("the hidden branch's status = %s, want none", *status)
	}
	if paths := changedPaths(t, q.s, "cobranch/queue/1"); !slices.Equal(paths, []string{"feature.txt"}) {
		t.Errorf("the hidden branch's changed paths = %v, want feature's alone", paths)
	}
	if brought := broughtBy(t, q, sha); brought != "" {
		t.Errorf("candidate #1's commit came with %q, want no branch while it is under test", brought)
	}
	return sha
}

// broughtBy reads the name of the branch that brought the commit sha: empty when no branch did.
func broughtBy(t *testing.T, q queueSetup, sha string) string {
	t.Helper()
	return query[string](t, q.s.pool, `SELECT coalesce((SELECT b.name FROM commits c JOIN branches b ON b.id = c.first_branch_id
		WHERE c.repo_id = $1 AND c.sha = $2), '')`, website, sha)
}

// TestMergeQueueLandsOnlyWhatPassed checks that the push that lands a candidate looks again at what the queue saw:
// a candidate whose branch moved, or on which ci/build is no longer Successful, stays open and main stays where it
// was, for the queue to look at again.
func TestMergeQueueLandsOnlyWhatPassed(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name string
		// change changes the repository after the queue decided to land candidate #1, at sha.
		change func(t *testing.T, q queueSetup, sha string)
	}{
		{name: "ci/build runs again on the candidate", change: func(t *testing.T, q queueSetup, sha string) {
			annotate(t, q.s, sha, code.AnnotationPending)
		}},
		{name: "the branch is pushed before its status is counted again", change: func(t *testing.T, q queueSetup, _ string) {
			mustGit(t, q.dir, "checkout", "-q", "feature")
			commit(t, q.dir, "later.txt", "a later change\n")
			mustGit(t, q.dir, "push", "-q", "origin", "feature")
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			q := queueFeature(t, true, "news.txt")
			q.next(t) // builds candidate #1
			sha, _, _, _ := q.candidate(t, 1)
			annotate(t, q.s, sha, code.AnnotationSuccessful)
			standing, ok, err := postgres.NewCodeStore(q.s.pool).ClaimCandidate(t.Context(), time.Now().Add(time.Minute))
			if !ok || err != nil || code.Settle(standing).Action != code.QueueLand {
				t.Fatalf("ClaimCandidate() = %+v, %v, %v; want candidate #1, ready to land", standing, ok, err)
			}
			tt.change(t, q, sha)
			err = q.s.server(t.TempDir()).LandCandidate(t.Context(), standing.Candidate)
			if !errors.Is(err, code.ErrAutoMergeChanged) {
				t.Errorf("LandCandidate() = %v, want %v", err, code.ErrAutoMergeChanged)
			}
			if _, outcome, _, live := q.candidate(t, 1); outcome != "" || !live || mainTip(t, q.s) != q.main {
				t.Errorf("candidate #1 = %q, live %v, main moved %v; want open, main where it was", outcome, live, mainTip(t, q.s) != q.main)
			}
		})
	}
}

// checkQueueEnded checks that feature's auto-merge went off for wantEnded, with wantMessage, naming candidate #1 at sha.
func checkQueueEnded(t *testing.T, q queueSetup, wantEnded code.AutoMergeReason, wantMessage, sha string) {
	t.Helper()
	b, err := postgres.NewCodeStore(q.s.pool).Branch(t.Context(), website, "feature")
	if err != nil {
		t.Fatal(err)
	}
	ended := b.AutoMergeEnded
	if b.AutoMerge != nil || ended == nil || ended.Reason != wantEnded || ended.Message != wantMessage || ended.Candidate == nil ||
		ended.Candidate.Number != 1 || ended.Candidate.Commit != sha {
		t.Errorf("feature's auto-merge = %+v, ended %+v; want off, %s, %q, candidate #1 at %s", b.AutoMerge, ended, wantEnded, wantMessage, sha)
	}
	if wantEnded == code.AutoMergeEjected && ended != nil && ended.Annotation != "ci/build" {
		t.Errorf("the ejection names annotation %q, want ci/build", ended.Annotation)
	}
}

// TestMergeQueueAssigner checks that the queue merges for an agent that turned auto-merge on in a task only while the
// task's assigner may merge too, when it builds the candidate and again when it lands it, and turns the auto-merge off
// once they may not.
func TestMergeQueueAssigner(t *testing.T) {
	t.Parallel()
	const lost, suspended, deleted = "DELETE FROM grants WHERE principal_id = $1", "UPDATE principals SET suspended = true WHERE id = $1",
		"DELETE FROM principals WHERE id = $1"
	tests := []struct {
		name string
		// beforeBuild and beforeLanding, when set, change the assigner, $1, before the queue builds the candidate, and once
		// ci/build passed on it.
		beforeBuild, beforeLanding string
		wantEnded                  code.AutoMergeReason
	}{
		{name: "merges while the assigner may merge", wantEnded: code.AutoMergeMerged},
		{name: "builds nothing once the assigner lost repo.merge", beforeBuild: lost, wantEnded: code.AutoMergeHolderCannotMerge},
		{name: "builds nothing once the assigner is suspended", beforeBuild: suspended, wantEnded: code.AutoMergeHolderCannotMerge},
		{name: "builds nothing once the assigner is deleted", beforeBuild: deleted, wantEnded: code.AutoMergeHolderCannotMerge},
		{name: "lands nothing once the assigner lost repo.merge", beforeLanding: lost, wantEnded: code.AutoMergeHolderCannotMerge},
		{name: "lands nothing once the assigner is suspended", beforeLanding: suspended, wantEnded: code.AutoMergeHolderCannotMerge},
		{name: "lands nothing once the assigner is deleted", beforeLanding: deleted, wantEnded: code.AutoMergeHolderCannotMerge},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			s := newStack(t)
			builder, assigner := addMaintainer(t, s, auth.KindAgent, "Builder"), addMaintainer(t, s, auth.KindUser, "Ada")
			q := queueFeatureFor(t, s, code.MergeHolder{Principal: builder, AssignerID: &assigner.ID}, false, "")
			if tt.beforeBuild != "" {
				mustExec(t, s, tt.beforeBuild, assigner.ID)
			}
			q.next(t)
			if tt.beforeBuild == "" {
				sha, _, _, _ := q.candidate(t, 1)
				annotate(t, s, sha, code.AnnotationSuccessful)
				if tt.beforeLanding != "" {
					mustExec(t, s, tt.beforeLanding, assigner.ID)
				}
				q.next(t)
			}
			checkAssignerEnded(t, q, tt.wantEnded)
		})
	}
}

// checkAssignerEnded checks that Builder's auto-merge of feature ended for the reason wantEnded, and that main moved
// only if it merged.
func checkAssignerEnded(t *testing.T, q queueSetup, wantEnded code.AutoMergeReason) {
	t.Helper()
	b, err := postgres.NewCodeStore(q.s.pool).Branch(t.Context(), website, "feature")
	if err != nil {
		t.Fatal(err)
	}
	merged, wantMessage := wantEnded == code.AutoMergeMerged, ""
	if !merged {
		wantMessage = "Builder, or whoever assigned its task, may no longer merge feature"
	}
	if ended := b.AutoMergeEnded; b.AutoMerge != nil || ended == nil || ended.Reason != wantEnded || ended.Message != wantMessage {
		t.Errorf("feature's auto-merge = %+v, ended %+v; want off, %s, %q", b.AutoMerge, ended, wantEnded, wantMessage)
	}
	if moved := mainTip(t, q.s) != q.main; moved != merged {
		t.Errorf("main moved: %v, with the auto-merge to end as %s", moved, wantEnded)
	}
}

// mustExec runs statement on the stack's database.
func mustExec(t *testing.T, s *stack, statement string, args ...any) {
	t.Helper()
	if _, err := s.pool.Exec(t.Context(), statement, args...); err != nil {
		t.Fatalf("%s: %v", statement, err)
	}
}

// addMaintainer adds a principal of Acme's who maintains its website.
func addMaintainer(t *testing.T, s *stack, kind auth.Kind, name string) auth.Principal {
	t.Helper()
	p := auth.Principal{ID: uuid.New(), Kind: kind, DisplayName: name}
	var orgID *uuid.UUID
	if kind == auth.KindAgent {
		orgID = &acme
	}
	mustExec(t, s, "INSERT INTO principals (id, kind, display_name, org_id) VALUES ($1, $2, $3, $4)", p.ID, kind, name, orgID)
	mustExec(t, s, "INSERT INTO grants (principal_id, role_id, scope, scope_id, source) VALUES ($1, $2, 'repository', $3, 'grant')",
		p.ID, auth.RoleMaintainer, website)
	return p
}

// TestMergeQueueSameFiles checks that a branch that already holds main's tip, whose candidate holds the same files as
// its head, still gets a candidate that is tested before it lands.
func TestMergeQueueSameFiles(t *testing.T) {
	t.Parallel()
	q := queueFeature(t, false, "")
	q.next(t) // builds candidate #1
	sha := checkOpenCandidate(t, q)
	annotate(t, q.s, sha, code.AnnotationSuccessful)
	q.next(t)
	if got := branchMerge(t, q.s, "feature"); got.Status != "merged" || mainTip(t, q.s) != sha {
		t.Errorf("feature = %+v, main = %s; want merged, main at candidate #1, %s", got, mainTip(t, q.s), sha)
	}
}

// TestMergeQueueConflict checks that a branch that conflicts with main isn't queued, with its auto-merge still on, and that
// it is once a push solves the conflict.
func TestMergeQueueConflict(t *testing.T) {
	t.Parallel()
	q := queueFeature(t, true, "feature.txt")
	store := postgres.NewCodeStore(q.s.pool)
	for _, step := range []struct {
		name       string
		solve      bool
		wantStatus code.BranchStatus
		wantQueued bool
	}{
		{name: "in conflict", wantStatus: code.StatusBlocked},
		{name: "solved", solve: true, wantStatus: code.StatusReady, wantQueued: true},
	} {
		if step.solve {
			mustGit(t, q.dir, "checkout", "-q", "feature")
			mustGit(t, q.dir, "merge", "-q", "-X", "ours", "main")
			mustGit(t, q.dir, "push", "-q", q.s.url(q.s.base, q.s.token(olivia, "repo.read", "repo.push", "repo.merge"), "acme/website.git"), "feature")
			q.s.process()
			annotate(t, q.s, strings.TrimSpace(mustGit(t, q.dir, "rev-parse", "feature")), code.AnnotationSuccessful)
		}
		b, err := store.Branch(t.Context(), website, "feature")
		if err != nil {
			t.Fatal(err)
		}
		if b.Status != step.wantStatus || b.AutoMerge == nil || (b.AutoMerge.Queue != nil) != step.wantQueued {
			t.Errorf("%s: feature is %s, its auto-merge %+v, ended %+v; want %s, on, queued %v", step.name, b.Status, b.AutoMerge, b.AutoMergeEnded, step.wantStatus, step.wantQueued)
		}
	}
}

// TestMergeQueueConflictAtBuild checks that a branch whose conflict with main its status doesn't tell of, as one last pushed
// before pushes worked conflicts out, leaves the queue once the queue tries it, naming the file, with no candidate.
func TestMergeQueueConflictAtBuild(t *testing.T) {
	t.Parallel()
	q := queueFeature(t, true, "feature.txt")
	store := postgres.NewCodeStore(q.s.pool)
	mustExec(t, q.s, "UPDATE branches SET conflict_paths = '{}' WHERE repo_id = $1 AND name = 'feature'", website)
	annotate(t, q.s, q.feature, code.AnnotationInProgress)
	annotate(t, q.s, q.feature, code.AnnotationSuccessful) // feature stands Ready, which queues it
	if b, err := store.Branch(t.Context(), website, "feature"); err != nil || b.AutoMerge == nil || b.AutoMerge.Queue == nil {
		t.Fatalf("Branch() = %+v, %v; want feature queued", b, err)
	}
	q.next(t)
	b, err := store.Branch(t.Context(), website, "feature")
	if err != nil {
		t.Fatal(err)
	}
	if b.AutoMerge != nil || b.AutoMergeEnded == nil || b.AutoMergeEnded.Reason != code.AutoMergeEjected ||
		!strings.Contains(b.AutoMergeEnded.Message, "feature.txt") || b.AutoMergeEnded.Candidate != nil {
		t.Errorf("feature's auto-merge = %+v, ended %+v; want ejected, naming feature.txt, with no candidate", b.AutoMerge, b.AutoMergeEnded)
	}
	if mainTip(t, q.s) != q.main {
		t.Error("main moved, want it where it was")
	}
}

// TestMergeQueueDropped checks that a candidate whose base main moved on from is dropped and built again on the new
// main, with the branch keeping its place.
func TestMergeQueueDropped(t *testing.T) {
	t.Parallel()
	q := queueFeature(t, true, "news.txt")
	q.next(t) // builds candidate #1
	mustGit(t, q.dir, "checkout", "-q", "main")
	commit(t, q.dir, "more.txt", "main moved on again\n")
	mustGit(t, q.dir, "push", "-q", q.s.bypassURL(), "main")
	q.s.process()
	q.next(t) // drops candidate #1
	if _, outcome, _, live := q.candidate(t, 1); outcome != "dropped" || live {
		t.Fatalf("candidate #1 = %q, live %v; want dropped", outcome, live)
	}
	q.next(t) // builds candidate #2 on the new main
	sha, outcome, _, live := q.candidate(t, 2)
	if outcome != "" || !live {
		t.Fatalf("candidate #2 = %q, live %v; want open", outcome, live)
	}
	base := strings.TrimSpace(mustGit(t, q.dir, "rev-parse", "HEAD"))
	mustGit(t, q.dir, "fetch", "-q", q.s.bypassURL(), "refs/heads/cobranch/queue/2")
	if first := strings.TrimSpace(mustGit(t, q.dir, "rev-parse", "FETCH_HEAD^1")); first != base || sha == "" {
		t.Errorf("candidate #2's first parent = %s, want main's new tip %s", first, base)
	}
	store := postgres.NewCodeStore(q.s.pool)
	b, err := store.Branch(t.Context(), website, "feature")
	if err != nil {
		t.Fatal(err)
	}
	am, err := store.AutoMergeOf(t.Context(), website, "feature")
	if err != nil {
		t.Fatal(err)
	}
	among, err := store.BranchesAmong(t.Context(), []uuid.UUID{website}, []uuid.UUID{b.ID})
	if err != nil || len(among) != 1 {
		t.Fatalf("BranchesAmong() = %+v, %v; want feature", among, err)
	}
	// Every answer that holds feature's auto-merge says where it stands in the queue.
	for answer, am := range map[string]*code.AutoMerge{"Branch": b.AutoMerge, "AutoMergeOf": am, "BranchesAmong": among[0].AutoMerge} {
		if am == nil || am.Queue == nil || am.Queue.Position != 1 || am.Queue.Candidate == nil || am.Queue.Candidate.Number != 2 {
			t.Errorf("%s(): feature's auto-merge = %+v; want first in the queue with candidate #2", answer, am)
		}
	}
}

// TestMergeQueueGate checks that only the queue, or a pusher who may bypass it, moves main, in a repository whose
// /cobranch.yaml says nothing of it and in one without the file, once the push that creates main went straight in.
func TestMergeQueueGate(t *testing.T) {
	t.Parallel()
	for _, settings := range []string{"", requireAnnotation, requireAnnotation + "      mergeQueue: true\n"} {
		t.Run("with settings "+settings, func(t *testing.T) {
			t.Parallel()
			s := newStack(t)
			dir := clone(t, s.websiteURL(s.base, olivia))
			mustGit(t, dir, "checkout", "-q", "-b", "main")
			commit(t, dir, "README.md", "# Website\n")
			if settings != "" {
				commit(t, dir, "cobranch.yaml", settings)
			}
			mustGit(t, dir, "push", "-q", "origin", "main") // creates main: no merge
			commit(t, dir, "direct.txt", "straight into main\n")
			out, err := gitCmd(t, dir, "push", "origin", "main")
			if err == nil || !strings.Contains(out, "main merges through its merge queue: add your branch to the queue instead") {
				t.Errorf("a push into main = %v\n%s\nwant it refused, naming the merge queue", err, out)
			}
			mustGit(t, dir, "push", "-q", s.bypassURL(), "main")
			broken := query[string](t, s.pool, "SELECT details->'broken'->>0 FROM events WHERE kind = 'branch.bypassed' AND subject_id = $1", website)
			if broken != "main merges through its merge queue: add your branch to the queue instead" {
				t.Errorf("event branch.bypassed breaks %q, want the merge queue", broken)
			}
		})
	}
}

// TestMergeQueueWithoutSettings checks that a repository with no /cobranch.yaml merges through the queue too: with
// nothing required and nothing to run, a branch's candidate lands as soon as the queue looks at it.
func TestMergeQueueWithoutSettings(t *testing.T) {
	t.Parallel()
	s := newStack(t)
	dir := clone(t, s.websiteURL(s.base, olivia))
	mustGit(t, dir, "checkout", "-q", "-b", "main")
	commit(t, dir, "README.md", "# Website\n")
	mustGit(t, dir, "push", "-q", "origin", "main")
	mustGit(t, dir, "checkout", "-q", "-b", "feature")
	feature := commit(t, dir, "feature.txt", "a feature\n")
	mustGit(t, dir, "push", "-q", "origin", "feature")
	s.process()
	q := queueSetup{s: s, dir: dir, feature: feature, main: mainTip(t, s)}
	if _, _, err := postgres.NewCodeStore(s.pool).EnableAutoMerge(t.Context(), oliviaHolder, website, "feature", 0, code.MethodMerge); err != nil {
		t.Fatal(err)
	}
	q.next(t) // builds candidate #1
	sha, _, _, _ := q.candidate(t, 1)
	q.next(t) // lands it
	if got := branchMerge(t, s, "feature"); got.Status != "merged" || mainTip(t, s) != sha || sha == feature {
		t.Errorf("feature = %+v, main = %s; want merged, main at candidate #1, %s, a merge commit", got, mainTip(t, s), sha)
	}
}

// TestMergeQueueRuns checks that a candidate runs the jobs a push of its branch runs, each knowing the candidate, that
// one whose paths the merge doesn't touch passes without a run, and that its runs are cancelled once it is ejected.
func TestMergeQueueRuns(t *testing.T) {
	t.Parallel()
	q := queueFeature(t, true, "news.txt")
	mustGit(t, q.dir, "checkout", "-q", "main")
	commit(t, q.dir, "cobranch.yaml", requireAnnotation+"jobs:\n  feature-only:\n    on: {push: {branches: [feature]}}\n    script: make\n"+
		"  main-only:\n    on: {push: {branches: [main]}}\n    script: make\n"+
		"  news-only:\n    on: {push: {branches: [feature], paths: [news.txt]}}\n    script: make\n")
	mustGit(t, q.dir, "push", "-q", q.s.bypassURL(), "main")
	q.s.process()
	q.next(t) // builds candidate #1, with main's jobs merged in
	jobsRun := query[string](t, q.s.pool, "SELECT coalesce(string_agg(j.name || ' ' || r.state || ' ' || (r.trigger->'candidate'->>'branch'), ', '), '') "+
		"FROM job_runs r JOIN jobs j ON j.principal_id = r.job_id WHERE r.repo_id = $1 AND r.ref = 'refs/heads/cobranch/queue/1'", website)
	if jobsRun != "feature-only queued feature" {
		t.Fatalf("the candidate's runs = %q, want feature-only queued for feature", jobsRun)
	}
	sha, _, _, _ := q.candidate(t, 1)
	if skipped := query[string](t, q.s.pool, "SELECT coalesce((SELECT status || ': ' || summary FROM annotations WHERE repo_id = $1 AND sha = $2 AND name = 'news-only'), '')",
		website, sha); skipped != "successful: Skipped: the change touches none of its paths" {
		t.Errorf("news-only's annotation on the candidate = %q, want it skipped", skipped)
	}
	annotate(t, q.s, sha, code.AnnotationFailed)
	q.next(t) // ejects it
	if state := query[string](t, q.s.pool, "SELECT state FROM job_runs WHERE repo_id = $1 AND ref = 'refs/heads/cobranch/queue/1'", website); state != "cancelled" {
		t.Errorf("the candidate's run is %s once it was ejected, want cancelled", state)
	}
}

// TestMergeQueueWaitsForEveryRun checks that a candidate on which ci/build passed waits for a run that main doesn't
// require, which wakes it as it ends: it lands once that run succeeded, and main's own run of the job is queued; it is
// ejected, naming the job, once the run failed; and it is ejected when the run goes on past the queue's timeout.
func TestMergeQueueWaitsForEveryRun(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name string
		// after changes candidate #1's run, or the candidate, once the queue waited for the run, whose job's annotation
		// then turns status, if any, as a run's end sets it.
		after       string
		status      code.AnnotationStatus
		wantOutcome string
		wantMessage string
		wantRuns    string
	}{
		{name: "lands once the run succeeded", after: "UPDATE job_runs SET state = 'succeeded', ended_at = now() WHERE repo_id = $1 AND ref = 'refs/heads/cobranch/queue/1'",
			status: code.AnnotationSuccessful, wantOutcome: "landed", wantRuns: "refs/heads/cobranch/queue/1 succeeded, refs/heads/main queued"},
		{name: "ejected once the run failed, naming its job", after: "UPDATE job_runs SET state = 'failed', ended_at = now() WHERE repo_id = $1 AND ref = 'refs/heads/cobranch/queue/1'",
			status: code.AnnotationFailed, wantOutcome: "ejected", wantMessage: "everywhere failed on candidate #1", wantRuns: "refs/heads/cobranch/queue/1 failed"},
		{name: "ejected once the timeout passed", after: "UPDATE merge_queue_candidates SET created_at = now() - interval '1 hour', timeout_at = now(), due_at = now() WHERE repo_id = $1",
			wantOutcome: "ejected", wantMessage: "candidate #1 ran past the queue's timeout, 1h", wantRuns: "refs/heads/cobranch/queue/1 cancelled"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			q, sha := waitingForARun(t)
			woken := query[int64](t, q.s.pool, "SELECT wake_count FROM merge_queue_candidates WHERE repo_id = $1", website)
			if _, err := q.s.pool.Exec(context.Background(), tt.after, website); err != nil {
				t.Fatal(err)
			}
			if tt.status != "" {
				endRun(t, q, sha, tt.status, woken)
			}
			q.next(t)
			_, outcome, message, _ := q.candidate(t, 1)
			if outcome != tt.wantOutcome || message != tt.wantMessage || (mainTip(t, q.s) == sha) != (tt.wantOutcome == "landed") {
				t.Errorf("candidate #1 = %q (%q), landed %v; want %q (%q)", outcome, message, mainTip(t, q.s) == sha, tt.wantOutcome, tt.wantMessage)
			}
			runs := query[string](t, q.s.pool, "SELECT coalesce(string_agg(r.ref || ' ' || r.state, ', ' ORDER BY r.number), '') "+
				"FROM job_runs r JOIN jobs j ON j.principal_id = r.job_id WHERE r.repo_id = $1 AND r.sha = $2 AND j.name = 'everywhere'", website, sha)
			if runs != tt.wantRuns {
				t.Errorf("everywhere's runs at the candidate = %q, want %q", runs, tt.wantRuns)
			}
		})
	}
}

// endRun has job everywhere set its annotation on candidate #1's commit sha to status, as its run's end does, and
// checks that the run's end woke the candidate, which had been woken woken times.
func endRun(t *testing.T, q queueSetup, sha string, status code.AnnotationStatus, woken int64) {
	t.Helper()
	job := query[uuid.UUID](t, q.s.pool, "SELECT principal_id FROM jobs WHERE repo_id = $1 AND name = 'everywhere'", website)
	if _, err := postgres.NewCodeStore(q.s.pool).SetAnnotation(t.Context(), job, website, sha, code.AnnotationInput{Name: "everywhere", Status: status}); err != nil {
		t.Fatal(err)
	}
	if again := query[int64](t, q.s.pool, "SELECT wake_count FROM merge_queue_candidates WHERE repo_id = $1", website); again == woken {
		t.Error("the run's end didn't wake candidate #1")
	}
}

// waitingForARun queues feature in a repository whose job everywhere runs on every push, and takes the queue's steps
// until candidate #1, on which ci/build passed, waits for its run of everywhere; it returns the candidate's commit.
func waitingForARun(t *testing.T) (queueSetup, string) {
	t.Helper()
	q := queueFeature(t, true, "news.txt")
	mustGit(t, q.dir, "checkout", "-q", "main")
	commit(t, q.dir, "cobranch.yaml", requireAnnotation+"jobs:\n  everywhere:\n    on: {push: {branches: ['**']}}\n    script: make\n")
	mustGit(t, q.dir, "push", "-q", q.s.bypassURL(), "main")
	q.s.process()
	q.next(t) // builds candidate #1, whose run of everywhere is queued
	sha, _, _, _ := q.candidate(t, 1)
	annotate(t, q.s, sha, code.AnnotationSuccessful)
	q.next(t) // finds everywhere still running: waits
	if _, outcome, _, _ := q.candidate(t, 1); outcome != "" || mainTip(t, q.s) == sha {
		t.Fatalf("candidate #1 ended %q, landed %v, while everywhere runs on it; want it to wait", outcome, mainTip(t, q.s) == sha)
	}
	return q, sha
}
