package checkout

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// gitOutput runs git and answers its output.
func gitOutput(t *testing.T, args ...string) string {
	t.Helper()
	out, err := exec.Command("git", args...).CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v: %s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

// origin is a repository of more files than Git unpacks one by one, and its one commit.
func origin(t *testing.T) (dir, sha string) {
	t.Helper()
	dir = t.TempDir()
	gitOutput(t, "init", "--quiet", dir)
	for i := range 150 {
		if err := os.WriteFile(filepath.Join(dir, "file"+strings.Repeat("x", i)), bytes.Repeat([]byte{byte(i)}, 1000+i), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	gitOutput(t, "-C", dir, "add", ".")
	gitOutput(t, "-C", dir, "-c", "user.name=Olivia", "-c", "user.email=olivia@example.com", "commit", "--quiet", "-m", "First")
	return dir, gitOutput(t, "-C", dir, "rev-parse", "HEAD")
}

// serveGit answers a fetch of the repository at dir as Git's smart HTTP protocol does.
func serveGit(t *testing.T, w http.ResponseWriter, r *http.Request, dir string) []byte {
	args := []string{"upload-pack", "--stateless-rpc", dir}
	answer, kind := []byte{}, "result"
	if r.Method == http.MethodGet {
		args = []string{"upload-pack", "--stateless-rpc", "--advertise-refs", dir}
		answer, kind = []byte("001e# service=git-upload-pack\n0000"), "advertisement"
	}
	cmd := exec.Command("git", args...)
	cmd.Env, cmd.Stdin = append(os.Environ(), "GIT_PROTOCOL="+r.Header.Get("Git-Protocol")), r.Body
	out, err := cmd.Output()
	if err != nil && !bytes.Contains(out, []byte("not our ref")) {
		t.Errorf("git %v: %v", args, err)
	}
	w.Header().Set("Content-Type", "application/x-git-upload-pack-"+kind)
	return append(answer, out...)
}

// failure is how a server fails the first count tries of a fetch: answer stands in for its answer to their request of
// method, of the two that a fetch makes.
type failure struct {
	count  int32
	method string
	answer func(w http.ResponseWriter, answer []byte)
}

// cut sends part of an answer, and closes the connection.
func cut(count int32, part func(size int) int) failure {
	return failure{count: count, method: http.MethodPost, answer: func(w http.ResponseWriter, answer []byte) {
		_, _ = w.Write(answer[:part(len(answer))])
		_ = http.NewResponseController(w).Flush()
		panic(http.ErrAbortHandler)
	}}
}

// status answers code.
func status(count int32, code int) failure {
	return failure{count: count, method: http.MethodGet, answer: func(w http.ResponseWriter, _ []byte) {
		http.Error(w, http.StatusText(code), code)
	}}
}

// gitServer serves the repository at dir, but for what f fails, and counts the tries to fetch from it.
func gitServer(t *testing.T, dir string, f failure) (url string, tries *atomic.Int32) {
	t.Helper()
	tries = &atomic.Int32{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		answer := serveGit(t, w, r, dir)
		if r.Method == http.MethodGet {
			tries.Add(1)
		}
		if r.Method == f.method && tries.Load() <= f.count {
			f.answer(w, answer)
			return
		}
		_, _ = w.Write(answer)
	}))
	t.Cleanup(server.Close)
	return server.URL, tries
}

func half(size int) int { return size / 2 }

func TestRunFetchesAgain(t *testing.T) {
	dir, head := origin(t)
	tests := []struct {
		name      string
		failure   failure
		wantTries int32
	}{
		{name: "an answer cut in the middle", failure: cut(2, half), wantTries: 3},
		{name: "an answer cut before it starts", failure: cut(1, func(int) int { return 0 }), wantTries: 2},
		{name: "an answer cut at its end", failure: cut(1, func(size int) int { return size - 1 }), wantTries: 2},
		{name: "a server that is being replaced", failure: status(3, http.StatusServiceUnavailable), wantTries: 4},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			url, tries := gitServer(t, dir, tt.failure)
			workspace := filepath.Join(t.TempDir(), "workspace")
			var stderr bytes.Buffer
			if err := run(context.Background(), Commit{URL: url, Token: "cbr_t", SHA: head, Dir: workspace}, &stderr, time.Millisecond); err != nil {
				t.Fatalf("run() = %v: %s", err, stderr.String())
			}
			if got := tries.Load(); got != tt.wantTries {
				t.Errorf("run() fetched %d times, want %d: %s", got, tt.wantTries, stderr.String())
			}
			if got := gitOutput(t, "-C", workspace, "rev-parse", "HEAD"); got != head {
				t.Errorf("HEAD = %s, want %s", got, head)
			}
			if left, err := filepath.Glob(filepath.Join(workspace, ".git/objects/pack/tmp_*")); err != nil || len(left) > 0 {
				t.Errorf("the tries before left %v, %v", left, err)
			}
		})
	}
}

func TestRunGivesUp(t *testing.T) {
	dir, head := origin(t)
	const unanswered = "the Git server didn't answer in 8 tries: "
	tests := []struct {
		name, sha string
		failure   failure
		wantTries int32
		wantErr   string
	}{
		{name: "a server that never answers whole", sha: head, failure: cut(fetchTryCount, half), wantTries: fetchTryCount, wantErr: unanswered + "git -C"},
		{name: "a token that may not read", sha: head, failure: status(1, http.StatusForbidden), wantTries: 1, wantErr: "remote: Forbidden"},
		{name: "a token that is no more", sha: head, failure: status(1, http.StatusUnauthorized), wantTries: 1, wantErr: "could not read Username"},
		{name: "a repository that isn't there", sha: head, failure: status(1, http.StatusNotFound), wantTries: 1, wantErr: "remote: Not Found"},
		{name: "a commit that isn't there", sha: strings.Repeat("a", 40), wantTries: 1, wantErr: "not our ref"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			url, tries := gitServer(t, dir, tt.failure)
			c := Commit{URL: url, Token: "cbr_t", SHA: tt.sha, Dir: filepath.Join(t.TempDir(), "workspace")}
			err := run(context.Background(), c, &bytes.Buffer{}, time.Millisecond)
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Errorf("run() = %v, want %q", err, tt.wantErr)
			}
			if got := tries.Load(); got != tt.wantTries {
				t.Errorf("run() fetched %d times, want %d", got, tt.wantTries)
			}
		})
	}
}
