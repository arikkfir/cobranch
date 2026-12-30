package gitserver_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"cobranch.dev/internal/adapters/gitserver"
)

// TestRunRefreshes checks that RunRefreshes makes a pass at once and another on each wake, one that fails included,
// until its context ends.
func TestRunRefreshes(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(t.Context())
	passCount := 0
	refresh := func(context.Context) error {
		passCount++
		return errors.New("one repository failed")
	}
	wake, done := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(done)
		gitserver.RunRefreshes(ctx, "facts", refresh, wake, time.Hour)
	}()
	wake <- struct{}{}
	wake <- struct{}{} // taken only once the first wake's pass started
	cancel()
	<-done
	if passCount != 3 {
		t.Errorf("RunRefreshes made %d passes, want 3: one at once and one for each wake", passCount)
	}
}
