package demo

import (
	"context"
	"fmt"
	"slices"
	"time"

	"cobranch.dev/internal/services/artifacts"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
)

// firstPlan and secondPlan are Builder's plans for the orders a customer finds again.
const (
	firstPlan = "I'll keep each order on a server, under the customer's email address:\n\n1. A table of orders, and an API that lists them.\n" +
		"2. A sign-in by email, so nobody reads someone else's orders.\n3. The page lists the last ten."
	secondPlan = "The browser keeps its own orders, so nobody signs in:\n\n1. `src/orders.js` holds the orders in the browser's storage, newest first.\n" +
		"2. The page lists them under the boxes, with the date and what was in them.\n3. A browser that never ordered shows nothing.\n\n" +
		"An order doesn't follow the customer to another browser. The page says so."
)

// planOrderHistory has Rosa hand an issue of the epic to Builder, and send its first plan back.
func (s *story) planOrderHistory(ctx context.Context) error {
	for _, in := range []issues.Input{
		{Title: "A customer sees what they ordered before", Priority: issues.PriorityHigh, Estimate: issues.EstimateM, Status: issues.StatusTodo, AssigneeID: s.builder, LabelIDs: s.labelIDs(s.storefront.ID, "New feature"),
			Description: "People write to ask what was in their last box.\n\n## Done when\n\n- [ ] The page lists the orders placed before, newest first\n" +
				"- [ ] Someone who never ordered sees no empty list"},
		{Title: "A box carries a gift note", Priority: issues.PriorityMedium, Estimate: issues.EstimateS, Status: issues.StatusTodo, AssigneeID: s.people[ines].ID,
			LabelIDs:    s.labelIDs(s.storefront.ID, "New feature", "Checkout", "Packing"),
			Description: "Half of the December boxes are gifts, and their notes arrive by email, after the box left."},
		{Title: "A past order is ordered again with one click", Priority: issues.PriorityMedium, Status: issues.StatusBacklog, LabelIDs: s.labelIDs(s.storefront.ID, "New feature", "Checkout"),
			Description: "Once the page lists what someone ordered, the same box is one click away."},
	} {
		in.Kind, in.EpicNumber, in.RepositoryID = issues.KindIssue, epicNumber, s.storefront.ID
		if _, err := s.file(ctx, rosa, in); err != nil {
			return err
		}
	}
	owner := s.people[rosa].User
	if _, err := s.issues.Relate(ctx, owner, s.org.ID, ordersNumber, issues.RelationBlocks, againNumber); err != nil {
		return fmt.Errorf("having the order history block the next order: %w", err)
	}
	if err := s.plan(ctx, firstPlan, "Nothing keeps an order today: the page only adds a basket up."); err != nil {
		return err
	}
	if err := s.pass(ctx, 70*time.Minute); err != nil {
		return err
	}
	if _, err := s.issues.RequestPlanChanges(ctx, owner, s.org.ID, ordersNumber, 1, "A sign-in is what makes people leave. Can the browser remember its own orders?"); err != nil {
		return fmt.Errorf("sending the plan back: %w", err)
	}
	return s.plan(ctx, secondPlan, "The browser's storage holds a few hundred orders, which is more than anyone places.")
}

// plan has Builder post body as its next plan for the order history, after it said what it found.
func (s *story) plan(ctx context.Context, body, found string) error {
	w, err := s.startShift(ctx, s.builder)
	if err != nil {
		return err
	}
	if err := s.turn(ctx, w, "I'll read the page and the basket before I plan.",
		call{tool: "bash", arguments: map[string]string{"command": "ls -R src && cat index.html"}, result: "src:\nbasket.js\nbasket.test.js\n"},
		call{tool: "read", arguments: map[string]string{"path": "src/basket.js"}, result: "// The basket: lines of a box's price in cents and how many of it.\n"}); err != nil {
		return err
	}
	if err := s.turn(ctx, w, found+" I'll post the plan."); err != nil {
		return err
	}
	if _, _, err := s.issues.PostPlan(w.calling(ctx), w.User, s.org.ID, ordersNumber, body); err != nil {
		return fmt.Errorf("posting the plan: %w", err)
	}
	return s.endShift(ctx, w, "Posted a plan, which waits for an answer.")
}

// buildOrderHistory has Rosa approve Builder's second plan, and Builder push it: a commit whose test fails, and one that
// passes, which Critic approves and which waits for a person to merge it.
func (s *story) buildOrderHistory(ctx context.Context) error {
	if _, err := s.issues.ApprovePlan(ctx, s.people[rosa].User, s.org.ID, ordersNumber, 2, ""); err != nil {
		return fmt.Errorf("approving the plan: %w", err)
	}
	w, err := s.startShift(ctx, s.builder)
	if err != nil {
		return err
	}
	branch, tests := w.work.Branch(), append(slices.Clone(s.tests), "the newest order comes first")
	if err := s.turn(ctx, w, "The plan is approved. I'll start with where the orders are kept, and its test.",
		call{tool: "write", arguments: map[string]string{"path": "src/orders.js"}, result: "Wrote src/orders.js."},
		call{tool: "write", arguments: map[string]string{"path": "src/orders.test.js"}, result: "Wrote src/orders.test.js."},
		call{tool: "bash", arguments: map[string]string{"command": "git commit -am 'Remember the orders a browser placed' && git push"}, result: "To " + branch + "\n"}); err != nil {
		return err
	}
	if err := s.change(ctx, w.actor, branch, "order-history", tests, results{testFailure: "history is not a function or its return value is not iterable"}); err != nil {
		return err
	}
	if err := s.turn(ctx, w, "The run of test failed: a browser that never ordered has nothing stored, and I read that as an order list. I'll read it as none.",
		call{tool: "edit", arguments: map[string]string{"path": "src/orders.js"}, result: "Edited src/orders.js."},
		call{tool: "bash", arguments: map[string]string{"command": "npm test"}, result: testLog(append(tests, emptyHistoryTest), "")}); err != nil {
		return err
	}
	if err := s.change(ctx, w.actor, branch, "empty-history", append(tests, emptyHistoryTest), results{}); err != nil {
		return err
	}
	if err := s.describe(ctx, w.actor, branch, "## Summary\n\nThe browser remembers the orders it placed, newest first. The page doesn't list them yet: that comes next.\n\n"+
		"## Testing\n\n`npm test`: the order of two orders, and a browser without any.\n\nPart of ORCH-5"); err != nil {
		return err
	}
	if _, err := s.issues.WriteNotes(w.calling(ctx), w.User, s.org.ID, ordersNumber, "- [x] Keep the orders in the browser\n- [x] Read an empty history as no orders\n"+
		"- [ ] List them on the page\n- [ ] Say that they stay in this browser\n\nThe browser's storage is `null` for a key nobody set: `JSON.parse(null)` is `null`, not an empty list."); err != nil {
		return fmt.Errorf("writing the notes: %w", err)
	}
	if _, _, err := s.artifacts.Create(w.calling(ctx), w.User, s.org.ID, s.storefront.ID, artifacts.Input{Title: "What a browser remembers of an order", Kind: artifacts.KindReport,
		Summary: "What the page keeps, where, and for how long", RepositoryAccess: artifacts.ReachView, OrganizationAccess: artifacts.ReachView, Branch: branch,
		MediaType: artifacts.MediaMarkdown, Body: orderReport}); err != nil {
		return fmt.Errorf("keeping Builder's report: %w", err)
	}
	if err := s.criticReviews(ctx, branch, code.ReviewApproved, "The empty history is what I would have asked about, and it has its test."); err != nil {
		return err
	}
	return s.endShift(ctx, w, "Pushed where the orders are kept. The branch passes, Critic approved it, and it waits for you to merge it.")
}

// orderReport is what Builder writes about what it built.
const orderReport = "# What a browser remembers of an order\n\n| What | Where | For how long |\n| --- | --- | --- |\n" +
	"| Each box, its price and how many | `localStorage`, under `orders` | Until the visitor clears it |\n| When it was placed | With them | As long |\n\n" +
	"Nothing of it leaves the browser: no name and no address.\n"

// emptyHistoryTest is the test Builder adds for what its first commit got wrong.
const emptyHistoryTest = "a browser that never ordered has no history"
