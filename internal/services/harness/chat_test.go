package harness_test

import (
	"cmp"
	"context"
	"errors"
	"io"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/harness"
)

// chatCase is a task that talks in a chat: where it works, the thread it has, its transcript and what takes its turns.
type chatCase struct {
	name   string
	branch string
	// archived says the branch is archived, archivedBranchID its ID.
	archived bool
	issue    int64
	// delivery is the number of the delivery the task was asked on.
	delivery int64
	// drive is the drive the task is of.
	drive *agents.WorkDrive
	// conversation is the private conversation the task was asked in.
	conversation *agents.Conversation
	thread       uuid.UUID
	threads      map[uuid.UUID]*thread
	entries      []agents.Entry
	// turns are the turns its model takes, or program is the program that takes them.
	turns    []harness.Turn
	program  *program
	postErr  error
	checkout *checkout
	state    agents.TaskState
	waits    []wait
	// kind, when set, prepares the task.
	kind    *kind
	wantErr bool
	check   func(t *testing.T, c *cobranch, p *program)
}

// checkout is a harness.Checkout that holds a clone, or fails, and remembers what it prepared.
type checkout struct {
	clone    harness.Clone
	err      error
	prepared []agents.Work
	// saved are the files the task saved, each its path and its bytes.
	saved []string
}

func (k *checkout) Prepare(_ context.Context, w agents.Work) (harness.Clone, error) {
	k.prepared = append(k.prepared, w)
	return k.clone, k.err
}

// Open opens screen.png, the workspace's one file.
func (k *checkout) Open(path string) (io.ReadCloser, int64, error) {
	if path != "shots/screen.png" {
		return nil, 0, errors.New("no such file")
	}
	return io.NopCloser(strings.NewReader("PNG")), 3, nil
}

// Save keeps what the task saved, its path and its bytes, unless it is outside.
func (k *checkout) Save(path string, body io.Reader) (int64, error) {
	data, err := io.ReadAll(body)
	if err != nil || strings.HasPrefix(path, "../") {
		return 0, errors.Join(errors.New(path+" is outside the workspace"), err)
	}
	k.saved = append(k.saved, path+" "+string(data))
	return int64(len(data)), nil
}

func TestChat(t *testing.T) {
	for _, tc := range slices.Concat(threadCases(), postCases(), checkoutCases(), archivedCases(), askCases(), askFailureCases(), askProgramCases(), askGoneCases(), conversationCases(),
		issueFileCases(), saveArtifactCases()) {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			runChat(t, tc)
		})
	}
}

// threadCases are TestChat's cases of a task's thread: starting it, and reading it.
func threadCases() []chatCase {
	theirs := uuid.MustParse("0190f1b2-0000-7000-8000-0000000000bb")
	tidy := harness.Chat{Repo: "website", Branch: "tidy"}
	return []chatCase{
		{name: "the first post starts the task's thread, and the next replies there", branch: "tidy",
			turns: []harness.Turn{calling(call("a", "post_message", `{"body":"Starting."}`)), calling(call("b", "post_message", `{"body":"Swept."}`)),
				calling(call("c", "read_thread", `{}`)), done},
			check: startedAndReplied},
		{name: "the task's thread", branch: "tidy", thread: theirs,
			threads: map[uuid.UUID]*thread{theirs: {chat: tidy, messages: []harness.ChatMessage{
				{ID: uuid.New(), Author: "Olivia", At: time.Date(2026, 11, 2, 8, 0, 0, 0, time.UTC), Body: "Please sweep."},
				{ID: uuid.New(), Author: "Reviewer", Task: 9, Body: "Looks dusty."},
				{ID: uuid.New(), Deleted: true}}}},
			turns: []harness.Turn{calling(call("a", "post_message", `{"body":"On it."}`), call("b", "read_thread", `{}`)), done},
			check: func(t *testing.T, c *cobranch, _ *program) {
				if got := c.threads[theirs].messages; len(got) != 4 {
					t.Errorf("the thread holds %+v", got)
				}
				resultAt(2, "Posted.", false)(t, c, nil, nil)
				resultAt(3, "From Olivia at 2026-11-02 08:00 UTC, message", false)(t, c, nil, nil)
				containsAll(t, string(c.entries[3].Body), "Please sweep.", "From Reviewer (an agent, on task #9)", "From someone since gone", "(deleted)",
					"From you", "On it.")
			}},
		{name: "a thread too long to show whole", branch: "tidy", thread: theirs,
			threads: map[uuid.UUID]*thread{theirs: {chat: tidy, messages: long(40)}},
			turns:   []harness.Turn{calling(call("a", "read_thread", `{}`)), done},
			check: func(t *testing.T, c *cobranch, _ *program) {
				body := string(c.entries[2].Body)
				if !strings.Contains(body, "older messages left out") || !strings.Contains(body, "message 39") || strings.Contains(body, "message 0 ") ||
					len(body) > harness.MaxOutput+200 {
					t.Errorf("read_thread answered %d bytes: %.120s", len(body), body)
				}
			}},
		{name: "no thread yet", branch: "tidy", turns: []harness.Turn{calling(call("a", "read_thread", `{}`)), done},
			check: func(t *testing.T, c *cobranch, _ *program) {
				resultAt(2, "The task has no thread yet: post_message starts one.", false)(t, c, nil, nil)
			}},
	}
}

// postCases are TestChat's cases of a task's posts, and of a task without a chat.
func postCases() []chatCase {
	return []chatCase{
		{name: "an issue's task talks in its chat", issue: 12,
			turns: []harness.Turn{calling(call("a", "post_message", `{"body":"Looking."}`)), done},
			check: func(t *testing.T, c *cobranch, p *program) {
				for _, th := range c.threads {
					if th.chat != (harness.Chat{IssueNumber: 12}) {
						t.Errorf("started a thread of %+v", th.chat)
					}
				}
				if !strings.Contains(p.session.Prompt, "issue #12's chat") {
					t.Errorf("the system prompt %q doesn't name the chat", p.session.Prompt)
				}
			}},
		{name: "a task asked on a delivery talks in its chat", delivery: 214,
			turns: []harness.Turn{calling(call("a", "post_message", `{"body":"Looking."}`)), done},
			check: func(t *testing.T, c *cobranch, p *program) {
				talkedIn(t, c, harness.Chat{Repo: "website", DeliveryNumber: 214})
				containsAll(t, p.session.Prompt, "a thread of the chat of delivery 214 of repository website")
			}},
		{name: "a post that shows an artifact", branch: "tidy",
			turns: []harness.Turn{calling(call("a", "post_message", `{"body":"The plan.","artifact":"`+screenID.String()+`"}`)), done},
			check: func(t *testing.T, c *cobranch, _ *program) {
				if !slices.Equal(c.cards, []uuid.UUID{screenID}) {
					t.Errorf("the messages show artifacts %v, want %s", c.cards, screenID)
				}
			}},
		{name: "a post that shows no artifact's ID", branch: "tidy", turns: []harness.Turn{calling(call("a", "post_message", `{"body":"The plan.","artifact":"plan"}`)), done},
			check: resultAtChat(2, `post_message failed: "plan" is no artifact's ID`, true)},
		{name: "a refused post", branch: "tidy", postErr: errors.New("the API answered 403, forbidden"),
			turns: []harness.Turn{calling(call("a", "post_message", `{"body":"Hi."}`)), done},
			check: func(t *testing.T, c *cobranch, _ *program) {
				resultAt(2, "post_message failed: starting the thread: the API answered 403", true)(t, c, nil, nil)
			}},
		{name: "an empty post", branch: "tidy", turns: []harness.Turn{calling(call("a", "post_message", `{"body":" "}`)), done},
			check: func(t *testing.T, c *cobranch, _ *program) {
				resultAt(2, "post_message failed: the message is empty", true)(t, c, nil, nil)
			}},
		{name: "a task without a chat", turns: []harness.Turn{done},
			check: func(t *testing.T, _ *cobranch, p *program) {
				if names := toolNames(p.session); !slices.Equal(names, []string{"echo", "finish"}) {
					t.Errorf("the model is offered %v", names)
				}
			}},
	}
}

// startedAndReplied checks that the task started one thread of branch tidy's chat, posted twice there, and read both.
func startedAndReplied(t *testing.T, c *cobranch, _ *program) {
	if len(c.threads) != 1 {
		t.Fatalf("started %d threads", len(c.threads))
	}
	for id, th := range c.threads {
		if th.chat != (harness.Chat{Repo: "website", Branch: "tidy"}) || len(th.messages) != 2 || th.messages[0].Body != "Starting." ||
			th.messages[1].Body != "Swept." {
			t.Errorf("thread %s = %+v", id, th)
		}
	}
	containsAll(t, string(c.entries[6].Body), "From you at 2026-11-02 09:00 UTC", "Starting.", "Swept.")
}

// containsAll checks that a tool's answer holds each of wants.
func containsAll(t *testing.T, answer string, wants ...string) {
	t.Helper()
	for _, want := range wants {
		if !strings.Contains(answer, want) {
			t.Errorf("the tool answered %s, without %q", answer, want)
		}
	}
}

// driveCheckoutCases are the cases of the workspace that a drive's tasks share.
func driveCheckoutCases() []chatCase {
	return []chatCase{
		{name: "a drive's branch", issue: 42, drive: &agents.WorkDrive{ID: uuid.New()}, checkout: &checkout{clone: harness.Clone{Branch: "acme-42-task-7"}},
			turns: []harness.Turn{done}, check: pushesDriveBranch},
		{name: "a drive's branch, left for another", issue: 42, drive: &agents.WorkDrive{ID: uuid.New()},
			checkout: &checkout{clone: harness.Clone{Branch: "acme-42-task-7", Head: "try"}}, turns: []harness.Turn{done},
			check: func(t *testing.T, _ *cobranch, p *program) {
				prompts(t, p, []string{"left it on branch try, though: go back to yours first", "push branch acme-42-task-7 with git"}, []string{"rebase"})
			}},
		{name: "a drive's branch, left in a rebase", issue: 42, drive: &agents.WorkDrive{ID: uuid.New()},
			checkout: &checkout{clone: harness.Clone{Branch: "acme-42-task-7", Head: harness.NoBranch}}, turns: []harness.Turn{done},
			check: func(t *testing.T, _ *cobranch, p *program) {
				prompts(t, p, []string{"left it on no branch, though, such as in the middle of a rebase"}, []string{"branch HEAD"})
			}},
		{name: "a plan in the middle of the work, left for another branch", issue: 42, drive: &agents.WorkDrive{ID: uuid.New()},
			checkout: &checkout{clone: harness.Clone{Branch: "acme-42-task-7", Head: "try", Commit: "0123abcd"}}, turns: []harness.Turn{done},
			check: func(t *testing.T, _ *cobranch, p *program) {
				prompts(t, p, []string{"at commit 0123abcd of branch try, which the task works at: push nothing"}, []string{"task-7"})
			}},
		{name: "a plan in the middle of the work, left on no branch", issue: 42, drive: &agents.WorkDrive{ID: uuid.New()},
			checkout: &checkout{clone: harness.Clone{Branch: "acme-42-task-7", Head: harness.NoBranch, Commit: "0123abcd"}}, turns: []harness.Turn{done},
			check: func(t *testing.T, _ *cobranch, p *program) {
				prompts(t, p, []string{"at commit 0123abcd, which the task works at: push nothing"}, []string{"of branch"})
			}},
		{name: "a plan in the middle of the work, before its first commit", issue: 42, drive: &agents.WorkDrive{ID: uuid.New()},
			checkout: &checkout{clone: harness.Clone{Branch: "acme-42-task-7", Commit: harness.NoCommit}}, turns: []harness.Turn{done},
			check: func(t *testing.T, _ *cobranch, p *program) {
				prompts(t, p, []string{"on branch acme-42-task-7, without a commit yet, which the task works at: push nothing"}, []string{"at commit"})
			}},
	}
}

// checkoutCases are the cases of the task's workspace.
func checkoutCases() []chatCase {
	begun := entry(nil, agents.EntryInput, `{"text":"# Sweep"}`)
	return append(driveCheckoutCases(), []chatCase{
		{name: "a new task's clone", branch: "tidy", checkout: &checkout{clone: harness.Clone{Branch: "tidy", Fresh: true}}, turns: []harness.Turn{done},
			check: func(t *testing.T, c *cobranch, p *program) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "turn", "state")) {
					t.Errorf("the transcript's entries are %v", got)
				}
				prompts(t, p, []string{"The workspace holds a clone of repository website, on branch tidy", "as agent@agents.example",
					"push branch tidy with git", "a thread of branch tidy's chat"}, []string{"push no other"})
			}},
		{name: "a task's own branch", issue: 42, checkout: &checkout{clone: harness.Clone{Branch: "acme-42-task-7", Fresh: true}},
			turns: []harness.Turn{done}, check: func(t *testing.T, _ *cobranch, p *program) {
				prompts(t, p, []string{"on branch acme-42-task-7", "push branch acme-42-task-7 with git", "The branch is the task's own: push no other."}, nil)
			}},
		{name: "a task at a commit", branch: "tidy", checkout: &checkout{clone: harness.Clone{Branch: "tidy", Commit: "0123abcd", Fresh: true}},
			turns: []harness.Turn{done},
			check: func(t *testing.T, _ *cobranch, p *program) {
				prompts(t, p, []string{"a clone of repository website at commit 0123abcd of branch tidy", "push nothing"}, []string{"Commit there", "push branch"})
			}},
		{name: "a task its kind ends gets no clone", branch: "tidy", checkout: &checkout{clone: harness.Clone{Branch: "tidy", Fresh: true}},
			kind: &kind{kit: harness.Kit{End: &agents.StateChange{State: agents.TaskSucceeded, Summary: "Nothing to do."}}},
			check: func(t *testing.T, c *cobranch, p *program) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "state")) || p.started {
					t.Errorf("the transcript's entries are %v, the program started: %t", got, p.started)
				}
			}},
		{name: "a workspace without a clone", branch: "tidy", checkout: &checkout{}, turns: []harness.Turn{done},
			check: func(t *testing.T, _ *cobranch, p *program) {
				prompts(t, p, []string{"a thread of branch tidy's chat"}, []string{"clone", "push"})
			}},
		{name: "a task under way gets a fresh clone", branch: "tidy", checkout: &checkout{clone: harness.Clone{Branch: "tidy", Fresh: true}}, entries: begun,
			turns: []harness.Turn{done},
			check: func(t *testing.T, c *cobranch, p *program) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "input", "turn", "state")) {
					t.Fatalf("the transcript's entries are %v", got)
				}
				if body := string(c.entries[1].Body); !strings.Contains(body, "fresh clone") || !strings.Contains(body, `"by":"harness"`) {
					t.Errorf("the harness wrote %s", body)
				}
				if got := p.sent[0]; !strings.HasPrefix(got, "# Sweep\n\n") || strings.Count(got, "fresh clone") != 1 {
					t.Errorf("the model reads %q", got)
				}
			}},
		{name: "a task under way keeps its clone", branch: "tidy", checkout: &checkout{clone: harness.Clone{Branch: "tidy"}}, entries: begun,
			turns: []harness.Turn{done},
			check: func(t *testing.T, _ *cobranch, p *program) {
				if got := p.sent[0]; strings.Contains(got, "fresh clone") {
					t.Errorf("the model reads %q", got)
				}
			}},
		{name: "an unfit workspace fails the task", branch: "tidy", checkout: &checkout{err: &harness.UnfitError{Reason: "No git."}}, check: failedUnfit},
		{name: "a clone that fails", branch: "tidy", checkout: &checkout{err: errors.New("no route to host")}, turns: []harness.Turn{done}, wantErr: true,
			check: func(t *testing.T, c *cobranch, _ *program) {
				if len(c.entries) != 0 {
					t.Errorf("the transcript's entries are %v", c.kinds())
				}
			}},
	}...)
}

// pushesDriveBranch checks that a drive's task reads that its branch is the drive's, which people may push to.
func pushesDriveBranch(t *testing.T, _ *cobranch, p *program) {
	prompts(t, p, []string{"push branch acme-42-task-7 with git: people and jobs see only what you push", "push no other", "run git fetch, and build on what they pushed"},
		[]string{"is lost when the task ends"})
}

// failedUnfit checks that the task failed before starting the program, saying what its workspace lacks.
func failedUnfit(t *testing.T, c *cobranch, p *program) {
	t.Helper()
	if got := c.kinds(); !slices.Equal(got, kinds("state")) || p.started {
		t.Fatalf("the transcript's entries are %v, the program started: %t", got, p.started)
	}
	if body := string(c.entries[0].Body); !strings.Contains(body, `"failed"`) || !strings.Contains(body, "No git.") {
		t.Errorf("the harness wrote %s", body)
	}
}

// prompts checks that the system prompt p was started with says each of want, and none of not.
func prompts(t *testing.T, p *program, want, not []string) {
	t.Helper()
	system := p.session.Prompt
	for _, w := range want {
		if !strings.Contains(system, w) {
			t.Errorf("the system prompt %q doesn't say %q", system, w)
		}
	}
	for _, n := range not {
		if strings.Contains(system, n) {
			t.Errorf("the system prompt %q says %q", system, n)
		}
	}
}

// runChat works tc's task with an echo tool, and checks what it leaves.
func runChat(t *testing.T, tc chatCase) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	c := &cobranch{entries: slices.Clone(tc.entries), threads: tc.threads, postErr: tc.postErr, waits: tc.waits, cancel: cancel,
		work: agents.Work{OrgSlug: "acme", IssueNumber: tc.issue, DeliveryNumber: tc.delivery, Drive: tc.drive, AgentEmail: "agent@agents.example", Conversation: tc.conversation,
			Task: agents.Task{Number: 7, Title: "Sweep", State: cmp.Or(tc.state, agents.TaskRunning), Agent: agents.Principal{ID: scout, DisplayName: "Scout"},
				RepoSlug: "website", Branch: tc.branch, ThreadID: tc.thread}}}
	if tc.archived {
		c.work.Task.BranchID, c.work.BranchArchived = archivedBranchID, true
	}
	p, k := tc.program, tc.kind.with(&echo{})
	if p == nil {
		p = playing(tc.turns...)
	}
	h := harness.New(c, p, 0).Handle("", k)
	if tc.checkout != nil {
		h.WithCheckout(tc.checkout)
	}
	want := 1
	if k.kit.End != nil {
		want = 0
	}
	if err := h.Run(ctx); (err != nil) != tc.wantErr {
		t.Fatalf("Run() = %v, want an error: %v", err, tc.wantErr)
	}
	if tc.checkout != nil && (len(tc.checkout.prepared) != want || want == 1 && tc.checkout.prepared[0].Task.RepoSlug != "website") {
		t.Errorf("prepared %+v, want %d", tc.checkout.prepared, want)
	}
	tc.check(t, c, p)
}

// long is n messages, each of 4 KiB, numbered.
func long(n int) []harness.ChatMessage {
	out := make([]harness.ChatMessage, 0, n)
	for i := range n {
		out = append(out, harness.ChatMessage{ID: uuid.New(), Author: "Olivia", Body: "message " + strconv.Itoa(i) + " " + strings.Repeat("y", 4<<10)})
	}
	return out
}

// resultAtChat is resultAt as a chat case checks it.
func resultAtChat(i int, text string, failed bool) func(t *testing.T, c *cobranch, _ *program) {
	return func(t *testing.T, c *cobranch, _ *program) {
		t.Helper()
		resultAt(i, text, failed)(t, c, nil, nil)
	}
}
