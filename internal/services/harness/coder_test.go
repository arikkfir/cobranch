package harness_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/harness"
)

// program is a Coder's program that plays a script: after each message it gets, the acts of its next round, and then
// it stops for want of anything to do. It runs a call of one of the task's tools as OpenCode does, through its session.
type program struct {
	resumed  bool
	startErr error
	rounds   [][]act
	session  harness.Session
	sent     []string
	acts     []act
	started  bool
	closed   bool
	// closeFor is how long the program takes to stop.
	closeFor time.Duration
}

// act is one thing a program does: a turn of the model, a call of one of the task's tools, which it runs, the result
// of a tool of its own, or giving up. subagent names whose it is.
type act struct {
	subagent string
	turn     *harness.Turn
	run      *harness.Call
	result   *harness.Result
	failure  string
	// together are calls of the task's tools that it makes side by side, reporting the first one's result.
	together []harness.Call
}

func (p *program) Start(_ context.Context, s harness.Session) (harness.Coding, error) {
	if p.startErr != nil {
		return nil, p.startErr
	}
	p.session, p.started = s, true
	return p, nil
}

func (p *program) Resumed() bool { return p.resumed }

func (p *program) Send(_ context.Context, text string) error {
	if len(p.sent) >= len(p.rounds) {
		return errors.New("the script has no round for this message")
	}
	p.acts = p.rounds[len(p.sent)]
	p.sent = append(p.sent, text)
	return nil
}

func (p *program) Next(ctx context.Context) (harness.Step, error) {
	switch {
	case ctx.Err() != nil:
		return harness.Step{}, fmt.Errorf("waiting for the program's next step: %w", ctx.Err())
	case len(p.acts) == 0:
		return harness.Step{Idle: true}, nil
	}
	a := p.acts[0]
	p.acts = p.acts[1:]
	step := harness.Step{Subagent: a.subagent, Turn: a.turn, Result: a.result, Failure: a.failure}
	if a.run != nil {
		step.Result = p.ran(ctx, *a.run)
	}
	if len(a.together) > 0 {
		results := make([]*harness.Result, len(a.together))
		var calls sync.WaitGroup
		for i, c := range a.together {
			calls.Go(func() { results[i] = p.ran(ctx, c) })
		}
		calls.Wait()
		step.Result = results[0]
	}
	return step, nil
}

// busy is a tool that takes a moment, and counts the most calls of it that ran at once.
type busy struct {
	running, most atomic.Int32
}

func (b *busy) Spec() harness.Spec {
	return harness.Spec{Name: "busy", Description: "Takes a moment.", Parameters: json.RawMessage(`{"type":"object"}`)}
}

func (b *busy) Run(context.Context, harness.Call) (string, error) {
	now := b.running.Add(1)
	defer b.running.Add(-1)
	for {
		if most := b.most.Load(); now <= most || b.most.CompareAndSwap(most, now) {
			break
		}
	}
	time.Sleep(5 * time.Millisecond)
	return "ok", nil
}

// ran runs c through the session's tool of its name, with a key of its own, and answers its result.
func (p *program) ran(ctx context.Context, c harness.Call) *harness.Result {
	c.Key = uuid.Must(uuid.NewV7()).String()
	for _, tool := range p.session.Tools {
		if tool.Spec().Name != c.Name {
			continue
		}
		text, err := tool.Run(ctx, c)
		if err != nil {
			return &harness.Result{CallID: c.ID, Name: c.Name, Text: c.Name + " failed: " + err.Error(), Failed: true}
		}
		return &harness.Result{CallID: c.ID, Name: c.Name, Text: text}
	}
	return &harness.Result{CallID: c.ID, Name: c.Name, Text: "no such tool", Failed: true}
}

func (p *program) Close(context.Context) error {
	time.Sleep(p.closeFor)
	p.closed = true
	return nil
}

// took is a turn of the model that makes calls, and ran the call of one of the task's tools.
func took(calls ...harness.Call) act {
	t := calling(calls...)
	return act{turn: &t}
}

func ran(c harness.Call) act { return act{run: &c} }

// finishing are the acts of the model finishing the task as succeeded.
func finishing() []act {
	return []act{took(done.Calls...), ran(done.Calls[0])}
}

// adder answers the function that adds a case of a program's task to cases, with a check that reads the program.
func adder(cases *[]harnessCase) func(tc harnessCase, check func(t *testing.T, c *cobranch, p *program, e *echo)) {
	return func(tc harnessCase, check func(t *testing.T, c *cobranch, p *program, e *echo)) {
		if p := tc.program; check != nil {
			tc.check = func(t *testing.T, c *cobranch, _ *model, e *echo) { check(t, c, p, e) }
		}
		tc.name = "a program: " + tc.name
		*cases = append(*cases, tc)
	}
}

// coderCases are the cases of a task that a coding agent's program works.
func coderCases() []harnessCase {
	echoed, shell := call("b", "echo", `{"text":"hi"}`), call("a", "shell", `{"command":"ls"}`)
	var cases []harnessCase
	add := adder(&cases)
	add(harnessCase{name: "a new task", want: kinds("input", "turn", "result", "turn", "result", "turn", "state"),
		program: &program{rounds: [][]act{append([]act{took(shell), {result: &harness.Result{CallID: "a", Name: "shell", Text: "floor.txt"}},
			took(echoed), ran(echoed)}, finishing()...)}}}, newTaskOnProgram)
	add(harnessCase{name: "a subagent's turns count, and are marked", maxTurns: 2, want: kinds("input", "turn", "turn", "result", "state"),
		program: &program{rounds: [][]act{{took(call("s", "subagent", `{}`)), {subagent: "Read the floor plan", turn: &harness.Turn{Calls: []harness.Call{shell}}},
			{subagent: "Read the floor plan", result: &harness.Result{CallID: "a", Name: "shell", Text: "plan.txt"}}, took(echoed)}}}},
		func(t *testing.T, c *cobranch, p *program, e *echo) {
			var turn harness.Turn
			if err := json.Unmarshal(c.entries[2].Body, &turn); err != nil || turn.Subagent != "Read the floor plan" {
				t.Errorf("the subagent's turn is %s (%v), want it marked as the subagent's", c.entries[2].Body, err)
			}
			var res struct{ Subagent string }
			if err := json.Unmarshal(c.entries[3].Body, &res); err != nil || res.Subagent != "Read the floor plan" {
				t.Errorf("the subagent's result is %s (%v), want it marked as the subagent's", c.entries[3].Body, err)
			}
			failedWith("The model took 2 turns without finishing")(t, c, nil, e)
			if !p.closed {
				t.Error("the program wasn't stopped")
			}
		})
	add(harnessCase{name: "one that stops is told to go on", want: kinds("input", "turn", "input", "turn", "state"),
		program: &program{rounds: [][]act{{{turn: &harness.Turn{Text: "Thinking."}}}, finishing()}}},
		func(t *testing.T, _ *cobranch, p *program, _ *echo) {
			if len(p.sent) != 2 || !strings.Contains(p.sent[1], "call finish") {
				t.Errorf("the program was sent %q, want the task and then a nudge", p.sent)
			}
		})
	add(harnessCase{name: "a success its kind refuses until the task is done", kind: &kind{left: 1},
		want:    kinds("input", "turn", "result", "turn", "state"),
		program: &program{rounds: [][]act{append(finishing(), finishing()...)}}},
		func(t *testing.T, c *cobranch, _ *program, e *echo) {
			resultAt(2, "finish failed: finish can't end the task yet: submit the review first", true)(t, c, nil, e)
		})
	add(harnessCase{name: "a subagent's result named finish ends nothing", want: kinds("input", "result", "turn", "state"),
		program: &program{rounds: [][]act{append([]act{{subagent: "Sweep", result: &harness.Result{CallID: "x", Name: "finish", Text: "done"}}}, finishing()...)}}}, nil)
	add(harnessCase{name: "one that gives up", want: kinds("input", "state"),
		program: &program{rounds: [][]act{{{failure: "the organization reached its spend cap"}}}}},
		func(t *testing.T, c *cobranch, _ *program, e *echo) {
			failedWith("The agent's program gave up: the organization reached its spend cap")(t, c, nil, e)
		})
	add(harnessCase{name: "an image that can't run it", want: kinds("state"),
		program: &program{startErr: &harness.UnfitError{Reason: "The agent's image can't run it."}}},
		func(t *testing.T, c *cobranch, _ *program, e *echo) {
			failedWith("The agent's image can't run it.")(t, c, nil, e)
		})
	add(harnessCase{name: "one that doesn't start", wantErr: true, program: &program{startErr: errors.New("no such file")}}, nil)
	together, tool := []harness.Call{call("a", "busy", `{}`), call("b", "busy", `{}`), call("c", "busy", `{}`)}, &busy{}
	add(harnessCase{name: "calls it makes side by side run one at a time", kind: &kind{kit: harness.Kit{Tools: []harness.Tool{tool}}},
		want: kinds("input", "turn", "result", "turn", "state"), program: &program{rounds: [][]act{append([]act{took(together...), {together: together}}, finishing()...)}}},
		func(t *testing.T, _ *cobranch, _ *program, _ *echo) {
			if most := tool.most.Load(); most != 1 {
				t.Errorf("%d calls of the task's tool ran at once, want one", most)
			}
		})
	return slices.Concat(cases, restartedCoderCases(), cutShortCoderCases(), timedCoderCases(), driveCoderCases())
}

// driveCoderCases are the cases of a drive's tasks, which take turns in one conversation.
func driveCoderCases() []harnessCase {
	const task = "# Sweep\n\nSweep the floor."
	drive := &agents.WorkDrive{ID: uuid.MustParse("01a279d1-0000-7000-8000-00000000d41e")}
	begun := entry(nil, agents.EntryInput, `{"text":"# Sweep\n\nSweep the floor."}`)
	sent := func(want func(text string) bool) func(t *testing.T, _ *cobranch, p *program, _ *echo) {
		return func(t *testing.T, _ *cobranch, p *program, _ *echo) {
			if len(p.sent) != 1 || !want(p.sent[0]) {
				t.Errorf("the program was sent %q", p.sent)
			}
			if p.session.Key != drive.ID.String() || p.session.Agent != "issue" {
				t.Errorf("the session is %q as %q, want the drive's, whichever of its tasks this is", p.session.Key, p.session.Agent)
			}
		}
	}
	var cases []harnessCase
	add := adder(&cases)
	add(harnessCase{name: "a drive's first task", drive: drive, kind: &kind{}, want: kinds("input", "turn", "state"),
		program: &program{rounds: [][]act{finishing()}}}, sent(func(text string) bool { return text == task }))
	add(harnessCase{name: "a drive's next task, told to the conversation of the last", drive: drive, kind: &kind{}, want: kinds("input", "turn", "state"),
		program: &program{resumed: true, rounds: [][]act{finishing()}}}, sent(func(text string) bool { return text == task }))
	add(harnessCase{name: "a drive's next task, whose clone the last one removed", drive: drive, kind: &kind{}, want: kinds("input", "input", "turn", "state"),
		program: &program{resumed: true, rounds: [][]act{finishing()}}, checkout: &checkout{clone: harness.Clone{Branch: "acme-42-task-7", Fresh: true}}},
		sent(func(text string) bool { return strings.HasPrefix(text, task+"\n\nThe workspace is a fresh clone") }))
	add(harnessCase{name: "a drive's task whose pod started again before its model took a turn", drive: drive, kind: &kind{}, entries: begun,
		want: kinds("input", "input", "turn", "state"), program: &program{resumed: true, rounds: [][]act{finishing()}}},
		sent(func(text string) bool { return strings.HasPrefix(text, task+"\n\nYour task's pod started again") }))
	return cases
}

// timedCoderCases are the cases of a program's task at its kind's timeout.
func timedCoderCases() []harnessCase {
	var cases []harnessCase
	add := adder(&cases)
	add(harnessCase{name: "a task that ends just before its timeout", kind: &kind{kit: harness.Kit{Timeout: time.Minute}},
		startedAgo: time.Minute - 3*time.Second, want: kinds("input", "turn", "state"),
		program: &program{rounds: [][]act{finishing()}, closeFor: 3100 * time.Millisecond}},
		func(t *testing.T, c *cobranch, _ *program, _ *echo) {
			if got := c.last(t)["state"]; got != string(agents.TaskSucceeded) {
				t.Errorf("the task ended %v, want it left as it finished", got)
			}
		})
	add(harnessCase{name: "a task past its kind's timeout", kind: &kind{kit: harness.Kit{Timeout: time.Minute}}, startedAgo: 2 * time.Minute,
		want: kinds("state"), program: &program{rounds: [][]act{finishing()}}},
		func(t *testing.T, c *cobranch, p *program, e *echo) {
			failedWith("Timed out after 1m0s.")(t, c, nil, e)
			if p.started {
				t.Error("the program was started for a task that had timed out")
			}
		})
	return cases
}

// cutShortCoderCases are the cases of a program that ends a call its earlier process stopped in.
func cutShortCoderCases() []harnessCase {
	posting := entry(entry(nil, agents.EntryInput, `{"text":"# Sweep\n\nSweep the floor."}`), agents.EntryTurn,
		`{"calls":[{"id":"b","name":"cobranch","arguments":{"tool":"post_message","input":{}}}]}`)
	var cases []harnessCase
	add := adder(&cases)
	cutShort := func(callID string) act {
		return act{result: &harness.Result{CallID: callID, Text: "Tool execution interrupted", Failed: true}}
	}
	add(harnessCase{name: "a call the earlier pod stopped in, ended without its name", entries: posting,
		want:    kinds("input", "turn", "input", "result", "turn", "state"),
		program: &program{resumed: true, rounds: [][]act{append([]act{cutShort("b"), cutShort("another task's")}, finishing()...)}}},
		func(t *testing.T, c *cobranch, _ *program, _ *echo) {
			var res struct {
				CallID, Name string
				Failed       bool `json:"error"`
			}
			if err := json.Unmarshal(c.entries[3].Body, &res); err != nil || res.CallID != "b" || res.Name != "cobranch" || !res.Failed {
				t.Errorf("the result is %s (%v), want the failure of the call the transcript held open, under its name", c.entries[3].Body, err)
			}
		})
	// Two calls of one turn, which a program may make side by side, and both are ended.
	both := entry(entry(nil, agents.EntryInput, `{"text":"# Sweep\n\nSweep the floor."}`), agents.EntryTurn,
		`{"calls":[{"id":"b","name":"cobranch","arguments":{"tool":"post_message","input":{}}},{"id":"c","name":"read_thread","arguments":{}}]}`)
	add(harnessCase{name: "two calls the earlier pod stopped in, ended without their names", entries: both,
		want:    kinds("input", "turn", "input", "result", "result", "turn", "state"),
		program: &program{resumed: true, rounds: [][]act{append([]act{cutShort("b"), cutShort("c")}, finishing()...)}}},
		func(t *testing.T, c *cobranch, _ *program, _ *echo) {
			for i, want := range []string{"cobranch", "read_thread"} {
				var res struct{ Name string }
				if err := json.Unmarshal(c.entries[3+i].Body, &res); err != nil || res.Name != want {
					t.Errorf("result %d is %s (%v), want the failure of %s", i, c.entries[3+i].Body, err, want)
				}
			}
		})
	return cases
}

// restartedCoderCases are the cases of a program's task whose pod started again, and of one that never starts it.
func restartedCoderCases() []harnessCase {
	begun := entry(nil, agents.EntryInput, `{"text":"# Sweep\n\nSweep the floor."}`)
	worked := entry(entry(begun, agents.EntryTurn, `{"calls":[{"id":"a","name":"shell","arguments":{},"key":"0190f1b2-0000-7000-8000-000000000001"}]}`),
		agents.EntryResult, `{"callId":"a","name":"shell","text":"swept"}`)
	var cases []harnessCase
	add := adder(&cases)
	add(harnessCase{name: "a pod started again, its conversation kept", entries: worked, maxTurns: 2,
		want: kinds("input", "turn", "result", "input", "turn", "state"), program: &program{resumed: true, rounds: [][]act{finishing()}}},
		func(t *testing.T, _ *cobranch, p *program, _ *echo) {
			if len(p.sent) != 1 || !strings.HasPrefix(p.sent[0], "Your task's pod started again") {
				t.Errorf("the program was sent %q, want only the word to carry on", p.sent)
			}
		})
	add(harnessCase{name: "a pod started again, its conversation lost", entries: worked,
		want: kinds("input", "turn", "result", "input", "turn", "state"), program: &program{rounds: [][]act{finishing()}}},
		func(t *testing.T, c *cobranch, p *program, _ *echo) {
			if len(p.sent) != 1 || !strings.HasPrefix(p.sent[0], "# Sweep\n\nSweep the floor.\n\nAn earlier pod of this task was lost") {
				t.Errorf("the program was sent %q, want the task again and the word to start over", p.sent)
			}
			var note struct{ Text, By string }
			if err := json.Unmarshal(c.entries[3].Body, &note); err != nil || strings.Contains(note.Text, "Sweep") || note.By == "" {
				t.Errorf("the transcript's note is %s (%v), want the harness's word alone", c.entries[3].Body, err)
			}
		})
	posting := entry(begun, agents.EntryTurn, `{"calls":[{"id":"b","name":"cobranch","arguments":{"tool":"post_message","input":{}}}]}`)
	add(harnessCase{name: "a pod that stopped during a call", entries: posting,
		want: kinds("input", "turn", "input", "turn", "state"), program: &program{resumed: true, rounds: [][]act{finishing()}}},
		func(t *testing.T, _ *cobranch, p *program, _ *echo) {
			if len(p.sent) != 1 || !strings.HasSuffix(p.sent[0], "stopped during a call of cobranch, for post_message. "+
				"It may have happened: read what it would have changed before you call it again.") {
				t.Errorf("the program was sent %q, want it to name the call that may have happened", p.sent)
			}
		})
	add(harnessCase{name: "a transcript at its most turns", entries: worked, maxTurns: 1, want: kinds("input", "turn", "result", "input", "state"),
		program: &program{resumed: true, rounds: [][]act{finishing()}}},
		func(t *testing.T, c *cobranch, _ *program, e *echo) {
			failedWith("The model took 1 turns without finishing")(t, c, nil, e)
		})
	add(harnessCase{name: "a task its kind ends", kind: &kind{kit: harness.Kit{End: &agents.StateChange{State: agents.TaskSucceeded, Summary: "Nothing to stamp."}}},
		want: kinds("input", "state"), program: &program{}},
		func(t *testing.T, _ *cobranch, p *program, _ *echo) {
			if p.started {
				t.Error("the program was started for a task its kind ended")
			}
		})
	add(harnessCase{name: "an ended task", state: agents.TaskSucceeded, entries: begun, want: kinds("input"), program: &program{}}, nil)
	add(harnessCase{name: "a refused token", refuseAt: 2, want: kinds("input"), program: &program{rounds: [][]act{finishing()}}}, nil)
	add(harnessCase{name: "a kind's rules, and no tools that change files",
		kind: &kind{kit: harness.Kit{Tools: []harness.Tool{named("stamp")}, Instructions: "Stamp it.", Rules: "Sweep north to south.", ReadOnly: true}},
		want: kinds("input", "turn", "state"), program: &program{rounds: [][]act{finishing()}}},
		func(t *testing.T, _ *cobranch, p *program, _ *echo) {
			s := p.session
			if s.Agent != "review" || s.Rules != "Sweep north to south." || !s.ReadOnly || !strings.Contains(s.Prompt, "Be brief.\n\nStamp it.") {
				t.Errorf("the session is %+v, want the review's, with its kind's rules and no changes to files", s)
			}
		})
	return cases
}

// newTaskOnProgram checks what a program gets of a new task and what the harness records of its steps.
func newTaskOnProgram(t *testing.T, c *cobranch, p *program, e *echo) {
	s := p.session
	var names []string
	for _, tool := range s.Tools {
		names = append(names, tool.Spec().Name)
	}
	if !slices.Equal(names, []string{"read_thread", "post_message", "ask", "echo", "finish"}) {
		t.Errorf("the program serves the tools %v, want the task's with finish", names)
	}
	if s.Key != c.work.Task.ID.String() || s.Agent != "task" || s.ReadOnly || s.Rules != "" {
		t.Errorf("the session is %q as %q, read-only %t, with rules %q; want the task's ID, as a task, free to change files", s.Key, s.Agent, s.ReadOnly, s.Rules)
	}
	containsAll(t, s.Prompt, "Be brief.", harness.ToolPrefix+"finish")
	if strings.Contains(s.SubagentPrompt, "Be brief.") || !strings.Contains(s.SubagentPrompt, "post nothing") {
		t.Errorf("a subagent's prompt is %q, want Cobranch's own and none of the agent's", s.SubagentPrompt)
	}
	if !slices.Equal(p.sent, []string{"# Sweep\n\nSweep the floor."}) || !p.closed {
		t.Errorf("the program was sent %q and stopped: %t; want the task alone, and stopped", p.sent, p.closed)
	}
	if !slices.Equal(e.ran, []string{"hi"}) {
		t.Errorf("echo ran %v, want hi once", e.ran)
	}
	resultAt(2, "floor.txt", false)(t, c, nil, e)
	resultAt(4, "hi", false)(t, c, nil, e)
	if body := c.last(t); body["state"] != "succeeded" || body["summary"] != "Swept." {
		t.Errorf("the task ended with %v, want succeeded with the model's summary", body)
	}
}
