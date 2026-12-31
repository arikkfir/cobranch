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
	theirs := uuid.MustParse("0190f1b2-0000-7000-8000-0000000000bb")
	tidy := harness.Chat{Repo: "website", Branch: "tidy"}
	at := time.Date(2026, 11, 2, 9, 30, 0, 0, time.UTC)
	olivia := &harness.ChatMessage{ID: uuid.New(), Author: "Olivia", At: at, Body: "Tidy."}
	return []chatCase{
		{name: "a question that starts the task's thread, and its answer", branch: "tidy",
			threads: map[uuid.UUID]*thread{theirs: {chat: tidy}},
			turns:   []harness.Turn{calling(call("a", "ask", `{"question":"Main or tidy?"}`)), done},
			waits: []wait{{}, {thread: theirs, message: &harness.ChatMessage{ID: uuid.New(), Author: "Max", Body: "Elsewhere."}},
				{message: &harness.ChatMessage{ID: uuid.New(), Author: "Scout", Task: 7, Body: "Still here."}}, {message: olivia}},
			check: askedAndAnswered},
	}
}

// askProgramCases are TestChat's cases of a pod that starts again while its task waits: the program doesn't make the
// call again, so the harness gives its model the answer.
func askProgramCases() []chatCase {
	ours, question := uuid.MustParse("0190f1b2-0000-7000-8000-0000000000aa"), uuid.MustParse("0190f1b2-0000-7000-8000-0000000000cc")
	tidy := harness.Chat{Repo: "website", Branch: "tidy"}
	olivia := harness.ChatMessage{ID: uuid.New(), Author: "Olivia", Body: "Tidy."}
	waiting := entry(entry(entry(nil, agents.EntryInput, `{"text":"# Sweep"}`), agents.EntryTurn,
		`{"calls":[{"id":"a","name":"ask","arguments":{"question":"Main or tidy?"}}]}`), agents.EntryState, `{"state":"waiting"}`)
	next, late := &program{resumed: true, rounds: [][]act{finishing()}}, &program{resumed: true, rounds: [][]act{finishing()}}
	// The turn that asked was too large to record whole, so the transcript holds its call without the question's words.
	wordless, large := entry(entry(entry(nil, agents.EntryInput, `{"text":"# Sweep"}`), agents.EntryTurn,
		`{"calls":[{"id":"a","name":"ask","arguments":{},"dropped":true}]}`), agents.EntryState, `{"state":"waiting"}`),
		&program{resumed: true, rounds: [][]act{finishing()}}
	private, readerIDs := &program{resumed: true, rounds: [][]act{finishing()}}, []uuid.UUID{uuid.New(), uuid.New()}
	restarted := kinds("input", "turn", "state", "input", "state", "turn", "state")
	return []chatCase{
		{name: "a program's pod that starts again once its question is answered", branch: "tidy", state: agents.TaskWaiting, thread: ours,
			threads: map[uuid.UUID]*thread{ours: {chat: tidy, messages: []harness.ChatMessage{
				{ID: uuid.New(), Author: "Olivia", Body: "Please sweep."}, {ID: question, Author: "Scout", Task: 7, Body: "Main or tidy?"}, olivia}}},
			entries: waiting, program: next,
			check: func(t *testing.T, c *cobranch, _ *program) {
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
			check: func(t *testing.T, c *cobranch, _ *program) {
				if got := c.kinds(); !slices.Equal(got, restarted) || c.waited != 2 {
					t.Fatalf("the transcript's entries are %v, after %d waits", got, c.waited)
				}
				containsAll(t, late.sent[0], "Answered, in the thread after your question:", "Tidy.")
			}},
		{name: "a program's pod that starts again once its question is answered, after a turn too large to record whole", branch: "tidy",
			state: agents.TaskWaiting, thread: ours, threads: map[uuid.UUID]*thread{ours: {chat: tidy, messages: []harness.ChatMessage{
				{ID: question, Author: "Scout", Task: 7, Body: "Main or tidy?"}, olivia}}},
			entries: wordless, program: large, check: func(t *testing.T, _ *cobranch, _ *program) {
				containsAll(t, large.sent[0], "Answered, in the thread after your question:", "Tidy.")
			}},
		{name: "a program's pod that starts again once its question for some is answered", branch: "tidy", state: agents.TaskWaiting, thread: ours,
			threads: map[uuid.UUID]*thread{ours: {chat: tidy, messages: []harness.ChatMessage{
				{ID: question, Author: "Scout", Task: 7, Body: "Main or tidy?", ReaderIDs: readerIDs},
				{ID: uuid.New(), Author: "Max", Body: "Lunch?", ReaderIDs: readerIDs[:1]},
				{ID: uuid.New(), Author: "Olivia", Body: "Tidy.", ReaderIDs: readerIDs}}}},
			entries: waiting, program: private, check: func(t *testing.T, _ *cobranch, _ *program) {
				containsAll(t, private.sent[0], "Answered, in the thread after your question:", "Tidy.")
				if strings.Contains(private.sent[0], "Lunch?") {
					t.Errorf("the program was sent %q, with a message for others", private.sent[0])
				}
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
	unanswered := func(p *program) func(*testing.T, *cobranch, *program) {
		return func(t *testing.T, c *cobranch, _ *program) {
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
			check: func(t *testing.T, c *cobranch, _ *program) {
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
			check: func(t *testing.T, c *cobranch, _ *program) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "turn", "state", "input")) {
					t.Errorf("the transcript's entries are %v, want the task left waiting", got)
				}
			}},
		// Nobody answered, and the chat's updates fail, as in an outage: the task must wait on, for its next pod to try again.
		{name: "a program's pod that starts again and can't follow the chat", branch: "tidy", state: agents.TaskWaiting, thread: ours,
			threads: map[uuid.UUID]*thread{ours: {chat: harness.Chat{Repo: "website", Branch: "tidy"}, messages: []harness.ChatMessage{
				{ID: question, Author: "Scout", Task: 7, Body: "Main or tidy?"}}}},
			entries: waiting, program: &program{resumed: true, rounds: [][]act{finishing()}}, wantErr: true,
			check: func(t *testing.T, c *cobranch, _ *program) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "turn", "state")) {
					t.Errorf("the transcript's entries are %v, want the task left waiting", got)
				}
			}},
		{name: "an empty question", branch: "tidy", turns: []harness.Turn{calling(call("a", "ask", `{"question":" "}`)), done},
			check: func(t *testing.T, c *cobranch, _ *program) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "turn", "result", "turn", "state")) {
					t.Errorf("the transcript's entries are %v", got)
				}
				resultAt(2, "ask failed: the message is empty", true)(t, c, nil, nil)
			}},
		{name: "a wait that fails", branch: "tidy", turns: []harness.Turn{calling(call("a", "ask", `{"question":"Main or tidy?"}`)), done},
			check: func(t *testing.T, c *cobranch, _ *program) {
				if got := c.kinds(); !slices.Equal(got, answered) {
					t.Fatalf("the transcript's entries are %v", got)
				}
				checkStates(t, c, "waiting", "running")
				resultAt(4, "ask failed: waiting for the chat's updates: no one answered", true)(t, c, nil, nil)
			}},
		{name: "a pod that stops while its task waits", branch: "tidy", turns: []harness.Turn{calling(call("a", "ask", `{"question":"Main or tidy?"}`)), done},
			waits: []wait{{stop: true}}, wantErr: true,
			check: func(t *testing.T, c *cobranch, _ *program) {
				if got := c.kinds(); !slices.Equal(got, kinds("input", "turn", "state")) {
					t.Errorf("the transcript's entries are %v", got)
				}
			}},
	}
}

// askedAndAnswered checks that the task asked in a thread it started, waited, and read only the answer to it.
func askedAndAnswered(t *testing.T, c *cobranch, p *program) {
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
	containsAll(t, p.session.Prompt, "ask there with ask")
}

// checkRanAgain checks that a task that waited when its pod started ran again only after the message with the answer.
func checkRanAgain(t *testing.T, c *cobranch) {
	t.Helper()
	checkStates(t, c, "waiting")
	if len(c.entries) < 5 || c.entries[3].Kind != agents.EntryInput || string(c.entries[4].Body) != `{"state":"running"}` {
		t.Errorf("the transcript's entries are %v, want the pod's first message and then the task running", c.kinds())
	}
}

// checkStates checks that the transcript's third and fourth entries move the task to those states.
func checkStates(t *testing.T, c *cobranch, states ...string) {
	t.Helper()
	for i, state := range states {
		if body := string(c.entries[2+i].Body); body != `{"state":"`+state+`"}` {
			t.Errorf("entry %d = %s, want the task %s", 3+i, body, state)
		}
	}
}
