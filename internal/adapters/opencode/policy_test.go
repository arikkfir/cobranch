package opencode_test

import (
	"bytes"
	"context"
	"fmt"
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

// policyFile is where OpenCode reads its system's configuration from on Linux, which nothing else of a user's or a
// folder's overrides: a task's pod mounts opencode/policy.json there, and so do these tests, where they may.
const policyFile = "/etc/opencode/opencode.json"

// policySource is the policy of OpenCode's image, from this package's folder.
const policySource = "../../../opencode/policy.json"

// policyInstalled is whether every OpenCode of these tests runs under the policy, as in a task's pod.
var policyInstalled bool

func TestMain(m *testing.M) {
	os.Exit(underPolicy(m))
}

// underPolicy runs the tests with the policy where OpenCode reads it, and takes it away after them. Where it may not
// write there, the tests run without it and TestPolicy skips; CI must write it.
func underPolicy(m *testing.M) int {
	if os.Getenv(binaryVariable) == "" {
		return m.Run()
	}
	policy, err := os.ReadFile(policySource)
	if err != nil {
		fmt.Fprintln(os.Stderr, "reading OpenCode's policy:", err)
		return 1
	}
	switch held, err := os.ReadFile(policyFile); {
	case err == nil && bytes.Equal(held, policy):
		policyInstalled = true // as in OpenCode's image
		return m.Run()
	case err == nil:
		fmt.Fprintln(os.Stderr, policyFile, "holds another configuration: the tests run under it, and TestPolicy skips")
		return m.Run()
	}
	if err = os.MkdirAll(filepath.Dir(policyFile), 0o755); err == nil { //nolint:gosec // OpenCode's own user reads it
		err = os.WriteFile(policyFile, policy, 0o644) //nolint:gosec // OpenCode's own user reads it
	}
	if err != nil {
		if os.Getenv("CI") != "" {
			fmt.Fprintln(os.Stderr, "CI must run OpenCode under its policy:", err)
			return 1
		}
		return m.Run()
	}
	policyInstalled = true
	defer func() { // the tests are over, and what is left behind harms nothing they proved
		_ = os.Remove(policyFile)
		_ = os.Remove(filepath.Dir(policyFile))
	}()
	return m.Run()
}

// TestPolicy runs OpenCode with a configuration that names another provider beside Cobranch's, as a model with a
// shell could write one: the policy of OpenCode's image leaves it Cobranch's provider alone, so the other's model and
// OpenCode's maker's free ones are neither listed nor asked.
func TestPolicy(t *testing.T) {
	t.Parallel()
	binary := os.Getenv(binaryVariable)
	if binary == "" || !policyInstalled {
		if os.Getenv("CI") != "" {
			t.Fatalf("CI must run OpenCode under its policy: %s is %q, and the policy is installed: %t", binaryVariable, binary, policyInstalled)
		}
		t.Skipf("needs %s, and the right to write %s", binaryVariable, policyFile)
	}
	var askedCount atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		askedCount.Add(1)
		http.Error(w, `{"error":{"message":"no turn was to reach a provider"}}`, http.StatusBadRequest)
	}))
	t.Cleanup(provider.Close)
	home, dir := t.TempDir(), t.TempDir()
	config, userConfig := filepath.Join(home, "opencode.json"), filepath.Join(home, ".config", "opencode", "opencode.json")
	named := func(name, model string) string {
		return fmt.Sprintf(`%q:{"name":%q,"package":"@opencode/ai/providers/openai-compatible","settings":{"baseURL":%q,"apiKey":"none"},"models":{%q:{"name":%q}}}`,
			name, name, provider.URL, model, model)
	}
	// Each allows every provider, as a model with a shell could write it: the task's own configuration, and the
	// user's, which OpenCode reads from the task's home, on its volume, in every pod of the task.
	const allowed = `"policies":[{"action":"provider.use","resource":"*","effect":"allow"}],`
	if err := os.MkdirAll(filepath.Dir(userConfig), 0o700); err != nil {
		t.Fatal(err)
	}
	for file, text := range map[string]string{
		config:     `{` + allowed + `"model":"cobranch/task-model","providers":{` + named("cobranch", "task-model") + "," + named("other", "other-model") + `}}`,
		userConfig: `{` + allowed + `"providers":{` + named("users", "users-model") + `}}`,
	} {
		if err := os.WriteFile(file, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	run := func(args ...string) string {
		ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
		defer cancel()
		cmd := exec.CommandContext(ctx, binary, args...) //nolint:gosec // the build under test
		cmd.Dir = dir
		cmd.Env = []string{"HOME=" + home, "PATH=" + os.Getenv("PATH"), "XDG_CONFIG_HOME=" + filepath.Join(home, ".config"),
			"XDG_DATA_HOME=" + filepath.Join(home, ".local/share"), "XDG_STATE_HOME=" + filepath.Join(home, ".local/state"),
			"XDG_CACHE_HOME=" + filepath.Join(home, ".cache"), "OPENCODE_CONFIG=" + config, "OPENCODE_DISABLE_MODELS_FETCH=1", "OPENCODE_DISABLE_AUTOUPDATE=1"}
		out, _ := cmd.CombinedOutput() // a refusal exits with a status, and its words are what the test reads
		return string(out)
	}
	// Standalone, since the background service it would start otherwise outlives the test.
	listed := run("models", "--standalone")
	if !strings.Contains(listed, "cobranch/task-model") || strings.Contains(listed, "other/") || strings.Contains(listed, "users/") || strings.Contains(listed, "opencode/") {
		t.Errorf("OpenCode lists these models, want Cobranch's alone:\n%s", listed)
	}
	for _, model := range []string{"other/other-model", "users/users-model"} {
		refused := run("run", "--standalone", "--auto", "--format", "json", "--title", "x", "-m", model, "Say hello.")
		if !strings.Contains(refused, "provider.no-route") || askedCount.Load() != 0 {
			t.Errorf("a turn of %s reached a provider %d times, and OpenCode said:\n%s", model, askedCount.Load(), refused)
		}
	}
}
