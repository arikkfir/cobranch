package harness

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"sync"
	"time"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/agents"
)

// Harness works the task its token names until the task ends.
type Harness struct {
	cobranch   Cobranch
	coder      Coder
	toolServer ToolServer
	maxTurns   int
	checkout   Checkout
	kinds      map[string]Kind
}

// New returns a Harness that works through c, has coder's program take its tasks' turns, and fails a task whose model
// takes maxTurns turns without finishing; DefaultMaxTurns for 0 or less.
func New(c Cobranch, coder Coder, maxTurns int) *Harness {
	if maxTurns <= 0 {
		maxTurns = DefaultMaxTurns
	}
	return &Harness{cobranch: c, coder: coder, maxTurns: maxTurns, kinds: map[string]Kind{}}
}

// Handle has k prepare the tasks of kind, and answers h.
func (h *Harness) Handle(kind string, k Kind) *Harness {
	h.kinds[kind] = k
	return h
}

// WithCheckout has the Harness ready the task's workspace with c before it works the task, and answers it.
func (h *Harness) WithCheckout(c Checkout) *Harness {
	h.checkout = c
	return h
}

// WithToolServer has the Harness offer the tools of s to its tasks, and answers it.
func (h *Harness) WithToolServer(s ToolServer) *Harness {
	h.toolServer = s
	return h
}

// Run works the task until it ends, from where its transcript stops. It returns nil once the task ends, or once
// Cobranch refuses its token, which it does once the task has ended or been cancelled; an error that a restart may get
// past otherwise.
func (h *Harness) Run(ctx context.Context) error {
	ctx, span := tracer.Start(ctx, "harness.Harness.Run")
	defer span.End()
	r, err := h.resume(ctx)
	if err == nil && r != nil {
		err = r.drive(ctx)
	}
	if errors.Is(err, ErrRefused) {
		slog.InfoContext(ctx, "Cobranch refused the task's token: the task ended, or the token expired", "error", err)
		return nil
	}
	return recordFailure(span, err)
}

// resume reads the task and its transcript, readies its workspace, and answers the run that carries it on; nil when
// the task has ended.
func (h *Harness) resume(ctx context.Context) (*run, error) {
	w, err := h.cobranch.Work(ctx)
	if err != nil {
		return nil, fmt.Errorf("finding the task: %w", err)
	}
	trace.SpanFromContext(ctx).SetAttributes(attribute.String("cobranch.org.slug", w.OrgSlug), attribute.Int64("cobranch.task.number", w.Task.Number))
	if !w.Task.State.Active() {
		slog.InfoContext(ctx, "The task has ended", "state", w.Task.State)
		return nil, nil
	}
	entries, err := h.cobranch.Transcript(ctx, w.OrgSlug, w.Task.Number)
	if err != nil {
		return nil, fmt.Errorf("reading the transcript: %w", err)
	}
	var kit Kit
	if k, ok := h.kinds[w.Task.Kind]; ok {
		if kit, err = k.Prepare(ctx, w); err != nil {
			return nil, fmt.Errorf("preparing the %s task: %w", w.Task.Kind, err)
		}
	}
	slog.InfoContext(ctx, "Working the task", "entries", len(entries), "kind", w.Task.Kind)
	r := &run{Harness: h, work: w, entries: entries, kit: kit, thread: w.Task.ThreadID}
	if r.interrupted, r.unansweredNames, err = interrupted(entries); err != nil {
		return nil, err
	}
	served := r.serverTools(ctx)
	r.toolServed = len(served) > 0
	r.toolset = slices.Concat(r.chatTools(), r.fileTools(), served, kit.Tools)
	// A task its kind ended has no deadline: it ends as its kind said, however late it resumed.
	if start := w.Task.StartedAt; kit.Timeout > 0 && kit.End == nil {
		if start.IsZero() {
			start = time.Now()
		}
		r.deadline = start.Add(kit.Timeout)
	}
	var unfit *UnfitError
	if err := r.prepare(ctx); errors.As(err, &unfit) {
		return nil, r.fail(ctx, unfit.Reason)
	} else if err != nil {
		return nil, err
	}
	return r, nil
}

// run is a task the harness works, and its transcript so far: the kit its kind gave it, the tools it offers beside the
// program's own, its chat's, the tool server's and its kind's, and when it must have ended, zero for no deadline of its
// own.
type run struct {
	*Harness
	work     agents.Work
	entries  []agents.Entry
	kit      Kit
	toolset  []Tool
	deadline time.Time
	// recording guards entries: a program's call of a tool records beside the steps the harness follows.
	recording sync.Mutex
	// calling is held while one of the task's tools runs for a program, and while the program gets its first message.
	calling sync.Mutex
	// thread is the thread of its chat the task talks in; uuid.Nil until it has one.
	thread uuid.UUID
	// clone is the clone of the task's repository that its workspace holds.
	clone Clone
	// toolServed is whether the model is offered the tool server's tools.
	toolServed bool
	// unansweredIDs are the calls of the model's last turn, a subagent's apart, that have no result yet, by their IDs.
	unansweredIDs map[string]bool
	// ending is the state finish ends the task in, once the other calls of its turn have their results; nil before.
	ending *agents.StateChange
	// interrupted is the call an earlier pod may have been running when it stopped; nil for none.
	interrupted *Call
	// unansweredNames are the names of the calls an earlier pod left without a result, by their IDs.
	unansweredNames map[string]string
}

// prepare readies the task's workspace, unless its kind ended it.
func (r *run) prepare(ctx context.Context) error {
	if r.checkout == nil || r.kit.End != nil {
		return nil
	}
	clone, err := r.checkout.Prepare(ctx, r.work)
	if err != nil {
		return fmt.Errorf("preparing the workspace: %w", err)
	}
	r.clone = clone
	return nil
}

// overdue reports whether the task ran past its deadline.
func (r *run) overdue() bool {
	return !r.deadline.IsZero() && !time.Now().Before(r.deadline)
}

// begin records what the task begins with: its title and instructions.
func (r *run) begin(ctx context.Context) error {
	text := "# " + r.work.Task.Title
	if r.work.Task.Instructions != "" {
		text += "\n\n" + r.work.Task.Instructions
	}
	return r.append(ctx, agents.EntryInput, input{Text: text})
}

// fail ends the task as failed, for reason.
func (r *run) fail(ctx context.Context, reason string) error {
	slog.InfoContext(ctx, "The task failed", "reason", reason)
	return r.append(ctx, agents.EntryState, agents.StateChange{State: agents.TaskFailed, Reason: cut(reason, agents.MaxReason)})
}

// append records the transcript's next entry, of kind with body.
func (r *run) append(ctx context.Context, kind agents.EntryKind, body any) error {
	raw, err := json.Marshal(body)
	if err != nil {
		return fmt.Errorf("writing a %s entry: %w", kind, err)
	}
	r.recording.Lock()
	defer r.recording.Unlock()
	seq := 1
	if n := len(r.entries); n > 0 {
		seq = r.entries[n-1].Seq + 1
	}
	e, err := r.cobranch.Append(ctx, r.work.OrgSlug, r.work.Task.Number, agents.Entry{Seq: seq, Kind: kind, Body: raw})
	if err != nil {
		return fmt.Errorf("appending entry %d, %s: %w", seq, kind, err)
	}
	r.entries = append(r.entries, e)
	return nil
}

// recordFailure records err, if any, on span, and returns it.
func recordFailure(span trace.Span, err error) error {
	if err != nil {
		span.RecordError(err)
		span.SetStatus(codes.Error, err.Error())
	}
	return err
}
