// Package opencode runs OpenCode, the coding agent's program that takes a task's turns in place of the harness's own
// loop (https://github.com/arikkfir-org/cobranch/blob/main/docs/cobranch/designs/agents.mdx, "OpenCode"). It implements
// the harness's Coder port: it starts OpenCode's server in the task's pod with a configuration of Cobranch's alone,
// serves it the task's tools over MCP, sends it the harness's messages and reads its events, every conversation's, a
// subagent's too, into the steps the harness records.
package opencode

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/adapters/models"
	"cobranch.dev/internal/services/harness"
)

var tracer = otel.Tracer("cobranch.dev/internal/adapters/opencode")

// Version is the version of OpenCode that Cobranch runs, the one its image holds and this package was tested with.
const Version = "2.6.7"

// How long OpenCode gets.
const (
	// startTimeout is how long its server may take to listen, and then to reach the task's tools.
	startTimeout = 2 * time.Minute
	// toolsInterval is how often it is asked whether it reached them.
	toolsInterval = 100 * time.Millisecond
	// stopTimeout is how long it may take to end once told to, before it is killed.
	stopTimeout = 10 * time.Second
	// toolTimeout is the longest one call of a task's tool may last.
	toolTimeout = 24 * time.Hour
)

// listening is what OpenCode's server prints before its address, once it listens.
const listening = "server listening on "

// rulesFile is the file that holds the repository's rules for OpenCode, as the repository names its own.
const rulesFile = "AGENTS.md"

// Settings are what OpenCode runs with in a task's pod.
type Settings struct {
	// Binaries are OpenCode's builds, one for each C library an agent's image may have: the first that runs is used.
	Binaries []string
	// Dir is the folder it starts in, the task's workspace. It reads no rules or configuration from there, which a
	// branch may push: only what Cobranch gives it.
	Dir string
	// ConfigDir is the folder its configuration and the repository's rules are written in while it runs, the same in
	// every pod of a conversation: OpenCode tells the model again of rules whose file moved.
	ConfigDir string
	// Env is the environment it and its shell commands get: the harness's own without Cobranch's variables.
	Env []string
	// Provider and Model name the agent's model, which it reaches at ModelURL, the pod's model proxy.
	Provider, Model, ModelURL string
	// MaxTokens is the most tokens a turn may write, and MaxInputTokens the most the model reads, which OpenCode
	// shortens a conversation to stay under; 0 where nobody knows.
	MaxTokens, MaxInputTokens int
	// Thinking is how the model is asked for its thoughts, which OpenCode doesn't do by itself.
	Thinking models.Thinking
	// Version is the harness's own, which the tool server reports.
	Version string
}

// Program is OpenCode in a task's pod (harness.Coder).
type Program struct {
	settings Settings
}

var _ harness.Coder = (*Program)(nil)

// New returns the Program that runs with s.
func New(s Settings) *Program {
	return &Program{settings: s}
}

// Start starts OpenCode's server for the session, finds or creates its conversation and follows its events
// (harness.Coder). An image that runs none of the builds is unfit for any task.
func (p *Program) Start(ctx context.Context, s harness.Session) (_ harness.Coding, err error) {
	ctx, span := tracer.Start(ctx, "opencode.Program.Start", trace.WithAttributes(attribute.String("cobranch.opencode.agent", s.Agent)))
	defer span.End()
	defer func() {
		if err != nil {
			span.RecordError(err)
			span.SetStatus(codes.Error, err.Error())
		}
	}()
	binary, err := p.binary(ctx)
	if err != nil {
		return nil, err
	}
	w := &work{session: "ses_" + strings.ReplaceAll(s.Key, "-", ""), steps: make(chan harness.Step, 64), done: make(chan struct{}),
		http: &http.Client{}}
	defer func() {
		if err != nil {
			_ = w.Close(context.WithoutCancel(ctx)) // the failure that ends the start is the one to report
		}
	}()
	secrets, err := randomSecrets(2)
	if err != nil {
		return nil, err
	}
	w.password = secrets[0]
	if w.tools, err = serveTools(ctx, s.Tools, p.settings.Version, secrets[1]); err != nil {
		return nil, err
	}
	w.configDir = p.settings.ConfigDir
	if err = os.MkdirAll(w.configDir, 0o700); err != nil {
		return nil, fmt.Errorf("making the folder of OpenCode's configuration: %w", err)
	}
	configFile, err := p.configure(s, w.configDir, w.tools.url(), secrets[1])
	if err != nil {
		return nil, err
	}
	if err := w.serve(ctx, binary, p.settings.Dir, p.environment(configFile, w.password)); err != nil {
		return nil, err
	}
	if err := w.reachTools(ctx); err != nil {
		return nil, err
	}
	if err := w.open(ctx, s.Agent); err != nil {
		return nil, err
	}
	slog.InfoContext(ctx, "OpenCode works the task", "version", Version, "binary", binary, "resumed", w.resumed)
	return w, nil
}

// binary is the first of OpenCode's builds that runs in this image: one built for another C library doesn't start.
func (p *Program) binary(ctx context.Context) (string, error) {
	var failures []string
	for _, b := range p.settings.Binaries {
		probe := exec.CommandContext(ctx, b, "--version")
		// As it will run: it writes its log under the home folder even to say its version.
		probe.Env = p.settings.Env
		out, err := probe.CombinedOutput()
		if err == nil {
			return b, nil
		}
		failures = append(failures, fmt.Sprintf("%s: %v: %s", filepath.Base(b), err, strings.TrimSpace(string(out[:min(len(out), 200)]))))
	}
	if ctx.Err() != nil {
		return "", fmt.Errorf("finding the build of OpenCode that runs here: %w", ctx.Err())
	}
	return "", &harness.UnfitError{Reason: "The agent's image can't run OpenCode " + Version + ", which needs glibc, or musl with the " +
		"C++ standard library (libstdc++ and libgcc): " + strings.Join(failures, "; ")}
}

// configure writes OpenCode's configuration for the session in dir, with the repository's rules in a file beside it,
// and answers the configuration's file.
func (p *Program) configure(s harness.Session, dir, toolsURL, toolsSecret string) (string, error) {
	rulesFiles := []string{}
	if s.Rules != "" {
		rulesFiles = append(rulesFiles, filepath.Join(dir, rulesFile))
		if err := os.WriteFile(rulesFiles[0], []byte(s.Rules), 0o600); err != nil {
			return "", fmt.Errorf("writing the repository's rules: %w", err)
		}
	}
	config, err := p.configuration(s, toolsURL, toolsSecret, rulesFiles)
	if err != nil {
		return "", err
	}
	configFile := filepath.Join(dir, "opencode.json")
	if err := os.WriteFile(configFile, config, 0o600); err != nil {
		return "", fmt.Errorf("writing OpenCode's configuration: %w", err)
	}
	return configFile, nil
}

// environment is what OpenCode runs with: the settings' environment, its configuration from configFile alone, never
// the workspace's or another tool's, its server behind password, and nothing fetched or updated from its maker.
func (p *Program) environment(configFile, password string) []string {
	return append(append([]string(nil), p.settings.Env...),
		"OPENCODE_CONFIG="+configFile,
		"OPENCODE_SERVER_PASSWORD="+password,
		"OPENCODE_DISABLE_PROJECT_CONFIG=1",
		"OPENCODE_DISABLE_CLAUDE_CODE=1",
		"OPENCODE_DISABLE_MODELS_FETCH=1",
		"OPENCODE_DISABLE_AUTOUPDATE=1")
}

// randomSecrets answers n secrets nobody can guess.
func randomSecrets(n int) ([]string, error) {
	out := make([]string, n)
	for i := range out {
		raw := make([]byte, 24)
		if _, err := rand.Read(raw); err != nil {
			return nil, fmt.Errorf("making a secret: %w", err)
		}
		out[i] = hex.EncodeToString(raw)
	}
	return out, nil
}

// follow reads OpenCode's output to its end: the address it listens at goes to address, once, and every other line to
// log, the pod's, which is all there is to tell it on. A line too long for the scanner ends the lines while OpenCode
// runs on, and it would block on output nobody reads, so the rest goes to log as it comes.
func follow(output io.Reader, log io.Writer, address chan<- string) {
	lines := bufio.NewScanner(output)
	for lines.Scan() {
		if rest, ok := strings.CutPrefix(lines.Text(), listening); ok {
			select {
			case address <- strings.TrimSpace(rest):
			default:
			}
			continue
		}
		_, _ = io.WriteString(log, lines.Text()+"\n") // a log that can't be written leaves nowhere to say so
	}
	_, _ = io.Copy(log, output) // as above
}

// serve starts OpenCode's server in dir with env, and waits until it listens: the address it prints is the one the
// work reaches it at. Its process outlives ctx, until Close.
func (w *work) serve(ctx context.Context, binary, dir string, env []string) error {
	cmd := exec.Command(binary, "serve", "--hostname", "127.0.0.1", "--port", "0") //nolint:noctx // it runs until Close stops it, past the context that starts it
	cmd.Dir, cmd.Env, cmd.Stderr = dir, env, os.Stderr
	// Its own process group, so that Close stops the shell commands it started with it.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return fmt.Errorf("reading OpenCode's output: %w", err)
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("starting OpenCode: %w", err)
	}
	w.cmd, w.exited = cmd, make(chan struct{})
	address := make(chan string, 1)
	go func() {
		defer close(w.exited)
		follow(stdout, os.Stderr, address)
		w.exitErr = cmd.Wait()
	}()
	timeout := time.NewTimer(startTimeout)
	defer timeout.Stop()
	select {
	case w.base = <-address:
		return nil
	case <-w.exited:
		return fmt.Errorf("OpenCode ended before it listened: %w", w.exitErr)
	case <-timeout.C:
		return fmt.Errorf("OpenCode didn't listen within %s", startTimeout)
	case <-ctx.Done():
		return fmt.Errorf("waiting for OpenCode to listen: %w", ctx.Err())
	}
}
