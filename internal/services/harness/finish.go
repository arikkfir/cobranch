package harness

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/orgs"
)

// finishName is the tool that ends a task.
const finishName = "finish"

// finishSpec describes finish to the model.
var finishSpec = Spec{
	Name: finishName,
	Description: "Ends the task. Call it once the task is done, with a summary of what you did, or once you find you can't " +
		"do it, with the reason. Nothing runs after it, so call it alone, after every other call has its result.",
	Parameters: json.RawMessage(`{"type":"object","properties":{` +
		`"outcome":{"type":"string","enum":["succeeded","failed"],"description":"succeeded when the task is done; failed when you can't do it"},` +
		`"summary":{"type":"string","description":"For succeeded: what you did, in Markdown, for the person who assigned the task"},` +
		`"reason":{"type":"string","description":"For failed: why you can't do it, in a sentence or two"}},` +
		`"required":["outcome"]}`),
}

// outcome is the state change that finish's call asks for; or, in refusal, why the task can't end with it, such as a
// success its kind says the task hasn't earned yet. An error is one a restart may get past.
func (r *run) outcome(ctx context.Context, c Call) (change agents.StateChange, refusal string, err error) {
	if change, err = finishing(c.Arguments); err != nil {
		return agents.StateChange{}, err.Error(), nil
	}
	if change.State != agents.TaskSucceeded || r.kit.Unfinished == nil {
		return change, "", nil
	}
	unfinished, err := r.kit.Unfinished(ctx)
	if err != nil {
		return agents.StateChange{}, "", fmt.Errorf("finding what the task has left to do: %w", err)
	}
	if unfinished != "" {
		return agents.StateChange{}, "finish can't end the task yet: " + unfinished, nil
	}
	return change, "", nil
}

// finishArgs are finish's arguments.
type finishArgs struct {
	Outcome agents.TaskState `json:"outcome"`
	Summary string           `json:"summary"`
	Reason  string           `json:"reason"`
}

// finishing reads finish's arguments into the state change they ask for, which Cobranch takes.
func finishing(args json.RawMessage) (agents.StateChange, error) {
	var a finishArgs
	if err := json.Unmarshal(args, &a); err != nil {
		return agents.StateChange{}, fmt.Errorf("finish takes an object of outcome, summary and reason: %w", err)
	}
	if a.Outcome != agents.TaskSucceeded && a.Outcome != agents.TaskFailed {
		return agents.StateChange{}, errors.New("finish's outcome is succeeded or failed")
	}
	raw, err := json.Marshal(agents.StateChange{State: a.Outcome, Summary: a.Summary, Reason: a.Reason})
	if err != nil {
		return agents.StateChange{}, fmt.Errorf("writing the state change: %w", err)
	}
	change, err := agents.ValidateEntry(agents.Entry{Seq: 1, Kind: agents.EntryState, Body: raw})
	if verr := (*orgs.ValidationError)(nil); errors.As(err, &verr) {
		return agents.StateChange{}, errors.New("finish can't end the task: " + verr.Message)
	}
	if err != nil {
		return agents.StateChange{}, fmt.Errorf("finish can't end the task: %w", err)
	}
	return *change, nil
}
