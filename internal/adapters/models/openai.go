package models

import (
	"cmp"
	"context"
	"fmt"

	"cobranch.dev/internal/services/agents"
)

// openAIRequest is a request of OpenAI's Chat Completions API, which xAI and DeepSeek speak too, at their own
// addresses. It leaves the most tokens a turn takes to the provider, since they don't agree on how to name it.
type openAIRequest struct {
	Model    string          `json:"model"`
	Messages []openAIMessage `json:"messages"`
}

type openAIMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type openAIResponse struct {
	Model   string `json:"model"`
	Choices []struct {
		Message      openAIMessage `json:"message"`
		FinishReason string        `json:"finish_reason"`
	} `json:"choices"`
	Usage openAIUsage `json:"usage"`
}

// openAIUsage is what an answer of the Chat Completions API says its turn read and wrote, as OpenAI, DeepSeek and xAI
// write it: all the input it read, with what of it came from the cache and went to it, and all its output, with its
// thinking. DeepSeek also counts the input read from the cache on its own, and xAI says what the turn cost.
type openAIUsage struct {
	PromptTokens        int64 `json:"prompt_tokens"`
	CompletionTokens    int64 `json:"completion_tokens"`
	TotalTokens         int64 `json:"total_tokens"`
	PromptTokensDetails struct {
		CachedTokens     int64 `json:"cached_tokens"`
		CacheWriteTokens int64 `json:"cache_write_tokens"`
	} `json:"prompt_tokens_details"`
	CompletionTokensDetails struct {
		ReasoningTokens int64 `json:"reasoning_tokens"`
	} `json:"completion_tokens_details"`
	PromptCacheHitTokens int64  `json:"prompt_cache_hit_tokens"`
	CostInUSDTicks       *int64 `json:"cost_in_usd_ticks"`
}

// usdTicks are xAI's ticks of a dollar in each millionth of one.
const usdTicks = 10_000

// tokens are the turn's tokens of provider by kind. xAI leaves the thinking out of the output it counts, but not out of
// the total, as the others do.
func (u openAIUsage) tokens(provider string) agents.Usage {
	out := agents.Usage{InputTokens: u.PromptTokens, CacheReadTokens: cmp.Or(u.PromptTokensDetails.CachedTokens, u.PromptCacheHitTokens),
		CacheWriteTokens: u.PromptTokensDetails.CacheWriteTokens, OutputTokens: u.CompletionTokens,
		ReasoningTokens: u.CompletionTokensDetails.ReasoningTokens}
	if provider == "xai" && u.TotalTokens != u.PromptTokens+u.CompletionTokens {
		out.OutputTokens += out.ReasoningTokens
	}
	if provider == "xai" && u.CostInUSDTicks != nil && *u.CostInUSDTicks >= 0 {
		cost := agents.USD((*u.CostInUSDTicks + usdTicks - 1) / usdTicks)
		out.ProviderCost = &cost
	}
	return clamped(out)
}

// askOpenAI asks the model s names through the Chat Completions API.
func askOpenAI(ctx context.Context, s Settings, q question) (reply, error) {
	req := openAIRequest{Model: s.Model, Messages: []openAIMessage{{Role: "system", Content: q.system}, {Role: "user", Content: q.prompt}}}
	var resp openAIResponse
	if err := s.caller().post(ctx, base(s.URL, addresses[s.Provider])+"/chat/completions", keyHeader(s.Provider, s.Key), req, &resp); err != nil {
		return reply{}, err
	}
	r := reply{model: resp.Model, tokens: resp.Usage.tokens(s.Provider)}
	if len(resp.Choices) == 0 {
		return r, fmt.Errorf("%s answered no choice", s.Provider)
	}
	choice := resp.Choices[0]
	r.text, r.stop = choice.Message.Content, choice.FinishReason
	if r.stop == "content_filter" {
		r.blockReason = r.stop
	}
	return r, nil
}
