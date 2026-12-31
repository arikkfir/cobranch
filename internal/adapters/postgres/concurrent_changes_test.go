package postgres

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/sync/errgroup"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/jobs"
	"cobranch.dev/internal/services/repos"
)

// TestConcurrentChanges makes the changes that meet on one branch at the same time, again and again: none may fail, as one
// does that PostgreSQL ends to break a deadlock. The publication check is what makes each of them write the repository's
// one row of publication_changes as it commits.
func TestConcurrentChanges(t *testing.T) {
	t.Parallel()
	f := newTimelineFixture(t)
	ctx := context.Background()
	exec(ctx, t, f.pool, `INSERT INTO publication_checks (id, org_id, repo_id, state, sources) VALUES (uuidv7(), $1, $2, 'done', '{git}')`, f.acme.ID, f.website.ID)
	var g errgroup.Group
	for name, change := range f.concurrentChanges(t) {
		g.Go(func() error {
			for n := range 40 {
				if err := change(ctx, n); err != nil {
					return fmt.Errorf("%s, round %d: %w", name, n, err)
				}
			}
			return nil
		})
	}
	if err := g.Wait(); err != nil {
		t.Error(err)
	}
}

// TestPostingAsBranchIsDeleted posts on an archived branch while it is deleted for good: the message is there before the
// deletion, or finds no branch.
func TestPostingAsBranchIsDeleted(t *testing.T) {
	t.Parallel()
	f := newTimelineFixture(t)
	ctx, repo := context.Background(), f.website.ID
	for n := range 20 {
		name := "gone-" + strconv.Itoa(n)
		f.push(t, pushOf(repo, f.max, "", []git.RefUpdate{created(name, shaB)}))
		branch, err := f.s.Subject(ctx, repo, name)
		if err != nil {
			t.Fatal(err)
		}
		post := f.replies(branch, f.startThread(t, branch))
		f.push(t, pushOf(repo, f.max, "", []git.RefUpdate{{Name: "refs/heads/" + name, Old: shaB, New: git.ZeroSHA}}))
		var g errgroup.Group
		for range 3 {
			g.Go(func() error {
				if err := post(ctx, n); !errors.Is(err, repos.ErrNotFound) {
					return err
				}
				return nil
			})
		}
		g.Go(func() error { return f.c.DeleteArchivedBranch(ctx, f.olivia, repo, branch.BranchID, "") })
		if err := g.Wait(); err != nil {
			t.Fatalf("round %d: %v", n, err)
		}
	}
}

// concurrentChanges are changes of branch acme-1-login and of what hangs from it, each made with the number of its round.
func (f *timelineFixture) concurrentChanges(t *testing.T) map[string]func(ctx context.Context, n int) error {
	t.Helper()
	ctx, repo := context.Background(), f.website.ID
	f.push(t, pushOf(repo, f.max, "pack-3", []git.RefUpdate{created("other", shaC)}, commit(shaC, person("Max", "max@example.com"), shaB)))
	branch, branchErr := f.s.Subject(ctx, repo, "acme-1-login")
	issue, issueErr := f.s.Issue(ctx, f.acme.ID, f.issue.Number)
	delivery, deliveryErr := f.s.Delivery(ctx, repo, 1)
	run, runErr := f.c.Run(ctx, repo, 2)
	for _, err := range []error{branchErr, issueErr, deliveryErr, runErr} {
		if err != nil {
			t.Fatal(err)
		}
	}
	thread := f.startThread(t, branch)
	return map[string]func(ctx context.Context, n int) error{
		"posting on the branch":       f.replies(branch, thread),
		"posting on the branch again": f.replies(branch, thread),
		"posting on the issue":        f.replies(issue, f.startThread(t, issue)),
		"posting on the delivery":     f.replies(delivery, f.startThread(t, delivery)),
		"opening a mention, then taking it out": func(ctx context.Context, n int) error {
			id := v7()
			if _, _, err := f.s.Post(ctx, chats.Poster{ID: f.max}, branch, thread, id, chats.MessageContent{Body: "Hi", MentionedIDs: []uuid.UUID{f.olivia, f.nia}}); err != nil {
				return err
			}
			if err := f.s.OpenMention(ctx, f.olivia, f.acme.ID, id); err != nil {
				return err
			}
			_, err := f.s.Edit(ctx, f.max, branch, id, chats.AnyVersion, strconv.Itoa(n), nil)
			return err
		},
		"resolving the thread": func(ctx context.Context, n int) error {
			_, err := f.s.Resolve(ctx, f.max, branch, thread, chats.AnyVersion, n%2 == 0)
			return err
		},
		"saving the description": func(ctx context.Context, n int) error {
			_, _, err := f.c.DescribeBranch(ctx, f.max, repo, "acme-1-login", code.AnyDescription, []string{"", "Fixes ACME-1 "}[n%2]+strconv.Itoa(n))
			return err
		},
		"pushing the head": func(ctx context.Context, n int) error {
			heads := []string{shaB, shaC}
			p := pushOf(repo, f.max, "", []git.RefUpdate{{Name: "refs/heads/acme-1-login", Old: heads[n%2], New: heads[(n+1)%2]}})
			p.Settings = []git.TipSettings{tip(t, "acme-1-login", "blob-1", timelineFile)}
			return f.g.Record(ctx, p)
		},
		"working out a push": func(ctx context.Context, _ int) error {
			_, err := f.g.Process(ctx, git.RetryAfter)
			return err
		},
		"reviewing the branch": func(ctx context.Context, _ int) error {
			_, err := f.c.SubmitReview(ctx, f.olivia, repo, shaB, code.ReviewInput{State: code.ReviewChangesRequested, Branch: "acme-1-login",
				Comments: []code.ReviewComment{{Anchor: chats.Anchor{SHA: shaB, Path: "login.go", StartLine: 1, EndLine: 2}, Body: "Why?"}}})
			return err
		},
		"keeping a run's steps": func(ctx context.Context, _ int) error {
			return NewRunStore(f.pool).KeepSteps(ctx, run.ID, []jobs.Step{{Name: "build", State: jobs.StepSucceeded}, {Name: "test", State: jobs.StepWaiting}})
		},
		"deleting an agent that posts": func(ctx context.Context, n int) error { return f.deletePostingAgent(ctx, branch, thread, n) },
	}
}

// deletePostingAgent deletes a new agent, which holds the auto-merge of the subject's branch, while it posts a reply to the
// thread. The reply may come too late to have an author.
func (f *timelineFixture) deletePostingAgent(ctx context.Context, s chats.Subject, thread uuid.UUID, n int) error {
	store, a := NewAgentStore(f.pool), agents.Agent{ID: v7(), OrgID: f.acme.ID, Name: "Builder " + strconv.Itoa(n)}
	if err := store.CreateAgent(ctx, f.olivia, a); err != nil {
		return err
	}
	if _, err := f.enable(ctx, auth.Principal{ID: a.ID, DisplayName: a.Name}, s.Branch, 0, code.MethodMerge, nil); err != nil {
		return err
	}
	var g errgroup.Group
	g.Go(func() error {
		_, _, err := f.s.Post(ctx, chats.Poster{ID: a.ID}, s, thread, v7(), chats.MessageContent{Body: "Building"})
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == foreignKeyViolation {
			return nil
		}
		return err
	})
	g.Go(func() error { return store.DeleteAgent(ctx, f.olivia, a.OrgID, a.ID, -1) })
	if err := g.Wait(); err != nil {
		return fmt.Errorf("posting or deleting: %w", err)
	}
	return nil
}

// startThread starts a thread of Max's in the subject's chat.
func (f *timelineFixture) startThread(t *testing.T, s chats.Subject) uuid.UUID {
	t.Helper()
	id := v7()
	if _, _, err := f.s.StartThread(context.Background(), chats.Poster{ID: f.max}, s, id, v7(), nil, chats.MessageContent{Body: "Ready?"}); err != nil {
		t.Fatal(err)
	}
	return id
}

// replies posts a reply of Max's to the thread each time, which mentions Olivia.
func (f *timelineFixture) replies(s chats.Subject, thread uuid.UUID) func(ctx context.Context, n int) error {
	return func(ctx context.Context, n int) error {
		_, _, err := f.s.Post(ctx, chats.Poster{ID: f.max}, s, thread, v7(), chats.MessageContent{Body: strconv.Itoa(n), MentionedIDs: []uuid.UUID{f.olivia}})
		return err
	}
}
