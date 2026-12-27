package models

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"cobranch.dev/internal/services/harness"
)

// What Anthropic says of a model that thinks at its own measure, and of one that takes a budget alone.
const (
	adaptiveModel = `{"id":"test-model","capabilities":{"thinking":{"supported":true,"types":{"adaptive":{"supported":true},"enabled":{"supported":true}}}}}`
	budgetedModel = `{"id":"test-model","capabilities":{"thinking":{"supported":true,"types":{"adaptive":{"supported":false},"enabled":{"supported":true}}}}}`
)

// TestThinkingOf asks each provider what a model can do through the pod's proxy, as a task does, and meters nothing.
func TestThinkingOf(t *testing.T) {
	tt := []struct {
		name, provider, model string
		status                int
		answer                string
		want                  Thinking
		wantPath              string // where the provider is asked; empty for not at all
		wantErr               bool
	}{
		{name: "a model of Anthropic that thinks at its own measure", provider: "anthropic", model: "test-model", answer: adaptiveModel,
			wantPath: "/v1/models/test-model", want: Thinking{Asked: true}},
		{name: "one that takes a budget", provider: "anthropic", model: "test-model", answer: budgetedModel,
			wantPath: "/v1/models/test-model", want: Thinking{Asked: true, Budget: 4096}},
		{name: "one that can't think", provider: "anthropic", model: "test-model",
			answer: `{"capabilities":{"thinking":{"supported":false,"types":{"adaptive":{"supported":false},"enabled":{"supported":false}}}}}`, wantPath: "/v1/models/test-model"},
		{name: "one Anthropic says nothing of", provider: "anthropic", model: "test-model", answer: `{"id":"test-model","capabilities":null}`, wantPath: "/v1/models/test-model"},
		{name: "a model of Google that thinks", provider: "google", model: "gemini-4-carbon", answer: `{"thinking":true}`,
			wantPath: "/v1beta/models/gemini-4-carbon", want: Thinking{Asked: true}},
		{name: "one that may think only with a budget", provider: "google", model: "gemini-2.5-flash-lite", answer: `{"thinking":true}`,
			wantPath: "/v1beta/models/gemini-2.5-flash-lite", want: Thinking{Asked: true, Budget: -1}},
		{name: "one that can't think", provider: "google", model: "gemini-2.0-flash", answer: `{"name":"models/gemini-2.0-flash"}`, wantPath: "/v1beta/models/gemini-2.0-flash"},
		{name: "one that isn't Gemini", provider: "google", model: "gemma-4-31b-it", answer: `{"thinking":true}`, wantPath: "/v1beta/models/gemma-4-31b-it"},
		{name: "a provider that doesn't know the model", provider: "anthropic", model: "test-model", status: http.StatusNotFound, answer: `{}`,
			wantPath: "/v1/models/test-model", wantErr: true},
		{name: "a provider whose models tell unasked", provider: "deepseek", model: "test-model"},
	}
	for _, tc := range tt {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			var path string
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				path = r.URL.Path
				if r.Method != http.MethodGet || r.Header.Get("X-Api-Key")+r.Header.Get("X-Goog-Api-Key") != "test-key" ||
					(r.Header.Get("Anthropic-Version") == "") != (tc.provider == "google") {
					t.Errorf("the provider was sent %s %s with %v", r.Method, r.URL.Path, r.Header)
				}
				w.WriteHeader(max(tc.status, http.StatusOK))
				_, _ = io.WriteString(w, tc.answer) // the test fails on what is read of it
			}))
			defer upstream.Close()
			meter := &fakeMeter{}
			handler, err := Proxy(Settings{Provider: tc.provider, Model: tc.model, Key: "test-key", URL: upstream.URL}, meter)
			if err != nil {
				t.Fatal(err)
			}
			proxy := httptest.NewServer(handler)
			defer proxy.Close()
			got, err := ThinkingOf(context.Background(), Settings{Provider: tc.provider, Model: tc.model, URL: proxy.URL, backoff: time.Millisecond})
			if got != tc.want || (err != nil) != tc.wantErr || path != tc.wantPath || len(meter.reports()) != 0 {
				t.Errorf("ThinkingOf() = %+v, %v, asked at %q, with %d reports; want %+v, asked at %q, with none", got, err, path, len(meter.reports()), tc.want, tc.wantPath)
			}
		})
	}
}

// TestNextAsksForThoughts reads from the harness's own request how it asks for a model's thoughts.
func TestNextAsksForThoughts(t *testing.T) {
	const (
		toAnthropic = `{"model":"test-model","max_tokens":8192,"messages":[{"role":"user","content":[{"type":"text","text":"Go."}]}]`
		toGoogle    = `{"contents":[{"role":"user","parts":[{"text":"Go."}]}],"generationConfig":{"maxOutputTokens":8192`
	)
	tt := []struct {
		name, provider string
		thinking       Thinking
		want           string
	}{
		{name: "Anthropic, unasked", provider: "anthropic", want: toAnthropic + `}`},
		{name: "Anthropic", provider: "anthropic", thinking: Thinking{Asked: true}, want: toAnthropic + `,"thinking":{"type":"adaptive","display":"summarized"}}`},
		{name: "a model of Anthropic's with a budget, which this loop can't ask", provider: "anthropic", thinking: Thinking{Asked: true, Budget: 4096}, want: toAnthropic + `}`},
		{name: "Google, unasked", provider: "google", want: toGoogle + `}}`},
		{name: "Google", provider: "google", thinking: Thinking{Asked: true}, want: toGoogle + `,"thinkingConfig":{"includeThoughts":true}}}`},
		{name: "a model of Google's with a budget", provider: "google", thinking: Thinking{Asked: true, Budget: -1},
			want: toGoogle + `,"thinkingConfig":{"includeThoughts":true,"thinkingBudget":-1}}}`},
	}
	for _, tc := range tt {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				body, _ := io.ReadAll(r.Body) // a failed read fails the comparison below
				if !sameJSON(t, body, tc.want) {
					t.Errorf("the provider was sent %s, want %s", body, tc.want)
				}
				_, _ = io.WriteString(w, `{"candidates":[{"finishReason":"STOP"}]}`) // an empty turn: only the request matters
			}))
			defer srv.Close()
			m, err := New(Settings{Provider: tc.provider, Model: "test-model", Key: "test-key", URL: srv.URL, Thinking: tc.thinking})
			if err != nil {
				t.Fatal(err)
			}
			if _, err := m.Next(context.Background(), harness.Request{Messages: []harness.Message{{Role: harness.RoleUser, Text: "Go."}}}); err != nil {
				t.Errorf("Next() = %v", err)
			}
		})
	}
}
