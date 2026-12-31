// Package harness works an agent's task in its pod. A coding agent's program takes the task's turns: it asks the agent's
// model and runs its own file, search and shell tools. The harness readies the workspace, gives the program the task and
// the task's tools, records each step the program takes in the task's transcript through Cobranch's API, and ends the
// task. Cobranch's API, the program and the checkout are its ports, which adapters implement.
package harness

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"time"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel"

	"cobranch.dev/internal/services/agents"
)

var tracer = otel.Tracer("cobranch.dev/internal/services/harness")

// Limits of a task's work.
const (
	// MaxOutput is the most bytes of a tool's output that the transcript keeps and the model sees; a result says so when
	// it cut the rest.
	MaxOutput = 64 << 10
	// DefaultMaxTurns is the most turns of its model a task takes, unless the harness is told otherwise.
	DefaultMaxTurns = 200
)

// ErrRefused is Cobranch refusing the task's token: the task ended, someone cancelled it, or the token expired.
var ErrRefused = errors.New("cobranch refused the task's token")

// Cobranch is the API the harness works its task through, as the task's own token.
type Cobranch interface {
	// Work answers the task the token works.
	Work(ctx context.Context) (agents.Work, error)
	// Transcript lists every entry of the organization's task, in order.
	Transcript(ctx context.Context, org string, number int64) ([]agents.Entry, error)
	// Append records e, the next entry of the organization's task, and answers it; an entry already numbered e.Seq
	// answers that one.
	Append(ctx context.Context, org string, number int64, e agents.Entry) (agents.Entry, error)
	// Thread lists the messages of a thread of one of the organization's chats, in the order they were posted.
	Thread(ctx context.Context, org string, chat Chat, threadID uuid.UUID) ([]ChatMessage, error)
	// StartThread starts thread id of one of the organization's chats with its first message, which names the
	// artifact as its card unless it is uuid.Nil; starting it again changes nothing.
	StartThread(ctx context.Context, org string, chat Chat, id uuid.UUID, body string, artifact uuid.UUID) error
	// Post posts message id to a thread of one of the organization's chats, naming the artifact as its card unless it
	// is uuid.Nil; posting it again changes nothing.
	Post(ctx context.Context, org string, chat Chat, threadID, id uuid.UUID, body string, artifact uuid.UUID) error
	// ChatCursor answers where the updates of one of the organization's chats stand now.
	ChatCursor(ctx context.Context, org string, chat Chat) (string, error)
	// ChatUpdates waits a while for updates of one of the organization's chats after the cursor, and answers the threads
	// they changed, none when it waited in vain, and the cursor after them.
	ChatUpdates(ctx context.Context, org string, chat Chat, after string) ([]uuid.UUID, string, error)
	// ArtifactBody answers the bytes of the newest version of one of the organization's artifacts; the caller closes them.
	ArtifactBody(ctx context.Context, org string, id uuid.UUID) (io.ReadCloser, error)
	// AddIssueFile adds a file to one of the organization's issues, by its number, and answers the artifact it became.
	AddIssueFile(ctx context.Context, org string, number int64, f IssueFile) (uuid.UUID, error)
}

// Chat names one of an organization's chats: a branch's, by its repository and name, or an archived branch's by its
// ArchivedBranchID, whose name may be another's; a delivery's, by its repository and number; an issue's, by its number; or, with InConversation, the private
// conversation of the task's assigner, about the organization, about the repository Repo names or with the agent
// AgentID names.
type Chat struct {
	Repo, Branch     string
	ArchivedBranchID uuid.UUID
	DeliveryNumber   int64
	IssueNumber      int64
	InConversation   bool
	AgentID          uuid.UUID
}

// ChatMessage is a message of a chat's thread, as the model reads it.
type ChatMessage struct {
	ID uuid.UUID
	// Author is who posted it; empty once they are gone.
	Author string
	// Task is the number of the agent's task it came from; 0 for a person's message.
	Task    int64
	At      time.Time
	Body    string
	Deleted bool
	// ReaderIDs are who alone reads it, in one order for the same ones; empty for a message for everyone.
	ReaderIDs []uuid.UUID
}

// UnfitError is a workspace that can't work any task, such as one whose image lacks a tool the harness needs: the task
// fails with its reason, at once, instead of failing again in every pod.
type UnfitError struct {
	Reason string
}

// Error is the reason the workspace is unfit.
func (e *UnfitError) Error() string { return e.Reason }

// Checkout readies the task's workspace before the harness works it, and opens and saves its files.
type Checkout interface {
	// Prepare readies the workspace for the task: Git's identity, the agent's, and its credentials; and, when the task
	// names a repository that the workspace doesn't hold yet, the repository, cloned on the branch its work goes to
	// (agents.Work.Branch). It answers the clone the workspace holds; an *UnfitError when no task can work in it.
	Prepare(ctx context.Context, w agents.Work) (Clone, error)
	// Open opens one of the workspace's files by its path there, and answers its size; the caller closes it.
	Open(path string) (io.ReadCloser, int64, error)
	// Save writes body to a file of the workspace, making its directories, and answers its size; a body that breaks off
	// leaves what was there.
	Save(path string, body io.Reader) (int64, error)
}

// Clone is the clone of the task's repository that its workspace holds.
type Clone struct {
	// Branch is the branch the clone is on, which the task's work goes to; empty when the workspace holds no clone,
	// for a task without a repository or an installation without a Git server.
	Branch string
	// Commit is the commit the clone is at, detached, for a task that works at one, such as a review, or NoCommit; empty
	// for a clone on Branch's head.
	Commit string
	// Head is what a drive's last task left the clone on in place of Branch: another branch, or NoBranch; empty for a
	// clone on Branch.
	Head string
	// Fresh is whether Prepare just made the clone.
	Fresh bool
}

// NoBranch is the Clone's Head that is on no branch, such as in a rebase that a lost pod cut short. No branch has its
// name.
const NoBranch = "HEAD"

// NoCommit is the Commit of a Clone on a branch without commits, where a drive's work began in a repository without any.
const NoCommit = "none"

// Tool is one of the task's tools, which the program offers its model beside its own.
type Tool interface {
	// Spec describes the tool to the model.
	Spec() Spec
	// Run runs the call and answers its output for the model. An error is shown to the model as the call's failure.
	Run(ctx context.Context, c Call) (string, error)
}

// Kind fits the harness to one kind of task, such as the reviews of the agents that reviewers name: what its tasks get
// beside the program's own tools and the agent's instructions, and what one must have done before it succeeds.
type Kind interface {
	// Prepare readies the task w, as each pod starts it, and answers the kit it works with; or, through Kit.End, how it
	// ends without asking the model at all. An error is one a restart may get past.
	Prepare(ctx context.Context, w agents.Work) (Kit, error)
}

// Kit is what a Kind gives a task.
type Kit struct {
	// Tools are offered beside those every task gets.
	Tools []Tool
	// Lead precedes the agent's own instructions in the system prompt: what the kind asks of every task of it, which the
	// agent's own refine.
	Lead string
	// Instructions follow the agent's own in the system prompt.
	Instructions string
	// End, when set, ends the task as it says before the model is asked: its kind did the task itself.
	End *agents.StateChange
	// Unfinished answers what the task still has to do before it may succeed, empty once nothing; finish's succeeded
	// outcome is refused until it is. An error is one a restart may get past. Nil for nothing.
	Unfinished func(ctx context.Context) (string, error)
	// Timeout is how long the task may run from its start, after which it fails; 0 for as long as the controller lets
	// its pod run.
	Timeout time.Duration
	// MayCall answers whether the task may call a tool of the tool server; nil for all of them.
	MayCall func(ServerTool) bool
	// Rules are the repository's own rules for agents, as its default branch holds them, which the program reads beside
	// the prompt; empty for none.
	Rules string
	// ReadOnly leaves the program without its tools that change files: for a kind that only reads, such as a review.
	ReadOnly bool
	// Quiet keeps the task out of its chat, without its tools or a prompt that sends it there: for a kind whose work
	// reaches people another way, such as a review, whose comments open threads of the branch's chat themselves.
	Quiet bool
}

// Spec describes a tool to the model: its name, what it does, and the JSON Schema of the object its arguments are.
type Spec struct {
	Name        string
	Description string
	Parameters  json.RawMessage
}

// Turn is a turn of the model, as a turn entry of the transcript records it.
type Turn struct {
	// Thoughts are what the model thought before what it said and called, as far as its provider tells: all of it, a
	// summary, or nothing. The transcript keeps them for its readers.
	Thoughts string `json:"thoughts,omitempty"`
	// ThoughtsSize is how many bytes the model thought, when Thoughts holds only the first of them; 0 when it holds them
	// all.
	ThoughtsSize int    `json:"thoughtsSize,omitempty"`
	Text         string `json:"text,omitempty"`
	Calls        []Call `json:"calls,omitempty"`
	// Subagent names the subagent that took the turn; empty for the agent's own.
	Subagent string `json:"subagent,omitempty"`
}

// Call is a call of a tool that a turn asks for.
type Call struct {
	// ID is the call's ID in the conversation, which its result names.
	ID   string `json:"id"`
	Name string `json:"name"`
	// Arguments are a JSON object, which the tool's Spec describes.
	Arguments json.RawMessage `json:"arguments"`
	// Dropped says the turn was too large to record whole, so the transcript leaves the call's arguments out.
	Dropped bool `json:"dropped,omitempty"`
}

// Result is a call's result, as the model sees it.
type Result struct {
	CallID string
	Name   string
	Text   string
	// Failed says the call failed, Text saying why.
	Failed bool
}
