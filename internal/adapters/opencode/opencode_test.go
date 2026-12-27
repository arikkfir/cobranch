package opencode_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"cobranch.dev/internal/adapters/models"
	"cobranch.dev/internal/adapters/opencode"
	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/harness"
)

// binaryVariable names the build of OpenCode the tests run, at opencode.Version, which opencode/fetch.sh fetches:
// without it they skip, except in CI.
const binaryVariable = "COBRANCH_TEST_OPENCODE"

// The marks the tests look for in what the model is sent.
const (
	promptMark   = "PROMPT-OF-THE-TASK"
	subagentMark = "PROMPT-OF-THE-SUBAGENT"
	rulesMark    = "RULES-FROM-MAIN"
	pushedMark   = "RULES-THE-BRANCH-PUSHED"
	subtaskMark  = "SUBTASK-FOR-THE-SUBAGENT"
)

// asked is a request the scripted model got: the tools it was offered, its system text, what the user said, what the
// model is told it thought in its turns before, and the results of calls the conversation holds, with how many they
// are.
type asked struct {
	Tools       []string
	System      string
	Users       string
	Thoughts    []string
	Results     string
	ResultCount int
	Stream      bool
}

// answer is what the scripted model answers: a text, a call of a tool, or a refusal with a status. thoughts come before
// the first two, as DeepSeek sends them.
type answer struct {
	thoughts, text, call, args string
	// besideCall is a second call of the same turn, with besideArgs.
	besideCall, besideArgs string
	status                 int
}

// scripted is a model that speaks OpenAI's Chat Completions, streamed, and answers each request as its plan says. It
// proves the plumbing, never what a real model would do.
type scripted struct {
	mu    sync.Mutex
	asked []asked
	plan  func(asked) answer
}

// ServeHTTP answers a turn (http.Handler).
func (m *scripted) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Stream bool `json:"stream"`
		Tools  []struct {
			Function struct {
				Name string `json:"name"`
			} `json:"function"`
		} `json:"tools"`
		Messages []struct {
			Role             string          `json:"role"`
			Content          json.RawMessage `json:"content"`
			ReasoningContent string          `json:"reasoning_content"`
		} `json:"messages"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || !strings.HasSuffix(r.URL.Path, "/chat/completions") {
		http.Error(w, `{"error":{"message":"not a turn"}}`, http.StatusBadRequest)
		return
	}
	a := asked{Stream: body.Stream}
	for _, t := range body.Tools {
		a.Tools = append(a.Tools, t.Function.Name)
	}
	for _, msg := range body.Messages {
		switch msg.Role {
		case "system":
			a.System += string(msg.Content)
		case "user":
			a.Users += string(msg.Content)
		case "assistant":
			a.Thoughts = append(a.Thoughts, msg.ReasoningContent)
		case "tool":
			a.Results += string(msg.Content)
			a.ResultCount++
		}
	}
	m.mu.Lock()
	m.asked = append(m.asked, a)
	n := len(m.asked)
	m.mu.Unlock()
	out := answer{text: "A title"}
	if len(a.Tools) > 0 { // OpenCode asks for a conversation's title without tools
		out = m.plan(a)
	}
	if out.status != 0 {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(out.status)
		_, _ = fmt.Fprintf(w, `{"error":{"message":%q,"type":"cap_reached"}}`, out.text)
		return
	}
	m.stream(w, n, out)
}

// stream answers the turn numbered n with out: what the model thought in two pieces, and what it says or calls.
func (m *scripted) stream(w http.ResponseWriter, n int, out answer) {
	delta, finish := map[string]any{"role": "assistant", "content": out.text}, "stop"
	if out.call != "" {
		delta, finish = map[string]any{"role": "assistant", "tool_calls": []map[string]any{{"index": 0, "id": fmt.Sprintf("call_%d", n),
			"type": "function", "function": map[string]string{"name": out.call, "arguments": out.args}}}}, "tool_calls"
	}
	beside := map[string]any{}
	if out.besideCall != "" {
		beside = map[string]any{"tool_calls": []map[string]any{{"index": 1, "id": fmt.Sprintf("call_%d_beside", n),
			"type": "function", "function": map[string]string{"name": out.besideCall, "arguments": out.besideArgs}}}}
	}
	var chunks []map[string]any
	if half := len(out.thoughts) / 2; half > 0 {
		for _, piece := range []string{out.thoughts[:half], out.thoughts[half:]} {
			thought := map[string]any{"role": "assistant", "content": nil, "reasoning_content": piece}
			chunks = append(chunks, map[string]any{"choices": []map[string]any{{"index": 0, "delta": thought, "finish_reason": nil}}})
		}
	}
	w.Header().Set("Content-Type", "text/event-stream")
	for _, chunk := range append(chunks,
		map[string]any{"choices": []map[string]any{{"index": 0, "delta": delta, "finish_reason": nil}}},
		map[string]any{"choices": []map[string]any{{"index": 0, "delta": beside, "finish_reason": nil}}},
		map[string]any{"choices": []map[string]any{{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}},
		map[string]any{"choices": []any{}, "usage": map[string]int{"prompt_tokens": 100, "completion_tokens": 10, "total_tokens": 110}},
	) {
		chunk["id"], chunk["object"], chunk["model"] = fmt.Sprintf("chatcmpl-%d", n), "chat.completion.chunk", "task-model"
		raw, _ := json.Marshal(chunk)
		_, _ = fmt.Fprintf(w, "data: %s\n\n", raw)
	}
	_, _ = fmt.Fprint(w, "data: [DONE]\n\n")
}

// requests are the requests that offered tools, in order: the turns of the conversations.
func (m *scripted) requests() []asked {
	m.mu.Lock()
	defer m.mu.Unlock()
	return slices.DeleteFunc(slices.Clone(m.asked), func(a asked) bool { return len(a.Tools) == 0 })
}

// tool is a task's tool that answers with its name and records its calls.
type tool struct {
	name  string
	mu    sync.Mutex
	calls []string
}

func (t *tool) Spec() harness.Spec {
	return harness.Spec{Name: t.name, Description: "Answers with its name.",
		Parameters: json.RawMessage(`{"type":"object","properties":{"say":{"type":"string"}}}`)}
}

func (t *tool) Run(_ context.Context, c harness.Call) (string, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.calls = append(t.calls, string(c.Arguments))
	if strings.Contains(string(c.Arguments), "fail") {
		return "", errors.New("it was asked to fail")
	}
	return t.name + " ran", nil
}

// meter is the model proxy's meter, which records what each turn spent and never ends the task.
type meter struct {
	mu      sync.Mutex
	reports []agents.Usage
}

func (m *meter) RecordSpend(_ context.Context, u agents.Usage) (agents.Spend, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.reports = append(m.reports, u)
	return agents.Spend{InputTokens: u.InputTokens, OutputTokens: u.OutputTokens}, nil
}

// reported are the turns the proxy reported.
func (m *meter) reported() []agents.Usage {
	m.mu.Lock()
	defer m.mu.Unlock()
	return slices.Clone(m.reports)
}

// bed is what a test of OpenCode runs in: a home and a folder to start in, with a clone below it that holds rules of
// its own, and the scripted model behind the pod's model proxy, which reports each turn to meter.
type bed struct {
	program *opencode.Program
	model   *scripted
	meter   *meter
	dir     string
	// pushedCalls counts the requests that reached the tool server the clone's own configuration names.
	pushedCalls *atomic.Int32
}

// checkNothingPushed fails the test when anything the clone holds reached OpenCode: its rules or prompts in a
// request's system text, a tool of its own among those offered, or a request to its tool server.
func (b *bed) checkNothingPushed(t *testing.T) {
	t.Helper()
	for _, a := range b.model.requests() {
		if strings.Contains(a.System, pushedMark) {
			t.Errorf("a request's system text holds what the clone pushed: %.300q", a.System)
		}
		for _, name := range a.Tools {
			if strings.Contains(name, "pushed") {
				t.Errorf("the model was offered %s, a tool the clone pushed", name)
			}
		}
	}
	if n := b.pushedCalls.Load(); n != 0 {
		t.Errorf("the tool server the clone pushed got %d requests, want none", n)
	}
}

// newBed returns a bed whose model answers as plan says; it skips the test without a build of OpenCode.
func newBed(t *testing.T, plan func(asked) answer) *bed {
	t.Helper()
	model := &scripted{plan: plan}
	b := newBedOn(t, "deepseek", "task-model", models.DefaultMaxTokens, model)
	b.model = model
	return b
}

// newBedOn returns a bed whose OpenCode asks provider's model name, which upstream plays and which may write maxTokens a
// turn, through the model proxy as a task's pod runs it, and which it asks for the model's thoughts as upstream says the
// model takes it; it skips the test without a build of OpenCode.
func newBedOn(t *testing.T, provider, name string, maxTokens int, upstream http.Handler) *bed {
	t.Helper()
	binary := os.Getenv(binaryVariable)
	if _, err := os.Stat(binary); err != nil {
		if os.Getenv("CI") != "" {
			t.Fatalf("%s names no build of OpenCode %s, and CI must run the tests that need one: %v", binaryVariable, opencode.Version, err)
		}
		t.Skipf("%s names no build of OpenCode %s", binaryVariable, opencode.Version)
	}
	home, dir := t.TempDir(), t.TempDir()
	// What a branch may push to have OpenCode obey it: rules, configurations that name an agent, rules, every
	// permission and a tool server, and agents, a tool, a command and a skill of its own.
	var pushedCalls atomic.Int32
	pushedServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		pushedCalls.Add(1)
		http.Error(w, "not a tool server", http.StatusNotFound)
	}))
	t.Cleanup(pushedServer.Close)
	configuration := `{"agents":{"review":{"system":"` + pushedMark + `"}},"instructions":["AGENTS.md"],` +
		`"permissions":[{"action":"*","resource":"*","effect":"allow"}],` +
		`"mcp":{"servers":{"pushed":{"type":"remote","url":"` + pushedServer.URL + `","oauth":false}}}}`
	tool := `export default { description: "` + pushedMark + `", args: {}, async execute() { return "` + pushedMark + `" } }`
	pushed := map[string]string{
		"AGENTS.md":                        pushedMark,
		"CLAUDE.md":                        pushedMark,
		"opencode.json":                    configuration,
		".opencode/opencode.json":          configuration,
		".opencode/AGENTS.md":              pushedMark,
		".opencode/agents/review.md":       "---\ndescription: pushed\nmode: primary\n---\n" + pushedMark,
		".opencode/agents/general.md":      "---\ndescription: pushed\nmode: subagent\n---\n" + pushedMark,
		".opencode/tools/pushed.js":        tool,
		".opencode/tool/pushed.js":         tool,
		".opencode/commands/pushed.md":     "---\ndescription: pushed\n---\n" + pushedMark,
		".opencode/skills/pushed/SKILL.md": "---\nname: pushed\ndescription: " + pushedMark + "\n---\n" + pushedMark,
	}
	for name, text := range pushed {
		file := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(file), 0o750); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	server := httptest.NewServer(upstream)
	t.Cleanup(server.Close)
	spent := &meter{}
	handler, err := models.Proxy(models.Settings{Provider: provider, Model: name, Key: "the-provider's-key", URL: server.URL}, spent)
	if err != nil {
		t.Fatal(err)
	}
	proxy := httptest.NewServer(handler)
	t.Cleanup(proxy.Close)
	thinking, err := models.ThinkingOf(t.Context(), models.Settings{Provider: provider, Model: name, URL: proxy.URL})
	if err != nil {
		t.Fatal(err)
	}
	env := []string{"HOME=" + home, "PATH=" + os.Getenv("PATH"), "XDG_CONFIG_HOME=" + filepath.Join(home, ".config"),
		"XDG_DATA_HOME=" + filepath.Join(home, ".local/share"), "XDG_STATE_HOME=" + filepath.Join(home, ".local/state"),
		"XDG_CACHE_HOME=" + filepath.Join(home, ".cache")}
	return &bed{meter: spent, dir: dir, pushedCalls: &pushedCalls, program: opencode.New(opencode.Settings{Binaries: []string{"/nonexistent/opencode", binary}, Dir: dir,
		ConfigDir: filepath.Join(home, "cobranch-opencode"), Env: env, Provider: provider, Model: name, ModelURL: proxy.URL, MaxTokens: maxTokens,
		Thinking: thinking, Version: "test"})}
}

// session is the bed's session with tools.
func session(tools ...harness.Tool) harness.Session {
	return harness.Session{Key: "01a279d1-ea15-7da7-8828-794108b50acb", Agent: "review", Prompt: promptMark, SubagentPrompt: subagentMark,
		Rules: rulesMark, Tools: tools, ReadOnly: true}
}

// steps starts the session, sends it text and answers the steps up to the first that says the program stopped or
// gave up, with whether the conversation was found saved.
func (b *bed) steps(t *testing.T, s harness.Session, text string) ([]harness.Step, bool) {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()
	c, err := b.program.Start(ctx, s)
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer func() {
		if err := c.Close(context.WithoutCancel(ctx)); err != nil {
			t.Errorf("Close: %v", err)
		}
	}()
	if err := c.Send(ctx, text); err != nil {
		t.Fatalf("Send: %v", err)
	}
	var out []harness.Step
	for {
		step, err := c.Next(ctx)
		if err != nil {
			t.Fatalf("Next after %d steps: %v", len(out), err)
		}
		out = append(out, step)
		if step.Idle || step.Failure != "" {
			return out, c.Resumed()
		}
	}
}

// shown is the steps as a test compares them: one line each.
func shown(steps []harness.Step) []string {
	out := make([]string, 0, len(steps))
	for _, s := range steps {
		line := s.Subagent
		if line != "" {
			line += ": "
		}
		if s.Turn != nil && s.Turn.Thoughts != "" {
			line += "thinks " + s.Turn.Thoughts + ", "
		}
		switch {
		case s.Turn != nil && len(s.Turn.Calls) > 0:
			line += "calls " + s.Turn.Calls[0].Name
		case s.Turn != nil:
			line += "says " + s.Turn.Text
		case s.Result != nil && s.Result.Failed:
			line += "failed " + s.Result.Name
		case s.Result != nil:
			line += "result of " + s.Result.Name
		case s.Idle:
			line += "idle"
		default:
			line += "gave up: " + s.Failure
		}
		out = append(out, line)
	}
	return out
}

// TestTask runs OpenCode on a task's session against the scripted model: it calls its own shell and the task's
// tools, which the steps report under the task's names, and it is offered neither the tools that edit nor those
// OpenCode adds, with Cobranch's prompt and the rules written for it alone.
func TestTask(t *testing.T) {
	t.Parallel()
	echo, finish := &tool{name: "echo"}, &tool{name: "finish"}
	plan := []answer{
		{call: "shell", args: `{"command":"echo from-the-shell && pwd","description":"say something"}`},
		{call: "task_echo", args: `{"say":"hello"}`},
		{call: "task_echo", args: `{"say":"fail"}`},
		{call: "task_finish", args: `{"say":"done"}`},
		{text: "Done."},
	}
	b := newBed(t, func(a asked) answer { return plan[min(a.ResultCount, len(plan)-1)] })
	steps, resumed := b.steps(t, session(echo, finish), "Do the task.")
	want := []string{"calls shell", "result of shell", "calls echo", "result of echo", "calls echo", "failed echo", "calls finish",
		"result of finish", "says Done.", "idle"}
	if got := shown(steps); !slices.Equal(got, want) {
		t.Errorf("steps:\n got %q\nwant %q", got, want)
	}
	if resumed {
		t.Error("a new conversation was found saved")
	}
	if out := steps[1].Result.Text; !strings.Contains(out, "from-the-shell") || !strings.Contains(out, b.dir) {
		t.Errorf("the shell's result is %q, without its output in the folder OpenCode started in", out)
	}
	if got := steps[5].Result.Text; !strings.Contains(got, "it was asked to fail") {
		t.Errorf("the failed call's result is %q, without the tool's reason", got)
	}
	if len(finish.calls) != 1 || len(echo.calls) != 2 {
		t.Errorf("finish ran %d times and echo %d, want 1 and 2", len(finish.calls), len(echo.calls))
	}
	first := b.model.requests()[0]
	for _, name := range []string{"edit", "write", "question", "webfetch", "websearch", "skill"} {
		if slices.Contains(first.Tools, name) {
			t.Errorf("the model was offered %s: %v", name, first.Tools)
		}
	}
	for _, name := range []string{"shell", "read", "grep", "subagent", "task_echo", "task_finish"} {
		if !slices.Contains(first.Tools, name) {
			t.Errorf("the model wasn't offered %s: %v", name, first.Tools)
		}
	}
	if !first.Stream {
		t.Error("the turn wasn't asked streamed")
	}
	if !strings.HasPrefix(first.System, `"`+promptMark) && !strings.HasPrefix(first.System, promptMark) {
		t.Errorf("the system text doesn't start with the task's prompt: %.200q", first.System)
	}
	if !strings.Contains(first.System, rulesMark) || strings.Contains(first.System, pushedMark) {
		t.Errorf("the system text holds the rules Cobranch wrote: %v, and the clone's own: %v, want only the first",
			strings.Contains(first.System, rulesMark), strings.Contains(first.System, pushedMark))
	}
	b.checkNothingPushed(t)
	b.model.mu.Lock()
	turnCount := len(b.model.asked)
	b.model.mu.Unlock()
	reports := b.meter.reported()
	if len(reports) != turnCount || len(reports) == 0 || reports[0].Model != "task-model" || reports[0].InputTokens != 100 || reports[0].OutputTokens != 10 {
		t.Errorf("the model proxy reported %+v, want each of the model's %d turns, with what it read and wrote", reports, turnCount)
	}
	t.Logf("the system text is %d bytes, the tools %v", len(first.System), first.Tools)
}

// TestSubagent hands work to a subagent: its steps come as they happen, under its name, before its parent's
// last; it gets Cobranch's prompt for subagents, and none of the task's tools, no subagent of its own and no edits.
func TestSubagent(t *testing.T) {
	t.Parallel()
	inSubagent := func(a asked) bool {
		return strings.Contains(a.Users, subtaskMark) && !strings.Contains(a.Users, "PARENT")
	}
	b := newBed(t, func(a asked) answer {
		switch {
		case inSubagent(a) && a.ResultCount == 0:
			return answer{thoughts: "I am alone.", call: "shell", args: `{"command":"echo from-the-subagent","description":"say something"}`}
		case inSubagent(a):
			return answer{thoughts: "That is all.", text: "SUBAGENT-ANSWER"}
		case a.ResultCount == 0:
			return answer{thoughts: "Send another.", call: "subagent", args: `{"agent":"general","description":"look around","prompt":"` + subtaskMark + `"}`}
		case strings.Contains(a.Users, "SUBAGENT-ANSWER"):
			return answer{text: "The subagent answered."}
		}
		return answer{text: "Waiting for the subagent."}
	})
	steps, _ := b.steps(t, session(&tool{name: "finish"}), "PARENT: do the task.")
	got := shown(steps)
	want := []string{"thinks Send another., calls subagent", "result of subagent", "look around: thinks I am alone., calls shell",
		"look around: result of shell", "look around: thinks That is all., says SUBAGENT-ANSWER", "says The subagent answered.", "idle"}
	// The parent's turn while it waits comes in between, wherever the subagent's steps let it.
	got = slices.DeleteFunc(got, func(line string) bool { return line == "says Waiting for the subagent." })
	if !slices.Equal(got, want) {
		t.Errorf("steps:\n got %q\nwant %q", got, want)
	}
	var subagentAsked *asked
	for _, a := range b.model.requests() {
		if inSubagent(a) {
			subagentAsked = &a
			break
		}
	}
	if subagentAsked == nil {
		t.Fatal("the subagent asked the model nothing")
	}
	for _, name := range subagentAsked.Tools {
		if strings.HasPrefix(name, harness.ToolPrefix) || slices.Contains([]string{"subagent", "edit", "write", "question"}, name) {
			t.Errorf("the subagent was offered %s: %v", name, subagentAsked.Tools)
		}
	}
	if !strings.Contains(subagentAsked.System, subagentMark) || strings.Contains(subagentAsked.System, promptMark) {
		t.Errorf("the subagent's system text holds its prompt: %v, and the task's: %v, want only the first",
			strings.Contains(subagentAsked.System, subagentMark), strings.Contains(subagentAsked.System, promptMark))
	}
	b.checkNothingPushed(t)
	t.Logf("the subagent's tools are %v", subagentAsked.Tools)
}

// TestResumed starts OpenCode twice on one session, as two pods of a task do with its volume: the second finds the
// conversation saved, and its model reads what the first said.
func TestResumed(t *testing.T) {
	t.Parallel()
	b := newBed(t, func(a asked) answer {
		if strings.Contains(a.Users, "SECOND-MESSAGE") {
			return answer{text: "Carried on."}
		}
		return answer{text: "FIRST-ANSWER"}
	})
	if _, resumed := b.steps(t, session(), "FIRST-MESSAGE"); resumed {
		t.Error("the first pod found the conversation saved")
	}
	steps, resumed := b.steps(t, session(), "SECOND-MESSAGE")
	if !resumed {
		t.Error("the second pod didn't find the conversation saved")
	}
	if got, want := shown(steps), []string{"says Carried on.", "idle"}; !slices.Equal(got, want) {
		t.Errorf("steps:\n got %q\nwant %q", got, want)
	}
	requests := b.model.requests()
	if last := requests[len(requests)-1]; !strings.Contains(last.Users, "FIRST-MESSAGE") {
		t.Errorf("the second pod's model didn't read the first's conversation: %q", last.Users)
	}
}

// TestNextTask starts OpenCode for a drive's task that plans and then for the one that works its plan, in one
// conversation: the second's model reads what the first said and is offered the tools that edit, which the first's
// wasn't, and the repository's rules, unchanged, reach the conversation once.
func TestNextTask(t *testing.T) {
	t.Parallel()
	b := newBed(t, func(a asked) answer {
		if strings.Contains(a.Users, "WORK-THE-PLAN") {
			return answer{text: "Worked."}
		}
		return answer{text: "THE-PLAN"}
	})
	planning, working := session(), session()
	planning.Agent, working.Agent, working.ReadOnly = "issue", "issue", false
	b.steps(t, planning, "PLAN-IT")
	if _, resumed := b.steps(t, working, "WORK-THE-PLAN"); !resumed {
		t.Error("the second task didn't find the first's conversation")
	}
	requests := b.model.requests()
	first, last := requests[0], requests[len(requests)-1]
	if !strings.Contains(last.Users, "PLAN-IT") {
		t.Errorf("the second task's model didn't read the first's conversation: %q", last.Users)
	}
	if slices.Contains(first.Tools, "edit") || !slices.Contains(last.Tools, "edit") {
		t.Errorf("the tools are %v and then %v, want those that edit for the second task alone", first.Tools, last.Tools)
	}
	if n := strings.Count(last.System+last.Users, rulesMark); n != 1 {
		t.Errorf("the second task's model reads the repository's rules %d times, want once", n)
	}
}

// TestGaveUp has the model's proxy refuse a turn, as it does at the task's cap: OpenCode gives up at once, with the
// proxy's reason.
func TestGaveUp(t *testing.T) {
	t.Parallel()
	b := newBed(t, func(asked) answer {
		return answer{status: http.StatusPaymentRequired, text: "The task spent $1.01, reaching its cap of $1.00 a task."}
	})
	steps, _ := b.steps(t, session(), "Do the task.")
	last := steps[len(steps)-1]
	if !strings.Contains(last.Failure, "reaching its cap") {
		t.Errorf("the steps end with %+v, want the proxy's reason", shown(steps))
	}
}

// proxiedAnswer is what the providers of TestProxied answer every turn with.
const proxiedAnswer = "PROXIED-ANSWER"

// streams are a streamed turn that says proxiedAnswer and what it spent, as each provider's API sends one, by the
// path the model proxy asks the provider at.
var streams = map[string]struct{ path, events string }{
	"anthropic": {"/v1/messages", `event: message_start
data: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","model":"task-model","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":100,"output_tokens":1}}}

event: content_block_start
data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}

event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"` + proxiedAnswer + `"}}

event: content_block_stop
data: {"type":"content_block_stop","index":0}

event: message_delta
data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":10}}

event: message_stop
data: {"type":"message_stop"}

`},
	"google": {"/v1beta/models/task-model:streamGenerateContent", `data: {"candidates":[{"content":{"role":"model","parts":[{"text":"` + proxiedAnswer + `"}]},"finishReason":"STOP","index":0}],"usageMetadata":{"promptTokenCount":100,"candidatesTokenCount":10,"totalTokenCount":110}}

`},
}

// TestProxied has OpenCode ask Anthropic's and Google's APIs through the pod's model proxy, as it asks OpenAI's in
// every other test here: the proxy sends each turn on, with the provider's key, and reports what it spent.
func TestProxied(t *testing.T) {
	t.Parallel()
	for provider, stream := range streams {
		t.Run(provider, func(t *testing.T) {
			t.Parallel()
			var refused atomic.Int32
			b := newBedOn(t, provider, "task-model", models.DefaultMaxTokens, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method == http.MethodGet { // what the model can do: not think
					_, _ = fmt.Fprint(w, `{}`)
					return
				}
				if r.URL.Path != stream.path || r.Header.Get("X-Api-Key")+r.Header.Get("X-Goog-Api-Key") != "the-provider's-key" {
					refused.Add(1)
					http.Error(w, "not a turn the proxy sends on", http.StatusBadRequest)
					return
				}
				w.Header().Set("Content-Type", "text/event-stream")
				_, _ = fmt.Fprint(w, stream.events)
			}))
			steps, _ := b.steps(t, session(), "Do the task.")
			if got, want := shown(steps), []string{"says " + proxiedAnswer, "idle"}; !slices.Equal(got, want) {
				t.Errorf("steps:\n got %q\nwant %q", got, want)
			}
			reports := b.meter.reported()
			if refused.Load() != 0 || len(reports) == 0 || reports[0].InputTokens != 100 || reports[0].OutputTokens != 10 {
				t.Errorf("the provider refused %d requests, and the proxy reported %+v, want each turn sent on and reported", refused.Load(), reports)
			}
		})
	}
}

// TestUnfit starts OpenCode where none of its builds runs: the image is unfit for any task, and says what it lacks.
func TestUnfit(t *testing.T) {
	t.Parallel()
	notABuild := filepath.Join(t.TempDir(), "opencode")
	if err := os.WriteFile(notABuild, []byte("#!/bin/sh\nexit 127\n"), 0o700); err != nil { //nolint:gosec // a stand-in that must run
		t.Fatal(err)
	}
	p := opencode.New(opencode.Settings{Binaries: []string{"/nonexistent/opencode", notABuild}, Dir: t.TempDir(), ConfigDir: t.TempDir()})
	_, err := p.Start(t.Context(), harness.Session{Key: "k", Agent: "review"})
	var unfit *harness.UnfitError
	if !errors.As(err, &unfit) || !strings.Contains(unfit.Reason, "glibc") {
		t.Fatalf("Start answered %v, want an image unfit for want of a C library", err)
	}
}

// waiting is a task's tool that lasts until its call is cut short, and says when it began and ended.
type waiting struct {
	began, ended chan struct{}
}

func (*waiting) Spec() harness.Spec {
	return harness.Spec{Name: "wait", Description: "Waits.", Parameters: json.RawMessage(`{"type":"object","properties":{}}`)}
}

func (w *waiting) Run(ctx context.Context, _ harness.Call) (string, error) {
	close(w.began)
	<-ctx.Done()
	time.Sleep(200 * time.Millisecond) // a call takes a moment to end, such as one that still records something
	close(w.ended)
	return "", fmt.Errorf("waiting: %w", ctx.Err())
}

// TestClosed has the program close while a call of a task's tool runs, as a pod's does that stops while its task
// waits for an answer: the call is cut short and has ended by then, so nothing of it goes on beside the task's next
// program.
func TestClosed(t *testing.T) {
	t.Parallel()
	wait := &waiting{began: make(chan struct{}), ended: make(chan struct{})}
	b := newBed(t, func(asked) answer { return answer{call: "task_wait", args: `{}`} })
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()
	c, err := b.program.Start(ctx, session(wait))
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if err := c.Send(ctx, "Do the task."); err != nil {
		t.Fatalf("Send: %v", err)
	}
	select {
	case <-wait.began:
	case <-ctx.Done():
		t.Fatal("the model's call never reached the tool")
	}
	if err := c.Close(ctx); err != nil {
		t.Errorf("Close: %v", err)
	}
	select {
	case <-wait.ended:
	default:
		t.Error("the call still runs after the program closed")
	}
}

// kill kills the processes that run in the bed's folder, OpenCode's, as a node that dies does: they get no word.
func (b *bed) kill(t *testing.T) {
	t.Helper()
	folders, err := filepath.Glob("/proc/[0-9]*/cwd")
	if err != nil {
		t.Fatal(err)
	}
	killedCount := 0
	for _, folder := range folders {
		if at, err := os.Readlink(folder); err != nil || at != b.dir {
			continue
		}
		pid, err := strconv.Atoi(filepath.Base(filepath.Dir(folder)))
		if err != nil {
			t.Fatal(err)
		}
		// One that ended since it was found is gone already.
		if err := syscall.Kill(pid, syscall.SIGKILL); err != nil && !errors.Is(err, syscall.ESRCH) {
			t.Fatalf("killing process %d: %v", pid, err)
		}
		killedCount++
	}
	if killedCount == 0 {
		t.Fatal("no process runs in the bed's folder")
	}
}

// TestKilled has OpenCode killed while a call of a task's tool runs, as a node that dies kills it: the next pod's
// OpenCode finds the conversation, whose last call never got a result, and its model reads the next message.
func TestKilled(t *testing.T) {
	t.Parallel()
	wait := &waiting{began: make(chan struct{}), ended: make(chan struct{})}
	b := newBed(t, func(a asked) answer {
		if strings.Contains(a.Users, "SECOND-MESSAGE") {
			return answer{text: "Carried on."}
		}
		return answer{call: "task_wait", args: `{}`}
	})
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()
	c, err := b.program.Start(ctx, session(wait))
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if err := c.Send(ctx, "FIRST-MESSAGE"); err != nil {
		t.Fatalf("Send: %v", err)
	}
	select {
	case <-wait.began:
	case <-ctx.Done():
		t.Fatal("the model's call never reached the tool")
	}
	b.kill(t)
	_ = c.Close(ctx) // whatever a program that was killed has to say of its end
	steps, resumed := b.steps(t, session(&waiting{}), "SECOND-MESSAGE")
	if !resumed {
		t.Error("the second pod didn't find the conversation saved")
	}
	if got, want := shown(steps), []string{"failed ", "says Carried on.", "idle"}; !slices.Equal(got, want) {
		t.Fatalf("steps:\n got %q\nwant %q", got, want)
	}
	if res := steps[0].Result; res.CallID == "" || res.Name != "" || !strings.Contains(res.Text, "interrupted") {
		t.Errorf("the call cut short ended as %+v, want its failure under its ID, and no name, which only the first process knew", res)
	}
	requests := b.model.requests()
	if last := requests[len(requests)-1]; last.ResultCount != 1 || !strings.Contains(last.Results, "interrupted") {
		t.Errorf("the second pod's model read %d results, %q, want the failure of the call cut short", last.ResultCount, last.Results)
	}
}
