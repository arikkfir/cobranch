package demo

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/harness"
)

// shift is an agent at work on one of its tasks, as the task's pod is: who it acts as, what it works on, and how many
// entries its transcript has.
type shift struct {
	actor
	work       agents.Work
	entryCount int
}

// call is a tool call of a turn, with the result it got.
type call struct {
	tool      string
	arguments map[string]string
	result    string
}

// startShift starts the oldest task that waits for the agent of agentID, as the controller and the task's harness do.
func (s *story) startShift(ctx context.Context, agentID uuid.UUID) (*shift, error) {
	page, err := s.agents.Tasks(ctx, s.people[rosa].User, s.org.ID, agents.TaskFilter{AgentID: agentID, States: []agents.TaskState{agents.TaskQueued}}, 100)
	if err != nil {
		return nil, fmt.Errorf("listing the agent's queued tasks: %w", err)
	}
	if len(page.Tasks) == 0 {
		return nil, fmt.Errorf("starting the task of agent %s: %w", agentID, errNotTaken)
	}
	taskID := page.Tasks[len(page.Tasks)-1].ID
	if err := s.pass(ctx, 7*time.Second); err != nil {
		return nil, err
	}
	if marked, err := s.tasks.MarkRunning(ctx, taskID); err != nil || !marked {
		return nil, errors.Join(err, notTaken(marked))
	}
	token, _, err := s.sessions.IssueTaskToken(ctx, taskID)
	if err != nil {
		return nil, fmt.Errorf("making the task's token: %w", err)
	}
	w := &shift{}
	if w.actor, err = s.signedIn(ctx, token); err != nil {
		return nil, err
	}
	if w.work, err = s.agents.Work(w.calling(ctx), w.User); err != nil {
		return nil, fmt.Errorf("reading the task: %w", err)
	}
	return w, s.record(ctx, w, agents.EntryInput, map[string]string{"text": w.work.Task.Title + "\n\n" + w.work.Task.Instructions})
}

// turn takes a turn of w's model, which says text and makes calls, and records what it cost.
func (s *story) turn(ctx context.Context, w *shift, text string, calls ...call) error {
	if err := s.pass(ctx, 21*time.Second); err != nil {
		return err
	}
	turn := harness.Turn{Text: text}
	for i, c := range calls {
		arguments, err := json.Marshal(c.arguments)
		if err != nil {
			return fmt.Errorf("writing the arguments of %s: %w", c.tool, err)
		}
		turn.Calls = append(turn.Calls, harness.Call{ID: fmt.Sprintf("call-%d-%d", w.entryCount, i), Name: c.tool, Arguments: arguments})
	}
	if err := s.record(ctx, w, agents.EntryTurn, turn); err != nil {
		return err
	}
	for i, c := range calls {
		if err := s.record(ctx, w, agents.EntryResult, map[string]string{"callId": turn.Calls[i].ID, "name": c.tool, "text": c.result}); err != nil {
			return err
		}
	}
	// A turn reads the whole conversation again, most of it from the provider's cache.
	conversationTokens := int64(6200 + 1800*w.entryCount)
	_, err := s.agents.RecordSpend(w.calling(ctx), w.User, agents.Usage{ID: uuid.New(), Model: model, InputTokens: conversationTokens,
		CacheReadTokens: conversationTokens * 4 / 5, OutputTokens: int64(140 + 3*len(text))})
	return wrap("recording the turn's spend", err)
}

// endShift ends w's task, which succeeded, with summary.
func (s *story) endShift(ctx context.Context, w *shift, summary string) error {
	if err := s.pass(ctx, 12*time.Second); err != nil {
		return err
	}
	return s.record(ctx, w, agents.EntryState, agents.StateChange{State: agents.TaskSucceeded, Summary: summary})
}

// record adds an entry to the transcript of w's task.
func (s *story) record(ctx context.Context, w *shift, kind agents.EntryKind, body any) error {
	encoded, err := json.Marshal(body)
	if err != nil {
		return fmt.Errorf("writing a transcript entry: %w", err)
	}
	w.entryCount++
	_, _, err = s.agents.Append(w.calling(ctx), w.User, s.org.ID, w.work.Task.Number, agents.Entry{Seq: w.entryCount, Kind: kind, Body: encoded})
	return wrap("adding a transcript entry", err)
}
