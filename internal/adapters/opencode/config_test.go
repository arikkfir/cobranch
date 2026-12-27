package opencode

import (
	"encoding/json"
	"maps"
	"slices"
	"testing"

	"cobranch.dev/internal/adapters/models"
	"cobranch.dev/internal/services/harness"
)

// written is what the tests read of the configuration OpenCode gets.
type written struct {
	Instructions []string `json:"instructions"`
	Model        string   `json:"model"`
	DefaultAgent string   `json:"default_agent"`
	Update       string   `json:"update"`
	Share        string   `json:"share"`
	Providers    map[string]struct {
		Package  string            `json:"package"`
		Settings map[string]string `json:"settings"`
		Models   map[string]struct {
			Limit    map[string]int  `json:"limit"`
			Settings json.RawMessage `json:"settings"`
		} `json:"models"`
	} `json:"providers"`
	MCP struct {
		Servers map[string]struct {
			Type    string            `json:"type"`
			URL     string            `json:"url"`
			Headers map[string]string `json:"headers"`
		} `json:"servers"`
	} `json:"mcp"`
	Agents      map[string]agent `json:"agents"`
	Permissions []rule           `json:"permissions"`
}

func TestConfiguration(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name        string
		settings    Settings
		session     harness.Session
		rulesFiles  []string
		wantPackage string
		wantBaseURL string
		wantLimit   map[string]int
		wantEdits   bool
	}{
		{name: "a review on a model that speaks OpenAI's API", wantPackage: "@opencode/ai/providers/openai-compatible", wantBaseURL: "http://127.0.0.1:8090",
			settings: Settings{Provider: "deepseek", Model: "deepseek-chat", ModelURL: "http://127.0.0.1:8090", MaxTokens: 8192, MaxInputTokens: 128000},
			session:  harness.Session{Agent: "review", ReadOnly: true}, rulesFiles: []string{"/tmp/x/AGENTS.md"},
			wantLimit: map[string]int{"output": 8192, "context": 128000}},
		{name: "a task that changes files, on Anthropic's", wantPackage: "@opencode/ai/providers/anthropic", wantBaseURL: "http://127.0.0.1:8090/v1",
			settings: Settings{Provider: "anthropic", Model: "test-model", ModelURL: "http://127.0.0.1:8090/", MaxTokens: 4096},
			session:  harness.Session{Agent: "task"}, rulesFiles: []string{}, wantLimit: map[string]int{"output": 4096}, wantEdits: true},
		{name: "one on Google's", wantPackage: "@opencode/ai/providers/google", wantBaseURL: "http://127.0.0.1:8090/v1beta",
			settings: Settings{Provider: "google", Model: "test-model", ModelURL: "http://127.0.0.1:8090", MaxTokens: 4096},
			session:  harness.Session{Agent: "task"}, rulesFiles: []string{}, wantLimit: map[string]int{"output": 4096}, wantEdits: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			tt.session.Prompt, tt.session.SubagentPrompt = "The task's prompt.", "A subagent's prompt."
			raw, err := New(tt.settings).configuration(tt.session, "http://127.0.0.1:4100/", "s3cret", tt.rulesFiles)
			if err != nil {
				t.Fatal(err)
			}
			var got written
			if err := json.Unmarshal(raw, &got); err != nil {
				t.Fatal(err)
			}
			got.check(t, tt.settings, tt.session, tt.wantPackage, tt.wantBaseURL, tt.wantLimit)
			if slices.Contains(got.Permissions, deny("edit")) == tt.wantEdits {
				t.Errorf("the rules are %+v, with edits allowed: %t", got.Permissions, tt.wantEdits)
			}
			if !slices.Equal(got.Instructions, tt.rulesFiles) {
				t.Errorf("it reads the rules of %v, want %v", got.Instructions, tt.rulesFiles)
			}
		})
	}
}

// check checks what every configuration holds: Cobranch's provider alone, the task's tools, its agent and one
// subagent, and the rules that remove what no task gets.
func (got written) check(t *testing.T, settings Settings, session harness.Session, wantPackage, wantBaseURL string, wantLimit map[string]int) {
	t.Helper()
	provider, model := got.Providers[providerName], got.Providers[providerName].Models[settings.Model]
	if len(got.Providers) != 1 || got.Model != "cobranch/"+settings.Model || provider.Package != wantPackage ||
		provider.Settings["baseURL"] != wantBaseURL || provider.Settings["apiKey"] != "none" || !maps.Equal(model.Limit, wantLimit) {
		t.Errorf("the model is %q of providers %+v, want Cobranch's alone, through %s at %s, with limits %v",
			got.Model, got.Providers, wantPackage, wantBaseURL, wantLimit)
	}
	server := got.MCP.Servers[toolServerName]
	if len(got.MCP.Servers) != 1 || server.Type != "remote" || server.URL != "http://127.0.0.1:4100/" || server.Headers["Authorization"] != "Bearer s3cret" {
		t.Errorf("the tool servers are %+v, want the task's alone, with its secret", got.MCP.Servers)
	}
	own, sub := got.Agents[session.Agent], got.Agents[subagentName]
	if got.DefaultAgent != session.Agent || own.Mode != "primary" || own.System != "The task's prompt." || len(own.Permissions) != 0 || len(got.Agents) != 3 {
		t.Errorf("the agents are %+v, want the task's own, with its prompt", got.Agents)
	}
	if sub.Mode != "subagent" || sub.System != "A subagent's prompt." || !got.Agents["explore"].Disabled ||
		!slices.Equal(sub.Permissions, []rule{deny("subagent"), deny("task_*")}) {
		t.Errorf("the agents are %+v, want one subagent, which gets no subagent and none of the task's tools", got.Agents)
	}
	if got.Permissions[0] != (rule{Action: "*", Resource: "*", Effect: "allow"}) || !slices.Contains(got.Permissions, deny("question")) ||
		!slices.Contains(got.Permissions, deny("webfetch")) || got.Update != "disable" || got.Share != "disabled" {
		t.Errorf("the rules are %+v, updates %q and sharing %q; want OpenCode's question and web tools removed, and neither", got.Permissions, got.Update, got.Share)
	}
}

// TestThinkingSettings asks each provider's models for their thoughts in the words of OpenCode's package for it.
func TestThinkingSettings(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name, provider string
		thinking       models.Thinking
		want           string
	}{
		{name: "a model that isn't asked", provider: "anthropic", want: `{}`},
		{name: "Anthropic's", provider: "anthropic", thinking: models.Thinking{Asked: true}, want: `{"thinking":{"display":"summarized","type":"adaptive"}}`},
		{name: "one of Anthropic's with a budget", provider: "anthropic", thinking: models.Thinking{Asked: true, Budget: 4096},
			want: `{"thinking":{"budgetTokens":4096,"type":"enabled"}}`},
		{name: "Google's", provider: "google", thinking: models.Thinking{Asked: true}, want: `{"thinkingConfig":{"includeThoughts":true}}`},
		{name: "one of Google's with a budget", provider: "google", thinking: models.Thinking{Asked: true, Budget: -1},
			want: `{"thinkingConfig":{"includeThoughts":true,"thinkingBudget":-1}}`},
	}
	for _, tt := range tests {
		raw, err := New(Settings{Provider: tt.provider, Model: "test-model", Thinking: tt.thinking}).configuration(harness.Session{Agent: "task"}, "", "", nil)
		if err != nil {
			t.Fatal(err)
		}
		var got written
		if err := json.Unmarshal(raw, &got); err != nil {
			t.Fatal(err)
		}
		if settings := string(got.Providers[providerName].Models["test-model"].Settings); settings != tt.want {
			t.Errorf("%s: the model's settings are %s, want %s", tt.name, settings, tt.want)
		}
	}
}

// The harness tells the model how OpenCode names the task's tools: the two must agree.
func TestToolPrefix(t *testing.T) {
	t.Parallel()
	if toolServerName+"_" != harness.ToolPrefix {
		t.Errorf("OpenCode names the task's tools %s_<tool>, and the harness tells the model %s<tool>", toolServerName, harness.ToolPrefix)
	}
}
