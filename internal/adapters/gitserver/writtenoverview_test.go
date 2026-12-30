package gitserver_test

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/markdown"
	"cobranch.dev/internal/adapters/postgres"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/secrets"
)

// noSecrets is an organization without a secret (code.SecretValues).
type noSecrets struct{}

func (noSecrets) Values(context.Context, uuid.UUID, int, int64) ([]secrets.Received, error) {
	return nil, nil
}

// TestWrittenOverviews checks that a Git server has the overview of a repository without a README written as main moves:
// once for its code, kept while main holds the commit it was written from, and dropped with that commit, or for a README.
func TestWrittenOverviews(t *testing.T) {
	t.Parallel()
	s := newStack(t)
	srv := s.server(t.TempDir())
	smart := httptest.NewServer(srv.Handler())
	t.Cleanup(smart.Close)
	secretID := uuid.New()
	keys, model := staticKeys{secretID: "sk-test"}, &pickingModel{answer: "It serves [the site](main.go). ![x](https://evil.example/x.png)"}
	overviews := code.NewService(postgres.NewCodeStore(s.pool), nil, nil, nil).WithOverviews(srv, noSecrets{}, keys, model, markdown.New(nil, nil))
	orgID := query[uuid.UUID](t, s.pool, "SELECT org_id FROM repositories WHERE id = $1", website)
	execStatements(t, s.pool, defaultModelSQL, orgID, secretID)
	dir := clone(t, s.bypassURLOn(smart.URL))
	const written = "It serves [the site](./main.go)."
	steps := []struct {
		name     string
		do       func()
		want     string // whether one is needed, whether another is pending, and the overview
		wantAsks int
	}{
		{name: "code without a README", do: func() { commitToMain(t, dir, "code", map[string]string{"main.go": "package main\n"}, nil) },
			want: "true false " + written, wantAsks: 1},
		{name: "other code", do: func() {
			commitToMain(t, dir, "more", map[string]string{"site.go": "package main\n\nvar site string\n"}, nil)
		}, want: "true true " + written, wantAsks: 1},
		{name: "the code it was written from is back", do: func() { commitToMain(t, dir, "less", nil, []string{"site.go"}) },
			want: "true false " + written, wantAsks: 1},
		{name: "history written again without its commit", do: func() {
			mustGit(t, dir, "checkout", "-q", "--orphan", "again")
			mustGit(t, dir, "commit", "-q", "-m", "again")
			mustGit(t, dir, "push", "-q", "-f", "origin", "HEAD:refs/heads/main")
		}, want: "true true ", wantAsks: 1},
		{name: "a README", do: func() { commitToMain(t, dir, "readme", map[string]string{"README.md": "# Website\n"}, nil) },
			want: "false false ", wantAsks: 1},
	}
	for _, step := range steps {
		step.do()
		if err := overviews.RefreshOverviews(t.Context()); err != nil {
			t.Fatalf("%s: RefreshOverviews() = %v", step.name, err)
		}
		head := strings.TrimSpace(mustGit(t, dir, "rev-parse", "HEAD"))
		got := query[string](t, s.pool, `SELECT sha || ' ' || needed || ' ' || pending || ' ' || body
			FROM written_overviews WHERE repo_id = $1 AND claimed_until IS NULL`, website)
		if want := head + " " + step.want; got != want {
			t.Errorf("%s: found %q, want %q", step.name, got, want)
		}
		if asks := model.count(); asks != step.wantAsks {
			t.Errorf("%s: asked the model %d times in all, want %d", step.name, asks, step.wantAsks)
		}
	}
}
