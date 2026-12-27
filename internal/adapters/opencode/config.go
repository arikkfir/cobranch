package opencode

import (
	"encoding/json"
	"fmt"
	"strings"

	"cobranch.dev/internal/adapters/models"
	"cobranch.dev/internal/services/harness"
)

// providerName is the one model provider OpenCode is configured with: the agent's, behind the pod's model proxy. The
// policy file of OpenCode's image allows no other by this name.
const providerName = "cobranch"

// subagentName is the one subagent the model may hand work to. OpenCode's own are turned off, since they come with
// its prompts and every tool.
const subagentName = "general"

// The packages of OpenCode that speak each provider's API, and the path of that API under the proxy's address.
var providerPackages = map[string]struct{ name, path string }{
	"anthropic": {"@opencode/ai/providers/anthropic", "/v1"},
	"google":    {"@opencode/ai/providers/google", "/v1beta"},
}

// openAICompatible speaks OpenAI's Chat Completions, as every other provider Cobranch knows does.
const openAICompatible = "@opencode/ai/providers/openai-compatible"

// removedTools are OpenCode's tools that no task gets: its own question, which would wait for nobody, since questions
// go through Cobranch; and those that reach beyond the task, which nobody asked for.
var removedTools = []string{"question", "webfetch", "websearch", "skill", "generate_image", "generate_video", "classify",
	"automation", "automation*", "opencode", "opencode*", "execute"}

// rule is one of OpenCode's permission rules.
type rule struct {
	Action   string `json:"action"`
	Resource string `json:"resource"`
	Effect   string `json:"effect"`
}

// deny is the rule that removes the tools action names.
func deny(action string) rule {
	return rule{Action: action, Resource: "*", Effect: "deny"}
}

// agent is one of OpenCode's agents: a prompt and the rules of the conversations that run as it.
type agent struct {
	Description string `json:"description,omitempty"`
	Mode        string `json:"mode,omitempty"`
	System      string `json:"system,omitempty"`
	Permissions []rule `json:"permissions,omitempty"`
	Disabled    bool   `json:"disabled,omitempty"`
}

// configuration is OpenCode's configuration for the session, as its file holds it: the agent's model alone, behind
// the proxy; the task's tools; the session's agent with Cobranch's prompt and one subagent with its own; the files of
// the repository's rules, which it reads beside the prompt; and the rules that remove what a task doesn't get.
func (p *Program) configuration(s harness.Session, toolsURL, toolsSecret string, rulesFiles []string) ([]byte, error) {
	pkg, base := openAICompatible, p.settings.ModelURL
	if known, ok := providerPackages[p.settings.Provider]; ok {
		pkg, base = known.name, strings.TrimSuffix(p.settings.ModelURL, "/")+known.path
	}
	limit := map[string]int{"output": p.settings.MaxTokens}
	if p.settings.MaxInputTokens > 0 {
		limit["context"] = p.settings.MaxInputTokens
	}
	permissions := []rule{{Action: "*", Resource: "*", Effect: "allow"}}
	for _, name := range removedTools {
		permissions = append(permissions, deny(name))
	}
	if s.ReadOnly {
		permissions = append(permissions, deny("edit"))
	}
	raw, err := json.Marshal(map[string]any{
		"$schema":       "https://opencode.ai/config.json",
		"instructions":  rulesFiles,
		"model":         providerName + "/" + p.settings.Model,
		"default_agent": s.Agent,
		"update":        "disable",
		"share":         "disabled",
		"snapshots":     false,
		"providers": map[string]any{providerName: map[string]any{
			"name": "Cobranch", "package": pkg,
			// The proxy holds the provider's key, and puts it in place of whatever a request carries.
			"settings": map[string]string{"baseURL": base, "apiKey": "none"},
			"models": map[string]any{p.settings.Model: map[string]any{"name": p.settings.Model, "limit": limit,
				"settings": thinkingSettings(p.settings.Provider, p.settings.Thinking)}},
		}},
		"mcp": map[string]any{"servers": map[string]any{toolServerName: map[string]any{
			"type": "remote", "url": toolsURL, "oauth": false, "codemode": false,
			"headers": map[string]string{"Authorization": "Bearer " + toolsSecret},
			// A tool that asks a person waits for the answer, for as long as the task may.
			"timeout": map[string]int64{"execution": toolTimeout.Milliseconds()},
		}}},
		"agents": map[string]agent{
			s.Agent: {Description: "Works the Cobranch task", Mode: "primary", System: s.Prompt},
			subagentName: {Description: "Does one focused piece of work, or an exploration, for the agent, and answers with what it found",
				Mode: "subagent", System: s.SubagentPrompt, Permissions: []rule{deny("subagent"), deny(toolServerName + "_*")}},
			"explore": {Disabled: true},
		},
		"permissions": permissions,
	})
	if err != nil {
		return nil, fmt.Errorf("writing OpenCode's configuration: %w", err)
	}
	return raw, nil
}

// thinkingSettings are the settings with which OpenCode asks a model of provider for its thoughts as t says, in the
// words of the package that speaks the provider's API.
func thinkingSettings(provider string, t models.Thinking) map[string]any {
	switch {
	case !t.Asked:
		return map[string]any{}
	case provider == "google" && t.Budget != 0:
		return map[string]any{"thinkingConfig": map[string]any{"includeThoughts": true, "thinkingBudget": t.Budget}}
	case provider == "google":
		return map[string]any{"thinkingConfig": map[string]any{"includeThoughts": true}}
	case t.Budget != 0:
		return map[string]any{"thinking": map[string]any{"type": "enabled", "budgetTokens": t.Budget}}
	default:
		return map[string]any{"thinking": map[string]any{"type": "adaptive", "display": "summarized"}}
	}
}
