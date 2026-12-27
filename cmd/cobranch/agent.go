package main

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"

	"cobranch.dev/internal/adapters/mcpclient"
	"cobranch.dev/internal/adapters/models"
	"cobranch.dev/internal/adapters/opencode"
	"cobranch.dev/internal/adapters/restclient"
	"cobranch.dev/internal/adapters/workspace"
	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/harness"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/reviewer"
	"cobranch.dev/internal/system/buildinfo"
	"cobranch.dev/internal/system/config"
	"cobranch.dev/internal/system/telemetry"
)

// restTimeout bounds a call of the REST API or the MCP server; a model's turn may take minutes, so a provider's calls end
// only with ctx.
const restTimeout = time.Minute

// runAgent works the task its token names until the task ends: the harness in the task's pod, which the controller
// starts, fitted to the tasks of reviews and of issues, with OpenCode taking the task's turns where the pod holds its
// builds. It exits cleanly once the task ends or Cobranch refuses its token, and fails on what a restart may get past,
// for the controller to start the pod again.
func runAgent(ctx context.Context, lookup config.Lookup, logs io.Writer) error {
	flush, err := telemetry.Setup(ctx, lookup, logs, "agent", buildinfo.Version())
	if err != nil {
		return fmt.Errorf("setting up telemetry: %w", err)
	}
	defer flushTelemetry(ctx, flush)
	cfg, err := config.LoadAgent(lookup)
	if err != nil {
		return fmt.Errorf("configuring: %w", err)
	}
	model, thinking, err := agentModel(ctx, cfg)
	if err != nil {
		return err
	}
	client := &http.Client{Timeout: restTimeout, Transport: otelhttp.NewTransport(http.DefaultTransport)}
	api, err := restclient.New(cfg.REST.String(), cfg.TokenFile, client)
	if err != nil {
		return fmt.Errorf("configuring: %w", err)
	}
	ws, err := workspace.New(cfg.Workspace, cfg.ShellTimeout)
	if err != nil {
		return fmt.Errorf("preparing the workspace: %w", err)
	}
	defer func() { _ = ws.Close() }() // only reads the directory's handle
	ws.WithGit(workspace.Git{URL: cfg.GitURL, TokenFile: cfg.TokenFile})
	tools := ws.Tools()
	if len(cfg.OpenCodeBinaries) > 0 {
		tools = nil // OpenCode's own file, search and shell tools take their place
	}
	work := harness.NewIssueWork(api, api)
	h := harness.New(api, model, cfg.MaxTurns, tools...).WithCheckout(ws).Handle(agents.KindReview, reviewer.New(api)).
		Handle(agents.KindJob, harness.JobRun{}).Handle(issues.KindPlanTask, work).Handle(issues.KindTask, work)
	if len(cfg.OpenCodeBinaries) > 0 {
		h.WithCoder(opencode.New(opencode.Settings{Binaries: cfg.OpenCodeBinaries, Dir: cfg.Workspace,
			ConfigDir: filepath.Join(os.TempDir(), "cobranch-opencode"), Env: ws.Environment(),
			Provider: cfg.ModelProvider, Model: cfg.Model, ModelURL: cfg.ModelURL.String(), MaxTokens: cfg.ModelMaxTokens,
			MaxInputTokens: cfg.ModelMaxInputTokens, Thinking: thinking, Version: buildinfo.Version()}))
	}
	if cfg.MCPURL != "" {
		h.WithToolServer(mcpclient.New(cfg.MCPURL, cfg.TokenFile, buildinfo.Version(), client))
	}
	if err := h.Run(ctx); err != nil {
		return fmt.Errorf("working the task: %w", err)
	}
	return nil
}

// agentModel is the agent's model, with its provider's key from its file, or through the proxy at its URL, which adds
// the key, without one; and how it is asked for its thoughts, which a task whose provider doesn't say goes without.
func agentModel(ctx context.Context, cfg config.Agent) (harness.Model, models.Thinking, error) {
	var key []byte
	if cfg.ModelKeyFile != "" {
		var err error
		if key, err = os.ReadFile(cfg.ModelKeyFile); err != nil {
			return nil, models.Thinking{}, fmt.Errorf("reading the provider's key: %w", err)
		}
	}
	var url string
	if cfg.ModelURL.URL != nil {
		url = cfg.ModelURL.String()
	}
	settings := models.Settings{Provider: cfg.ModelProvider, Model: cfg.Model, Key: strings.TrimSpace(string(key)), URL: url, MaxTokens: cfg.ModelMaxTokens}
	var err error
	if settings.Thinking, err = models.ThinkingOf(ctx, settings); err != nil {
		slog.WarnContext(ctx, "The provider didn't say how its model tells its thoughts: the task goes on without them", "error", err)
	} else {
		slog.InfoContext(ctx, "Working with the model", "provider", settings.Provider, "model", settings.Model,
			"thoughtsAsked", settings.Thinking.Asked, "thinkingBudget", settings.Thinking.Budget)
	}
	model, err := models.New(settings)
	if err != nil {
		return nil, models.Thinking{}, fmt.Errorf("configuring the model: %w", err)
	}
	return model, settings.Thinking, nil
}
