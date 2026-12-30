package models

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/codes"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/agents"
)

func TestProviders(t *testing.T) {
	// A provider's name is a row's key in model_providers, which takes these alone.
	name := regexp.MustCompile(`^[a-z][a-z0-9-]{0,39}$`)
	got := Providers()
	if !slices.IsSorted(got) || len(slices.Compact(slices.Clone(got))) != len(got) {
		t.Errorf("Providers() = %v, want them sorted and each once", got)
	}
	for _, p := range got {
		if !name.MatchString(p) {
			t.Errorf("Providers() names %q, which model_providers refuses", p)
		}
	}
}

// asked is a question as the tests ask it.
var asked = question{system: "Be brief.", prompt: "Go."}

func TestAsk(t *testing.T) {
	tt := []struct {
		provider, wantPath string
		wantHeader         [2]string
		wantBody, answer   string
	}{
		{provider: "anthropic", wantPath: "/v1/messages", wantHeader: [2]string{"x-api-key", "test-key"},
			wantBody: `{"model":"test-model","max_tokens":8192,"system":"Be brief.","messages":[{"role":"user","content":"Go."}]}`,
			answer: `{"content":[{"type":"thinking","thinking":"Weighing it.","signature":"sig"},{"type":"redacted_thinking","data":"encrypted"},{"type":"text","text":"Done."}],
				"stop_reason":"end_turn","usage":{"input_tokens":12,"output_tokens":3}}`},
		{provider: "openai", wantPath: "/chat/completions", wantHeader: [2]string{"Authorization", "Bearer test-key"},
			wantBody: `{"model":"test-model","messages":[{"role":"system","content":"Be brief."},{"role":"user","content":"Go."}]}`,
			answer: `{"choices":[{"message":{"role":"assistant","content":"Done.","reasoning_content":"Weighing it."},"finish_reason":"stop"}],
				"usage":{"prompt_tokens":12,"completion_tokens":3}}`},
		{provider: "google", wantPath: "/v1beta/models/test-model:generateContent", wantHeader: [2]string{"x-goog-api-key", "test-key"},
			wantBody: `{"systemInstruction":{"parts":[{"text":"Be brief."}]},"contents":[{"role":"user","parts":[{"text":"Go."}]}],"generationConfig":{"maxOutputTokens":8192}}`,
			answer: `{"candidates":[{"content":{"role":"model","parts":[{"text":"Weighing it.","thought":true},{"text":"Do"},{"text":"ne."}]},"finishReason":"STOP"}],
				"usageMetadata":{"promptTokenCount":12,"candidatesTokenCount":3,"totalTokenCount":15}}`},
	}
	for _, tc := range tt {
		t.Run(tc.provider, func(t *testing.T) {
			t.Parallel()
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				body, _ := io.ReadAll(r.Body) // a failed read fails the comparison below
				if r.Method != http.MethodPost || r.URL.Path != tc.wantPath || r.Header.Get(tc.wantHeader[0]) != tc.wantHeader[1] || !sameJSON(t, body, tc.wantBody) {
					t.Errorf("%s %s with %s: %q sent %s", r.Method, r.URL.Path, tc.wantHeader[0], r.Header.Get(tc.wantHeader[0]), body)
				}
				_, _ = io.WriteString(w, tc.answer) // the test fails on what is read of it
			}))
			defer srv.Close()
			got, u, err := ask(context.Background(), Settings{Provider: tc.provider, Model: "test-model", Key: "test-key", URL: srv.URL + "/"}, asked)
			if err != nil || got != "Done." || u != (agents.Usage{Model: "test-model", InputTokens: 12, OutputTokens: 3}) {
				t.Errorf("ask() = %q, %+v, %v; want Done., with 12 tokens read and 3 written", got, u, err)
			}
		})
	}
}

func TestAskerSendsToTheOperatorsAddress(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/anthropic/v1/messages" || r.Header.Get("x-api-key") != "test-key" {
			t.Errorf("the address got %s with key %q", r.URL.Path, r.Header.Get("x-api-key"))
		}
		_, _ = io.WriteString(w, `{"content":[{"type":"text","text":"rocket"}],"stop_reason":"end_turn","usage":{"input_tokens":12,"output_tokens":3}}`) // the test fails on what is read of it
	}))
	defer srv.Close()
	asker := Asker{ProviderURLs: map[string]string{"anthropic": srv.URL + "/anthropic"}}
	got, _, err := asker.Ask(t.Context(), "anthropic", "test-model", []byte("test-key\n"), "Be brief.", "Go.")
	if err != nil || got != "rocket" {
		t.Errorf("Ask() = %q, %v, want rocket from the operator's address", got, err)
	}
}

func TestAskRefuses(t *testing.T) {
	for _, s := range []Settings{{Provider: "acme", Model: "test-model", Key: "test-key"}, {Provider: "openai", Key: "test-key"}, {Provider: "openai", Model: "test-model"}} {
		if _, _, err := ask(context.Background(), s, asked); err == nil {
			t.Errorf("ask(%+v) = nil, want an error", s)
		}
	}
}

// sameJSON reports whether got and want are the same JSON value.
func sameJSON(t *testing.T, got []byte, want string) bool {
	t.Helper()
	var g, w any
	if err := json.Unmarshal(got, &g); err != nil {
		return false
	}
	if err := json.Unmarshal([]byte(want), &w); err != nil {
		t.Fatalf("the wanted JSON: %v", err)
	}
	return reflect.DeepEqual(g, w)
}

func TestAskATurnTheProviderBlocked(t *testing.T) {
	tt := []struct {
		name, provider, answer, want string
	}{
		{name: "a blocked prompt", provider: "google", answer: `{"promptFeedback":{"blockReason":"PROHIBITED_CONTENT"}}`,
			want: "the model's provider refused the request (google): it stopped the turn: the prompt was blocked: PROHIBITED_CONTENT"},
		{name: "a blocked prompt without a reason", provider: "google", answer: `{}`,
			want: "the model's provider refused the request (google): it stopped the turn: the prompt was blocked: no reason given"},
		{name: "a candidate stopped for safety", provider: "google", answer: `{"candidates":[{"content":{"parts":[{"text":"Par"}]},"finishReason":"SAFETY"}]}`,
			want: "the model's provider refused the request (google): it stopped the turn: SAFETY"},
		{name: "a filtered completion", provider: "openai", answer: `{"choices":[{"message":{"content":"Par"},"finish_reason":"content_filter"}]}`,
			want: "the model's provider refused the request (openai): it stopped the turn: content_filter"},
		{name: "a refusal", provider: "anthropic", answer: `{"content":[],"stop_reason":"refusal"}`,
			want: "the model's provider refused the request (anthropic): it stopped the turn: refusal"},
	}
	for _, tc := range tt {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, tc.answer) }))
			defer srv.Close()
			got, _, err := ask(context.Background(), Settings{Provider: tc.provider, Model: "test-model", Key: "test-key", URL: srv.URL}, asked)
			if err == nil || err.Error() != tc.want {
				t.Errorf("ask() = %q, %v; want %q", got, err, tc.want)
			}
		})
	}
}

func TestAskRecordsAGenAISpan(t *testing.T) {
	// Not parallel: it sets the tracer provider every test of the package uses, and tells its spans by their models.
	recorder := tracetest.NewSpanRecorder()
	otel.SetTracerProvider(sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(recorder)))
	tt := []struct {
		name, provider, model, answer string
		want                          map[string]string
		wantStatus                    codes.Code
	}{
		{name: "a turn", provider: "anthropic", model: "traced-anthropic",
			answer: `{"model":"traced-anthropic-1","content":[{"type":"text","text":"Done."}],"stop_reason":"end_turn","usage":{"input_tokens":12,"output_tokens":3}}`,
			want: map[string]string{"gen_ai.operation.name": "chat", "gen_ai.provider.name": "anthropic", "gen_ai.request.model": "traced-anthropic",
				"gen_ai.request.max_tokens": "8192", "gen_ai.response.model": "traced-anthropic-1", "gen_ai.response.finish_reasons": `["end_turn"]`,
				"gen_ai.usage.input_tokens": "12", "gen_ai.usage.output_tokens": "3"},
			wantStatus: codes.Unset},
		{name: "a turn of an OpenAI-compatible provider", provider: "xai", model: "traced-xai",
			answer:     `{"model":"traced-xai","choices":[{"message":{"content":"Done."},"finish_reason":"stop"}],"usage":{"prompt_tokens":7,"completion_tokens":2}}`,
			want:       map[string]string{"gen_ai.provider.name": "x_ai", "gen_ai.response.model": "traced-xai", "gen_ai.usage.input_tokens": "7", "gen_ai.usage.output_tokens": "2"},
			wantStatus: codes.Unset},
		{name: "a blocked prompt", provider: "google", model: "traced-google",
			answer:     `{"promptFeedback":{"blockReason":"SAFETY"},"usageMetadata":{"promptTokenCount":5},"modelVersion":"traced-google-1"}`,
			want:       map[string]string{"gen_ai.provider.name": "gcp.gemini", "gen_ai.usage.input_tokens": "5", "gen_ai.usage.output_tokens": "0"},
			wantStatus: codes.Error},
	}
	for _, tc := range tt {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, tc.answer) }))
			defer srv.Close()
			_, _, _ = ask(context.Background(), Settings{Provider: tc.provider, Model: tc.model, Key: "test-key", URL: srv.URL}, asked) // the span tells
			span := spanNamed(t, recorder, "chat "+tc.model)
			got := map[string]string{}
			for _, kv := range span.Attributes() {
				got[string(kv.Key)] = kv.Value.String()
			}
			for k, v := range tc.want {
				if got[k] != v {
					t.Errorf("%s = %q, want %q (%v)", k, got[k], v, got)
				}
			}
			if span.SpanKind() != trace.SpanKindClient || span.Status().Code != tc.wantStatus {
				t.Errorf("span of kind %v, status %v; want a client's, %v", span.SpanKind(), span.Status(), tc.wantStatus)
			}
		})
	}
}

// spanNamed is the span name that recorder saw end.
func spanNamed(t *testing.T, recorder *tracetest.SpanRecorder, name string) sdktrace.ReadOnlySpan {
	t.Helper()
	for _, s := range recorder.Ended() {
		if s.Name() == name {
			return s
		}
	}
	t.Fatalf("no span %s among %d", name, len(recorder.Ended()))
	return nil
}

// statusCase is a provider that answers statuses in turn, the last one again once they run out.
type statusCase struct {
	name      string
	statuses  []int
	wantCalls int32
	wantText  string
	wantErr   error
}

func TestRetries(t *testing.T) {
	tt := []statusCase{
		{name: "an overload, then an answer", statuses: []int{529, http.StatusServiceUnavailable, http.StatusOK}, wantCalls: 3},
		{name: "a rate limit for good", statuses: []int{http.StatusTooManyRequests}, wantCalls: attempts, wantText: "anthropic answered 429: Slow down."},
		{name: "a model the provider doesn't know", statuses: []int{http.StatusNotFound}, wantCalls: 1,
			wantText: "the model's provider refused the request (anthropic, 404): Slow down."},
		{name: "a key the provider doesn't know", statuses: []int{http.StatusUnauthorized}, wantCalls: 1,
			wantText: "the model's provider refused the key (anthropic, 401): Slow down.", wantErr: agents.ErrKeyRefused},
		{name: "a key that may not use the model", statuses: []int{http.StatusForbidden}, wantCalls: 1,
			wantText: "the model's provider refused the key (anthropic, 403): Slow down.", wantErr: agents.ErrKeyRefused},
	}
	for _, tc := range tt {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			var calls atomic.Int32
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				status := tc.statuses[min(int(calls.Add(1)), len(tc.statuses))-1]
				w.Header().Set("Retry-After", "0")
				w.WriteHeader(status)
				if status == http.StatusOK {
					_, _ = io.WriteString(w, `{"content":[{"type":"text","text":"Done."}],"stop_reason":"end_turn"}`) // the test fails on what the model reads
					return
				}
				_, _ = io.WriteString(w, `{"type":"error","error":{"type":"error","message":"Slow down."}}`) // as above
			}))
			defer srv.Close()
			got, _, err := ask(context.Background(), Settings{Provider: "anthropic", Model: "test-model", Key: "test-key", URL: srv.URL, backoff: time.Millisecond}, asked)
			switch {
			case calls.Load() != tc.wantCalls:
				t.Errorf("asked %d times, want %d", calls.Load(), tc.wantCalls)
			case tc.wantText == "" && (err != nil || got != "Done."):
				t.Errorf("ask() = %q, %v", got, err)
			case tc.wantText != "" && (err == nil || err.Error() != tc.wantText):
				t.Errorf("ask() = %v, want %q", err, tc.wantText)
			case !errors.Is(err, tc.wantErr) && tc.wantErr != nil:
				t.Errorf("ask() = %v, want %v within it", err, tc.wantErr)
			case err != nil && strings.Contains(err.Error(), "test-key"):
				t.Errorf("ask() = %v, which names the key", err)
			}
		})
	}
}

func TestRetriesStopWithTheContext(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Retry-After", "30")
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	start := time.Now()
	if _, _, err := ask(ctx, Settings{Provider: "openai", Model: "test-model", Key: "test-key", URL: srv.URL}, asked); !errors.Is(err, context.DeadlineExceeded) || time.Since(start) > 5*time.Second {
		t.Errorf("ask() = %v after %s, want the context's end, at once", err, time.Since(start))
	}
}

func TestRefusalWithoutAMessage(t *testing.T) {
	c := caller{provider: "xai"}
	err := c.refusal(http.StatusBadRequest, bytes.Repeat([]byte("x"), 500))
	if want := "the model's provider refused the request (xai, 400): " + strings.Repeat("x", 300); err.Error() != want {
		t.Errorf("refusal() = %v", err)
	}
}
