package opencode

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"syscall"
	"time"

	"cobranch.dev/internal/services/harness"
)

// work is OpenCode at work on a task's session (harness.Coding): its server's process, the tool server it calls, and
// the steps read from its events.
type work struct {
	// session is the ID of the task's conversation, and resumed whether the server had it saved.
	session string
	resumed bool
	// base is the server's address, and password what it admits requests with.
	base, password string
	http           *http.Client
	tools          *toolServer
	configDir      string
	cmd            *exec.Cmd
	// exited closes once the process ended, as exitErr says.
	exited  chan struct{}
	exitErr error
	// steps carries the steps read from the events, until done closes, which Close does; eventsErr is why the reading
	// ended, once steps closed.
	steps     chan harness.Step
	done      chan struct{}
	eventsErr error
	// stopEvents ends the reading of the events.
	stopEvents context.CancelFunc
}

var _ harness.Coding = (*work)(nil)

// Resumed reports whether OpenCode had the conversation saved (harness.Coding).
func (w *work) Resumed() bool { return w.resumed }

// reachTools waits until OpenCode is connected to the task's tools, for startTimeout at most. It connects by itself once
// it is asked about them, and gives a turn that comes earlier 2 seconds, then asks the model without them: a busy
// machine takes longer.
func (w *work) reachTools(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, startTimeout)
	defer cancel()
	next := time.NewTicker(toolsInterval)
	defer next.Stop()
	for {
		status, body, err := w.request(ctx, http.MethodGet, "/api/mcp", nil)
		switch {
		case err != nil:
			return err
		case status != http.StatusOK:
			return fmt.Errorf("asking whether OpenCode reached the task's tools: it answered %d: %s", status, body)
		}
		connected, err := toolsConnected(body)
		if connected || err != nil {
			return err
		}
		select {
		case <-next.C:
		case <-ctx.Done():
			return fmt.Errorf("waiting for OpenCode to reach the task's tools: %w", ctx.Err())
		}
	}
}

// toolsConnected reads what OpenCode says of its tool servers: whether it is connected to the task's, or why it can't.
// It lists none until it has read its configuration.
func toolsConnected(body []byte) (bool, error) {
	var servers struct {
		Data []struct {
			Name   string `json:"name"`
			Status struct {
				Status string `json:"status"`
				Error  string `json:"error"`
			} `json:"status"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &servers); err != nil {
		return false, fmt.Errorf("reading whether OpenCode reached the task's tools: %w", err)
	}
	for _, s := range servers.Data {
		if s.Name != toolServerName || s.Status.Status == "pending" {
			continue
		}
		if s.Status.Status != "connected" {
			return false, fmt.Errorf("OpenCode can't reach the task's tools: %s: %s", s.Status.Status, s.Status.Error)
		}
		return true, nil
	}
	return false, nil
}

// open follows the server's events, then finds the task's conversation, or creates it as agent. The events come first,
// so that none of the conversation's is missed.
func (w *work) open(ctx context.Context, agent string) error {
	ectx, cancel := context.WithCancel(context.WithoutCancel(ctx))
	w.stopEvents = cancel
	stream, err := w.events(ectx)
	if err != nil {
		return err
	}
	go w.read(ectx, stream)
	status, _, err := w.request(ctx, http.MethodGet, "/api/session/"+w.session, nil)
	switch {
	case err != nil:
		return err
	case status == http.StatusOK:
		w.resumed = true
		return nil
	case status != http.StatusNotFound:
		return fmt.Errorf("finding the task's conversation: OpenCode answered %d", status)
	}
	status, body, err := w.request(ctx, http.MethodPost, "/api/session", map[string]any{"id": w.session, "agent": agent, "title": "Cobranch task"})
	if err != nil {
		return err
	}
	if status != http.StatusOK {
		return fmt.Errorf("creating the task's conversation: OpenCode answered %d: %s", status, body)
	}
	return nil
}

// Send gives the model a message, which starts OpenCode on it, or reaches a busy model at its next turn
// (harness.Coding).
func (w *work) Send(ctx context.Context, text string) error {
	status, body, err := w.request(ctx, http.MethodPost, "/api/session/"+w.session+"/prompt", map[string]any{"text": text})
	if err != nil {
		return err
	}
	if status != http.StatusOK {
		return fmt.Errorf("sending a message: OpenCode answered %d: %s", status, body)
	}
	return nil
}

// Next waits for OpenCode's next step (harness.Coding): an error once its events end, as they do when it dies.
func (w *work) Next(ctx context.Context) (harness.Step, error) {
	select {
	case step, ok := <-w.steps:
		if ok {
			return step, nil
		}
		return harness.Step{}, fmt.Errorf("OpenCode's events ended: %w", w.eventsErr)
	case <-ctx.Done():
		return harness.Step{}, fmt.Errorf("waiting for OpenCode's next step: %w", ctx.Err())
	}
}

// Close stops OpenCode, with whatever its conversations run, and the tool server, and removes its configuration
// (harness.Coding). Its conversations stay saved in its own files, for the task's next pod.
func (w *work) Close(ctx context.Context) error {
	var errs []error
	if w.stopEvents != nil {
		w.stopEvents()
	}
	select {
	case <-w.done:
	default:
		close(w.done)
	}
	if w.cmd != nil {
		errs = append(errs, w.stop(ctx))
	}
	if w.tools != nil {
		errs = append(errs, w.tools.close())
	}
	if w.configDir != "" {
		if err := os.RemoveAll(w.configDir); err != nil {
			errs = append(errs, fmt.Errorf("removing OpenCode's configuration: %w", err))
		}
	}
	return errors.Join(errs...)
}

// stop ends OpenCode's process and those it started: it is asked to end, and killed when it hasn't within stopTimeout
// or by the time ctx ends.
func (w *work) stop(ctx context.Context) error {
	group := -w.cmd.Process.Pid
	if err := syscall.Kill(group, syscall.SIGTERM); err != nil && !errors.Is(err, syscall.ESRCH) {
		return fmt.Errorf("asking OpenCode to end: %w", err)
	}
	timeout := time.NewTimer(stopTimeout)
	defer timeout.Stop()
	select {
	case <-w.exited:
		return nil
	case <-timeout.C:
	case <-ctx.Done():
	}
	if err := syscall.Kill(group, syscall.SIGKILL); err != nil && !errors.Is(err, syscall.ESRCH) {
		return fmt.Errorf("killing OpenCode: %w", err)
	}
	<-w.exited
	return nil
}

// request asks OpenCode's server for path with method, sending in as JSON unless it is nil, and answers the status
// and the body.
func (w *work) request(ctx context.Context, method, path string, in any) (int, []byte, error) {
	var body io.Reader
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return 0, nil, fmt.Errorf("writing a request of OpenCode: %w", err)
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, w.base+path, body)
	if err != nil {
		return 0, nil, fmt.Errorf("writing a request of OpenCode: %w", err)
	}
	req.SetBasicAuth("opencode", w.password)
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := w.http.Do(req)
	if err != nil {
		return 0, nil, fmt.Errorf("asking OpenCode for %s: %w", path, err)
	}
	defer func() { _ = res.Body.Close() }() // the answer is read whole
	out, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return 0, nil, fmt.Errorf("reading OpenCode's answer for %s: %w", path, err)
	}
	return res.StatusCode, out, nil
}
