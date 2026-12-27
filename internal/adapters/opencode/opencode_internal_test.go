package opencode

import (
	"strings"
	"testing"

	"cobranch.dev/internal/services/harness"
)

// TestTranslateFailure reads the end of a conversation OpenCode gave up on: a provider that failed, was too busy or
// couldn't be reached is an outage, which the task's next pod may get past, and one that refused isn't.
func TestTranslateFailure(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, kind string
		status     int
		want       harness.Step
	}{
		{name: "the task's cap", status: 402, want: harness.Step{Failure: "no more (status 402)"}},
		{name: "a model the provider doesn't have", status: 404, want: harness.Step{Failure: "no more (status 404)"}},
		{name: "a rate limit", status: 429, want: harness.Step{Failure: "no more (status 429)", Outage: true}},
		{name: "a provider that is down", status: 503, want: harness.Step{Failure: "no more (status 503)", Outage: true}},
		{name: "a connection that couldn't be made", kind: "provider.transport", want: harness.Step{Failure: "no more", Outage: true}},
		{name: "a connection lost during an answer", kind: "provider.transport", status: 200, want: harness.Step{Failure: "no more (status 200)", Outage: true}},
		{name: "a fault of OpenCode's own", kind: "unknown", want: harness.Step{Failure: "no more"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			failed := event{Type: eventFailed}
			failed.Data.SessionID, failed.Data.Error.Message = "task", "no more"
			failed.Data.Error.Type, failed.Data.Error.Status = tc.kind, tc.status
			steps := newTranslator("task").translate(failed)
			if len(steps) != 1 || steps[0] != tc.want {
				t.Errorf("translate() = %+v, want %+v", steps, tc.want)
			}
		})
	}
}

func TestFollow(t *testing.T) {
	t.Parallel()
	long := strings.Repeat("x", 100<<10)
	for _, tc := range []struct {
		name, output, wantAddress string
		wantLogged                []string
	}{
		{name: "the address among log lines", output: "starting\n" + listening + " http://127.0.0.1:4096\nready\n",
			wantAddress: "http://127.0.0.1:4096", wantLogged: []string{"starting\n", "ready\n"}},
		{name: "a line too long for a scanner", output: listening + " http://127.0.0.1:1\n" + long + "\nafter it\n",
			wantAddress: "http://127.0.0.1:1", wantLogged: []string{"\nafter it\n"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			output, address := strings.NewReader(tc.output), make(chan string, 1)
			var logged strings.Builder
			follow(output, &logged, address)
			if got := <-address; got != tc.wantAddress {
				t.Errorf("the address is %q, want %q", got, tc.wantAddress)
			}
			if output.Len() != 0 {
				t.Errorf("%d bytes of the output were left unread, which would block OpenCode", output.Len())
			}
			for _, want := range tc.wantLogged {
				if !strings.Contains(logged.String(), want) {
					t.Errorf("the log lacks %q", want)
				}
			}
		})
	}
}
