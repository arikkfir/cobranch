package models

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"
)

// Thinking is how a model is asked to tell what it thinks. The zero value doesn't ask.
type Thinking struct {
	Asked bool
	// Budget is the most tokens the model may think in a turn, for a model that can't be asked without saying it:
	// dynamicBudget leaves it to the model. 0 for any other, which decides by itself.
	Budget int
}

const (
	// thinkingBudget is the Budget of Anthropic's models that take no request without one: half of what a turn writes
	// by default, so that the other half is left for what the model says and calls.
	thinkingBudget = DefaultMaxTokens / 2
	// dynamicBudget is Google's word for as much as the model finds a turn needs.
	dynamicBudget = -1
	// describeTimeout is how long a provider gets to say what its model can do. The task waits for it.
	describeTimeout = time.Minute
)

// ThinkingOf is how the model s names is asked for its thoughts, by what its provider says the model can do: a model that
// can't think refuses every turn that asks it to. Only Anthropic's and Google's models wait to be asked. A task asks once,
// before its first turn, and works without the thoughts of a model whose provider didn't say.
func ThinkingOf(ctx context.Context, s Settings) (Thinking, error) {
	path := modelPath(s.Provider, s.Model)
	if path == "" {
		return Thinking{}, nil
	}
	ctx, cancel := context.WithTimeout(ctx, describeTimeout)
	defer cancel()
	headers := keyHeader(s.Provider, s.Key)
	if s.Provider == "anthropic" {
		headers["anthropic-version"] = anthropicVersion
	}
	var described modelDescription
	if err := s.caller().exchange(ctx, http.MethodGet, base(s.URL, addresses[s.Provider])+path, headers, nil, &described); err != nil {
		return Thinking{}, fmt.Errorf("asking what %s can do: %w", s.Model, err)
	}
	types := described.Capabilities.Thinking.Types
	switch {
	// Gemini 2.5 Flash-Lite thinks only when given a budget, and refuses to tell its thoughts without one.
	case described.Thinking && strings.HasPrefix(s.Model, "gemini-2.5-"):
		return Thinking{Asked: true, Budget: dynamicBudget}, nil
	// Google hosts other models too, such as Gemma, and says of Gemini's alone that they tell their thoughts.
	case described.Thinking && strings.HasPrefix(s.Model, "gemini-"), types.Adaptive.Supported:
		return Thinking{Asked: true}, nil
	case types.Enabled.Supported:
		return Thinking{Asked: true, Budget: thinkingBudget}, nil
	default:
		return Thinking{}, nil
	}
}

// modelDescription is what a provider says a model can do: Google in one word, Anthropic by the ways the model takes a
// request to think, at its own measure (adaptive) or within a budget (enabled).
type modelDescription struct {
	Thinking     bool `json:"thinking"`
	Capabilities struct {
		Thinking struct {
			Types struct {
				Adaptive capability `json:"adaptive"`
				Enabled  capability `json:"enabled"`
			} `json:"types"`
		} `json:"thinking"`
	} `json:"capabilities"`
}

type capability struct {
	Supported bool `json:"supported"`
}

// modelPath is where provider says what model can do, as the proxy serves it too; empty for a provider whose models tell
// their thoughts unasked, or never.
func modelPath(provider, model string) string {
	switch provider {
	case "anthropic":
		return "/v1/models/" + model
	case "google":
		return "/v1beta/models/" + model
	default:
		return ""
	}
}
