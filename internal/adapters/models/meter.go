package models

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"strconv"
	"sync"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/harness"
)

// Meter records what each call of a task's model read and wrote, which Cobranch prices and holds against the task's
// cap, and answers what the task spent and whether it has ended; agents.ErrEnded, or harness.ErrRefused for a token
// refused, once it has.
type Meter interface {
	RecordSpend(ctx context.Context, u agents.Usage) (agents.Spend, error)
}

// metered is the model proxy's gate in front of the provider, next: it sends on only a question of what the task's
// model can do, and a turn of the model whose answer says what the turn read and wrote, and reports that before the
// harness reads the answer. A turn whose report fails is answered 503 and its answer held back, until the harness asks
// the turn again and the report lands, so the harness never acts on a turn Cobranch hasn't recorded; once the task has
// ended, at its cap or otherwise, no turn goes.
// A task that ends otherwise, cancelled or timed out, is learnt of from the report of the turn on its way then, whose
// answer is withheld: the provider charged for it, but the harness never acts on it.
// A streamed answer reaches the harness as it arrives, and only its end says what the turn spent. So its report holds
// back the next turn, not the answer. A turn whose harness goes away is read to its end and counts whole.
type metered struct {
	provider, model string
	meter           Meter
	next            http.Handler
	// mu holds one turn at a time, as the harness asks them, with what it reads and writes below.
	mu         sync.Mutex
	pending    *agents.Usage
	heldAnswer *answer
	turn       [sha256.Size]byte
	ended      bool
}

// answer is a turn's answer held back until what the turn spent is recorded: the request it answers, by its digest, and
// what the provider answered.
type answer struct {
	turn   [sha256.Size]byte
	status int
	header http.Header
	body   []byte
}

// serve writes the held answer to w.
func (a *answer) serve(w http.ResponseWriter) {
	for k, v := range a.header {
		w.Header()[k] = v
	}
	w.Header().Set("Content-Length", strconv.Itoa(len(a.body)))
	w.WriteHeader(a.status)
	_, _ = w.Write(a.body) // a harness that stopped listening asks the turn again, and the provider answers it anew
}

// errUnrecorded is a turn's answer held back because its report failed.
var errUnrecorded = errors.New("the turn's spend isn't recorded yet")

// unrecorded is the answer to a turn while what a turn spent isn't recorded yet.
const unrecorded = "Cobranch hasn't recorded what a turn spent yet: ask again shortly."

// errEnded is a turn refused, or its answer withheld, because the task has ended.
var errEnded = errors.New("the task has ended, as it does once it reaches its cap: its model takes no more turns")

// ServeHTTP sends a turn of the task's model on, after the report of the last one, unless the task has ended; a turn
// asked again once its report lands gets the answer held back for it. What the provider says of the model, which costs
// nothing, it sends on at any time.
func (m *metered) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if path := modelPath(m.provider, m.model); path != "" && r.Method == http.MethodGet && r.URL.Path == path {
		m.next.ServeHTTP(w, r)
		return
	}
	turn, status, err := m.admit(r)
	if err != nil {
		http.Error(w, err.Error(), status)
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if r.Context().Err() != nil {
		return // the harness went away while its turn waited for another, so the turn never goes
	}
	m.turn = turn
	if m.pending != nil {
		if err := m.report(r.Context(), *m.pending); err != nil && !m.ended {
			slog.WarnContext(r.Context(), "Reporting the last call's spend failed again", "error", err)
			http.Error(w, unrecorded, http.StatusServiceUnavailable)
			return
		}
	}
	if heldAnswer := m.heldAnswer; heldAnswer != nil {
		m.heldAnswer = nil
		if heldAnswer.turn == m.turn {
			heldAnswer.serve(w)
			return
		}
	}
	if m.ended {
		http.Error(w, errEnded.Error(), http.StatusPaymentRequired)
		return
	}
	ctx, cancel := outliving(r.Context())
	defer cancel()
	m.next.ServeHTTP(w, r.WithContext(ctx))
}

// admit answers the digest of a turn's request. It refuses, with the status to answer, a request for another path or
// another model, and a stream that wouldn't say what the turn spent. It reads the whole request: the server notices that
// a harness went away only after that.
func (m *metered) admit(r *http.Request) (turn [sha256.Size]byte, status int, err error) {
	whole, streamed := turnPaths(m.provider, m.model)
	if r.Method != http.MethodPost || r.URL.Path != whole && r.URL.Path != streamed {
		return turn, http.StatusNotFound, fmt.Errorf("the model proxy sends on only a turn of %s, to %s", m.model, whole)
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxAnswer+1))
	if err != nil {
		return turn, http.StatusBadRequest, fmt.Errorf("reading the request: %w", err)
	}
	if len(body) > maxAnswer {
		return turn, http.StatusRequestEntityTooLarge, errors.New("a turn's request is at most 32 MiB")
	}
	r.Body, r.ContentLength = io.NopCloser(bytes.NewReader(body)), int64(len(body))
	var request struct {
		Model         string `json:"model"`
		Stream        bool   `json:"stream"`
		StreamOptions struct {
			IncludeUsage bool `json:"include_usage"`
		} `json:"stream_options"`
	}
	switch {
	case json.Unmarshal(body, &request) != nil:
		return turn, http.StatusBadRequest, errors.New("a turn's request is a JSON object")
	case m.provider == "google" && r.URL.Path == streamed && r.URL.Query().Get("alt") != "sse":
		return turn, http.StatusBadRequest, errors.New("the model proxy streams a turn as server-sent events: ask it with alt=sse")
	case m.provider != "google" && request.Model != m.model:
		return turn, http.StatusForbidden, fmt.Errorf("the task runs on %s alone", m.model)
	case m.provider != "google" && m.provider != "anthropic" && request.Stream && !request.StreamOptions.IncludeUsage:
		return turn, http.StatusBadRequest, errors.New("a streamed turn says what it spent only when asked: set stream_options.include_usage")
	}
	return sha256.Sum256(body), 0, nil
}

// turnPaths are where the harness asks provider's model for a turn, whole and streamed, as the proxy serves them. Only
// Google has two.
func turnPaths(provider, model string) (whole, streamed string) {
	switch provider {
	case "anthropic":
		return "/v1/messages", "/v1/messages"
	case "google":
		return "/v1beta/models/" + model + ":generateContent", "/v1beta/models/" + model + ":streamGenerateContent"
	default:
		return "/chat/completions", "/chat/completions"
	}
}

// meterAnswer reads a turn's answer, reports what it read and wrote, and puts the answer back for the harness. A report
// that fails is kept, and the answer held back for the turn asked again, errUnrecorded: the provider already charged for
// it. A report that finds the task already ended withholds the answer, errEnded, so the harness takes no step past the
// task's end. A streamed answer is metered on its way instead.
func (m *metered) meterAnswer(resp *http.Response) error {
	if resp.StatusCode/100 != 2 || resp.Request.Method == http.MethodGet {
		return nil
	}
	ctx := context.WithoutCancel(resp.Request.Context()) // a harness that stops listening doesn't take back what it spent
	if mediaType, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type")); mediaType == "text/event-stream" {
		resp.Body = &streamedAnswer{body: resp.Body, usage: answerUsage{provider: m.provider}, record: func(said answerUsage) { m.recordStream(ctx, said) }}
		return nil
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxAnswer+1))
	_ = resp.Body.Close() // read whole, or failed: either way done with
	if err != nil {
		return fmt.Errorf("reading %s's answer: %w", m.provider, err)
	}
	if len(body) > maxAnswer {
		return fmt.Errorf("%s's answer is past 32 MiB", m.provider)
	}
	resp.Body, resp.ContentLength = io.NopCloser(bytes.NewReader(body)), int64(len(body))
	u, err := usage(m.provider, body)
	if err != nil {
		slog.ErrorContext(ctx, "Reading what a turn spent failed", "provider", m.provider, "error", err)
		return nil
	}
	u.ID, u.Model = uuid.New(), m.model
	switch err := m.report(ctx, u); {
	case err != nil && m.ended:
		slog.WarnContext(ctx, "A turn answered after its task ended: its answer is withheld", "input_tokens", u.InputTokens,
			"output_tokens", u.OutputTokens, "error", err)
		return errEnded
	case err != nil:
		slog.WarnContext(ctx, "Reporting a call's spend failed: its answer waits for the turn asked again", "error", err)
		m.pending = &u
		m.heldAnswer = &answer{turn: m.turn, status: resp.StatusCode, header: resp.Header.Clone(), body: body}
		return errUnrecorded
	}
	return nil
}

// report sends u, and records whether the task has ended; the pending report goes once it is sent, and an answer held
// back goes with it once the task has ended otherwise.
func (m *metered) report(ctx context.Context, u agents.Usage) error {
	spend, err := m.meter.RecordSpend(ctx, u)
	if err != nil {
		if errors.Is(err, agents.ErrEnded) || errors.Is(err, harness.ErrRefused) {
			m.ended, m.pending, m.heldAnswer = true, nil, nil
		}
		return fmt.Errorf("reporting call %s: %w", u.ID, err)
	}
	m.ended, m.pending = spend.Ended, nil
	return nil
}

// usage reads what a turn of provider read and wrote, by kind, from its whole answer.
func usage(provider string, body []byte) (agents.Usage, error) {
	said := answerUsage{provider: provider}
	if err := said.read(body); err != nil {
		return agents.Usage{}, fmt.Errorf("reading %s's answer: %w", provider, err)
	}
	return said.tokens(), nil
}

// answerUsage is what a turn's answer says that the turn read and wrote, as provider writes it: what it charges for,
// cached input and thinking included, and what the turn cost, when it says. An event of a streamed answer counts from the
// turn's start, so its counts replace earlier ones. The counts it leaves out stay.
type answerUsage struct {
	provider  string
	anthropic anthropicUsage
	gemini    geminiUsage
	openAI    openAIUsage
}

// read takes what answer, a whole one or an event of a streamed one, says of the turn's usage.
func (u *answerUsage) read(answer []byte) error {
	var into any
	switch u.provider {
	case "anthropic":
		// A stream's first event, message_start, says it within its message.
		a := struct {
			Usage   *anthropicUsage `json:"usage"`
			Message struct {
				Usage *anthropicUsage `json:"usage"`
			} `json:"message"`
		}{Usage: &u.anthropic}
		a.Message.Usage = &u.anthropic
		into = &a
	case "google":
		into = &struct {
			UsageMetadata *geminiUsage `json:"usageMetadata"`
		}{&u.gemini}
	default:
		into = &struct {
			Usage *openAIUsage `json:"usage"`
		}{&u.openAI}
	}
	return json.Unmarshal(answer, into) //nolint:wrapcheck // its callers say whose answer it is
}

// tokens are the turn's tokens by kind, as the provider's adapter counts them.
func (u *answerUsage) tokens() agents.Usage {
	switch u.provider {
	case "anthropic":
		return u.anthropic.tokens()
	case "google":
		return u.gemini.tokens()
	default:
		return u.openAI.tokens(u.provider)
	}
}
