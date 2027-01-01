// Package checkout fetches a run's commit into its workspace: the init container that every run of a job that checks
// out runs first, with Cobranch's own image, over the Git server's HTTPS URL and the run's token
// (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/jobs.mdx, "Pods and scripts").
package checkout

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"time"
)

// A fetch is tried up to fetchTryCount times over about a minute and a half, longer than the Git server takes to be
// replaced or to start again: the wait after each doubles from firstWait to maxWait.
const (
	fetchTryCount = 8
	firstWait     = time.Second
	maxWait       = 30 * time.Second
)

// refusal matches what git says when the Git server answered and another try would get the same: no such commit or
// repository, or a token that may not read it. What git says of an answer cut short has too many forms to list.
var refusal = regexp.MustCompile(`fatal: remote error: |could not read Username |fatal: repository .* not found|returned error: 4(0[0-7]|1)`)

// Commit is what a checkout fetches: the commit SHA of the repository at URL, with token, into Dir.
type Commit struct {
	URL, Token, SHA, Dir string
}

// Run fetches the commit alone, shallow, into its directory, and checks it out detached, with git's progress and
// errors on stderr. A fetch that the Git server cut short or didn't answer is tried again. The token travels in git's
// configuration from the environment, never on a command line, and the workspace, which the pod's volume makes and
// another user owns, is trusted.
func Run(ctx context.Context, c Commit, stderr io.Writer) error {
	return run(ctx, c, stderr, firstWait)
}

// run is Run, which waits wait after the first fetch that fails.
func run(ctx context.Context, c Commit, stderr io.Writer, wait time.Duration) error {
	format := "sha1"
	if len(c.SHA) == 64 {
		format = "sha256"
	}
	if _, err := git(ctx, c, stderr, "init", "--quiet", "--object-format="+format, c.Dir); err != nil {
		return err
	}
	if err := fetch(ctx, c, stderr, wait); err != nil {
		return err
	}
	_, err := git(ctx, c, stderr, "-C", c.Dir, "checkout", "--quiet", "--detach", "FETCH_HEAD")
	return err
}

// fetch fetches the commit, again after each failure but a refusal until its tries run out, waiting longer each time.
func fetch(ctx context.Context, c Commit, stderr io.Writer, wait time.Duration) error {
	for try := 1; ; try++ {
		said, err := git(ctx, c, stderr, "-C", c.Dir, "fetch", "--quiet", "--no-tags", "--depth=1", c.URL, c.SHA)
		switch {
		case err == nil:
			return nil
		case ctx.Err() != nil || refusal.MatchString(said):
			return err
		case try == fetchTryCount:
			return fmt.Errorf("the Git server didn't answer in %d tries: %w", try, err)
		}
		_, _ = fmt.Fprintf(stderr, "The Git server didn't answer. Fetching again in %s.\n", wait) // stderr is gone; nothing to tell
		select {
		case <-ctx.Done():
			return fmt.Errorf("waiting to fetch again: %w", ctx.Err())
		case <-time.After(wait):
		}
		wait = min(wait*2, maxWait)
	}
}

// git runs git with args and the commit's token, and answers what it said, in English, which stderr gets too. Its error
// holds the first line of that, which names the cause.
func git(ctx context.Context, c Commit, stderr io.Writer, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Env = append(os.Environ(), "LC_ALL=C", "GIT_TERMINAL_PROMPT=0", "GIT_CONFIG_COUNT=2",
		"GIT_CONFIG_KEY_0=http.extraHeader", "GIT_CONFIG_VALUE_0=Authorization: Bearer "+c.Token,
		"GIT_CONFIG_KEY_1=safe.directory", "GIT_CONFIG_VALUE_1=*")
	if os.Getenv("HOME") == "" || os.Getenv("HOME") == "/" {
		cmd.Env = append(cmd.Env, "HOME="+os.TempDir())
	}
	var said bytes.Buffer
	output := io.MultiWriter(stderr, &said)
	cmd.Stdout, cmd.Stderr = output, output
	if err := cmd.Run(); err != nil {
		cause, _, _ := strings.Cut(strings.TrimSpace(said.String()), "\n")
		return said.String(), fmt.Errorf("git %s: %w: %s", strings.Join(args[:min(len(args), 3)], " "), err, cause)
	}
	return said.String(), nil
}
