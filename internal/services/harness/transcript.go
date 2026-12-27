package harness

import (
	"encoding/json"
	"fmt"
	"strings"
	"unicode/utf8"

	"cobranch.dev/internal/services/agents"
)

// byHarness marks an input entry the harness wrote, rather than the task's assigner or a person.
const byHarness = "harness"

// nudge is the input the harness gives a model that stopped without finishing the task.
const nudge = "Your last turn called no tool. Carry on with the tools, or call finish to end the task."

// freshWorkspace is the input the harness gives a model whose task's pod started again without the files of the one
// before.
const freshWorkspace = "Your task's pod started again, so the workspace is a fresh clone of the repository: whatever " +
	"you hadn't pushed before is gone. Check what the branch holds, and carry on from there."

// input is an input entry's body: what the task began with, or a message since.
type input struct {
	Text string `json:"text"`
	// By says who wrote it, when the harness did; empty for the task itself.
	By string `json:"by,omitempty"`
}

// result is a result entry's body: a call's output, cut to MaxOutput.
type result struct {
	CallID string `json:"callId"`
	Name   string `json:"name"`
	Text   string `json:"text"`
	Failed bool   `json:"error,omitempty"`
	// Cut says Text is the first MaxOutput bytes of an output of Size bytes.
	Cut  bool `json:"cut,omitempty"`
	Size int  `json:"size,omitempty"`
	// Subagent names the subagent whose call it answers, where a program hands work to one; empty for the agent's own.
	Subagent string `json:"subagent,omitempty"`
}

// cut cuts the result's text to MaxOutput bytes, and says so.
func (r result) cut() result {
	if len(r.Text) > MaxOutput {
		r.Size, r.Cut, r.Text = len(r.Text), true, cut(r.Text, MaxOutput)
	}
	return r
}

// state is what a transcript says of its task: whether it ended, how many turns its model took, and the calls of the last
// turn that have no result yet.
type state struct {
	ended   bool
	turns   int
	pending []Call
}

// read reads a transcript's entries into its state.
func read(entries []agents.Entry) (state, error) {
	var s state
	var last *Turn
	answered := map[string]bool{}
	for _, e := range entries {
		var err error
		switch e.Kind {
		case agents.EntryTurn:
			last, answered = &Turn{}, map[string]bool{}
			err = json.Unmarshal(e.Body, last)
			s.turns++
		case agents.EntryResult:
			var r result
			err = json.Unmarshal(e.Body, &r)
			answered[r.CallID] = true
		case agents.EntryState:
			var c agents.StateChange
			err = json.Unmarshal(e.Body, &c)
			s.ended = s.ended || c.State == agents.TaskSucceeded || c.State == agents.TaskFailed
		}
		if err != nil {
			return state{}, fmt.Errorf("reading entry %d, %s: %w", e.Seq, e.Kind, err)
		}
	}
	if last != nil {
		for _, c := range last.Calls {
			if !answered[c.ID] {
				s.pending = append(s.pending, c)
			}
		}
	}
	return s, nil
}

// recordable is t as a turn entry can hold it: calls whose arguments aren't JSON carry them as a string; a turn too large
// for an entry keeps the first part of its thoughts; and one too large without any keeps its text's first MaxOutput bytes
// and drops its calls' arguments.
func recordable(t Turn) Turn {
	t.Thoughts = strings.TrimSpace(t.Thoughts)
	t.Calls = append([]Call(nil), t.Calls...)
	for i, c := range t.Calls {
		if !json.Valid(c.Arguments) {
			t.Calls[i].Arguments = quoted(string(c.Arguments))
		}
	}
	if fits(t) {
		return t
	}
	if shorter := cutThoughts(t); fits(shorter) {
		return shorter
	}
	t.Text = cut(t.Text, MaxOutput)
	for i := range t.Calls {
		t.Calls[i].Arguments, t.Calls[i].Dropped = json.RawMessage(`{}`), true
	}
	return cutThoughts(t)
}

// cutThoughts is t with the first part of its thoughts: at most MaxOutput bytes, halved until an entry can hold t.
func cutThoughts(t Turn) Turn {
	thoughts := t.Thoughts
	for n := min(len(thoughts), MaxOutput); ; n /= 2 {
		if t.Thoughts = cut(thoughts, n); len(t.Thoughts) < len(thoughts) {
			t.ThoughtsSize = len(thoughts)
		}
		if n == 0 || fits(t) {
			return t
		}
	}
}

// fits reports whether an entry can hold t whole.
func fits(t Turn) bool {
	raw, err := json.Marshal(t)
	return err == nil && len(raw) <= agents.MaxEntry
}

// quoted is s as a JSON string.
func quoted(s string) json.RawMessage {
	raw, err := json.Marshal(s)
	if err != nil {
		return json.RawMessage(`""`) // a string always marshals; nothing else to say
	}
	return raw
}

// cut answers at most the first n bytes of s, ending at a whole character.
func cut(s string, n int) string {
	if len(s) <= n {
		return s
	}
	for n > 0 && !utf8.RuneStart(s[n]) {
		n--
	}
	return s[:n]
}
