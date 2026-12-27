package opencode_test

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync/atomic"
	"testing"

	"cobranch.dev/internal/adapters/models"
)

// TestThoughts reports what the model thought with the turn it thought it in, and has the provider sent it back with
// the conversation's next turn, as OpenCode sent it before anyone read it.
func TestThoughts(t *testing.T) {
	t.Parallel()
	plan := []answer{
		{thoughts: "The task is short.\n\nSay hello.", call: "task_echo", args: `{"say":"hello"}`},
		{call: "task_echo", args: `{"say":"again"}`},
		{thoughts: "Nothing is left.", text: "Done."},
	}
	b := newBed(t, func(a asked) answer { return plan[min(a.ResultCount, len(plan)-1)] })
	steps, _ := b.steps(t, session(&tool{name: "echo"}), "Do the task.")
	want := []string{"thinks The task is short.\n\nSay hello., calls echo", "result of echo", "calls echo", "result of echo",
		"thinks Nothing is left., says Done.", "idle"}
	if got := shown(steps); !slices.Equal(got, want) {
		t.Errorf("steps:\n got %q\nwant %q", got, want)
	}
	requests := b.model.requests()
	if last := requests[len(requests)-1].Thoughts; len(last) == 0 || last[0] != "The task is short.\n\nSay hello." {
		t.Errorf("the model is told it thought %q in its turns before", last)
	}
}

// thinkingProvider is a provider whose model thinks before it calls echo, and then before it says it is done.
type thinkingProvider struct {
	name, model string
	// can is what it says its model can do, and ask how each turn must ask for the model's thoughts then.
	can, ask string
	// turns are the data of the events each turn streams.
	turns [2][]string
	// want are the steps they come to, and sentBack what the second turn's request must hold of the first's thoughts.
	want, sentBack []string
}

var thinkingProviders = []thinkingProvider{
	{name: "anthropic", model: "task-model", can: `{"capabilities":{"thinking":{"types":{"adaptive":{"supported":true}}}}}`,
		ask:      `"thinking":{"type":"adaptive","display":"summarized"}`,
		want:     []string{"thinks Say hello., calls echo", "result of echo", "says Done.", "idle"},
		sentBack: []string{`"thinking":"Say hello."`, `"signature":"SIGNATURE-ONE"`, `"data":"ENCRYPTED"`},
		turns: [2][]string{{
			`{"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","model":"task-model","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":100,"output_tokens":1}}}`,
			`{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}`,
			`{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Say "}}`,
			`{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hello."}}`,
			`{"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"SIGNATURE-ONE"}}`,
			`{"type":"content_block_stop","index":0}`,
			`{"type":"content_block_start","index":1,"content_block":{"type":"redacted_thinking","data":"ENCRYPTED"}}`,
			`{"type":"content_block_stop","index":1}`,
			`{"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"toolu_1","name":"task_echo","input":{}}}`,
			`{"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\"say\":\"hello\"}"}}`,
			`{"type":"content_block_stop","index":2}`,
			`{"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":10}}`,
			`{"type":"message_stop"}`,
		}, {
			// It keeps these thoughts to itself: a signature, and no text.
			`{"type":"message_start","message":{"id":"msg_2","type":"message","role":"assistant","model":"task-model","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":100,"output_tokens":1}}}`,
			`{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}`,
			`{"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"SIGNATURE-TWO"}}`,
			`{"type":"content_block_stop","index":0}`,
			`{"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}`,
			`{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Done."}}`,
			`{"type":"content_block_stop","index":1}`,
			`{"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":10}}`,
			`{"type":"message_stop"}`,
		}}},
	{name: "google", model: "gemini-task-model", can: `{"thinking":true}`, ask: `"thinkingConfig":{"includeThoughts":true}`,
		want:     []string{"thinks Say hello., calls echo", "result of echo", "says Done.", "idle"},
		sentBack: []string{`"text":"Say hello."`, `"thought":true`, `"thoughtSignature":"U0lHTkFUVVJF"`},
		turns: [2][]string{{
			`{"candidates":[{"content":{"role":"model","parts":[{"text":"Say hello.","thought":true}]},"index":0}],"usageMetadata":{"promptTokenCount":100,"candidatesTokenCount":10,"totalTokenCount":110}}`,
			`{"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"task_echo","args":{"say":"hello"}},"thoughtSignature":"U0lHTkFUVVJF"}]},"finishReason":"STOP","index":0}],"usageMetadata":{"promptTokenCount":100,"candidatesTokenCount":10,"totalTokenCount":110}}`,
		}, {
			`{"candidates":[{"content":{"role":"model","parts":[{"text":"Done."}]},"finishReason":"STOP","index":0}],"usageMetadata":{"promptTokenCount":100,"candidatesTokenCount":10,"totalTokenCount":110}}`,
		}}},
}

// serve plays the provider: it says what its model can do, checks that each turn asks for the model's thoughts, and
// streams the first turn, or the last one, to a request that holds echo's result, which it keeps in second, and to one
// without tools, as a conversation's title is asked for.
func (p *thinkingProvider) serve(t *testing.T, second *atomic.Value) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			_, _ = io.WriteString(w, p.can) // a failed write fails the test's comparisons
			return
		}
		raw, _ := io.ReadAll(r.Body) // as above
		body := string(raw)
		if !strings.Contains(body, p.ask) {
			t.Errorf("a turn doesn't ask for the model's thoughts with %s: %s", p.ask, body)
		}
		turn := p.turns[1]
		if strings.Contains(body, "echo ran") {
			second.Store(body)
		} else if strings.Contains(body, "task_echo") {
			turn = p.turns[0]
		}
		w.Header().Set("Content-Type", "text/event-stream")
		for _, data := range turn {
			var event struct {
				Type string `json:"type"`
			}
			_ = json.Unmarshal([]byte(data), &event) // Google's events have no type
			_, _ = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event.Type, data)
		}
	})
}

// TestThoughtsOfProviders does what TestThoughts does with the providers that tell what their models think only when
// asked, and sign or encrypt it: every turn asks, only what a person can read is reported, and all of it goes back.
func TestThoughtsOfProviders(t *testing.T) {
	t.Parallel()
	for _, p := range thinkingProviders {
		t.Run(p.name, func(t *testing.T) {
			t.Parallel()
			var second atomic.Value
			b := newBedOn(t, p.name, p.model, models.DefaultMaxTokens, p.serve(t, &second))
			steps, _ := b.steps(t, session(&tool{name: "echo"}), "Do the task.")
			if got := shown(steps); !slices.Equal(got, p.want) {
				t.Errorf("steps:\n got %q\nwant %q", got, p.want)
			}
			body, _ := second.Load().(string) // none came: every part below is missing
			for _, part := range p.sentBack {
				if !strings.Contains(body, part) {
					t.Errorf("the second turn's request doesn't hold %s of the first's thoughts: %s", part, body)
				}
			}
		})
	}
}

// TestThinkingBudget lowers the budget of a model that thinks only within one to half of what a turn may write: OpenCode
// does it, and Anthropic refuses a budget that leaves the turn nothing.
func TestThinkingBudget(t *testing.T) {
	t.Parallel()
	p := thinkingProviders[0]
	p.can = `{"capabilities":{"thinking":{"types":{"enabled":{"supported":true}}}}}`
	for maxTokens, budget := range map[int]int{8192: 4096, 4096: 2048} {
		t.Run(fmt.Sprint(maxTokens), func(t *testing.T) {
			t.Parallel()
			p := p
			p.ask = fmt.Sprintf(`"thinking":{"type":"enabled","budget_tokens":%d}`, budget)
			b := newBedOn(t, p.name, p.model, maxTokens, p.serve(t, &atomic.Value{}))
			steps, _ := b.steps(t, session(&tool{name: "echo"}), "Do the task.")
			if got := shown(steps); !slices.Equal(got, p.want) {
				t.Errorf("steps:\n got %q\nwant %q", got, p.want)
			}
		})
	}
}
