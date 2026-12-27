package opencode_test

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/harness"
)

// TestKinds has the harness work, on OpenCode, the kinds of task that neither review nor work on an issue: one a person
// gives an agent, whose model writes a file with OpenCode's own tool, and a job's run, which works quietly. Each gets
// the tools of its kind and ends as its model says.
func TestKinds(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, kind string
		step       answer
		// result is the first tool's name, and offered and withheld are tools the model must and mustn't get.
		result            string
		offered, withheld []string
	}{
		{name: "a task a person gives", step: answer{call: "write", args: `{"path":"made.txt","content":"MADE"}`}, result: "write",
			offered: []string{"write", "edit", "shell", "read", "task_post_message", "task_ask", "task_finish"}},
		{name: "a job's run", kind: agents.KindJob, step: answer{call: "shell", args: `{"command":"printf MADE > made.txt","description":"check"}`},
			result: "shell", offered: []string{"shell", "read", "task_finish"}, withheld: []string{"task_post_message", "task_ask"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			b := newBed(t, func(a asked) answer {
				if a.ResultCount == 0 {
					return tc.step
				}
				return answer{call: "task_finish", args: `{"outcome":"succeeded","summary":"Made it."}`}
			})
			api := newTalking()
			api.work.Task.Kind = tc.kind
			ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
			defer cancel()
			if err := harness.New(api, b.program, 50).Handle(agents.KindJob, harness.JobRun{}).Run(ctx); err != nil {
				t.Fatalf("Run() = %v", err)
			}
			want := []string{"input", "calls " + tc.result, "result of " + tc.result, "calls finish", "state succeeded"}
			if got := api.recorded(t); !slices.Equal(got, want) {
				t.Errorf("the transcript:\n got %q\nwant %q", got, want)
			}
			if made, err := os.ReadFile(filepath.Join(b.dir, "made.txt")); err != nil || string(made) != "MADE" {
				t.Errorf("made.txt holds %q (%v), want what the model wrote", made, err)
			}
			checkTools(t, b.model.requests()[0].Tools, tc.offered, tc.withheld)
			b.checkNothingPushed(t)
		})
	}
}

// checkTools checks that a model got the tools offered names, and none that withheld does.
func checkTools(t *testing.T, got, offered, withheld []string) {
	t.Helper()
	for _, name := range offered {
		if !slices.Contains(got, name) {
			t.Errorf("the model wasn't offered %s: %v", name, got)
		}
	}
	for _, name := range withheld {
		if slices.Contains(got, name) {
			t.Errorf("the model was offered %s", name)
		}
	}
}
