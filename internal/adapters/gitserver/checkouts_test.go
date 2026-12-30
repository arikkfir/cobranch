package gitserver

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

// checkoutRequest is a fetch's request in protocol v2 of command with the lines args.
func checkoutRequest(command string, args ...string) string {
	line := func(s string) string { return fmt.Sprintf("%04x%s", len(s)+4, s) }
	var body strings.Builder
	body.WriteString(line("command="+command+"\n") + line("agent=git/2.54.1") + "0001")
	for _, arg := range args {
		body.WriteString(line(arg + "\n"))
	}
	return body.String() + "0000"
}

func TestIsCheckout(t *testing.T) {
	t.Parallel()
	want := "want " + strings.Repeat("a", 40)
	tests := []struct {
		name, body string
		want       bool
	}{
		{name: "a job's checkout", body: checkoutRequest("fetch", "thin-pack", "ofs-delta", "deepen 1", want, "done"), want: true},
		{name: "a clone of the whole history", body: checkoutRequest("fetch", "thin-pack", want, "done")},
		{name: "a client that has commits", body: checkoutRequest("fetch", "deepen 1", want, "have "+strings.Repeat("b", 40), "done")},
		{name: "one that asks for the tags that come along", body: checkoutRequest("fetch", "include-tag", "deepen 1", want, "done")},
		{name: "one that names a ref", body: checkoutRequest("fetch", "deepen 1", "want-ref refs/heads/main", "done")},
		{name: "one as deep as a ref", body: checkoutRequest("fetch", "deepen 1", "deepen-not refs/heads/main", want, "done")},
		{name: "a listing of the refs", body: checkoutRequest("ls-refs", "peel")},
		{name: "a line cut short", body: "00ffcommand=fetch"},
		{name: "no packet lines", body: "zz"},
		{name: "nothing", body: ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			if got := isCheckout(tt.body); got != tt.want {
				t.Errorf("isCheckout(%q) = %t, want %t", tt.body, got, tt.want)
			}
		})
	}
}

// builds is the builds a test's checkouts started: each writes a first half, waits to be released, and writes the rest.
type builds struct {
	count   int
	release chan error
	stopped int
}

func (b *builds) build(ctx context.Context, w io.Writer) error {
	b.count++
	if _, err := io.WriteString(w, "first,"); err != nil {
		return fmt.Errorf("writing the first half: %w", err)
	}
	select {
	case err := <-b.release:
		if err != nil {
			return err
		}
	case <-ctx.Done():
		b.stopped++
		return fmt.Errorf("stopped: %w", ctx.Err())
	}
	if _, err := io.WriteString(w, "second"); err != nil {
		return fmt.Errorf("writing the second half: %w", err)
	}
	return nil
}

// read opens the answer for key and reads it whole in the background; the channel gets what it read, and its error.
func read(ctx context.Context, t *testing.T, c *checkouts, b *builds, key checkoutKey) <-chan string {
	t.Helper()
	a, err := c.open(ctx, key, b.build)
	if err != nil {
		t.Fatal(err)
	}
	got := make(chan string, 1)
	go func() {
		defer c.leave(key, a)
		var out bytes.Buffer
		if err := a.copyTo(ctx, &out); err != nil {
			got <- out.String() + "!" + err.Error()
			return
		}
		got <- out.String()
	}()
	return got
}

// checkRead checks that a reader got want.
func checkRead(t *testing.T, reader <-chan string, want string) {
	t.Helper()
	if got := <-reader; got != want {
		t.Errorf("a reader got %q, want %q", got, want)
	}
}

// held reports whether c holds an answer for key.
func held(c *checkouts, key checkoutKey) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.answers[key] != nil
}

func TestCheckoutsShareABuild(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		c, b := newCheckouts(t.TempDir()), &builds{release: make(chan error)}
		ctx, leave := context.WithCancel(t.Context())
		first := read(ctx, t, c, b, checkoutKey{1})
		synctest.Wait()
		second := read(t.Context(), t, c, b, checkoutKey{1})
		synctest.Wait()
		leave() // whoever started the build may leave
		checkRead(t, first, "first,!waiting for a checkout's answer: context canceled")
		b.release <- nil
		checkRead(t, second, "first,second")
		synctest.Wait()
		checkRead(t, read(t.Context(), t, c, b, checkoutKey{1}), "first,second")
		if b.count != 1 {
			t.Errorf("%d builds, want 1", b.count)
		}
		time.Sleep(checkoutTTL + time.Second)
		synctest.Wait()
		if held(c, checkoutKey{1}) {
			t.Error("the answer stays past its time")
		}
	})
}

func TestCheckoutsBuildAnew(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		c, b := newCheckouts(t.TempDir()), &builds{release: make(chan error)}
		failed := read(t.Context(), t, c, b, checkoutKey{1})
		b.release <- errors.New("git died")
		checkRead(t, failed, "first,!git died")
		ctx, leave := context.WithCancel(t.Context())
		left := read(ctx, t, c, b, checkoutKey{1})
		synctest.Wait()
		leave()
		<-left
		synctest.Wait()
		if b.stopped != 1 {
			t.Errorf("%d builds stopped once nobody read them, want 1", b.stopped)
		}
		again := read(t.Context(), t, c, b, checkoutKey{1})
		b.release <- nil
		checkRead(t, again, "first,second")
		synctest.Wait()
		if b.count != 3 {
			t.Errorf("%d builds, want 3: a failed one, a stopped one and a whole one", b.count)
		}
		time.Sleep(checkoutTTL + time.Second)
	})
}

func TestCheckoutsKeepToTheirSize(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		c, b := newCheckouts(t.TempDir()), &builds{release: make(chan error)}
		c.maxSize = int64(2 * len("first,second"))
		for i := range byte(3) {
			reader := read(t.Context(), t, c, b, checkoutKey{i})
			b.release <- nil
			checkRead(t, reader, "first,second")
			time.Sleep(time.Second)
		}
		for i, want := range []bool{false, true, true} {
			if got := held(c, checkoutKey{byte(i)}); got != want {
				t.Errorf("answer %d stays: %t, want %t", i, got, want)
			}
		}
		time.Sleep(checkoutTTL + time.Second)
	})
}
