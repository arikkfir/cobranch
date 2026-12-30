package gitserver_test

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"cobranch.dev/internal/adapters/checkout"
)

// TestSharedCheckout checks one commit out as many jobs at once, as a push's do, and counts the packs the Git server
// built: one, whatever is pushed meanwhile, and none for who may not read the repository.
func TestSharedCheckout(t *testing.T) {
	t.Parallel()
	s := newStack(t)
	limits := s.recordFetchLimits()
	base := s.serve(t.TempDir())
	dir := clone(t, s.websiteURL(base, olivia))
	head := commit(t, dir, "README.md", "# Website\n")
	mustGit(t, dir, "push", "-q", "origin", "HEAD:refs/heads/main")
	if err := os.WriteFile(limits, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	run := func(token string) (string, error) {
		workspace := filepath.Join(t.TempDir(), "workspace")
		var stderr bytes.Buffer
		if err := checkout.Run(context.Background(), checkout.Commit{URL: base + "/acme/website.git", Token: token, SHA: head, Dir: workspace}, &stderr); err != nil {
			return stderr.String(), err
		}
		readme, err := os.ReadFile(filepath.Join(workspace, "README.md"))
		return string(readme), err
	}
	reader := s.token(gwen)
	var jobs sync.WaitGroup
	for range 9 {
		jobs.Go(func() {
			if got, err := run(reader); err != nil || got != "# Website\n" {
				t.Errorf("the checkout = %q, %v, want the commit's README.md", got, err)
			}
		})
	}
	jobs.Wait()
	commit(t, dir, "index.html", "<h1>Acme</h1>\n")
	mustGit(t, dir, "push", "-q", "origin", "HEAD:refs/heads/home")
	if got, err := run(reader); err != nil {
		t.Errorf("a checkout after another push: %v\n%s", err, got)
	}
	if got, err := run(s.token(nia)); err == nil {
		t.Errorf("a checkout by who may not read the repository = %q, want it refused", got)
	}
	built, err := os.ReadFile(limits)
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Count(string(built), "\n"); got != 1 {
		t.Errorf("git upload-pack ran %d times, want once", got)
	}
}
