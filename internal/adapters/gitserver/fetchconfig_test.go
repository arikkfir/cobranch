package gitserver_test

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// TestFetchMemory fetches Acme's public website over HTTPS and SSH, as its maintainer and as a visitor, from a server
// whose git writes down how many of the objects it expands each fetch may keep in memory.
func TestFetchMemory(t *testing.T) {
	t.Parallel()
	s := newPublicSite(t)
	limits := s.recordFetchLimits()
	https := s.serve(t.TempDir())
	sshBase, hostKey := s.serveSSH(t.TempDir())
	maintainer, visitor := s.sshClient(olivia, hostKey), s.sshClient(nia, hostKey)
	tests := []struct {
		name  string
		fetch func(t *testing.T) (string, error)
	}{
		{name: "its maintainer over HTTPS", fetch: func(t *testing.T) (string, error) {
			t.Helper()
			return gitCmd(t, t.TempDir(), "clone", "-q", s.websiteURL(https, olivia))
		}},
		{name: "its maintainer over HTTPS in protocol v2", fetch: func(t *testing.T) (string, error) {
			t.Helper()
			return gitCmd(t, t.TempDir(), "-c", "protocol.version=2", "clone", "-q", s.websiteURL(https, olivia))
		}},
		{name: "a visitor over HTTPS", fetch: func(t *testing.T) (string, error) {
			t.Helper()
			return gitCmd(t, t.TempDir(), "clone", "-q", s.url(https, "", "acme/website.git"))
		}},
		{name: "its maintainer over SSH", fetch: func(t *testing.T) (string, error) {
			t.Helper()
			return sshGit(t, maintainer, t.TempDir(), "clone", "-q", sshBase+"/acme/website.git")
		}},
		{name: "a visitor over SSH", fetch: func(t *testing.T) (string, error) {
			t.Helper()
			return sshGit(t, visitor, t.TempDir(), "clone", "-q", sshBase+"/acme/website.git")
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if err := os.WriteFile(limits, nil, 0o600); err != nil {
				t.Fatal(err)
			}
			if out, err := tt.fetch(t); err != nil {
				t.Fatalf("git clone: %v\n%s", err, out)
			}
			got, err := os.ReadFile(limits)
			if err != nil {
				t.Fatal(err)
			}
			// A fetch in protocol v2 runs git upload-pack for the refs too.
			lines := strings.Fields(string(got))
			if len(lines) == 0 || slices.ContainsFunc(lines, func(limit string) bool { return limit != "8m" }) {
				t.Errorf("the fetch kept up to %q, want 8m each time git upload-pack ran", lines)
			}
		})
	}
}

// recordFetchLimits has the servers the stack makes from then on run a git that writes the limit of each fetch's
// git upload-pack to a file, a line each, and returns the file.
func (s *stack) recordFetchLimits() string {
	s.t.Helper()
	dir := s.t.TempDir()
	limits := filepath.Join(dir, "limits")
	s.gitPath = filepath.Join(dir, "git")
	script := `#!/bin/sh
case "$*" in
*--advertise-refs*) ;;
upload-pack*) git config --get core.deltaBaseCacheLimit >> '` + limits + `' || echo unset >> '` + limits + `' ;;
esac
exec git "$@"
`
	if err := os.WriteFile(s.gitPath, []byte(script), 0o700); err != nil {
		s.t.Fatal(err)
	}
	return limits
}
