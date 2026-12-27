package opencode

import (
	"strings"
	"testing"
)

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
