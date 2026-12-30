package main

import (
	"context"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"testing"
	"time"

	"cobranch.dev/internal/adapters/postgres"
	"cobranch.dev/internal/adapters/postgres/postgrestest"
)

// TestMain runs the test binary as the cobranch binary when a Git server's hook runs it as one.
func TestMain(m *testing.M) {
	if len(os.Args) == 2 && os.Args[1] == "git-hook" {
		if os.Getenv("GORACE") == "" { // one built with -race sleeps a second as it exits, unless it is told not to
			_ = syscall.Exec(os.Args[0], os.Args, append(os.Environ(), "GORACE=atexit_sleep_ms=0")) // or it sleeps
		}
		os.Exit(run(context.Background(), os.LookupEnv, os.Args[1:], os.Stdout, os.Stderr))
	}
	os.Exit(postgrestest.Main(m))
}

// TestRunSeed adds the demo data as the chart does, and checks that its people sign in only while the installation
// seeds.
func TestRunSeed(t *testing.T) {
	t.Parallel()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("the demo data's story drives the git CLI, which isn't installed")
	}
	env := variables{"COBRANCH_DATABASE_URL": postgrestest.Database(t), "COBRANCH_SEED": "true", "COBRANCH_SECRETS_KEY": strings.Repeat("k", 32),
		"COBRANCH_CONSOLE_URL": "https://cobranch.test", "COBRANCH_AUTH_URL": "https://cobranch.test/auth"}
	migrate(t, env)
	if err := runSeed(context.Background(), env.lookup, io.Discard); err != nil {
		t.Fatalf("runSeed() = %v", err)
	}
	for _, tt := range []struct {
		name         string
		unset        string
		wantSeeded   string
		wantSignedIn bool
	}{
		{name: "a demo installation", wantSeeded: `{"subject":"rosa"`, wantSignedIn: true},
		{name: "the same installation without the setting", unset: "COBRANCH_SEED", wantSeeded: `"seeded":[]`},
	} {
		t.Run(tt.name, func(t *testing.T) {
			env := maps.Clone(env)
			env["COBRANCH_HTTP_ADDR"] = freeAddr(t)
			delete(env, tt.unset)
			startAuthServer(t, env)
			if _, body := get(env["COBRANCH_HTTP_ADDR"], http.MethodGet, "/providers", ""); !strings.Contains(body, tt.wantSeeded) {
				t.Errorf("/providers = %s, want %s in it", body, tt.wantSeeded)
			}
			resp, err := noRedirects.Get("http://" + env["COBRANCH_HTTP_ADDR"] + "/sign-in?user=rosa")
			if err != nil {
				t.Fatal(err)
			}
			_ = resp.Body.Close() // its headers say it all
			if signedIn := strings.Contains(resp.Header.Get("Set-Cookie"), "cobranch-session="); signedIn != tt.wantSignedIn {
				t.Errorf("signing in as rosa sets a session: %t, want %t: %v", signedIn, tt.wantSignedIn, resp.Header)
			}
		})
	}
	t.Run("its Git server asks the default model at the operator's address", func(t *testing.T) { checkAsksAtProviderURL(t, env) })
}

// checkAsksAtProviderURL checks that a Git server on env's installation, which has the demo data, asks for its
// repositories' icons at the address the operator gave their model's provider, with the organization's key.
func checkAsksAtProviderURL(t *testing.T, env variables) {
	t.Helper()
	requests := make(chan string, 1)
	gateway := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case requests <- r.URL.Path + " with key " + r.Header.Get("x-api-key"):
		default: // the first one says enough
		}
		_, _ = io.WriteString(w, `{"content":[{"type":"text","text":"rocket"}],"stop_reason":"end_turn"}`) // no test reads the icon
	}))
	t.Cleanup(gateway.Close)
	pool, err := postgres.Connect(t.Context(), env["COBRANCH_DATABASE_URL"])
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	for _, sql := range []string{
		"UPDATE organizations o SET (default_provider, default_model) = (SELECT a.provider, a.model FROM agents a WHERE a.org_id = o.id AND a.provider = 'anthropic' LIMIT 1)",
		"DELETE FROM repository_icons", // the demo data brings its own
	} {
		if _, err := pool.Exec(t.Context(), sql); err != nil {
			t.Fatal(err)
		}
	}
	env = maps.Clone(env)
	env["COBRANCH_HTTP_ADDR"], env["COBRANCH_GIT_INTERNAL_ADDR"], env["COBRANCH_GIT_DATA_DIR"] = freeAddr(t), freeAddr(t), t.TempDir()
	env["COBRANCH_AGENTS_PROVIDER_URLS"] = `{"anthropic":"` + gateway.URL + `/gateway"}`
	start(t, "git-server", env, runGitServer)
	select {
	case got := <-requests:
		if want := "/gateway/v1/messages with key a demo, which calls no model"; got != want {
			t.Errorf("the address got %q, want %q", got, want)
		}
	case <-time.After(30 * time.Second):
		t.Error("the address got no question within 30 seconds")
	}
}
