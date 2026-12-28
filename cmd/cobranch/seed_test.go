package main

import (
	"context"
	"io"
	"maps"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"testing"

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
}
