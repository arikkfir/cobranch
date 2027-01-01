package demo

import (
	"context"
	"fmt"
	"slices"
	"time"

	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
)

// The numbers of the issues the story comes back to, which their branches' names say.
const (
	epicNumber = iota + 1
	totalsNumber
	replicasNumber
	limitNumber
	ordersNumber
	notesNumber
	againNumber
	darkNumber
)

// giftNotesBranch is the open branch whose chat Rosa asks an agent in.
const giftNotesBranch = "orch-6-gift-notes"

// roundTotals has Theo fix a bug on a branch that Rosa sends back once, then merge it.
func (s *story) roundTotals(ctx context.Context) error {
	const branch = "orch-2-round-totals"
	author, reviewer := *s.people[theo], *s.people[rosa]
	if _, err := s.file(ctx, ines, issues.Input{Kind: issues.KindIssue, Title: "Five boxes cost half a cent too much to pay for", Status: issues.StatusTodo, Priority: issues.PriorityHigh,
		Estimate: issues.EstimateS, AssigneeID: author.ID, RepositoryID: s.storefront.ID, Description: "Five boxes of apples and pears at 18.95 come to 8527.5 cents once the discount is off, " +
			"and the payment page takes whole cents only. The customer sees an error and leaves.\n\n## Done when\n\n- [x] Every total is a whole number of cents\n- [x] The receipt and the page agree"},
		"bug", "checkout"); err != nil {
		return err
	}
	if err := s.pass(ctx, 3*time.Hour); err != nil {
		return err
	}
	s.tests = append(s.tests, "a discount never leaves a fraction of a cent")
	if err := s.change(ctx, author, branch, "round-totals", s.tests, results{}); err != nil {
		return err
	}
	if err := s.describe(ctx, author, branch, "## Summary\n\nTotals are whole cents, so the payment page takes them.\n\n## Testing\n\n`npm test`, with a basket of five.\n\nFixes ORCH-2"); err != nil {
		return err
	}
	if err := s.pass(ctx, 40*time.Minute); err != nil {
		return err
	}
	if err := s.review(ctx, reviewer, branch, code.ReviewChangesRequested, "The receipt rounds to the nearest cent, so this must too, or the two differ by one.",
		code.ReviewComment{Anchor: code.Anchor{Path: "src/basket.js", StartLine: 5, EndLine: 5}, Body: "Prices are whole cents already. What does rounding here change?"}); err != nil {
		return err
	}
	if err := s.pass(ctx, 25*time.Minute); err != nil {
		return err
	}
	if err := s.reply(ctx, author, branch, "Nothing. It rounds once now, at the end, and to the nearest cent."); err != nil {
		return err
	}
	if err := s.change(ctx, author, branch, "round-once", s.tests, results{}); err != nil {
		return err
	}
	if err := s.pass(ctx, 10*time.Minute); err != nil {
		return err
	}
	if err := s.review(ctx, reviewer, branch, code.ReviewApproved, "The two agree now. Thank you."); err != nil {
		return err
	}
	return s.land(ctx, branch, results{})
}

// runTwoReplicas has a change that Critic approves fail to deliver, and the next one deliver.
func (s *story) runTwoReplicas(ctx context.Context) error {
	if _, err := s.file(ctx, rosa, issues.Input{Kind: issues.KindIssue, Title: "The shop stays up while one of its pods restarts", Status: issues.StatusTodo, Priority: issues.PriorityMedium,
		Estimate: issues.EstimateXS, AssigneeID: s.people[ines].ID, RepositoryID: s.storefront.ID,
		Description: "One pod serves the shop, and on Monday its restart took the page down for half a minute."}); err != nil {
		return err
	}
	if err := s.changeAndLand(ctx, "orch-3-two-replicas", "two-replicas", "Two pods serve the shop, and the page stays up while either restarts.",
		results{deliveryFailure: `applying Deployment storefront/storefront: quantities must match the regular expression '^([+-]?[0-9.]+)([eEinumkKMGTP]*[-+]?[0-9]*)$'`}); err != nil {
		return err
	}
	if err := s.pass(ctx, 20*time.Minute); err != nil {
		return err
	}
	if _, err := s.file(ctx, ines, issues.Input{Kind: issues.KindIssue, Title: "Production takes no delivery: its memory limit is no quantity", Status: issues.StatusTodo, Priority: issues.PriorityUrgent,
		Estimate: issues.EstimateXS, AssigneeID: s.people[ines].ID, RepositoryID: s.storefront.ID,
		Description: "`96MB` is no quantity Kubernetes knows. The delivery failed before it changed anything, so customers still get the last version."}, "bug"); err != nil {
		return err
	}
	s.replicaCount = 2
	if err := s.changeAndLand(ctx, "orch-4-memory-limit", "memory-limit", "The limit is in `Mi`, as Kubernetes writes it.", results{}); err != nil {
		return err
	}
	_, err := s.issues.Relate(ctx, s.people[ines].User, s.org.ID, limitNumber, issues.RelationRelated, replicasNumber)
	return wrap("relating the two issues", err)
}

// changeAndLand has Ines push patch to branch, Critic approve it and Rosa merge it, whose delivery ends as ended says.
func (s *story) changeAndLand(ctx context.Context, branch, patch, summary string, ended results) error {
	if err := s.pass(ctx, 50*time.Minute); err != nil {
		return err
	}
	author := *s.people[ines]
	if err := s.change(ctx, author, branch, patch, s.tests, results{}); err != nil {
		return err
	}
	if err := s.describe(ctx, author, branch, "## Summary\n\n"+summary); err != nil {
		return err
	}
	if err := s.criticReviews(ctx, branch, code.ReviewApproved, "The page and the basket are unchanged, and the manifest does what the description says."); err != nil {
		return err
	}
	return s.land(ctx, branch, ended)
}

// criticReviews has Critic do the review task that the last push to branch queued.
func (s *story) criticReviews(ctx context.Context, branch string, state code.ReviewState, body string, on ...code.ReviewComment) error {
	w, err := s.startShift(ctx, s.critic)
	if err != nil {
		return fmt.Errorf("reviewing %s: %w", branch, err)
	}
	if err := s.turn(ctx, w, "I've read what the branch changes. Its tests come next.",
		call{tool: "bash", arguments: map[string]string{"command": "npm test"}, result: s.newestTestLog}); err != nil {
		return err
	}
	if err := s.review(ctx, w.actor, branch, state, body, on...); err != nil {
		return err
	}
	return s.endShift(ctx, w, body)
}

// dropDarkMode has Theo delete a branch that Critic had doubts about, and cancel its issue.
func (s *story) dropDarkMode(ctx context.Context) error {
	const branch = "orch-8-dark-mode"
	author := *s.people[theo]
	if _, err := s.file(ctx, theo, issues.Input{Kind: issues.KindIssue, Title: "The page follows the visitor's dark mode", Status: issues.StatusTodo, Priority: issues.PriorityLow,
		Estimate: issues.EstimateXS, AssigneeID: author.ID, RepositoryID: s.storefront.ID, Description: "Someone who orders at night gets a white page."}); err != nil {
		return err
	}
	if err := s.change(ctx, author, branch, "dark-mode", s.tests, results{}); err != nil {
		return err
	}
	if err := s.criticReviews(ctx, branch, code.ReviewNeutral, "Nothing breaks. The photos of the boxes have a white ground, though, and glare on a dark page."); err != nil {
		return err
	}
	if err := s.pass(ctx, 2*time.Hour); err != nil {
		return err
	}
	if err := s.comment(ctx, author, darkNumber, "The photos need a transparent ground first, and nobody has the originals. I'll drop this until the next shoot."); err != nil {
		return err
	}
	if _, err := s.issues.Update(ctx, author.User, s.org.ID, darkNumber, issues.Patch{Status: new(issues.StatusCanceled)}); err != nil {
		return fmt.Errorf("canceling the issue: %w", err)
	}
	return s.push(ctx, author, s.storefront, ":"+branch)
}

// writeGiftNotes has Ines push a branch whose test fails and which Critic asks to change.
func (s *story) writeGiftNotes(ctx context.Context) error {
	const branch = giftNotesBranch
	author := *s.people[ines]
	if err := s.change(ctx, author, branch, "gift-notes", append(slices.Clone(s.tests), "a short note takes one line", "no note prints no card"),
		results{testFailure: "Expected values to be strictly deep-equal:\n+ actual - expected\n\n+ [\n+   ''\n+ ]\n- []"}); err != nil {
		return err
	}
	if err := s.describe(ctx, author, branch, "## Summary\n\nThe checkout takes a note of 280 characters, which the packers print on a card of four lines.\n\n"+
		"## Testing\n\n`npm test`. The card without a note isn't right yet."); err != nil {
		return err
	}
	if err := s.criticReviews(ctx, branch, code.ReviewChangesRequested, "A box without a note would get an empty card.",
		code.ReviewComment{Anchor: code.Anchor{Path: "src/note.js", StartLine: 6, EndLine: 6}, Body: "An empty note splits into one empty word, so `card('')` is one empty line. Filter the words before the loop."}); err != nil {
		return err
	}
	if err := s.pass(ctx, 35*time.Minute); err != nil {
		return err
	}
	return s.reply(ctx, author, branch, "Right, that is the test that fails. I'll fix it tomorrow, with the four lines on the page as people type.")
}
