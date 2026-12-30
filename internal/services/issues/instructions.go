package issues

import (
	"fmt"
	"strings"
	"unicode/utf8"

	"cobranch.dev/internal/services/agents"
)

// ToolPostPlan is Cobranch's tool that posts a plan, which the instructions of a drive's tasks name.
const ToolPostPlan = "post_issue_plan"

// maxQuoted is how much of a plan, of the reply to it and of the notes a task's instructions quote, in characters,
// so that all three leave room for the issue's description.
const maxQuoted = 6000

// planning asks for a plan. It takes the issue's identifier, its repository's slug and ToolPostPlan.
const planning = `Issue %s is assigned to you. Before any work on it, a person approves your plan, so this task only plans: it changes no files, and can't push.

Read the issue with its comments, and the code it is about. Then post your plan with Cobranch's tool %[3]s, in Markdown, and finish. The plan is short, and says:

- what you understood the issue to ask for;
- the one branch you will push, in repository %[2]s: what it changes, and how it merges;
- how you will test it;
- what you can't do yourself, and need a person for;
- your questions, each with its options and the one you recommend.

The plan binds you: once it is approved, another task of yours does what it says and nothing more.`

// working asks for what the approved plan says. It takes the plan's number, the issue's identifier, ToolPostPlan and
// ToolWriteNotes.
const working = `Your plan %d for issue %s was approved. Do what it says and nothing more, on the branch your workspace is on, and test it as it says.

The plan binds you. When the work turns out to need a repository or a branch it doesn't name, stop: post a new version of the whole plan with Cobranch's tool %s, and finish. A person answers it before the work goes on.

Before you finish, and before you ask a question, push your work, done or not, and write in the branch's description what it changes and why, how you tested it and what is left. Then rewrite your notes with Cobranch's tool %s: a short page, in Markdown, that says what you did, what you decided and why, and what is next. People read it on the issue, and your next task starts from it if this workspace is lost.`

// answered follows working when whoever approved the plan wrote answers with their yes.
const answered = `Whoever approved the plan answered its questions, under "The answers to your plan". They are part of the plan: where the two differ, do what the answers say.`

// instructions are those of the next task of d, the drive of issue: what the task is for, the plan it follows or
// writes again, the notes on what was done of it, and the issue's description, cut to what a task holds.
func instructions(issue Issue, d Drive) string {
	var parts []string
	plan := d.NewestPlan()
	switch {
	case d.Phase() == DriveWorking:
		parts = append(parts, fmt.Sprintf(working, plan.Number, issue.Identifier(), ToolPostPlan, ToolWriteNotes))
		if plan.Reply != "" {
			parts = append(parts, answered)
		}
		if d.Worked() {
			parts = append(parts, "An earlier task of yours began this work, and stopped. The workspace is as it left it: go on from there. If it is empty of that work, your notes, the issue's comments and the branches linked to it hold what it wrote and pushed.")
		}
		parts = append(parts, quoted(fmt.Sprintf("Plan %d", plan.Number), plan.Body, maxQuoted))
		if plan.Reply != "" {
			parts = append(parts, quoted("The answers to your plan", plan.Reply, maxQuoted))
		}
	default:
		parts = append(parts, fmt.Sprintf(planning, issue.Identifier(), issue.Repository.Slug, ToolPostPlan))
		if plan != nil && plan.State == PlanChangesAsked {
			parts = append(parts, fmt.Sprintf("A person asked for changes to your plan %d. Post a new version of the whole plan that follows them.", plan.Number),
				quoted("The changes asked for", plan.Reply, maxQuoted), quoted(fmt.Sprintf("Plan %d", plan.Number), plan.Body, maxQuoted))
		}
	}
	if d.Notes != nil {
		parts = append(parts, quoted("Your notes", d.Notes.Body, maxQuoted))
	}
	written := strings.Join(parts, "\n\n")
	if issue.Description == "" {
		return written
	}
	const heading = "The issue's description"
	left := agents.MaxInstructions - utf8.RuneCountInString(written) - utf8.RuneCountInString(heading) - len("\n\n## \n\n")
	return written + "\n\n" + quoted(heading, issue.Description, left)
}

// quoted is body under a heading, cut to at most limit characters, which it then says.
func quoted(heading, body string, limit int) string {
	if utf8.RuneCountInString(body) > limit {
		const more = "\n\n…it goes on: read the rest on the issue, in its description, its comments or its artifacts."
		body = cut(body, limit-utf8.RuneCountInString(more)) + more
	}
	return "## " + heading + "\n\n" + body
}
