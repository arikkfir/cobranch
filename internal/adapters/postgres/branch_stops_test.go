package postgres

import (
	"context"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/db/migrations"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/issues"
)

// stopsFile delivers main to production and ACME-1's branches to previews, each at a URL.
const stopsFile = `delivery:
  targets:
    production:
      branches: [main]
      namespace: shop
      url: https://shop.example.com
    previews:
      branches: ["acme-*"]
      namespace: shop-${branch.slug}
      url: https://${branch.slug}.example.com
  roots:
    - path: deploy
`

// stopsRequirements are main's in newStopsFixture.
var stopsRequirements = []git.Requirements{{Branch: git.DefaultBranch, Annotations: []string{"ci/build"}, Reviews: &git.ReviewRequirements{Approvals: 1}}}

// newStopsFixture is stageFixture whose main, at a, takes a branch with ci/build successful and an approval, and which
// anyone may read: Acme and its website are public.
func newStopsFixture(t *testing.T) *stageFixture {
	t.Helper()
	f := &stageFixture{linkFixture: newLinkFixture(t)}
	f.d = NewDeliveryStore(f.pool, testBackoff)
	openToVisitors(t, f.gitFixture)
	main := pushOf(f.website.ID, f.olivia, "pack-1", []git.RefUpdate{created("main", shaA)}, commit(shaA, person("Olivia", "olivia@example.com")))
	main.Requirements = stopsRequirements
	main.Settings, main.MayMerge = []git.TipSettings{tip(t, "main", "blob-1", stopsFile)}, true
	f.recordPush(t, main)
	f.deliverMain(t)
	return f
}

// openToVisitors makes Acme and its website public.
func openToVisitors(t *testing.T, f *gitFixture) {
	t.Helper()
	ctx := context.Background()
	exec(ctx, t, f.pool, "UPDATE installation_settings SET public_access = 'allowed'")
	for scope, grant := range map[string]struct{ role, id uuid.UUID }{"organization": {roleVisitor, f.acme.ID}, "repository": {rolePublicReader, f.website.ID}} {
		exec(ctx, t, f.pool, "INSERT INTO grants (principal_id, role_id, scope, scope_id, source) VALUES ($1, $2, $3, $4, 'grant')", auth.AnonymousID, grant.role, scope, grant.id)
	}
}

// recordPush records p and has the push worker process it.
func (f *stageFixture) recordPush(t *testing.T, p git.Push) {
	t.Helper()
	if err := f.g.Record(context.Background(), p); err != nil {
		t.Fatal(err)
	}
	f.process(t)
}

// stopsLine is s in a line: the stop it stands at, then each stop's state with what else it says.
func (f *stageFixture) stopsLine(s *code.BranchStops) string {
	names := map[uuid.UUID]string{f.olivia: "Olivia", f.max: "Max"} // every display name of the fixture is the same
	if s == nil {
		return "none"
	}
	push := "?"
	if s.Push.CommitCount != nil {
		push = fmt.Sprint(*s.Push.CommitCount)
	}
	parts := []string{"at " + string(s.At), fmt.Sprintf("push %s %s", s.Push.State, push),
		fmt.Sprintf("checks %s %d/%d", s.Checks.State, s.Checks.RequiredPassedCount, s.Checks.RequiredCount)}
	for _, stop := range []struct {
		name         string
		state        code.StopState
		environments []code.StopEnvironment
	}{{"preview", s.Preview.State, s.Preview.Environments}, {"live", s.Live.State, s.Live.Environments}} {
		part := stop.name + " " + string(stop.state)
		if stop.name == "preview" && s.Preview.TornDown {
			part += " torn down"
		}
		for _, e := range stop.environments {
			part += fmt.Sprintf(" [%s %s]", e.Name, e.URL)
		}
		parts = append(parts, part)
	}
	review := fmt.Sprintf("review %s %d/%d", s.Review.State, s.Review.ApprovalCount, s.Review.RequiredCount)
	if s.Review.By != nil {
		review += " by " + names[s.Review.By.ID]
	}
	queue := "no queue"
	if q := s.Queue; q != nil {
		queue = "queue " + string(q.State)
		if q.Position > 0 {
			queue += fmt.Sprintf(" #%d", q.Position)
		}
		if q.MergedBy != nil {
			queue += " by " + names[q.MergedBy.ID]
		}
	}
	return strings.Join(append(parts, review, queue), ", ")
}

// checkStops checks that every read of ACME-1's branch, live or archived, and of ACME-1 answers want, a stopsLine, to
// whoever ctx reads as.
func (f *stageFixture) checkStops(ctx context.Context, t *testing.T, step, want string) {
	t.Helper()
	got := map[string]*code.BranchStops{}
	issue, err := f.is.Get(ctx, f.acme.ID, f.first.Number)
	if err != nil || len(issue.Branches) != 1 {
		t.Fatalf("%s: Get() = %d branches, %v; want one", step, len(issue.Branches), err)
	}
	branch := issue.Branches[0]
	got["the issue's"] = branch.Stops
	list, _, err := f.is.List(ctx, f.acme.ID, issues.Query{ScopeIDs: []uuid.UUID{f.website.ID}, ReadableIDs: []uuid.UUID{f.website.ID}, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	for _, listed := range list {
		if listed.ID == issue.ID && len(listed.Branches) == 1 {
			got["the listed issue's"] = listed.Branches[0].Stops
		}
	}
	linked, err := f.is.Branches(ctx, issue.ID)
	if err != nil || len(linked) != 1 || linked[0].ID != branch.ID || linked[0].Number != branch.Number || branch.Number == 0 || linked[0].Status != branch.Status {
		t.Fatalf("%s: Branches() = %+v, %v; want %+v alone", step, linked, err, branch)
	}
	got["the issue's branches'"] = linked[0].Stops
	reads := f.liveStops
	if branch.Deleted {
		reads = f.archivedStops
	}
	for how, stops := range reads(ctx, t, branch.ID) {
		got[how] = stops
	}
	if len(got) != 7 && !branch.Deleted || len(got) != 6 && branch.Deleted {
		t.Errorf("%s: %d reads name the branch", step, len(got))
	}
	wrong := map[string][]string{}
	for how, stops := range got {
		if line := f.stopsLine(stops); line != want {
			wrong[line] = append(wrong[line], how)
		}
	}
	for line, hows := range wrong {
		t.Errorf("%s: %s stops =\n%s, want\n%s", step, strings.Join(hows, ", "), line, want)
	}
}

// liveStops are the stops the reads of website's live branches answer for ACME-1's, by the read.
func (f *stageFixture) liveStops(ctx context.Context, t *testing.T, id uuid.UUID) map[string]*code.BranchStops {
	t.Helper()
	got := map[string]*code.BranchStops{}
	b, err := f.cs.Branch(ctx, f.website.ID, "acme-1-login")
	if err != nil {
		t.Fatal(err)
	}
	got["the branch's"] = b.Stops
	branches, err := f.cs.Branches(ctx, f.website.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, listed := range branches {
		if listed.ID == id {
			got["the listed branch's"] = listed.Stops
		} else if listed.Stops != nil {
			t.Errorf("%s has stops, want none for main", listed.Name)
		}
	}
	among, err := f.cs.BranchesAmong(ctx, []uuid.UUID{f.website.ID}, []uuid.UUID{id})
	if err != nil || len(among) != 1 {
		t.Fatalf("BranchesAmong() = %d, %v; want one", len(among), err)
	}
	got["the picked branch's"] = among[0].Stops
	got["the summarized branch's"] = f.summarizedStops(ctx, t, id)
	return got
}

// summarizedStops are the stops that the summary of website's branch of id answers.
func (f *stageFixture) summarizedStops(ctx context.Context, t *testing.T, id uuid.UUID) *code.BranchStops {
	t.Helper()
	summaries, err := f.cs.BranchSummaries(ctx, []uuid.UUID{f.website.ID}, []uuid.UUID{id})
	if err != nil || len(summaries) != 1 {
		t.Fatalf("BranchSummaries() = %d, %v; want one", len(summaries), err)
	}
	return summaries[0].Stops
}

// archivedStops are the stops the reads of website's archived branches answer for ACME-1's, by the read.
func (f *stageFixture) archivedStops(ctx context.Context, t *testing.T, id uuid.UUID) map[string]*code.BranchStops {
	t.Helper()
	got := map[string]*code.BranchStops{}
	b, err := f.cs.ArchivedBranch(ctx, f.website.ID, id)
	if err != nil {
		t.Fatal(err)
	}
	got["the archived branch's"] = b.Stops
	list, err := f.cs.ArchivedBranches(ctx, f.website.ID, code.ArchivedFilter{}, code.ArchivedCursor{}, 10)
	if err != nil || len(list) != 1 {
		t.Fatalf("ArchivedBranches() = %d, %v; want one", len(list), err)
	}
	got["the listed archived branch's"] = list[0].Stops
	got["the summarized archived branch's"] = f.summarizedStops(ctx, t, id)
	return got
}

// TestBranchStopsToLive takes a branch from its push to production, and archives it, and checks at each step that its
// own reads and its issue's answer the same stops, to a member and to a visitor, who reads neither the merge queue nor
// an agent at work.
func TestBranchStopsToLive(t *testing.T) {
	t.Parallel()
	f := newStopsFixture(t)
	ctx := context.Background()
	const preview, production = "[previews https://acme-1-login.example.com]", "[production https://shop.example.com]"
	for _, step := range []struct {
		name, want string
		// visitorWant is what a visitor reads instead, "" for the same but the queue.
		visitorWant string
		act         func()
	}{
		{name: "pushed", act: func() {
			p := pushOf(f.website.ID, f.max, "pack-2", []git.RefUpdate{created("acme-1-login", shaB)}, commit(shaB, person("Max", "max@example.com"), shaA))
			p.Facts, p.MayMerge, p.Settings = []git.Facts{{Branch: "acme-1-login", Ahead: 3}}, true, []git.TipSettings{tip(t, "acme-1-login", "blob-1", stopsFile)}
			f.recordPush(t, p)
		}, want: "at checks, push done 3, checks not_started 0/1, preview running " + preview + ", live not_started " + production + ", review waiting 0/1, queue not_started"},
		{name: "built", act: func() {
			if _, err := f.cs.SetAnnotation(ctx, f.olivia, f.website.ID, shaB, code.AnnotationInput{Name: "ci/build", Status: code.AnnotationSuccessful}); err != nil {
				t.Fatal(err)
			}
		}, want: "at review, push done 3, checks done 1/1, preview running " + preview + ", live not_started " + production + ", review waiting 0/1, queue not_started"},
		{name: "previewed", act: func() { f.deliverMain(t) },
			want: "at review, push done 3, checks done 1/1, preview done " + preview + ", live not_started " + production + ", review waiting 0/1, queue not_started"},
		{name: "approved", act: func() { f.review(t, f.olivia) },
			want: "at queue, push done 3, checks done 1/1, preview done " + preview + ", live not_started " + production + ", review done 1/1 by Olivia, queue waiting"},
		{name: "queued", act: func() {
			if _, _, err := f.cs.EnableAutoMerge(ctx, code.MergeHolder{Principal: auth.Principal{ID: f.max}}, f.website.ID, "acme-1-login", 0, ""); err != nil {
				t.Fatal(err)
			}
		}, want: "at queue, push done 3, checks done 1/1, preview done " + preview + ", live not_started " + production + ", review done 1/1 by Olivia, queue running #1"},
		{name: "merged", act: func() {
			p := pushOf(f.website.ID, f.max, "", []git.RefUpdate{{Name: "refs/heads/main", Old: shaA, New: shaB}})
			p.Brought = []git.Brought{{Branch: git.DefaultBranch, Heads: []git.Head{{Branch: "acme-1-login", SHA: shaB}}}}
			p.Facts, p.MayMerge, p.Settings = []git.Facts{{Branch: "acme-1-login"}}, true, []git.TipSettings{tip(t, "main", "blob-1", stopsFile)}
			p.Requirements = stopsRequirements
			f.recordPush(t, p)
		}, want: "at live, push done 3, checks done 1/1, preview done " + preview + ", live running " + production + ", review done 1/1 by Olivia, queue done by Max",
			visitorWant: "at live, push done 3, checks done 1/1, preview done " + preview + ", live running " + production + ", review done 1/1 by Olivia, queue done by Max"},
		{name: "delivered", act: func() { f.deliverMain(t) },
			want:        "at live, push done 3, checks done 1/1, preview done " + preview + ", live done " + production + ", review done 1/1 by Olivia, queue done by Max",
			visitorWant: "at live, push done 3, checks done 1/1, preview done " + preview + ", live done " + production + ", review done 1/1 by Olivia, queue done by Max"},
		{name: "archived", act: func() { f.archive(t) },
			want:        "at live, push done 3, checks done 1/1, preview done torn down, live done " + production + ", review done 1/1 by Olivia, queue done by Max",
			visitorWant: "at live, push done 3, checks done 1/1, preview done torn down, live done " + production + ", review done 1/1 by Olivia, queue done by Max"},
	} {
		step.act()
		f.checkStops(ctx, t, step.name, step.want)
		if step.visitorWant == "" {
			withoutQueue, _, _ := strings.Cut(step.want, ", queue ")
			step.visitorWant = withoutQueue + ", no queue"
		}
		f.checkStops(auth.AsVisitor(ctx), t, step.name+", to a visitor", step.visitorWant)
	}
}

// TestBranchStopsReader checks that a branch's stops name the agent that reads its head to a member, and that a visitor
// reads that it is being read and not by whom.
func TestBranchStopsReader(t *testing.T) {
	t.Parallel()
	f := newJobsFixture(t)
	s := newReviewing(t, f, "scout", true, git.ReviewRequirements{Approvals: 1})
	s.push(git.ZeroSHA, shaC, 1)()
	s.run()
	ctx := context.Background()
	for visiting, want := range map[bool]code.ReviewStop{
		false: {State: code.StopRunning, RequiredCount: 1, By: &code.Principal{ID: s.agent.ID, DisplayName: s.agent.Name, Username: s.agent.Name}},
		true:  {State: code.StopRunning, RequiredCount: 1},
	} {
		readCtx := ctx
		if visiting {
			openToVisitors(t, f.gitFixture)
			readCtx = auth.AsVisitor(ctx)
		}
		b, err := f.c.Branch(readCtx, f.website.ID, "feature")
		if err != nil || b.Stops == nil || !reflect.DeepEqual(b.Stops.Review, want) || b.Stops.At != code.StopReview || (b.Stops.Queue == nil) != visiting {
			t.Errorf("visiting %t: Branch() = %+v, %v; want at review, its review %+v", visiting, b.Stops, err, want)
		}
	}
}

// TestBranchStopsTakenOutOfQueue checks that a branch's stops say why the merge queue took it out, until its next push.
func TestBranchStopsTakenOutOfQueue(t *testing.T) {
	t.Parallel()
	f := newAutoMergeFixture(t)
	ctx := context.Background()
	if _, err := f.enable(ctx, auth.Principal{ID: f.olivia}, "feature", 0, "", nil); err != nil {
		t.Fatal(err)
	}
	f.pass(t)
	front, claimed, err := f.c.ClaimQueueFront(ctx, time.Now().Add(time.Minute))
	if err != nil || !claimed {
		t.Fatalf("ClaimQueueFront() = %t, %v", claimed, err)
	}
	if err := f.c.EndAutoMerge(ctx, front.Merge, code.AutoMergeRefused, "Merging would conflict"); err != nil {
		t.Fatal(err)
	}
	queue := func() code.QueueStop {
		b, err := f.c.Branch(ctx, f.website.ID, "feature")
		if err != nil || b.Stops == nil || b.Stops.Queue == nil {
			t.Fatalf("Branch() = %+v, %v; want its queue", b.Stops, err)
		}
		return *b.Stops.Queue
	}
	if got, want := queue(), (code.QueueStop{State: code.StopFailed, Message: "Merging would conflict"}); got != want {
		t.Errorf("the queue = %+v, want %+v", got, want)
	}
	p := pushOf(f.website.ID, f.olivia, "pack-3", []git.RefUpdate{{Name: "refs/heads/feature", Old: shaB, New: shaC}}, commit(shaC, person("Ada Author", "ada@example.com"), shaB))
	p.Facts, p.MayMerge = []git.Facts{{Branch: "feature", Ahead: 2}}, true
	f.push(t, p)
	if got, want := queue(), (code.QueueStop{State: code.StopNotStarted}); got != want {
		t.Errorf("the queue after another push = %+v, want %+v", got, want)
	}
}

// TestBranchStopsOfRewrittenMerge checks that a visitor no longer reads the stops of an archived branch, which say who
// reviewed it, once a rewrite of main drops its merge, wherever they read the branch, and that a member still does.
func TestBranchStopsOfRewrittenMerge(t *testing.T) {
	t.Parallel()
	f := newStopsFixture(t)
	ctx := context.Background()
	p := pushOf(f.website.ID, f.max, "pack-2", []git.RefUpdate{created("acme-1-login", shaB)}, commit(shaB, person("Max", "max@example.com"), shaA))
	p.Facts, p.MayMerge = []git.Facts{{Branch: "acme-1-login", Ahead: 1}}, true
	f.recordPush(t, p)
	f.review(t, f.olivia)
	moveMain := func(pack, from, to string, brought []git.Brought, commits ...git.Commit) {
		p := pushOf(f.website.ID, f.max, pack, []git.RefUpdate{{Name: "refs/heads/main", Old: from, New: to}}, commits...)
		p.Brought, p.MayMerge, p.Settings, p.Requirements = brought, true, []git.TipSettings{tip(t, "main", "blob-1", stopsFile)}, stopsRequirements
		f.recordPush(t, p)
	}
	moveMain("", shaA, shaB, []git.Brought{{Branch: git.DefaultBranch, Heads: []git.Head{{Branch: "acme-1-login", SHA: shaB}}}})
	f.archive(t)
	want := "at live, push done 1, checks not_started 0/1, preview done torn down, live running [production https://shop.example.com], review done 1/1 by Olivia, queue done by Max"
	f.checkStops(ctx, t, "merged", want)
	f.checkStops(auth.AsVisitor(ctx), t, "merged, to a visitor", want)
	moveMain("pack-3", shaB, shaC, nil, commit(shaC, person("Max", "max@example.com"), shaA))
	f.checkStops(ctx, t, "rewritten", want)
	f.checkStops(auth.AsVisitor(ctx), t, "rewritten, to a visitor", "none")
}

// TestBranchStopsOfWaitingPush checks that a branch whose push the push worker hasn't worked out yet stands at its push,
// to a member and to a visitor, whatever the checks and the reviews of the commit before it said.
func TestBranchStopsOfWaitingPush(t *testing.T) {
	t.Parallel()
	const worked = "push done 1, checks %s, preview running [previews https://acme-1-login.example.com], live not_started [production https://shop.example.com], review %s"
	const waiting = "at push, push running 1, checks not_started 0/1, preview running [previews https://acme-1-login.example.com], live not_started [production https://shop.example.com], review waiting 0/1"
	for name, tt := range map[string]struct {
		status   code.AnnotationStatus
		approved bool
		before   string
	}{
		"while the checks of the first run":           {status: code.AnnotationInProgress, before: "at checks, " + fmt.Sprintf(worked, "running 0/1", "waiting 0/1")},
		"once the first met everything main requires": {status: code.AnnotationSuccessful, approved: true, before: "at queue, " + fmt.Sprintf(worked, "done 1/1", "done 1/1 by Olivia")},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			ctx := context.Background()
			f := newStopsFixture(t)
			push := func(pack, old, sha string) git.Push {
				p := pushOf(f.website.ID, f.max, pack, []git.RefUpdate{{Name: "refs/heads/acme-1-login", Old: old, New: sha}}, commit(sha, person("Max", "max@example.com"), shaA))
				p.Facts, p.MayMerge, p.Settings = []git.Facts{{Branch: "acme-1-login", Ahead: 1}}, true, []git.TipSettings{tip(t, "acme-1-login", "blob-1", stopsFile)}
				return p
			}
			f.recordPush(t, push("pack-2", git.ZeroSHA, shaB))
			if _, err := f.cs.SetAnnotation(ctx, f.olivia, f.website.ID, shaB, code.AnnotationInput{Name: "ci/build", Status: tt.status}); err != nil {
				t.Fatal(err)
			}
			if tt.approved {
				f.review(t, f.olivia)
			}
			queue := ", queue not_started"
			if tt.approved {
				queue = ", queue waiting"
			}
			f.checkStops(ctx, t, "the first push", tt.before+queue)
			if err := f.g.Record(ctx, push("pack-3", shaB, shaC)); err != nil {
				t.Fatal(err)
			}
			f.checkStops(ctx, t, "the second push", waiting+", queue not_started")
			f.checkStops(auth.AsVisitor(ctx), t, "the second push, to a visitor", waiting+", no queue")
		})
	}
}

// TestBranchStopsPushedAt checks that a branch's stops say when a push last moved it, and not when it was archived or
// restored.
func TestBranchStopsPushedAt(t *testing.T) {
	t.Parallel()
	f := newStopsFixture(t)
	ctx := context.Background()
	author := person("Max", "max@example.com")
	f.recordPush(t, pushOf(f.website.ID, f.max, "pack-2", []git.RefUpdate{created("acme-1-login", shaC)}, commit(shaC, author, shaA)))
	before := time.Now()
	f.recordPush(t, pushOf(f.website.ID, f.max, "pack-3", []git.RefUpdate{{Name: "refs/heads/acme-1-login", Old: shaC, New: shaB}}, commit(shaB, author, shaA)))
	after := time.Now()
	id := f.first.ID
	for _, step := range []struct {
		name string
		act  func()
	}{{name: "pushed", act: func() {}}, {name: "archived", act: func() { f.archive(t) }}, {name: "restored", act: func() { f.restore(t) }}} {
		step.act()
		linked, err := f.is.Branches(ctx, id)
		if err != nil || len(linked) != 1 || linked[0].Stops == nil {
			t.Fatalf("%s: Branches() = %+v, %v; want one with its stops", step.name, linked, err)
		}
		if at := linked[0].Stops.Push.PushedAt; at.Before(before) || at.After(after) {
			t.Errorf("%s: pushed at %s, want between %s and %s", step.name, at, before, after)
		}
	}
}

// TestBranchPushTimesMigrationBackfills checks that migration 00193 finds when a push last moved each branch of before
// it: not when the branch was archived or restored, nor when another branch of its name was pushed, and when its head
// first was for one that has another name since.
func TestBranchPushTimesMigrationBackfills(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	pool := testDatabase(t)
	if err := newSchema(t, pool, migrationsBefore(t, "00193")).Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	f := &backfillFixture{t: t, pool: pool, repo: insertRepositories(ctx, t, pool, map[string][]string{"website": {"website"}})["website"],
		at: time.Date(2026, 11, 1, 12, 0, 0, 0, time.UTC)}
	if err := pool.QueryRow(ctx, "SELECT org_id FROM repositories WHERE id = $1", f.repo).Scan(&f.org); err != nil {
		t.Fatal(err)
	}
	f.push(0, [][3]string{{"refs/heads/archived", "", "0"}, {"refs/heads/moved", "", "0"}, {"refs/heads/restored", "", "0"}}, nil)
	f.push(1, [][3]string{{"refs/heads/moved", "0", "a"}}, nil)
	f.push(2, [][3]string{{"refs/heads/moved", "a", "0"}}, nil)
	f.push(3, [][3]string{{"refs/heads/archived", "0", ""}, {"refs/heads/restored", "0", ""}}, nil)
	f.push(4, [][3]string{{"refs/heads/archived", "", "0"}, {"refs/heads/restored", "", "0"}}, nil)
	want := map[uuid.UUID]int{f.branch("archived", 0, 3): 0, f.branch("moved", 0, -1): 2, f.branch("restored", 0, -1): 0}
	want[f.branch("archived", 4, -1)] = 4
	f.push(5, [][3]string{{"refs/heads/renamed-since", "", "0"}}, map[string][]string{"0": nil})
	want[f.branch("renamed", 1, -1)] = 5
	if err := newSchema(t, pool, migrations.FS, migrations.Go...).Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	for id, minutes := range want {
		var name string
		var got time.Time
		if err := pool.QueryRow(ctx, "SELECT name, pushed_at FROM branches WHERE id = $1", id).Scan(&name, &got); err != nil {
			t.Fatal(err)
		}
		if at := f.at.Add(time.Duration(minutes) * time.Minute); !got.Equal(at) {
			t.Errorf("%s was pushed at %s, want %s", name, got, at)
		}
	}
}

// TestBranchStopsOfArchivedUnmerged checks that a branch archived without a merge keeps its stops for a member and has
// none for a visitor, and that the branch pushed under its name later has none of its environments.
func TestBranchStopsOfArchivedUnmerged(t *testing.T) {
	t.Parallel()
	f := newStopsFixture(t)
	ctx := context.Background()
	push := func(sha, pack string) {
		p := pushOf(f.website.ID, f.max, pack, []git.RefUpdate{created("acme-1-login", sha)}, commit(sha, person("Max", "max@example.com"), shaA))
		p.Facts, p.MayMerge, p.Settings = []git.Facts{{Branch: "acme-1-login", Ahead: 1}}, true, []git.TipSettings{tip(t, "acme-1-login", "blob-1", stopsFile)}
		f.recordPush(t, p)
	}
	push(shaB, "pack-2")
	f.deliverMain(t)
	f.archive(t)
	f.checkStops(ctx, t, "archived", "at checks, push done 1, checks not_started 0/1, preview done torn down, live skipped, review not_started 0/1, queue skipped")
	f.checkStops(auth.AsVisitor(ctx), t, "archived, to a visitor", "none")
	push(shaC, "pack-3")
	b, err := f.cs.Branch(ctx, f.website.ID, "acme-1-login")
	if err != nil {
		t.Fatal(err)
	}
	want := "at checks, push done 1, checks not_started 0/1, preview running [previews https://acme-1-login.example.com], live not_started [production https://shop.example.com], review waiting 0/1, queue not_started"
	if line := f.stopsLine(b.Stops); line != want {
		t.Errorf("the next branch of its name has stops\n%s, want\n%s", line, want)
	}
}

// namesakePush is Max's push of acme-1-login from old to sha: a new branch of that name when old is the zero commit.
func (f *stageFixture) namesakePush(t *testing.T, old, sha string) git.Push {
	t.Helper()
	p := pushOf(f.website.ID, f.max, "pack-"+uuid.NewString(), []git.RefUpdate{{Name: "refs/heads/acme-1-login", Old: old, New: sha}})
	if sha != git.ZeroSHA {
		p.Commits = []git.Commit{commit(sha, person("Max", "max@example.com"), shaA)}
		p.Facts, p.Settings = []git.Facts{{Branch: "acme-1-login", Ahead: 1}}, []git.TipSettings{tip(t, "acme-1-login", "blob-1", stopsFile)}
	}
	p.MayMerge = true
	return p
}

// endPreviews has Olivia push a main whose targets give other branches no environment.
func (f *stageFixture) endPreviews(t *testing.T) {
	t.Helper()
	const settings = "delivery:\n  targets:\n    production:\n      branches: [main]\n      namespace: shop\n  roots:\n    - path: deploy\n"
	p := pushOf(f.website.ID, f.olivia, "pack-main", []git.RefUpdate{{Name: "refs/heads/main", Old: shaA, New: shaD}}, commit(shaD, person("Olivia", "olivia@example.com"), shaA))
	p.Requirements, p.Settings, p.MayMerge = stopsRequirements, []git.TipSettings{tip(t, "main", "blob-2", settings)}, true
	f.recordPush(t, p)
}

// tearDown takes the teardown that waits to its end.
func (f *stageFixture) tearDown(t *testing.T) {
	t.Helper()
	ctx := context.Background()
	d, ok, err := f.d.Claim(ctx, time.Now().Add(time.Hour))
	if err != nil || !ok || d.Kind != code.Teardown {
		t.Fatalf("Claim() = %+v, %t, %v; want a teardown", d, ok, err)
	}
	if marked, err := f.d.MarkDeleting(ctx, d.ID); !marked || err != nil {
		t.Fatalf("MarkDeleting() = %t, %v", marked, err)
	}
	td, ok, err := f.d.TakeTeardown(ctx, d.ID, time.Now().Add(time.Hour))
	if err != nil || !ok {
		t.Fatalf("TakeTeardown() = %t, %v", ok, err)
	}
	if err := f.d.EndTeardown(ctx, td, td.Inventory, code.DeliverySucceeded, ""); err != nil {
		t.Fatal(err)
	}
}

// TestBranchStopsOfNamesakes checks that each of two branches that had one name, one after the other, has the previews
// its own commits went to: the second may take over the first's, whose teardown it cancels, or never have one.
func TestBranchStopsOfNamesakes(t *testing.T) {
	t.Parallel()
	previews := []code.StopEnvironment{{Name: "previews", URL: "https://acme-1-login.example.com"}}
	tornDown := code.PreviewStop{State: code.StopDone, Environments: []code.StopEnvironment{}, TornDown: true}
	none := code.PreviewStop{State: code.StopSkipped, Environments: []code.StopEnvironment{}}
	tests := map[string]struct {
		steps         func(t *testing.T, f *stageFixture) // from the first's archiving on, whose preview's teardown waits
		first, second code.PreviewStop
	}{
		"the second takes the first's preview over": {
			steps: func(t *testing.T, f *stageFixture) { f.recordPush(t, f.namesakePush(t, git.ZeroSHA, shaC)) },
			first: tornDown, second: code.PreviewStop{State: code.StopRunning, Environments: previews},
		},
		"the second holds it": {
			steps: func(t *testing.T, f *stageFixture) {
				f.recordPush(t, f.namesakePush(t, git.ZeroSHA, shaC))
				f.deliverMain(t)
			},
			first: tornDown, second: code.PreviewStop{State: code.StopDone, Environments: previews},
		},
		"the second has no target while the first's preview goes": {
			steps: func(t *testing.T, f *stageFixture) {
				f.endPreviews(t)
				f.recordPush(t, f.namesakePush(t, git.ZeroSHA, shaC))
			},
			first: tornDown, second: none,
		},
		"the second has no target, and the first's preview went since": {
			steps: func(t *testing.T, f *stageFixture) {
				f.endPreviews(t)
				f.recordPush(t, f.namesakePush(t, git.ZeroSHA, shaC))
				f.tearDown(t)
			},
			first: tornDown, second: none,
		},
		"the first is restored once the second is archived": {
			steps: func(t *testing.T, f *stageFixture) {
				f.recordPush(t, f.namesakePush(t, git.ZeroSHA, shaC))
				f.deliverMain(t)
				f.recordPush(t, f.namesakePush(t, shaC, git.ZeroSHA))
				restored := pushOf(f.website.ID, f.max, "", []git.RefUpdate{created("acme-1-login", shaB)})
				restored.RestoredBranchID, restored.MayMerge = f.namesakes(context.Background(), t)[0], true
				f.recordPush(t, restored)
				f.deliverMain(t)
			},
			first: code.PreviewStop{State: code.StopDone, Environments: previews}, second: tornDown,
		},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			f := newStopsFixture(t)
			f.recordPush(t, f.namesakePush(t, git.ZeroSHA, shaB))
			f.deliverMain(t)
			f.archive(t)
			tt.steps(t, f)
			f.checkPreviews(context.Background(), t, tt.first, tt.second)
			f.checkPreviews(auth.AsVisitor(context.Background()), t, tt.first, tt.second)
		})
	}
}

// checkPreviews checks the previews of the branches that ever had the name acme-1-login, the first first, to whoever ctx
// reads as. A visitor reads nothing of a branch archived unmerged, whose preview is torn down.
func (f *stageFixture) checkPreviews(ctx context.Context, t *testing.T, wants ...code.PreviewStop) {
	t.Helper()
	ids := f.namesakes(ctx, t)
	if len(ids) != len(wants) {
		t.Fatalf("%d branches had the name, want %d", len(ids), len(wants))
	}
	stops, err := branchStopsOf(ctx, f.cs.db.Of(Repositories, f.website.ID), ids)
	if err != nil {
		t.Fatal(err)
	}
	for i, want := range wants {
		got := stops[ids[i]]
		if got == nil && auth.Visiting(ctx) && want.TornDown {
			continue
		}
		if got == nil || !reflect.DeepEqual(got.Preview, want) {
			t.Errorf("to a visitor (%t), branch %d's stops = %+v, want the preview %+v", auth.Visiting(ctx), i+1, got, want)
		}
	}
}

// namesakes are the IDs of the branches that ever had the name acme-1-login, the first first.
func (f *stageFixture) namesakes(ctx context.Context, t *testing.T) []uuid.UUID {
	t.Helper()
	var ids []uuid.UUID
	if err := f.pool.QueryRow(ctx, "SELECT array_agg(id ORDER BY created_at) FROM branches WHERE repo_id = $1 AND name = 'acme-1-login'",
		f.website.ID).Scan(&ids); err != nil {
		t.Fatal(err)
	}
	return ids
}
