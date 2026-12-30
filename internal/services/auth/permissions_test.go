package auth_test

import (
	"slices"
	"testing"

	"cobranch.dev/internal/services/auth"
)

func TestWithMessagePermissions(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name      string
		in, wants []string
	}{
		{name: "none", in: nil, wants: nil},
		{name: "reading alone", in: []string{"issues.read"}, wants: []string{"issues.read"}},
		{name: "writing issues", in: []string{"issues.write"}, wants: []string{"issues.write", "messages.post"}},
		{name: "managing issues", in: []string{"issues.manage"}, wants: []string{"issues.manage", "messages.moderate"}},
		{name: "both already", in: []string{"messages.post", "issues.write"}, wants: []string{"messages.post", "issues.write"}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			if got := auth.WithMessagePermissions(tt.in); !slices.Equal(got, tt.wants) {
				t.Errorf("WithMessagePermissions(%q) = %q, want %q", tt.in, got, tt.wants)
			}
		})
	}
}
