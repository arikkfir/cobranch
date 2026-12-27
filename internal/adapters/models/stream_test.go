package models

import (
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
)

// streamedTurn is a turn asked streamed of a provider: the request, the events of the answer, as the provider writes
// them, and what the turn spent.
type streamedTurn struct {
	provider, target, request string
	events                    []string
	want                      agents.Usage
}

// streamedTurns are a turn of each provider. Each says what the turn spent as its API's reference does.
func streamedTurns() []streamedTurn {
	const openAITurn = `{"model":"test-model","messages":[],"stream":true,"stream_options":{"include_usage":true}}`
	cost := agents.USD(3776)
	return []streamedTurn{
		{provider: "anthropic", target: "/v1/messages", request: `{"model":"test-model","messages":[],"stream":true}`,
			events: []string{
				"event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":100,\"cache_creation_input_tokens\":20," +
					"\"cache_read_input_tokens\":300,\"cache_creation\":{\"ephemeral_1h_input_tokens\":5},\"output_tokens\":1}}}\n\n",
				"event: ping\ndata: {\"type\":\"ping\"}\n\n",
				"event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"Done.\"}}\n\n",
				"event: message_delta\ndata: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\"},\"usage\":{\"output_tokens\":40," +
					"\"output_tokens_details\":{\"thinking_tokens\":30}}}\n\n",
				"event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n",
			},
			want: agents.Usage{InputTokens: 420, CacheReadTokens: 300, CacheWriteTokens: 20, CacheWrite1hTokens: 5, OutputTokens: 40, ReasoningTokens: 30}},
		{provider: "openai", target: "/chat/completions", request: openAITurn,
			events: []string{
				"data: {\"choices\":[{\"index\":0,\"delta\":{\"role\":\"assistant\",\"content\":\"Done.\"}}],\"usage\":null}\n\n",
				"data: {\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}],\"usage\":null}\n\n",
				"data: {\"choices\":[],\"usage\":{\"prompt_tokens\":100,\"completion_tokens\":40,\"total_tokens\":140," +
					"\"prompt_tokens_details\":{\"cached_tokens\":60},\"completion_tokens_details\":{\"reasoning_tokens\":30}}}\n\n",
				"data: [DONE]\n\n",
			},
			want: agents.Usage{InputTokens: 100, CacheReadTokens: 60, OutputTokens: 40, ReasoningTokens: 30}},
		{provider: "deepseek", target: "/chat/completions", request: openAITurn,
			events: []string{
				"data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"Done.\"}}],\"usage\":null}\n\n",
				"data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"\"},\"finish_reason\":\"stop\"}],\"usage\":{\"prompt_tokens\":100," +
					"\"completion_tokens\":40,\"total_tokens\":140,\"prompt_cache_hit_tokens\":60,\"prompt_cache_miss_tokens\":40}}\n\n",
				"data: [DONE]\n\n",
			},
			want: agents.Usage{InputTokens: 100, CacheReadTokens: 60, OutputTokens: 40}},
		{provider: "xai", target: "/chat/completions", request: openAITurn,
			events: []string{
				"data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"Done.\"},\"finish_reason\":\"stop\"}]}\n\n",
				"data: {\"choices\":[],\"usage\":{\"prompt_tokens\":100,\"completion_tokens\":10,\"total_tokens\":140," +
					"\"completion_tokens_details\":{\"reasoning_tokens\":30},\"cost_in_usd_ticks\":37756000}}\n\n",
				"data: [DONE]\n\n",
			},
			want: agents.Usage{InputTokens: 100, OutputTokens: 40, ReasoningTokens: 30, ProviderCost: &cost}},
		{provider: "google", target: "/v1beta/models/test-model:streamGenerateContent?alt=sse", request: `{"contents":[]}`,
			events: []string{
				"data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Do\"}]}}],\"usageMetadata\":{\"promptTokenCount\":100," +
					"\"cachedContentTokenCount\":60,\"candidatesTokenCount\":2,\"thoughtsTokenCount\":30,\"totalTokenCount\":132}}\r\n\r\n",
				"data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"ne.\"}]},\"finishReason\":\"STOP\"}],\"usageMetadata\":{\"promptTokenCount\":100," +
					"\"cachedContentTokenCount\":60,\"candidatesTokenCount\":10,\"thoughtsTokenCount\":30,\"totalTokenCount\":140}}\r\n\r\n",
			},
			want: agents.Usage{InputTokens: 100, CacheReadTokens: 60, OutputTokens: 40, ReasoningTokens: 30}},
	}
}

// TestProxyStreams covers a streamed turn of each provider, its answer sent plain and compressed: each event reaches the
// harness while the provider still holds back the next, and the turn is reported once, whole.
func TestProxyStreams(t *testing.T) {
	for _, tc := range streamedTurns() {
		for _, compressed := range []bool{false, true} {
			t.Run(tc.provider+map[bool]string{true: ", compressed"}[compressed], func(t *testing.T) {
				t.Parallel()
				provider := newStreamingProvider(t, tc.events, compressed)
				meter := &fakeMeter{}
				resp := newProxy(t, tc.provider, provider.URL, meter).ask(t, context.Background(), tc)
				if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "text/event-stream" {
					t.Fatalf("the proxy answered %d, %q", resp.StatusCode, resp.Header.Get("Content-Type"))
				}
				wantEvents(t, resp.Body, provider)
				wantReports(t, meter, tc.want)
			})
		}
	}
}

// wantEvents checks that answer holds provider's events and nothing more, each read before provider sends the next.
func wantEvents(t *testing.T, answer io.Reader, provider streamingProvider) {
	t.Helper()
	for i, event := range provider.events {
		provider.next <- struct{}{}
		got := make([]byte, len(event))
		if _, err := io.ReadFull(answer, got); err != nil || string(got) != event {
			t.Fatalf("event %d = %q, %v; want %q", i, got, err, event)
		}
	}
	if rest, err := io.ReadAll(answer); err != nil || len(rest) != 0 {
		t.Errorf("after the last event the proxy sent %q, %v", rest, err)
	}
}

// TestProxyMetersATurnItsHarnessLeft covers a harness that goes away in the middle of a streamed turn of each provider:
// the turn is still read to its end and reported whole, long after the harness stopped reading, and the next one waits
// for that.
func TestProxyMetersATurnItsHarnessLeft(t *testing.T) {
	for _, tc := range streamedTurns() {
		t.Run(tc.provider, func(t *testing.T) {
			t.Parallel()
			provider := newStreamingProvider(t, slices.Concat(tc.events[:1], slices.Repeat([]string{": quiet\n\n"}, 100), tc.events[1:]), false)
			meter := &fakeMeter{}
			proxy := newProxy(t, tc.provider, provider.URL, meter)
			ctx, leave := context.WithCancel(context.Background())
			resp := proxy.ask(t, ctx, tc)
			provider.next <- struct{}{}
			if _, err := io.ReadFull(resp.Body, make([]byte, len(tc.events[0]))); err != nil {
				t.Fatal(err)
			}
			leave()
			close(provider.next)
			if _, err := io.Copy(io.Discard, proxy.ask(t, context.Background(), tc).Body); err != nil {
				t.Fatal(err)
			}
			wantReports(t, meter, tc.want, tc.want)
		})
	}
}

// TestProxyMetersAWholeTurnItsHarnessLeft covers a harness that goes away before the answer to a turn asked whole.
func TestProxyMetersAWholeTurnItsHarnessLeft(t *testing.T) {
	asked, answer := make(chan struct{}), make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		asked <- struct{}{}
		<-answer
		_, _ = io.WriteString(w, `{"usage":{"input_tokens":100,"output_tokens":10}}`) // the test fails on what is reported
	}))
	defer upstream.Close()
	meter := &fakeMeter{}
	proxy := newProxy(t, "anthropic", upstream.URL, meter)
	ctx, leave := context.WithCancel(context.Background())
	left := make(chan error)
	go func() {
		_, err := proxy.send(ctx, "/v1/messages", `{"model":"test-model"}`) //nolint:bodyclose // it answers none
		left <- err
	}()
	<-asked
	leave()
	if err := <-left; !errors.Is(err, context.Canceled) {
		t.Fatalf("the turn left = %v", err)
	}
	close(answer)
	proxy.Close() // waits for the turn on its way
	wantReports(t, meter, agents.Usage{InputTokens: 100, OutputTokens: 10})
}

// TestProxySendsNoTurnItsHarnessLeftWaiting covers a harness that goes away while its turn waits for another, as when it
// asks two at once: the turn that waited never reaches the provider.
func TestProxySendsNoTurnItsHarnessLeftWaiting(t *testing.T) {
	tc := streamedTurns()[0]
	provider := newStreamingProvider(t, tc.events, false)
	meter := &fakeMeter{}
	handler, err := Proxy(Settings{Provider: tc.provider, Model: "test-model", Key: "test-key", URL: provider.URL}, meter)
	if err != nil {
		t.Fatal(err)
	}
	left := make(chan struct{}, 2)
	proxy := proxyServer{httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		context.AfterFunc(r.Context(), func() { left <- struct{}{} })
		handler.ServeHTTP(w, r)
	}))}
	defer proxy.Close()
	first := proxy.ask(t, context.Background(), tc)
	ctx, leave := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer leave()
	if _, err := proxy.send(ctx, tc.target, tc.request); !errors.Is(err, context.DeadlineExceeded) { //nolint:bodyclose // it answers none
		t.Fatalf("the turn that waited = %v", err)
	}
	select {
	case <-left:
	case <-time.After(10 * time.Second):
		t.Error("the proxy didn't notice that the harness went away")
	}
	close(provider.next)
	if _, err := io.Copy(io.Discard, first.Body); err != nil {
		t.Fatal(err)
	}
	proxy.Close() // waits for the turn that waited
	wantReports(t, meter, tc.want)
}

// TestProxyLeavesAProviderThatHangs covers a provider that stops in the middle of a streamed turn whose harness went
// away: the proxy gives the turn up after abandonedTurnTimeout, and reports what its events said until then.
func TestProxyLeavesAProviderThatHangs(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		tc := streamedTurns()[0]
		meter := &fakeMeter{}
		handler, err := Proxy(Settings{Provider: tc.provider, Model: "test-model", Key: "test-key",
			Client: &http.Client{Transport: hangingProvider(tc.events[0])}}, meter)
		if err != nil {
			t.Fatal(err)
		}
		ctx, leave := context.WithTimeout(t.Context(), time.Minute)
		defer leave()
		start := time.Now()
		handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequestWithContext(ctx, http.MethodPost, tc.target, strings.NewReader(tc.request)))
		if got := time.Since(start); got != time.Minute+abandonedTurnTimeout {
			t.Errorf("the proxy gave the turn up after %s, want %s after its harness went away", got, abandonedTurnTimeout)
		}
		wantReports(t, meter, agents.Usage{InputTokens: 420, CacheReadTokens: 300, CacheWriteTokens: 20, CacheWrite1hTokens: 5, OutputTokens: 1})
	})
}

// TestProxyMetersStreams walks one task's proxy through streamed turns, in order: each step starts where the last left it.
func TestProxyMetersStreams(t *testing.T) {
	steps := []struct {
		name        string
		meter       []error // what the meter answers its next calls, after which it records them
		end         bool    // whether the meter's next recorded call ends the task
		wantStatus  int
		wantSent    bool
		wantReports int
	}{
		{name: "a turn whose report fails has answered", meter: []error{errors.New("the API is rolling out")}, wantStatus: http.StatusOK, wantSent: true, wantReports: 1},
		{name: "the next waits while the report still fails", meter: []error{errors.New("still")}, wantStatus: http.StatusServiceUnavailable, wantReports: 1},
		{name: "it goes once the report lands", wantStatus: http.StatusOK, wantSent: true, wantReports: 2},
		{name: "the turn that reaches the cap answers", end: true, wantStatus: http.StatusOK, wantSent: true, wantReports: 1},
		{name: "no turn goes once the task has ended", wantStatus: http.StatusPaymentRequired},
	}
	tc := streamedTurns()[1]
	answer := strings.Join(tc.events, "")
	asked := false
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		asked = true
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, answer) // the test fails on what the proxy answers
	}))
	defer upstream.Close()
	meter := &fakeMeter{}
	proxy := newProxy(t, tc.provider, upstream.URL, meter)
	for _, s := range steps {
		meter.script(s.meter, s.end)
		asked = false
		before := len(meter.reports())
		resp := proxy.ask(t, context.Background(), tc)
		body, err := io.ReadAll(resp.Body)
		if err != nil {
			t.Fatal(err)
		}
		if reported := len(meter.reports()) - before; resp.StatusCode != s.wantStatus || asked != s.wantSent || reported != s.wantReports ||
			(string(body) == answer) != s.wantSent {
			t.Fatalf("%s: answered %d %q, sent on %t, %d reports; want %d, %t, %d", s.name, resp.StatusCode, body, asked, reported,
				s.wantStatus, s.wantSent, s.wantReports)
		}
	}
	if got := meter.reports(); got[0].ID != got[1].ID || got[1].ID != got[2].ID || got[2].ID == got[3].ID {
		t.Errorf("reports = %+v, want the failed one repeated under its ID until it landed", got)
	}
}

// TestProxyRefusesAStreamItCannotMeter covers the streamed turns whose answer wouldn't say what they spent.
func TestProxyRefusesAStreamItCannotMeter(t *testing.T) {
	tt := []struct{ provider, target, request string }{
		{provider: "openai", target: "/chat/completions", request: `{"model":"test-model","stream":true}`},
		{provider: "xai", target: "/chat/completions", request: `{"model":"test-model","stream":true,"stream_options":{"include_usage":false}}`},
		{provider: "google", target: "/v1beta/models/test-model:streamGenerateContent", request: `{}`},
	}
	for _, tc := range tt {
		proxy := newProxy(t, tc.provider, "http://127.0.0.1:1", &fakeMeter{})
		resp, err := proxy.send(context.Background(), tc.target, tc.request)
		if err != nil {
			t.Fatal(err)
		}
		_ = resp.Body.Close() // its status says it all
		if resp.StatusCode != http.StatusBadRequest {
			t.Errorf("%s: the proxy answered %d, want %d", tc.provider, resp.StatusCode, http.StatusBadRequest)
		}
	}
}

// wantReports checks that meter took a report of each of want, in order, each a call of its own.
func wantReports(t *testing.T, meter *fakeMeter, want ...agents.Usage) {
	t.Helper()
	got, ids := meter.reports(), map[uuid.UUID]bool{uuid.Nil: true}
	for i := range got {
		if ids[got[i].ID] || got[i].Model != "test-model" {
			t.Errorf("report %d is of call %s of %q", i, got[i].ID, got[i].Model)
		}
		ids[got[i].ID] = true
		got[i].ID, got[i].Model = uuid.Nil, ""
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("the proxy reported %+v, want %+v", got, want)
	}
}

// proxyServer serves a task's model proxy.
type proxyServer struct{ *httptest.Server }

func newProxy(t *testing.T, provider, url string, meter Meter) proxyServer {
	t.Helper()
	handler, err := Proxy(Settings{Provider: provider, Model: "test-model", Key: "test-key", URL: url}, meter)
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	return proxyServer{server}
}

// send sends the proxy a request.
func (p proxyServer) send(ctx context.Context, target, body string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.URL+target, strings.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("writing the request: %w", err)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("asking the proxy: %w", err)
	}
	return resp, nil
}

// ask asks the proxy turn, and answers what it answers, until the test ends.
func (p proxyServer) ask(t *testing.T, ctx context.Context, turn streamedTurn) *http.Response { //nolint:revive // the test comes first
	t.Helper()
	resp, err := p.send(ctx, turn.target, turn.request)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = resp.Body.Close() }) // read to its end, or left on purpose
	return resp
}

// streamingProvider is a provider that streams its events, each once the test says next, and all once it closes next.
type streamingProvider struct {
	*httptest.Server
	events []string
	next   chan struct{}
}

func newStreamingProvider(t *testing.T, events []string, compressed bool) streamingProvider {
	t.Helper()
	next := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		out, flush := io.Writer(w), func() {}
		if compressed && strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			w.Header().Set("Content-Encoding", "gzip")
			z := gzip.NewWriter(w)
			defer func() { _ = z.Close() }()         // the test fails on what the proxy reads
			out, flush = z, func() { _ = z.Flush() } // as above
		}
		_ = http.NewResponseController(w).Flush() // as above
		for _, event := range events {
			select {
			case <-next:
			case <-r.Context().Done():
				t.Error("the proxy gave the turn up")
				return
			}
			_, _ = io.WriteString(out, event) // as above
			flush()
			_ = http.NewResponseController(w).Flush() // as above
		}
	}))
	t.Cleanup(server.Close)
	return streamingProvider{server, events, next}
}

// hangingProvider answers a turn with this first event of a stream, and nothing more until the turn's context ends.
type hangingProvider string

func (p hangingProvider) RoundTrip(r *http.Request) (*http.Response, error) {
	body, w := io.Pipe()
	go func() {
		_, _ = io.WriteString(w, string(p)) // the test fails on what the proxy reports
		<-r.Context().Done()
		_ = w.CloseWithError(r.Context().Err()) // it never fails
	}()
	return &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": {"text/event-stream"}}, Body: body, Request: r}, nil
}
