package demo

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/secrets"
)

// file has by file an issue, and answers its number.
func (s *story) file(ctx context.Context, by string, in issues.Input, labels ...string) (int, error) {
	in.LabelIDs = append(in.LabelIDs, s.labelIDs(in.RepositoryID, labels...)...)
	issue, err := s.issues.Create(ctx, s.people[by].User, s.org.ID, in)
	return issue.Number, wrap("filing "+in.Title, err)
}

// comment has by comment on an issue.
func (s *story) comment(ctx context.Context, by actor, number int, body string) error {
	subject, err := s.chats.Issue(by.calling(ctx), by.User, s.org.ID, number)
	if err != nil {
		return fmt.Errorf("finding issue %d's comments: %w", number, err)
	}
	_, err = s.chats.StartThread(by.calling(ctx), by.User, subject, chats.ThreadInput{Body: body})
	return wrap("commenting on issue", err)
}

// change commits patch to branch of the storefront as by, pushes it and ends what the push started.
func (s *story) change(ctx context.Context, by actor, branch, patch string, tests []string, ended results) error {
	if err := s.commit(ctx, by, s.storefront, branch, patch); err != nil {
		return err
	}
	if err := s.push(ctx, by, s.storefront, branch); err != nil {
		return err
	}
	return s.finish(ctx, tests, ended)
}

// describe writes the description of a branch of the storefront as by.
func (s *story) describe(ctx context.Context, by actor, branch, markdown string) error {
	_, err := s.code.Describe(by.calling(ctx), by.User, s.storefront.ID, branch, code.AnyDescription, markdown)
	return wrap("describing "+branch, err)
}

// review reviews the head of a branch of the storefront as by.
func (s *story) review(ctx context.Context, by actor, branch string, state code.ReviewState, body string, on ...code.ReviewComment) error {
	head, err := s.head(ctx, by, branch)
	if err != nil {
		return err
	}
	for i := range on {
		on[i].Anchor.SHA = head
	}
	_, err = s.code.SubmitReview(by.calling(ctx), by.User, s.storefront.ID, head, code.ReviewInput{State: state, Body: body, Branch: branch, Comments: on})
	return wrap("reviewing "+branch, err)
}

// head is the commit a branch of the storefront is at.
func (s *story) head(ctx context.Context, by actor, branch string) (string, error) {
	b, err := s.code.Branch(by.calling(ctx), by.User, s.storefront.ID, branch)
	if err != nil {
		return "", fmt.Errorf("finding branch %s: %w", branch, err)
	}
	return b.Head, nil
}

// reply has by answer the newest thread of a branch of the storefront.
func (s *story) reply(ctx context.Context, by actor, branch, body string) error {
	subject, err := s.chats.Branch(by.calling(ctx), by.User, s.storefront.ID, branch)
	if err != nil {
		return fmt.Errorf("finding the chat of %s: %w", branch, err)
	}
	page, err := s.chats.Threads(by.calling(ctx), by.User, subject, uuid.Nil, 1)
	if err != nil {
		return fmt.Errorf("listing the threads of %s: %w", branch, err)
	}
	_, err = s.chats.Post(by.calling(ctx), by.User, subject, page.Threads[0].ID, chats.MessageInput{Body: body})
	return wrap("replying on "+branch, err)
}

// land has Rosa merge a branch of the storefront into main, and ends what that started.
func (s *story) land(ctx context.Context, branch string, ended results) error {
	by := *s.people[rosa]
	if err := s.merge(ctx, by, s.storefront, branch); err != nil {
		return err
	}
	if err := s.push(ctx, by, s.storefront, mainBranch); err != nil {
		return err
	}
	return s.finish(ctx, s.tests, ended)
}

// pushFirstCommits makes the repositories, with a first commit each, and the epic the shop works towards.
func (s *story) pushFirstCommits(ctx context.Context) (err error) {
	owner := *s.people[rosa]
	if s.handbook, err = s.repository(ctx, "handbook", "Handbook", "How Orchard packs and ships its boxes"); err != nil {
		return err
	}
	if s.storefront, err = s.repository(ctx, "storefront", "Storefront", "The shop where people order fruit boxes"); err != nil {
		return err
	}
	if err := s.nameLabels(ctx); err != nil {
		return err
	}
	for _, subject := range []string{theo, ines} {
		for _, repoID := range []uuid.UUID{s.storefront.ID, s.handbook.ID} {
			if err := s.repos.Grant(ctx, owner.User, repoID, s.people[subject].ID, auth.RoleDeveloper); err != nil {
				return fmt.Errorf("letting %s push: %w", subject, err)
			}
		}
	}
	if _, err := s.secrets.Create(ctx, owner.User, s.org.ID, s.storefront.ID, secrets.Input{Name: "payment-key", Value: "a demo, which takes no payment"}); err != nil {
		return fmt.Errorf("keeping the storefront's secret: %w", err)
	}
	if _, err := s.file(ctx, rosa, issues.Input{Kind: issues.KindEpic, Title: "Customers come back for a second box", Status: issues.StatusInProgress, Priority: issues.PriorityHigh,
		RepositoryID: s.storefront.ID,
		Description: "One customer in five orders again. The ones who don't say they forgot what they had, or that ordering took too long.\n\n" +
			"## Done when\n\nSomeone who ordered before finds their box and orders it again within a minute."}); err != nil {
		return err
	}
	if err := s.commit(ctx, owner, s.handbook, mainBranch, "handbook"); err != nil {
		return err
	}
	if err := s.push(ctx, owner, s.handbook, mainBranch); err != nil {
		return err
	}
	s.replicaCount = 1
	s.tests = []string{"an empty basket costs nothing", "a line costs its price times its count", "five boxes take a tenth off"}
	return s.change(ctx, owner, mainBranch, "storefront", s.tests, results{})
}
