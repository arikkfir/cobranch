package postgres

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"cobranch.dev/db/migrations"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/jobs"
)

// timelineFile declares a job that runs on every push, and deliveries of main to production.
const timelineFile = `jobs:
  build:
    on: {push: }
    script: make
` + deliveryFile

// timelineFixture is a website whose main is at a and delivers to production, with ACME-1, which Olivia opened, and its
// branch acme-1-login, which Max pushed at b.
type timelineFixture struct {
	*deliveryFixture
	is       *IssueStore
	s        *ChatStore
	issue    issues.Issue
	branchID uuid.UUID
}

func newTimelineFixture(t *testing.T) *timelineFixture {
	t.Helper()
	f := &timelineFixture{deliveryFixture: newDeliveryFixture(t)}
	f.is, f.s = NewIssueStore(f.pool), NewChatStore(f.pool)
	links := &linkFixture{gitFixture: f.gitFixture, is: f.is, cs: f.c}
	f.issue = links.createIssue(t, "Log in", issues.StatusTodo)
	f.push(t, pushOf(f.website.ID, f.olivia, "pack-1", []git.RefUpdate{created("main", shaA)}, commit(shaA, person("Olivia", "olivia@example.com"))),
		tip(t, "main", "blob-1", timelineFile))
	f.push(t, pushOf(f.website.ID, f.max, "pack-2", []git.RefUpdate{created("acme-1-login", shaB)}, commit(shaB, person("Max", "max@example.com"), shaA)),
		tip(t, "acme-1-login", "blob-1", timelineFile))
	subject, err := f.s.Subject(context.Background(), f.website.ID, "acme-1-login")
	if err != nil {
		t.Fatal(err)
	}
	f.branchID = subject.BranchID
	return f
}

// timeline lists the entries of the issue, branch or delivery whose ID is subject, oldest first, each as its type, what
// happened, on what and by whom.
func (f *timelineFixture) timeline(t *testing.T, subject uuid.UUID) []string {
	t.Helper()
	rows, err := f.pool.Query(context.Background(), `SELECT concat_ws(' ', e.type, e.event ->> 'kind', e.event ->> 'action', e.event ->> 'root', e.event -> 'changes' -> 0 ->> 'field',
			e.event ->> 'state', e.event ->> 'status', r.state, '#' || (e.event ->> 'number'), 'at ' || left(coalesce(e.event ->> 'head', e.event ->> 'sha', r.sha, h.sha), 1),
			(e.event ->> 'commitCount') || ' new',
			'by ' || CASE p.id WHEN $2 THEN 'Olivia' WHEN $3 THEN 'Max' WHEN $4 THEN 'Nia' ELSE coalesce(p.display_name, 'nobody') END)
		FROM timeline_entries e LEFT JOIN principals p ON p.id = e.actor_id LEFT JOIN reviews r ON r.id = e.review_id LEFT JOIN chat_threads h ON h.id = e.thread_id
		WHERE $1 IN (e.issue_id, e.branch_id, e.delivery_id) ORDER BY e.at, e.id`, subject, f.olivia, f.max, f.nia)
	if err != nil {
		t.Fatal(err)
	}
	entries, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	return entries
}

// deliveryID is the ID of the website's delivery of a number.
func (f *timelineFixture) deliveryID(t *testing.T, number int64) uuid.UUID {
	t.Helper()
	d, err := f.c.Delivery(context.Background(), f.website.ID, number)
	if err != nil {
		t.Fatal(err)
	}
	return d.ID
}

// live has the branch checked, reviewed, talked about, described, merged and archived, and main's delivery started and
// failed. Olivia merges with a push that main's requirements would refuse, which main's run doesn't outlive.
func (f *timelineFixture) live(t *testing.T) {
	t.Helper()
	ctx, repo := context.Background(), f.website.ID
	check := func(what string, err error) {
		t.Helper()
		if err != nil {
			t.Fatalf("%s: %v", what, err)
		}
	}
	run, err := f.c.Run(ctx, repo, 2)
	check("finding the run", err)
	_, err = NewRunStore(f.pool).Finish(ctx, run.ID, jobs.StateSucceeded, "")
	check("ending the run", err)
	_, err = f.c.SetAnnotation(ctx, f.nia, repo, shaB, code.AnnotationInput{Name: "design", Status: code.AnnotationFailed})
	check("setting a check", err)
	_, err = f.c.SubmitReview(ctx, f.olivia, repo, shaB, code.ReviewInput{State: code.ReviewChangesRequested, Branch: "acme-1-login",
		Comments: []code.ReviewComment{{Anchor: chats.Anchor{SHA: shaB, Path: "login.go", StartLine: 1, EndLine: 2}, Body: "Why?"}}})
	check("reviewing", err)
	subject, err := f.s.Subject(ctx, repo, "acme-1-login")
	check("finding the chat", err)
	_, _, err = f.s.StartThread(ctx, chats.Poster{ID: f.max}, subject, v7(), v7(), nil, chats.MessageContent{Body: "Ready"})
	check("posting", err)
	_, _, err = f.c.DescribeBranch(ctx, f.max, repo, "acme-1-login", code.AnyDescription, "Logs in")
	check("describing", err)
	d := f.claim(t)
	_, err = f.d.MarkRendering(ctx, d.ID)
	check("starting the delivery", err)
	_, err = f.d.Finish(ctx, d.ID, code.DeliveryFailed, "exited 1")
	check("failing the delivery", err)
	merge := pushOf(repo, f.olivia, "", []git.RefUpdate{{Name: "refs/heads/main", Old: shaA, New: shaB}})
	merge.Brought = []git.Brought{{Branch: git.DefaultBranch, Heads: []git.Head{{Branch: "acme-1-login", SHA: shaB}}}}
	f.push(t, merge, tip(t, "main", "blob-1", timelineFile))
	f.push(t, pushOf(repo, f.max, "", []git.RefUpdate{{Name: "refs/heads/acme-1-login", Old: shaB, New: git.ZeroSHA}}))
}

// livePreview has Nia, an outsider, push feature/pay at c, whose delivery, #3, waits until Olivia starts it and has one
// root, which ends. The branch comes to conflict with main and has its auto-merge turned on, is archived and is restored
// by Max. It answers the branch's ID.
func (f *timelineFixture) livePreview(t *testing.T) uuid.UUID {
	t.Helper()
	ctx, repo, ref := context.Background(), f.website.ID, "refs/heads/feature/pay"
	f.push(t, pushOf(repo, f.nia, "pack-3", []git.RefUpdate{created("feature/pay", shaC)}, commit(shaC, person("Nia", "nia@example.com"), shaA)),
		tip(t, "feature/pay", "blob-1", deliveryFile))
	d, err := f.c.StartDelivery(ctx, f.olivia, repo, 3)
	if err != nil {
		t.Fatal(err)
	}
	exec(ctx, t, f.pool, `INSERT INTO delivery_roots (id, delivery_id, org_id, name, kind, position, state)
		VALUES (uuidv7(), $1, $2, 'deploy', 'kubernetes', 0, 'applying')`, d.ID, f.acme.ID)
	exec(ctx, t, f.pool, "UPDATE delivery_roots SET state = 'succeeded', ended_at = now() WHERE delivery_id = $1", d.ID)
	f.pushFacts(t, git.Facts{Branch: "feature/pay", Ahead: 1, Behind: 1, ConflictPaths: []string{"pay.go"}})
	if _, err := f.enable(ctx, auth.Principal{ID: f.olivia}, "feature/pay", 0, "", nil); err != nil {
		t.Fatal(err)
	}
	b, err := f.c.Branch(ctx, repo, "feature/pay")
	if err != nil {
		t.Fatal(err)
	}
	f.push(t, pushOf(repo, f.max, "", []git.RefUpdate{{Name: ref, Old: shaC, New: git.ZeroSHA}}))
	restore := pushOf(repo, f.max, "", []git.RefUpdate{created("feature/pay", shaC)})
	restore.RestoredBranchID = b.ID
	f.push(t, restore)
	return b.ID
}

// liveBranches has Max push sso at d and sso-retries, which adds a commit to it, at e, along with a merge queue's candidate,
// and has agent Scout start on the issue. It answers the IDs of the two branches and the candidate.
func (f *timelineFixture) liveBranches(t *testing.T) (sso, retries, candidate uuid.UUID) {
	t.Helper()
	ctx, author, shaD, shaE := context.Background(), person("Max", "max@example.com"), strings.Repeat("d", 40), strings.Repeat("e", 40)
	f.push(t, pushOf(f.website.ID, f.max, "pack-4", []git.RefUpdate{created("sso", shaD), created("sso-retries", shaE), created("cobranch/candidate", shaE)},
		commit(shaD, author, shaA), commit(shaE, author, shaD)))
	if err := f.pool.QueryRow(ctx, `SELECT (SELECT id FROM branches WHERE repo_id = $1 AND name = 'sso'), (SELECT id FROM branches WHERE repo_id = $1 AND name = 'sso-retries'),
		(SELECT id FROM branches WHERE repo_id = $1 AND name = 'cobranch/candidate')`, f.website.ID).Scan(&sso, &retries, &candidate); err != nil {
		t.Fatal(err)
	}
	exec(ctx, t, f.pool, `WITH p AS (INSERT INTO principals (id, kind, display_name, org_id) VALUES (uuidv7(), 'agent', 'Scout', $1) RETURNING id),
			a AS (INSERT INTO agents (principal_id, org_id, name) SELECT id, $1, 'Scout' FROM p RETURNING principal_id)
		INSERT INTO agent_tasks (id, org_id, number, agent_id, kind, title, repo_id, issue_id) SELECT uuidv7(), $1, 1, principal_id, 'issue', 'Log in', $2, $3 FROM a`,
		f.acme.ID, f.website.ID, f.issue.ID)
	exec(ctx, t, f.pool, "UPDATE agent_tasks SET state = 'running', started_at = now() WHERE issue_id = $1", f.issue.ID)
	return sso, retries, candidate
}

// TestTimelinesRecordWhatHappens checks that what happens to an issue, a branch and a delivery leaves an entry on its
// timeline, by whoever did it, and that a delivery's start and end are on its branch's too.
func TestTimelinesRecordWhatHappens(t *testing.T) {
	t.Parallel()
	f := newTimelineFixture(t)
	f.live(t)
	preview := f.livePreview(t)
	sso, retries, candidate := f.liveBranches(t)
	main, err := f.s.Subject(context.Background(), f.website.ID, "main")
	if err != nil {
		t.Fatal(err)
	}
	for _, tt := range []struct {
		name    string
		subject uuid.UUID
		want    []string
	}{
		{"the issue", f.issue.ID, []string{"action issue.created #1 by Olivia", "change issue.branch_linked by Max", "change issue.changed status by Max",
			"change issue.changed status by Olivia", "change issue.changed status by Olivia", "action issue.task_started #1 by Scout"}},
		{"the branch", f.branchID, []string{"action branch.pushed at b 1 new by Max", "change issue.branch_linked by Max", "action run.ended succeeded #2 at b by build",
			"action check.ended failed at b by Nia", "review changes_requested at b by Olivia", "review_comment at b by Olivia", "message by Max",
			"change branch.description_changed by Max", "action branch.merged at b by Olivia", "action branch.archived at b by Max"}},
		{"main", main.BranchID, []string{"action branch.pushed at a 1 new by Olivia", "action delivery.started #1 at a by production",
			"action delivery.ended failed #1 at a by production", "action branch.bypassed by Olivia", "action branch.pushed at b 0 new by Olivia",
			"action run.ended cancelled #1 at a by build"}},
		{"the delivery", f.deliveryID(t, 1), []string{"action delivery.queued #1 at a by production", "action delivery.started #1 at a by production",
			"action delivery.ended failed #1 at a by production", "action delivery.retry_due by production"}},
		{"a branch pushed with another", sso, []string{"action branch.pushed at d 2 new by Max"}},
		{"the other branch", retries, []string{"action branch.pushed at e 2 new by Max"}},
		{"a merge queue's candidate", candidate, nil},
		{"the preview's branch", preview, []string{"action branch.pushed at c 1 new by Nia", "action branch.conflicted at c by Cobranch",
			"action auto_merge.changed on by Olivia", "action auto_merge.changed off at c by Max", "action branch.archived at c by Max",
			"action run.ended cancelled #4 at c by build", "action delivery.ended cancelled #3 at c by previews", "action branch.restored at c by Max",
			"action delivery.ended cancelled #4 by previews"}},
		{"the preview", f.deliveryID(t, 3), []string{"action delivery.queued #3 at c by previews", "action delivery.approved by Olivia",
			"action delivery.root_ended deploy succeeded by previews", "action delivery.ended cancelled #3 at c by previews"}},
	} {
		if got := f.timeline(t, tt.subject); !slices.Equal(got, tt.want) {
			t.Errorf("%s's timeline = %q, want %q", tt.name, got, tt.want)
		}
	}
}

// TestTimelineLeavesOutSkippedRoots checks that a root that didn't run leaves no entry, since the failed root's line names it.
func TestTimelineLeavesOutSkippedRoots(t *testing.T) {
	t.Parallel()
	f := newTimelineFixture(t)
	ctx, id := context.Background(), f.deliveryID(t, 1)
	exec(ctx, t, f.pool, `INSERT INTO delivery_roots (id, delivery_id, org_id, name, kind, position, state)
		VALUES (uuidv7(), $1, $2, 'infra', 'kubernetes', 0, 'applying'), (uuidv7(), $1, $2, 'smoke', 'kubernetes', 1, 'waiting')`, id, f.acme.ID)
	exec(ctx, t, f.pool, "UPDATE delivery_roots SET state = CASE name WHEN 'infra' THEN 'failed' ELSE 'skipped' END, ended_at = now() WHERE delivery_id = $1", id)
	want := []string{"action delivery.queued #1 at a by production", "action delivery.root_ended infra failed by production"}
	if got := f.timeline(t, id); !slices.Equal(got, want) {
		t.Errorf("the delivery's timeline = %q, want %q", got, want)
	}
}

// TestTimelineThreads checks that a reply moves its thread's entry to when it was posted, above what happened since the
// thread began, and that an edit, a resolve and a deletion leave it there.
func TestTimelineThreads(t *testing.T) {
	t.Parallel()
	f := newIssueChatFixture(t)
	ctx, olivia, thread, reply := context.Background(), chats.Poster{ID: f.olivia}, v7(), v7()
	at := func() (at time.Time) {
		t.Helper()
		if err := f.pool.QueryRow(ctx, "SELECT at FROM timeline_entries WHERE thread_id = $1 AND issue_id = $2 AND type = 'message'", thread, f.issue.ID).Scan(&at); err != nil {
			t.Fatal(err)
		}
		return at
	}
	var posted chats.Message
	for _, step := range []struct {
		name   string
		do     func() error
		raises bool
	}{
		{"a thread", func() error {
			_, _, err := f.s.StartThread(ctx, olivia, f.chat, thread, v7(), nil, chats.MessageContent{Body: "Seen in Safari 18 too"})
			return err
		}, true},
		{"a reply", func() (err error) {
			posted, _, err = f.s.Post(ctx, chats.Poster{ID: f.max}, f.chat, thread, reply, chats.MessageContent{Body: "And 17"})
			return err
		}, true},
		{"an edit", func() (err error) {
			posted, err = f.s.Edit(ctx, f.max, f.chat, reply, posted.Version, "And 17.4", nil)
			return err
		}, false},
		{"a resolve", func() error {
			_, err := f.s.Resolve(ctx, f.max, f.chat, thread, chats.AnyVersion, true)
			return err
		}, false},
		{"a deletion", func() error { return f.s.Delete(ctx, f.max, f.chat, reply, posted.Version) }, false},
	} {
		var before time.Time
		if step.name != "a thread" {
			before = at()
		}
		if err := step.do(); err != nil {
			t.Fatalf("%s: %v", step.name, err)
		}
		if raised := at().After(before); raised != step.raises {
			t.Errorf("%s raised its thread's entry = %t, want %t", step.name, raised, step.raises)
		}
	}
}

// TestTimelineBackfill checks that migration 00201 gives what happened before it the entries its triggers write as it
// happens, but for those that nothing kept: a conflict, a description's change and a retry. When a
// delivery that waited was queued it reads from its ID, some milliseconds apart, so that is checked by its place alone.
func TestTimelineBackfill(t *testing.T) {
	t.Parallel()
	f := newTimelineFixture(t)
	f.live(t)
	f.livePreview(t)
	f.liveBranches(t)
	ctx := context.Background()
	entries := func() []string {
		t.Helper()
		rows, err := f.pool.Query(ctx, `SELECT concat_ws(' ', type, CASE WHEN event ->> 'kind' = 'delivery.queued' THEN NULL ELSE at END, issue_id, branch_id, delivery_id, actor_id, thread_id, review_id, event) FROM timeline_entries
			WHERE event IS NULL OR event ->> 'kind' NOT IN ('branch.conflicted', 'branch.description_changed', 'delivery.retry_due') ORDER BY 1`)
		if err != nil {
			t.Fatal(err)
		}
		all, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			t.Fatal(err)
		}
		return all
	}
	want, preview := entries(), f.timeline(t, f.deliveryID(t, 3))
	schema := newSchema(t, f.pool, migrations.FS, migrations.Go...)
	if _, err := schema.provider.DownTo(ctx, 200); err != nil {
		t.Fatalf("rolling 00201 back = %v", err)
	}
	if err := schema.Migrate(ctx); err != nil {
		t.Fatalf("migrating up again = %v", err)
	}
	if got := entries(); len(want) == 0 || !slices.Equal(got, want) {
		t.Errorf("entries backfilled = %q, want %q", got, want)
	}
	if got := f.timeline(t, f.deliveryID(t, 3)); !slices.Equal(got, preview) {
		t.Errorf("the preview's timeline backfilled = %q, want %q", got, preview)
	}
}
