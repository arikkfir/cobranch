package opencode_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/harness"
	"cobranch.dev/internal/services/reviewer"
	"cobranch.dev/internal/services/reviewers"
)

// The marks the review's test looks for.
const (
	agentMark     = "INSTRUCTIONS-OF-THE-AGENT"
	reviewersMark = "INSTRUCTIONS-OF-THE-REVIEWERS"
	reviewedSHA   = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
)

// installation is Cobranch as a review task's harness and its reviewer reach it, in memory: the task and its
// transcript, repository acme/website with a change on branch feature, a reviewer that names the task's agent, and
// main's rules for agents.
type installation struct {
	mu      sync.Mutex
	work    agents.Work
	entries []agents.Entry
	reviews []code.Review
}

var errUnused = errors.New("a review reaches no chat")

func (i *installation) Work(context.Context) (agents.Work, error) { return i.work, nil }

func (i *installation) Transcript(context.Context, string, int64) ([]agents.Entry, error) {
	i.mu.Lock()
	defer i.mu.Unlock()
	return slices.Clone(i.entries), nil
}

func (i *installation) Append(_ context.Context, _ string, _ int64, e agents.Entry) (agents.Entry, error) {
	i.mu.Lock()
	defer i.mu.Unlock()
	if e.Seq != len(i.entries)+1 {
		return agents.Entry{}, fmt.Errorf("entry %d skips a number", e.Seq)
	}
	if _, err := agents.ValidateEntry(e); err != nil {
		return agents.Entry{}, fmt.Errorf("appending: %w", err)
	}
	i.entries = append(i.entries, e)
	return e, nil
}

func (i *installation) Thread(context.Context, string, harness.Chat, uuid.UUID) ([]harness.ChatMessage, error) {
	return nil, errUnused
}

func (i *installation) StartThread(context.Context, string, harness.Chat, uuid.UUID, string, uuid.UUID) error {
	return errUnused
}

func (i *installation) Post(context.Context, string, harness.Chat, uuid.UUID, uuid.UUID, string, uuid.UUID) error {
	return errUnused
}

func (i *installation) ChatCursor(context.Context, string, harness.Chat) (string, error) {
	return "", errUnused
}

func (i *installation) ChatUpdates(context.Context, string, harness.Chat, string) ([]uuid.UUID, string, error) {
	return nil, "", errUnused
}

func (i *installation) ArtifactBody(context.Context, string, uuid.UUID) (io.ReadCloser, error) {
	return nil, errUnused
}

func (i *installation) AddIssueFile(context.Context, string, int64, harness.IssueFile) (uuid.UUID, error) {
	return uuid.Nil, errUnused
}

func (i *installation) BranchDiff(context.Context, string, string, string) (code.Diff, error) {
	return code.Diff{Base: strings.Repeat("b", 40), BaseTip: strings.Repeat("b", 40), Head: reviewedSHA, Additions: 1, Deletions: 1,
		Files: []code.FileDiff{{Status: code.FileModified, Path: "main.go", Additions: 1, Deletions: 1, Hunks: []code.Hunk{{OldStart: 3, OldLines: 2,
			NewStart: 3, NewLines: 2, Section: "func main()", Lines: []code.DiffLine{{Kind: code.LineContext, Old: 3, New: 3, Text: "x := 1"},
				{Kind: code.LineRemoved, Old: 4, Text: "y := 2"}, {Kind: code.LineAdded, New: 4, Text: "y := 3"}}}}}}}, nil
}

func (i *installation) File(_ context.Context, _, _, ref, path string) (code.File, error) {
	if ref != "main" || path != "AGENTS.md" {
		return code.File{}, fmt.Errorf("%s at %s: %w", path, ref, reviewer.ErrNotFound)
	}
	return code.File{Path: path, Name: path, Kind: code.KindBlob, Text: rulesMark}, nil
}

func (i *installation) Tree(_ context.Context, _, _, _, path string) (code.Tree, error) {
	return code.Tree{Path: path}, nil
}

func (i *installation) Permissions(context.Context, string, string) ([]string, error) {
	return []string{"repo.read", "reviews.submit"}, nil
}

func (i *installation) RepositoryReviewers(context.Context, string, string) ([]reviewers.RepositoryReviewer, error) {
	agent := i.work.Task.Agent
	return []reviewers.RepositoryReviewer{{Level: reviewers.LevelRepository, AgentName: agent.DisplayName, Agent: &agent, Rules: reviewers.Rules{
		Branches: []string{"**"}, Paths: []string{"**"}, MaxDiffLines: reviewers.DefaultMaxDiffLines, Instructions: reviewersMark}}}, nil
}

func (i *installation) Reviews(context.Context, string, string, string) ([]code.Review, error) {
	i.mu.Lock()
	defer i.mu.Unlock()
	return slices.Clone(i.reviews), nil
}

func (i *installation) SubmitReview(_ context.Context, _, _, sha string, in code.ReviewInput) (code.Review, error) {
	i.mu.Lock()
	defer i.mu.Unlock()
	r := code.Review{ID: uuid.New(), SHA: sha, State: in.State, Body: in.Body, Reviewer: &code.Principal{ID: i.work.Task.Agent.ID}, SubmittedAt: time.Now()}
	i.reviews = append(i.reviews, r)
	return r, nil
}

func (i *installation) BranchThreads(context.Context, string, string, string) ([]chats.Thread, error) {
	return nil, nil
}

func (i *installation) Reply(context.Context, string, string, string, uuid.UUID, uuid.UUID, string) error {
	return errUnused
}

func (i *installation) Resolve(context.Context, string, string, string, uuid.UUID, bool) error {
	return errUnused
}

// recorded is the transcript as the test compares it: a line an entry, a subagent's under its name.
func (i *installation) recorded(t *testing.T) []string {
	t.Helper()
	out, err := i.lines()
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// lines are the transcript's entries as recorded shows them, for a goroutine that may not fail the test.
func (i *installation) lines() ([]string, error) {
	i.mu.Lock()
	defer i.mu.Unlock()
	var out []string
	for _, e := range i.entries {
		var body struct {
			Subagent, Text, Name, State string
			Calls                       []harness.Call
			Failed                      bool `json:"error"`
		}
		if err := json.Unmarshal(e.Body, &body); err != nil {
			return nil, fmt.Errorf("entry %d: %w", e.Seq, err)
		}
		line := body.Subagent
		if line != "" {
			line += ": "
		}
		switch {
		case e.Kind == agents.EntryTurn && len(body.Calls) > 0:
			line += "calls " + body.Calls[0].Name
		case e.Kind == agents.EntryTurn:
			line += "says " + body.Text
		case e.Kind == agents.EntryResult && body.Failed:
			line += "failed " + body.Name + ": " + body.Text
		case e.Kind == agents.EntryResult:
			line += "result of " + body.Name
		default:
			line += string(e.Kind) + " " + body.State
		}
		out = append(out, strings.TrimSpace(line))
	}
	return out, nil
}

// reviewPlan is the scripted model of a review: it reads the diff, hands a question to a subagent, which runs a shell
// command, submits its review once the subagent answered, and finishes.
func reviewPlan(a asked) answer {
	inSubagent := strings.Contains(a.Users, subtaskMark) && !strings.Contains(a.Users, "PARENT")
	switch {
	case inSubagent && a.ResultCount == 0:
		return answer{call: "shell", args: `{"command":"echo from-the-subagent","description":"say something"}`}
	case inSubagent:
		return answer{text: "SUBAGENT-ANSWER"}
	case a.ResultCount == 0:
		return answer{call: "task_read_diff", args: `{}`}
	case a.ResultCount == 1:
		return answer{call: "subagent", args: `{"agent":"general","description":"check the callers","prompt":"` + subtaskMark + `"}`}
	case a.ResultCount == 2 && !strings.Contains(a.Users, "SUBAGENT-ANSWER"):
		return answer{text: "Waiting for the subagent."}
	case a.ResultCount == 2:
		return answer{call: "task_submit_review", args: `{"state":"approved","body":"Fine: no caller breaks."}`}
	case a.ResultCount == 3:
		return answer{call: "task_finish", args: `{"outcome":"succeeded","summary":"Approved."}`}
	}
	return answer{text: "Done."}
}

// TestReview has the harness work a whole review task on OpenCode, with its real reviewer: the model gets Cobranch's
// instructions, then the agent's, then the reviewers', and main's rules; it reads the diff, hands work to a subagent,
// submits its review and finishes; and the transcript holds every step, the subagent's under its name.
func TestReview(t *testing.T) {
	t.Parallel()
	b := newBed(t, reviewPlan)
	now := time.Now()
	api := &installation{work: agents.Work{OrgSlug: "acme", AgentInstructions: agentMark, Task: agents.Task{ID: uuid.Must(uuid.NewV7()), Number: 9,
		Kind: agents.KindReview, Title: "PARENT: review feature", State: agents.TaskRunning, Agent: agents.Principal{ID: uuid.New(), DisplayName: "Critic"},
		RepoSlug: "website", Branch: "feature", SHA: reviewedSHA, CreatedAt: now.Add(-time.Minute), StartedAt: now}}}
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
	defer cancel()
	if err := harness.New(api, nil, 50).Handle(agents.KindReview, reviewer.New(api)).WithCoder(b.program).Run(ctx); err != nil {
		t.Fatalf("Run() = %v", err)
	}
	got := slices.DeleteFunc(api.recorded(t), func(line string) bool { return line == "says Waiting for the subagent." })
	want := []string{"input", "calls read_diff", "result of read_diff", "calls subagent", "result of subagent", "check the callers: calls shell",
		"check the callers: result of shell", "check the callers: says SUBAGENT-ANSWER", "calls submit_review", "result of submit_review", "calls finish",
		"state succeeded"}
	if !slices.Equal(got, want) {
		t.Errorf("the transcript:\n got %q\nwant %q", got, want)
	}
	if len(api.reviews) != 1 || api.reviews[0].State != code.ReviewApproved || api.reviews[0].Body != "Fine: no caller breaks." {
		t.Errorf("the reviews are %+v, want the model's one approval", api.reviews)
	}
	checkReviewAsked(t, b.model.requests())
	b.checkNothingPushed(t)
}

// checkReviewAsked checks what the review's model and its subagent were asked with.
func checkReviewAsked(t *testing.T, requests []asked) {
	t.Helper()
	own := requests[0]
	lead, agent, reviewersAt := strings.Index(own.System, "You review branch feature"), strings.Index(own.System, agentMark), strings.Index(own.System, reviewersMark)
	if !strings.HasPrefix(strings.TrimPrefix(own.System, `"`), "You are Critic") || lead < 0 || agent < lead || reviewersAt < agent {
		t.Errorf("the system text holds Cobranch's instructions at %d, the agent's at %d and the reviewers' at %d; want them in that order, from its start", lead, agent, reviewersAt)
	}
	if !strings.Contains(own.System, rulesMark) || strings.Contains(own.System, pushedMark) {
		t.Errorf("the system text holds main's rules: %t, and what the branch pushed: %t; want only the first",
			strings.Contains(own.System, rulesMark), strings.Contains(own.System, pushedMark))
	}
	for _, name := range []string{"task_read_diff", "task_submit_review", "task_finish", "subagent", "shell", "read"} {
		if !slices.Contains(own.Tools, name) {
			t.Errorf("the model wasn't offered %s: %v", name, own.Tools)
		}
	}
	for _, a := range requests {
		checkOffered(t, a)
	}
}

// checkOffered checks the tools and the prompt of one request: no conversation gets a tool that edits, asks or posts,
// and a subagent's gets none of the task's tools, no subagent of its own, and Cobranch's prompt for subagents.
func checkOffered(t *testing.T, a asked) {
	t.Helper()
	subagent := strings.Contains(a.Users, subtaskMark) && !strings.Contains(a.Users, "PARENT")
	for _, name := range a.Tools {
		if slices.Contains([]string{"edit", "write", "question", "task_post_message", "task_ask"}, name) ||
			subagent && (strings.HasPrefix(name, harness.ToolPrefix) || name == "subagent") {
			t.Errorf("a conversation, a subagent's: %t, was offered %s", subagent, name)
		}
	}
	if subagent && (strings.Contains(a.System, agentMark) || !strings.Contains(a.System, "You are a subagent")) {
		t.Errorf("the subagent's system text is %q, want Cobranch's prompt for subagents and none of the agent's", a.System)
	}
}
