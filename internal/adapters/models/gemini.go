package models

import (
	"cmp"
	"context"
	"net/url"
	"slices"

	"cobranch.dev/internal/services/agents"
)

// geminiRequest is a request of the generateContent of Google's Gemini API.
type geminiRequest struct {
	SystemInstruction *geminiContent   `json:"systemInstruction,omitempty"`
	Contents          []geminiContent  `json:"contents"`
	GenerationConfig  geminiGeneration `json:"generationConfig"`
}

type geminiContent struct {
	Role  string       `json:"role,omitempty"`
	Parts []geminiPart `json:"parts"`
}

// geminiPart is a part of a content: text, which a thought's is the model's own.
type geminiPart struct {
	Text    string `json:"text"`
	Thought bool   `json:"thought,omitempty"`
}

type geminiGeneration struct {
	MaxOutputTokens int `json:"maxOutputTokens"`
}

type geminiResponse struct {
	ModelVersion string `json:"modelVersion"`
	Candidates   []struct {
		Content      geminiContent `json:"content"`
		FinishReason string        `json:"finishReason"`
	} `json:"candidates"`
	PromptFeedback struct {
		BlockReason string `json:"blockReason"`
	} `json:"promptFeedback"`
	UsageMetadata geminiUsage `json:"usageMetadata"`
}

// geminiUsage is what an answer of the Gemini API says its turn read and wrote: the input it read, with what of it came
// from the cache, the input its tools read, and its output and thinking, counted apart.
type geminiUsage struct {
	PromptTokenCount        int64 `json:"promptTokenCount"`
	CachedContentTokenCount int64 `json:"cachedContentTokenCount"`
	ToolUsePromptTokenCount int64 `json:"toolUsePromptTokenCount"`
	CandidatesTokenCount    int64 `json:"candidatesTokenCount"`
	ThoughtsTokenCount      int64 `json:"thoughtsTokenCount"`
	TotalTokenCount         int64 `json:"totalTokenCount"`
}

// tokens are the turn's tokens by kind, the input its tools read among its input. The output counts the thinking only
// when the total does not hold it apart.
func (u geminiUsage) tokens() agents.Usage {
	out := agents.Usage{InputTokens: u.PromptTokenCount + u.ToolUsePromptTokenCount, CacheReadTokens: u.CachedContentTokenCount,
		OutputTokens: u.CandidatesTokenCount, ReasoningTokens: u.ThoughtsTokenCount}
	if u.PromptTokenCount+u.CandidatesTokenCount+u.ToolUsePromptTokenCount != u.TotalTokenCount {
		out.OutputTokens += u.ThoughtsTokenCount
	}
	return clamped(out)
}

// geminiBlocks are the reasons a candidate finishes that Gemini's filters stopped it: asked again, they stop it again.
var geminiBlocks = []string{"SAFETY", "RECITATION", "LANGUAGE", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "IMAGE_SAFETY"}

// askGemini asks the model s names through Google's Gemini API.
func askGemini(ctx context.Context, s Settings, q question) (reply, error) {
	req := geminiRequest{GenerationConfig: geminiGeneration{MaxOutputTokens: DefaultMaxTokens},
		Contents: []geminiContent{{Role: "user", Parts: []geminiPart{{Text: q.prompt}}}}}
	if q.system != "" {
		req.SystemInstruction = &geminiContent{Parts: []geminiPart{{Text: q.system}}}
	}
	var resp geminiResponse
	endpoint := base(s.URL, addresses[s.Provider]) + "/v1beta/models/" + url.PathEscape(s.Model) + ":generateContent"
	if err := s.caller().post(ctx, endpoint, keyHeader(s.Provider, s.Key), req, &resp); err != nil {
		return reply{}, err
	}
	r := reply{model: resp.ModelVersion, tokens: resp.UsageMetadata.tokens()}
	if len(resp.Candidates) == 0 {
		r.stop, r.blockReason = "blocked", "the prompt was blocked: "+cmp.Or(resp.PromptFeedback.BlockReason, "no reason given")
		return r, nil
	}
	candidate := resp.Candidates[0]
	if r.stop = candidate.FinishReason; slices.Contains(geminiBlocks, r.stop) {
		r.blockReason = r.stop
	}
	for _, p := range candidate.Content.Parts {
		if !p.Thought {
			r.text += p.Text
		}
	}
	return r, nil
}
