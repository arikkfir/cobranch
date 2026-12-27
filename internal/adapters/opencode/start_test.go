package opencode_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"syscall"
	"testing"

	"cobranch.dev/internal/adapters/opencode"
	"cobranch.dev/internal/services/harness"
)

// TestStartWaitsForTools starts a stand-in for OpenCode that is slow to reach the task's tools, as the real one is on a
// busy machine: the conversation opens, and so takes its first message, only once OpenCode has them.
func TestStartWaitsForTools(t *testing.T) {
	t.Parallel()
	const pending, connected = `{"name":"task","status":{"status":"pending"}}`, `{"name":"task","status":{"status":"connected"}}`
	tests := []struct {
		name string
		// states are what it says of its tool servers, one answer after another.
		states  []string
		wantErr string
	}{
		{name: "connected at once", states: []string{connected}},
		{name: "its configuration read late, then connecting", states: []string{"", "", pending, pending, connected}},
		{name: "never connected", states: []string{pending, `{"name":"task","status":{"status":"failed","error":"connection refused"}}`},
			wantErr: "OpenCode can't reach the task's tools: failed: connection refused"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			o := &slowOpenCode{states: tt.states}
			server := httptest.NewServer(o)
			t.Cleanup(server.Close)
			work, err := opencode.New(opencode.Settings{Binaries: []string{standIn(t, server.URL)}, Dir: t.TempDir(), ConfigDir: t.TempDir(), Env: os.Environ()}).
				Start(t.Context(), harness.Session{Key: "01a2b8ab-886d-7ae8-b2ec-2a0e60f1ba04", Agent: "task"})
			if err == nil {
				err = work.Close(t.Context())
			}
			if tt.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tt.wantErr) || o.opened.Load() {
					t.Errorf("the start answered %v, and opened a conversation: %t; want %q and none", err, o.opened.Load(), tt.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if int(o.openedAt.Load()) != len(tt.states) {
				t.Errorf("the conversation opened after %d answers, want after the last of %d, which says connected", o.openedAt.Load(), len(tt.states))
			}
		})
	}
}

// slowOpenCode is OpenCode's server as far as a start asks it: it says of its tool servers each of states in turn, and
// keeps whether a conversation opened, and after how many of them.
type slowOpenCode struct {
	states               []string
	askedCount, openedAt atomic.Int32
	opened               atomic.Bool
}

func (o *slowOpenCode) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.URL.Path == "/api/mcp":
		n := int(o.askedCount.Add(1))
		_, _ = fmt.Fprintf(w, `{"data":[%s]}`, o.states[min(n, len(o.states))-1]) // a failed write fails the start
	case r.URL.Path == "/api/event":
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	case r.Method == http.MethodPost:
		o.openedAt.Store(o.askedCount.Load())
		o.opened.Store(true)
	default:
		http.NotFound(w, r)
	}
}

// standIn is a program that starts as OpenCode does and says that it listens at url.
func standIn(t *testing.T, url string) string {
	t.Helper()
	file := filepath.Join(t.TempDir(), "opencode")
	script := "#!/bin/sh\nif [ \"$1\" = serve ]; then\n  echo \"server listening on " + url + "\"\n  exec sleep 60\nfi\n"
	// A process that another test forks meanwhile would hold the file open for writing, and it couldn't be run.
	syscall.ForkLock.RLock()
	err := os.WriteFile(file, []byte(script), 0o700) //nolint:gosec // it is run
	syscall.ForkLock.RUnlock()
	if err != nil {
		t.Fatal(err)
	}
	return file
}
