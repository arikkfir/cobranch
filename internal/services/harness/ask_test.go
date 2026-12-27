package harness_test

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/harness"
)

// askCases are TestChat's cases of a task that asks in its thread and waits for the answer.
func askCases() []chatCase {
	ours, theirs, question := uuid.MustParse("0190f1b2-0000-7000-8000-0000000000aa"), uuid.MustParse("0190f1b2-0000-7000-8000-0000000000bb"),
		uuid.MustParse("0190f1b2-0000-7000-8000-0000000000cc")
	tidy := harness.Chat{Repo: "website", Branch: "tidy"}
	at := time.Date(2026, 11, 2, 9, 30, 0, 0, time.UTC)
	olivia := &harness.ChatMessage{ID: uuid.New(), Author: "Olivia", At: at, Body: "Tidy."}
	asked := func(key uuid.UUID) []agents.Entry {
		e := entry(nil, agents.EntryInput, `{"text":"# Sweep"}`)
		e = entry(e, agents.EntryTurn, `{"calls":[{"id":"a","name":"ask","arguments":{"question":"Main or tidy?"},"key":"`+key.String()+`"}]}`)
		return entry(e, agents.EntryState, `{"state":"waiting"}`)
	}
	answered := kinds("input", "turn", "state", "state", "result", "turn", "state")
	return []chatCase{
		{name: "a question that starts the task's thread, and its answer", branch: "tidy",
			threads: map[uuid.UUID]*thread{theirs: {chat: tidy}},
			turns:   []harness.Turn{calling(call("a", "ask", `{"question":"Main or tidy?"}`)), done},
			waits: []wait{{}, {thread: theirs, message: &harness.ChatMessage{ID: uuid.New(), Author: "Max", Body: "Elsewhere."}},
				{message: &harness.ChatMessage{ID: uuid.New(), Author: "Scout", Task: 7, Body: "Still here."}}, {message: olivia}},
			check: askedAndAnswered},
		{name: "a question asked again in the task's next pod, once answered", branch: "tidy", state: agents.TaskWaiting, thread: ours,
			threads: map[uuid.UUID]*thread{ours: {chat: tidy, messages: []harness.ChatMessage{
				{ID: uuid.New(), Author: "Olivia", Body: "Please sweep."}, {ID: question, Author: "Scout", Task: 7, Body: "Main or tidy?"},
				{ID: uuid.New(), Deleted: true}, {ID: uuid.New(), Author: "Reviewer", Task: 9, Body: "Tidy has the dust."}, *olivia}}},
			entries: asked(question), turns: []harness.Turn{done},
			check: func(t *testing.T, c *cobranch, _ *model) {
				if got := c.kinds(); !slices.Equal(got, answered) || c.waited != 0 || len(c.threads[ours].messages) != 5 {
					t.Fatalf("the transcript's entries are %v, after %d waits, and the thread holds %+v", got, c.waited, c.threads[ours].messages)
				}
				checkStates(t, c, "waiting", "running")
				body := string(c.entries[4].Body)
				containsAll(t, body, "From Reviewer (an agent, on task #9)", "Tidy has the dust.", "Tidy.")
				if strings.Contains(body, "Please sweep.") || strings.Contains(body, "(deleted)") {
					t.Errorf("ask answered %s, with what isn't an answer", body)
				}
			}},
		{name: "a question that started the task's thread, asked again", branch: "tidy", state: agents.TaskWaiting, thread: ours,
			threads: map[uuid.UUID]*thread{ours: {chat: tidy, messages: []harness.ChatMessage{
				{ID: uuid.New(), Author: "Scout", Task: 7, Body: "Main or tidy?"}, *olivia}}},
			entries: asked(ours), turns: []harness.Turn{done},
			check: func(t *testing.T, c *cobranch, _ *model) {
				if body := string(c.entries[4].Body); !strings.Contains(body, "Tidy.") || strings.Contains(body, "Main or tidy?") {
					t.Errorf("ask answered %s", body)
				}
			}},
	}
}

// askProgramCases are TestChat's cases of a program's task that asks: the program makes the call from beside the steps
// the harness follows, and doesn't make again one its pod stopped in.
func askProgramCases() []chatCase {
	ours, question := uuid.MustParse("0190f1b2-0000-7000-8000-0000000000aa"), uuid.MustParse("0190f1b2-0000-7000-8000-0000000000cc")
	tidy := harness.Chat{Repo: "website", Branch: "tidy"}
	olivia := harness.ChatMessage{ID: uuid.New(), Author: "Olivia", Body: "Tidy."}
	asking := call("a", "ask", `{"question":"Main or tidy?"}`)
	waiting := entry(entry(entry(nil, agents.EntryInput, `{"text":"# Sweep"}`), agents.EntryTurn,
		`{"calls":[{"id":"a","name":"ask","arguments":{"question":"Main or tidy?"}}]}`), agents.EntryState, `{"state":"waiting"}`)
	first := &program{rounds: [][]act{append([]act{took(asking), ran(asking)}, finishing()...)}}
	next, late := &program{resumed: true, rounds: [][]act{finishing()}}, &program{resumed: true, rounds: [][]act{finishing()}}
	// The turn that asked was too large to record whole, so the transcript holds its call without the question's words.
	wordless, large := entry(entry(entry(nil, agents.EntryInput, `{"text":"# Sweep"}`), agents.EntryTurn,
		`{"calls":[{"id":"a","name":"ask","arguments":{},"dropped":true}]}`), agents.EntryState, `{"state":"waiting"}`),
		&program{resumed: true, rounds: [][]act{finishing()}}
	restarted := kinds("input", "turn", "state", "input", "state", "turn", "state")
	return []chatCase{
		{name: "a program's question, and its answer", branch: "tidy", threads: map[uuid.UUID]*thread{}, program: first,
			waits: []wait{{}, {message: &olivia}},
			check: func(t *testing.T, c *cobranch, _ *model) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "turn", "state", "state", "result", "turn", "state")) {
					t.Fatalf("the transcript's entries are %v", got)
				}
				checkStates(t, c, "waiting", "running")
				resultAt(4, "Answered, in the thread after your question:", false)(t, c, nil, nil)
				containsAll(t, string(c.entries[4].Body), "From Olivia", "Tidy.")
			}},
		{name: "a program's pod that starts again once its question is answered", branch: "tidy", state: agents.TaskWaiting, thread: ours,
			threads: map[uuid.UUID]*thread{ours: {chat: tidy, messages: []harness.ChatMessage{
				{ID: uuid.New(), Author: "Olivia", Body: "Please sweep."}, {ID: question, Author: "Scout", Task: 7, Body: "Main or tidy?"}, olivia}}},
			entries: waiting, program: next,
			check: func(t *testing.T, c *cobranch, _ *model) {
				if got := c.kinds(); !slices.Equal(got, restarted) || c.waited != 0 {
					t.Fatalf("the transcript's entries are %v, after %d waits", got, c.waited)
				}
				checkRanAgain(t, c)
				if len(next.sent) != 1 {
					t.Fatalf("the program was sent %q, want one message", next.sent)
				}
				containsAll(t, next.sent[0], "Your task's pod started again", "stopped while you waited for the answer to your question. Answered, "+
					"in the thread after your question:", "From Olivia", "Tidy.")
				if strings.Contains(next.sent[0], "Please sweep.") || strings.Contains(next.sent[0], "during a call of") {
					t.Errorf("the program was sent %q, with what is no answer", next.sent[0])
				}
				containsAll(t, string(c.entries[3].Body), "Tidy.")
			}},
		{name: "a program's pod that starts again before the answer", branch: "tidy", state: agents.TaskWaiting, thread: ours,
			threads: map[uuid.UUID]*thread{ours: {chat: tidy, messages: []harness.ChatMessage{{ID: question, Author: "Scout", Task: 7, Body: "Main or tidy?"}}}},
			entries: waiting, program: late, waits: []wait{{}, {message: &olivia}},
			check: func(t *testing.T, c *cobranch, _ *model) {
				if got := c.kinds(); !slices.Equal(got, restarted) || c.waited != 2 {
					t.Fatalf("the transcript's entries are %v, after %d waits", got, c.waited)
				}
				containsAll(t, late.sent[0], "Answered, in the thread after your question:", "Tidy.")
			}},
		{name: "a program's pod that starts again once its question is answered, after a turn too large to record whole", branch: "tidy",
			state: agents.TaskWaiting, thread: ours, threads: map[uuid.UUID]*thread{ours: {chat: tidy, messages: []harness.ChatMessage{
				{ID: question, Author: "Scout", Task: 7, Body: "Main or tidy?"}, olivia}}},
			entries: wordless, program: large, check: func(t *testing.T, _ *cobranch, _ *model) {
				containsAll(t, large.sent[0], "Answered, in the thread after your question:", "Tidy.")
			}},
	}
}

// askGoneCases are TestChat's cases of a program's pod that starts again while its task waits, and finds its question
// gone from the thread.
func askGoneCases() []chatCase {
	ours, question := uuid.MustParse("0190f1b2-0000-7000-8000-0000000000aa"), uuid.MustParse("0190f1b2-0000-7000-8000-0000000000cc")
	tidy := harness.Chat{Repo: "website", Branch: "tidy"}
	olivia := harness.ChatMessage{ID: uuid.New(), Author: "Olivia", Body: "Tidy."}
	waiting := entry(entry(entry(nil, agents.EntryInput, `{"text":"# Sweep"}`), agents.EntryTurn,
		`{"calls":[{"id":"a","name":"ask","arguments":{"question":"Main or tidy?"}}]}`), agents.EntryState, `{"state":"waiting"}`)
	gone, older := &program{resumed: true, rounds: [][]act{finishing()}}, &program{resumed: true, rounds: [][]act{finishing()}}
	// The pod stopped before it recorded the turn that asked, so the transcript holds no words of the question.
	unrecorded := &program{resumed: true, rounds: [][]act{finishing()}}
	wordless := entry(entry(entry(nil, agents.EntryInput, `{"text":"# Sweep"}`), agents.EntryTurn, `{"text":"Let me ask."}`),
		agents.EntryState, `{"state":"waiting"}`)
	after := []harness.ChatMessage{{ID: uuid.New(), Author: "Scout", Task: 7, Body: "On it."}, {ID: uuid.New(), Author: "Olivia", Body: "Thanks."},
		{ID: question, Author: "Scout", Task: 7, Deleted: true}, olivia}
	unanswered := func(p *program) func(*testing.T, *cobranch, *model) {
		return func(t *testing.T, c *cobranch, _ *model) {
			checkRanAgain(t, c)
			containsAll(t, p.sent[0], "Reading the answer failed: the question isn't in the thread any more. Read the thread.")
			if strings.Contains(p.sent[0], "Thanks.") {
				t.Errorf("the program was sent %q, with what answered no question", p.sent[0])
			}
		}
	}
	return []chatCase{
		{name: "a program's pod that starts again without its question", branch: "tidy", state: agents.TaskWaiting, thread: ours,
			threads: map[uuid.UUID]*thread{ours: {chat: tidy, messages: []harness.ChatMessage{{ID: question, Author: "Scout", Task: 7, Deleted: true}, olivia}}},
			entries: waiting, program: gone,
			check: func(t *testing.T, c *cobranch, _ *model) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "turn", "state", "input", "state", "turn", "state")) {
					t.Fatalf("the transcript's entries are %v", got)
				}
				checkRanAgain(t, c)
				containsAll(t, gone.sent[0], "Reading the answer failed: the question isn't in the thread any more. Read the thread.")
			}},
		{name: "a program's pod that starts again without its question, after an older message of the task's", branch: "tidy",
			state: agents.TaskWaiting, thread: ours, threads: map[uuid.UUID]*thread{ours: {chat: tidy, messages: after}},
			entries: waiting, program: older, check: unanswered(older)},
		{name: "a program's pod that starts again without its question or the turn that asked it, after an older message of the task's",
			branch: "tidy", state: agents.TaskWaiting, thread: ours, threads: map[uuid.UUID]*thread{ours: {chat: tidy, messages: slices.Clone(after)}},
			entries: wordless, program: unrecorded, check: unanswered(unrecorded)},
	}
}

// askFailureCases are TestChat's cases of a question that can't be asked, or whose answer doesn't come.
func askFailureCases() []chatCase {
	answered := kinds("input", "turn", "state", "state", "result", "turn", "state")
	ours, question := uuid.MustParse("0190f1b2-0000-7000-8000-0000000000aa"), uuid.MustParse("0190f1b2-0000-7000-8000-0000000000cc")
	waiting := entry(entry(entry(nil, agents.EntryInput, `{"text":"# Sweep"}`), agents.EntryTurn,
		`{"calls":[{"id":"a","name":"ask","arguments":{"question":"Main or tidy?"}}]}`), agents.EntryState, `{"state":"waiting"}`)
	return []chatCase{
		// The program takes no message, as one whose pod stops: the task must wait on, for its next pod to give the answer.
		{name: "a program's pod that stops before its program has the answer", branch: "tidy", state: agents.TaskWaiting, thread: ours,
			threads: map[uuid.UUID]*thread{ours: {chat: harness.Chat{Repo: "website", Branch: "tidy"}, messages: []harness.ChatMessage{
				{ID: question, Author: "Scout", Task: 7, Body: "Main or tidy?"}, {ID: uuid.New(), Author: "Olivia", Body: "Tidy."}}}},
			entries: waiting, program: &program{resumed: true}, wantErr: true,
			check: func(t *testing.T, c *cobranch, _ *model) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "turn", "state", "input")) {
					t.Errorf("the transcript's entries are %v, want the task left waiting", got)
				}
			}},
		// Nobody answered, and the chat's updates fail, as in an outage: the task must wait on, for its next pod to try again.
		{name: "a program's pod that starts again and can't follow the chat", branch: "tidy", state: agents.TaskWaiting, thread: ours,
			threads: map[uuid.UUID]*thread{ours: {chat: harness.Chat{Repo: "website", Branch: "tidy"}, messages: []harness.ChatMessage{
				{ID: question, Author: "Scout", Task: 7, Body: "Main or tidy?"}}}},
			entries: waiting, program: &program{resumed: true, rounds: [][]act{finishing()}}, wantErr: true,
			check: func(t *testing.T, c *cobranch, _ *model) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "turn", "state")) {
					t.Errorf("the transcript's entries are %v, want the task left waiting", got)
				}
			}},
		{name: "an empty question", branch: "tidy", turns: []harness.Turn{calling(call("a", "ask", `{"question":" "}`)), done},
			check: func(t *testing.T, c *cobranch, _ *model) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "turn", "result", "turn", "state")) {
					t.Errorf("the transcript's entries are %v", got)
				}
				resultAt(2, "ask failed: the message is empty", true)(t, c, nil, nil)
			}},
		{name: "a wait that fails", branch: "tidy", turns: []harness.Turn{calling(call("a", "ask", `{"question":"Main or tidy?"}`)), done},
			check: func(t *testing.T, c *cobranch, _ *model) {
				if got := c.kinds(); !slices.Equal(got, answered) {
					t.Fatalf("the transcript's entries are %v", got)
				}
				checkStates(t, c, "waiting", "running")
				resultAt(4, "ask failed: waiting for the chat's updates: no one answered", true)(t, c, nil, nil)
			}},
		{name: "a pod that stops while its task waits", branch: "tidy", turns: []harness.Turn{calling(call("a", "ask", `{"question":"Main or tidy?"}`)), done},
			waits: []wait{{stop: true}}, wantErr: true,
			check: func(t *testing.T, c *cobranch, _ *model) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "turn", "state")) {
					t.Errorf("the transcript's entries are %v", got)
				}
			}},
	}
}

// askedAndAnswered checks that the task asked in a thread it started, waited, and read only the answer to it.
func askedAndAnswered(t *testing.T, c *cobranch, m *model) {
	if got := c.kinds(); !slices.Equal(got, kinds("input", "turn", "state", "state", "result", "turn", "state")) {
		t.Fatalf("the transcript's entries are %v", got)
	}
	checkStates(t, c, "waiting", "running")
	resultAt(4, "Answered, in the thread after your question:", false)(t, c, nil, nil)
	body := string(c.entries[4].Body)
	containsAll(t, body, "From Olivia at 2026-11-02 09:30 UTC", "Tidy.")
	if strings.Contains(body, "Elsewhere.") || strings.Contains(body, "Still here.") || strings.Contains(body, "Main or tidy?") {
		t.Errorf("ask answered %s", body)
	}
	if got := c.threads[c.started].messages; c.waited != 4 || len(got) != 3 || got[0].Body != "Main or tidy?" {
		t.Errorf("after %d waits, the task's thread holds %+v", c.waited, got)
	}
	containsAll(t, m.requests[0].System, "ask there with ask")
}

// checkStates checks that the transcript's third and fourth entries move the task to those states.
// checkRanAgain checks that a task that waited when its pod started ran again only after the message with the answer.
func checkRanAgain(t *testing.T, c *cobranch) {
	t.Helper()
	checkStates(t, c, "waiting")
	if len(c.entries) < 5 || c.entries[3].Kind != agents.EntryInput || string(c.entries[4].Body) != `{"state":"running"}` {
		t.Errorf("the transcript's entries are %v, want the pod's first message and then the task running", c.kinds())
	}
}

func checkStates(t *testing.T, c *cobranch, states ...string) {
	t.Helper()
	for i, state := range states {
		if body := string(c.entries[2+i].Body); body != `{"state":"`+state+`"}` {
			t.Errorf("entry %d = %s, want the task %s", 3+i, body, state)
		}
	}
}
