package opencode

import (
	"fmt"
	"strings"
	"testing"
	"unicode/utf8"

	"cobranch.dev/internal/services/harness"
)

func TestCut(t *testing.T) {
	t.Parallel()
	long := strings.Repeat("é", harness.MaxOutput)
	for _, tc := range []struct {
		name, given string
		wantWhole   bool
	}{
		{name: "an output that fits", given: strings.Repeat("a", harness.MaxOutput), wantWhole: true},
		{name: "one byte too long", given: strings.Repeat("a", harness.MaxOutput+1)},
		{name: "a long one of characters of two bytes", given: long},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			got := cut(tc.given)
			if tc.wantWhole {
				if got != tc.given {
					t.Errorf("the output was cut to %d bytes, want all %d", len(got), len(tc.given))
				}
				return
			}
			kept, note, _ := strings.Cut(got, "\n\n[Cut: ")
			want := fmt.Sprintf("the output was %d bytes, and this is its first %d.]", len(tc.given), len(kept))
			// The harness cuts a result of more than MaxOutput bytes again, and would drop the note with the output's size.
			if len(got) > harness.MaxOutput || note != want || !strings.HasPrefix(tc.given, kept) || !utf8.ValidString(kept) {
				t.Errorf("the output of %d bytes was cut to %d, ending %q; want at most %d, ending %q", len(tc.given), len(got), note, harness.MaxOutput, want)
			}
		})
	}
}
