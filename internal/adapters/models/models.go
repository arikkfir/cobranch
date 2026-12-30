// Package models speaks to the providers of organizations' models, none called unless an organization added it: it sends
// a task's turns on to one, metered, with the provider's key (Proxy), says how a model is asked for its thoughts
// (ThinkingOf), and asks a model one question of Cobranch's own (Asker).
package models

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/propagation"
	// The newest conventions that still hold GenAI's; later versions left them out.
	genai "go.opentelemetry.io/otel/semconv/v1.41.0"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/agents"
)

var tracer = otel.Tracer("cobranch.dev/internal/adapters/models")

// Providers names the model providers Cobranch has adapters for: those an organization may add, by the name the API
// and the Console show.
func Providers() []string {
	return []string{"anthropic", "deepseek", "google", "openai", "xai"}
}

// Settings name a model, and how it is reached.
type Settings struct {
	// Provider is one of Providers.
	Provider string
	// Model is the model's name, as its provider names it.
	Model string
	// Key is the provider's API key.
	Key string
	// URL is where the provider's API is, when not at the provider's own address: a proxy, or another host that speaks
	// its protocol. Empty for the provider's own.
	URL string
	// Client sends the requests; for nil, an instrumented default client that sends no trace context, which stays within
	// Cobranch.
	Client *http.Client
	// backoff is the first wait before a retry, which doubles with each; DefaultBackoff for 0.
	backoff time.Duration
}

const (
	// DefaultMaxTokens is the most tokens a turn writes, unless an installation sets another for its agents.
	DefaultMaxTokens = 8192
	// DefaultBackoff is the first wait before a retry.
	DefaultBackoff = time.Second
)

// caller sends the provider's requests as s says.
func (s Settings) caller() caller {
	c := caller{provider: s.Provider, client: s.Client, backoff: s.backoff}
	if c.backoff <= 0 {
		c.backoff = DefaultBackoff
	}
	if c.client == nil {
		c.client = &http.Client{Transport: otelhttp.NewTransport(http.DefaultTransport, otelhttp.WithPropagators(propagation.NewCompositeTextMapPropagator()))}
	}
	return c
}

// addresses are the providers' own APIs' addresses.
var addresses = map[string]string{
	"anthropic": "https://api.anthropic.com",
	"google":    "https://generativelanguage.googleapis.com",
	"deepseek":  "https://api.deepseek.com",
	"xai":       "https://api.x.ai/v1",
	"openai":    "https://api.openai.com/v1",
}

// keyHeader is the header that carries key to provider, as the provider names it; none without a key, which a proxy
// adds.
func keyHeader(provider, key string) map[string]string {
	switch {
	case key == "":
		return map[string]string{}
	case provider == "anthropic":
		return map[string]string{"x-api-key": key}
	case provider == "google":
		return map[string]string{"x-goog-api-key": key}
	default:
		return map[string]string{"Authorization": "Bearer " + key}
	}
}

// clamped is u with each kind of token at most the tokens it is part of and none below 0, as a provider's answer that
// counts them otherwise still holds.
func clamped(u agents.Usage) agents.Usage {
	u.InputTokens, u.OutputTokens = max(u.InputTokens, 0), max(u.OutputTokens, 0)
	u.CacheReadTokens = min(max(u.CacheReadTokens, 0), u.InputTokens)
	u.CacheWriteTokens = min(max(u.CacheWriteTokens, 0), u.InputTokens-u.CacheReadTokens)
	u.CacheWrite1hTokens = min(max(u.CacheWrite1hTokens, 0), u.CacheWriteTokens)
	u.ReasoningTokens = min(max(u.ReasoningTokens, 0), u.OutputTokens)
	return u
}

// genAIProviders are the providers as OpenTelemetry's GenAI conventions name them.
var genAIProviders = map[string]attribute.KeyValue{
	"anthropic": genai.GenAIProviderNameAnthropic,
	"deepseek":  genai.GenAIProviderNameDeepseek,
	"google":    genai.GenAIProviderNameGCPGemini,
	"openai":    genai.GenAIProviderNameOpenAI,
	"xai":       genai.GenAIProviderNameXAI,
}

// Asker asks an organization's model one question, for Cobranch's own use, such as picking a repository's icon
// (code.ModelAsker).
type Asker struct {
	// ProviderURLs are where a provider's requests go, by provider, when not to its own address: a gateway of the
	// operator's that speaks its protocol.
	ProviderURLs map[string]string
}

// Ask asks the model of provider, with key, for its answer to prompt under system: its text, and what the call read
// and wrote, which the caller prices and records (code.ModelAsker).
func (a Asker) Ask(ctx context.Context, provider, name string, key []byte, system, prompt string) (string, agents.Usage, error) {
	return ask(ctx, Settings{Provider: provider, Model: name, Key: strings.TrimSpace(string(key)), URL: a.ProviderURLs[provider]}, question{system: system, prompt: prompt})
}

// question is a prompt for a model, under a system prompt.
type question struct {
	system, prompt string
}

// reply is a provider's answer to a question: the model's text, the model that answered, how its turn ended, why the
// provider stopped the turn for its content, when it did, and the tokens it took in and gave out.
type reply struct {
	text, model, stop, blockReason string
	tokens                         agents.Usage
}

// ask asks the model s names, in its provider's protocol and in a span of OpenTelemetry's GenAI conventions that
// records the tokens it took and how it ended. A turn the provider stopped for its content fails with the provider's
// reason.
func ask(ctx context.Context, s Settings, q question) (string, agents.Usage, error) {
	if !slices.Contains(Providers(), s.Provider) {
		return "", agents.Usage{}, fmt.Errorf("%q is not a model provider Cobranch knows: one of %s", s.Provider, strings.Join(Providers(), ", "))
	}
	if s.Model == "" || s.Key == "" {
		return "", agents.Usage{}, fmt.Errorf("a model of %s takes its name and an API key", s.Provider)
	}
	ctx, span := tracer.Start(ctx, "chat "+s.Model, trace.WithSpanKind(trace.SpanKindClient), trace.WithAttributes(
		genai.GenAIOperationNameChat, genAIProviders[s.Provider], genai.GenAIRequestModel(s.Model), genai.GenAIRequestMaxTokens(DefaultMaxTokens)))
	defer span.End()
	var r reply
	var err error
	switch s.Provider {
	case "anthropic":
		r, err = askAnthropic(ctx, s, q)
	case "google":
		r, err = askGemini(ctx, s, q)
	default:
		r, err = askOpenAI(ctx, s, q)
	}
	span.SetAttributes(genai.GenAIUsageInputTokens(int(r.tokens.InputTokens)), genai.GenAIUsageOutputTokens(int(r.tokens.OutputTokens)))
	if r.model != "" {
		span.SetAttributes(genai.GenAIResponseModel(r.model))
	}
	if r.stop != "" {
		span.SetAttributes(genai.GenAIResponseFinishReasons(r.stop))
	}
	if err == nil && r.blockReason != "" {
		err = fmt.Errorf("the model's provider refused the request (%s): it stopped the turn: %s", s.Provider, r.blockReason)
	}
	if err != nil {
		span.RecordError(err)
		span.SetStatus(codes.Error, err.Error())
		return "", r.tokens, err
	}
	r.tokens.Model = s.Model
	return r.text, r.tokens, nil
}

// base is url without its trailing slash, or fallback for none.
func base(url, fallback string) string {
	if url == "" {
		return fallback
	}
	return strings.TrimSuffix(url, "/")
}
