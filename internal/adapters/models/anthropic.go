package models

import (
	"context"
	"strings"

	"cobranch.dev/internal/services/agents"
)

// anthropicVersion is the version of Anthropic's Messages API Cobranch speaks.
const anthropicVersion = "2023-06-01"

// anthropicRequest is a request of Anthropic's Messages API.
type anthropicRequest struct {
	Model     string             `json:"model"`
	MaxTokens int                `json:"max_tokens"`
	System    string             `json:"system,omitempty"`
	Messages  []anthropicMessage `json:"messages"`
}

type anthropicMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type anthropicResponse struct {
	Model   string `json:"model"`
	Content []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	} `json:"content"`
	StopReason string         `json:"stop_reason"`
	Usage      anthropicUsage `json:"usage"`
}

// anthropicUsage is what an answer of the Messages API says its turn read and wrote: the input it read fresh, from the
// cache and to it apart, with the writes that stay an hour among those to the cache.
type anthropicUsage struct {
	InputTokens              int64 `json:"input_tokens"`
	CacheCreationInputTokens int64 `json:"cache_creation_input_tokens"`
	CacheReadInputTokens     int64 `json:"cache_read_input_tokens"`
	CacheCreation            struct {
		Ephemeral1hInputTokens int64 `json:"ephemeral_1h_input_tokens"`
	} `json:"cache_creation"`
	OutputTokens        int64 `json:"output_tokens"`
	OutputTokensDetails struct {
		ThinkingTokens int64 `json:"thinking_tokens"`
	} `json:"output_tokens_details"`
}

// tokens are the turn's tokens by kind, all the input it read counted together, its thinking among its output.
func (u anthropicUsage) tokens() agents.Usage {
	return clamped(agents.Usage{InputTokens: u.InputTokens + u.CacheCreationInputTokens + u.CacheReadInputTokens,
		CacheReadTokens: u.CacheReadInputTokens, CacheWriteTokens: u.CacheCreationInputTokens,
		CacheWrite1hTokens: u.CacheCreation.Ephemeral1hInputTokens, OutputTokens: u.OutputTokens,
		ReasoningTokens: u.OutputTokensDetails.ThinkingTokens})
}

// askAnthropic asks the model s names through Anthropic's Messages API.
func askAnthropic(ctx context.Context, s Settings, q question) (reply, error) {
	req := anthropicRequest{Model: s.Model, MaxTokens: DefaultMaxTokens, System: q.system, Messages: []anthropicMessage{{Role: "user", Content: q.prompt}}}
	var resp anthropicResponse
	headers := keyHeader(s.Provider, s.Key)
	headers["anthropic-version"] = anthropicVersion
	if err := s.caller().post(ctx, base(s.URL, addresses[s.Provider])+"/v1/messages", headers, req, &resp); err != nil {
		return reply{}, err
	}
	r := reply{model: resp.Model, stop: resp.StopReason, tokens: resp.Usage.tokens()}
	if resp.StopReason == "refusal" {
		r.blockReason = resp.StopReason
	}
	var text []string
	for _, b := range resp.Content {
		if b.Type == "text" {
			text = append(text, b.Text)
		}
	}
	r.text = strings.Join(text, "\n\n")
	return r, nil
}
