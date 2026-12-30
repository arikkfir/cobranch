package gitserver

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Every job of a push checks the same commit out within a few minutes, with the same request. Building its pack takes
// seconds of CPU and tens of MiB of memory, so the Git server builds it once: the first request starts it, and each
// request reads the answer from one file as it grows.

const (
	// checkoutTTL is how long a checkout's answer stays once nobody reads it.
	checkoutTTL = 5 * time.Minute
	// maxCheckoutsSize is how many bytes of answers stay; past it, those that nobody reads go, the longest unread first.
	maxCheckoutsSize = 1 << 30
	// maxCheckoutRequestSize is how much of a fetch's request is read to tell whether it is a checkout: a job's takes
	// a few hundred bytes.
	maxCheckoutRequestSize = 16 << 10
)

// checkouts holds the answers of the checkouts the server is serving or served lately, in files under dir.
type checkouts struct {
	dir     string
	ttl     time.Duration
	maxSize int64

	mu      sync.Mutex
	answers map[checkoutKey]*checkoutAnswer
}

// checkoutKey is the hash of a repository's ID and a checkout's request.
type checkoutKey [sha256.Size]byte

// checkoutAnswer is one checkout's answer, whole or still being built.
type checkoutAnswer struct {
	// file has no name on the disk, which takes its space back once it is closed.
	file   *os.File
	cancel context.CancelFunc

	// readerCount and unreadAt, when the last reader left, are under the mutex of checkouts.
	readerCount int
	unreadAt    time.Time

	mu    sync.Mutex
	size  int64
	ended bool
	err   error
	// grown is closed, and replaced, whenever size or ended changes.
	grown chan struct{}
}

func newCheckouts(dir string) *checkouts {
	return &checkouts{dir: dir, ttl: checkoutTTL, maxSize: maxCheckoutsSize, answers: map[checkoutKey]*checkoutAnswer{}}
}

// open returns the answer for key, which build writes unless another request started it already. The caller closes it
// with leave. A build goes on while anyone reads its answer, whoever started it.
func (c *checkouts) open(ctx context.Context, key checkoutKey, build func(ctx context.Context, w io.Writer) error) (*checkoutAnswer, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if a := c.answers[key]; a != nil {
		a.readerCount++
		return a, nil
	}
	file, err := os.CreateTemp(c.dir, "checkout-")
	if err != nil {
		return nil, fmt.Errorf("making a checkout's file: %w", err)
	}
	if err := os.Remove(file.Name()); err != nil {
		_ = file.Close() // nothing was written to it
		return nil, fmt.Errorf("unlinking a checkout's file: %w", err)
	}
	buildCtx, cancel := context.WithCancel(context.WithoutCancel(ctx))
	a := &checkoutAnswer{file: file, cancel: cancel, readerCount: 1, grown: make(chan struct{})}
	c.answers[key] = a
	go func() {
		defer cancel()
		err := build(buildCtx, a)
		if err != nil {
			c.drop(key, a)
		}
		a.end(err)
	}()
	return a, nil
}

// drop has later requests for key build their answer anew. Whoever reads a goes on reading it.
func (c *checkouts) drop(key checkoutKey, a *checkoutAnswer) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.answers[key] == a {
		delete(c.answers, key)
	}
}

// leave ends a reader's use of a. The last one stops a build that hasn't ended, and leaves a whole answer for the
// requests still to come, for ttl.
func (c *checkouts) leave(key checkoutKey, a *checkoutAnswer) {
	c.mu.Lock()
	defer c.mu.Unlock()
	a.readerCount--
	if a.readerCount > 0 {
		return
	}
	if c.answers[key] != a || !a.whole() {
		c.remove(key, a)
		return
	}
	a.unreadAt = time.Now()
	time.AfterFunc(c.ttl, func() {
		c.mu.Lock()
		defer c.mu.Unlock()
		if c.answers[key] == a && a.readerCount == 0 && time.Since(a.unreadAt) >= c.ttl {
			c.remove(key, a)
		}
	})
	c.shrink()
}

// shrink removes the answers that nobody reads, the longest unread first, until the rest fit maxSize. The caller holds
// the mutex.
func (c *checkouts) shrink() {
	for {
		var size int64
		var oldestKey checkoutKey
		var oldest *checkoutAnswer
		for key, a := range c.answers {
			size += a.length()
			if a.readerCount == 0 && (oldest == nil || a.unreadAt.Before(oldest.unreadAt)) {
				oldestKey, oldest = key, a
			}
		}
		if size <= c.maxSize || oldest == nil {
			return
		}
		c.remove(oldestKey, oldest)
	}
}

// remove stops a's build and gives its disk back. The caller holds the mutex, and nobody reads a.
func (c *checkouts) remove(key checkoutKey, a *checkoutAnswer) {
	if c.answers[key] == a {
		delete(c.answers, key)
	}
	a.cancel()
	_ = a.file.Close() // nobody reads it, and a build that still writes to it was stopped
}

// Write adds p to the answer and wakes its readers.
func (a *checkoutAnswer) Write(p []byte) (int, error) {
	n, err := a.file.Write(p)
	a.mu.Lock()
	defer a.mu.Unlock()
	a.size += int64(n)
	a.wake()
	if err != nil {
		return n, fmt.Errorf("writing a checkout's answer: %w", err)
	}
	return n, nil
}

// end marks the answer as whole, or as cut short by err.
func (a *checkoutAnswer) end(err error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.ended, a.err = true, err
	a.wake()
}

// wake wakes whoever waits for the answer to grow. The caller holds the mutex.
func (a *checkoutAnswer) wake() {
	close(a.grown)
	a.grown = make(chan struct{})
}

// whole reports whether the answer was built to its end.
func (a *checkoutAnswer) whole() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.ended && a.err == nil
}

// length is how many bytes the answer holds so far.
func (a *checkoutAnswer) length() int64 {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.size
}

// wait waits until the answer holds more than offset bytes and returns how many it holds; io.EOF once it ended whole
// with no more, or why it was cut short.
func (a *checkoutAnswer) wait(ctx context.Context, offset int64) (int64, error) {
	for {
		a.mu.Lock()
		size, ended, err, grown := a.size, a.ended, a.err, a.grown
		a.mu.Unlock()
		switch {
		case size > offset:
			return size, nil
		case ended && err != nil:
			return size, err
		case ended:
			return size, io.EOF
		}
		select {
		case <-grown:
		case <-ctx.Done():
			return size, fmt.Errorf("waiting for a checkout's answer: %w", ctx.Err())
		}
	}
}

// copyTo writes the answer to w as it grows, until it is whole.
func (a *checkoutAnswer) copyTo(ctx context.Context, w io.Writer) error {
	var offset int64
	for {
		size, err := a.wait(ctx, offset)
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		n, err := io.Copy(w, io.NewSectionReader(a.file, offset, size-offset))
		offset += n
		if err != nil {
			return fmt.Errorf("sending a checkout's answer: %w", err)
		}
	}
}

// isCheckout reports whether body, a fetch's request in protocol v2, asks for commits' files from nothing, as a job's
// checkout does: a shallow fetch by a client that has no commits. Its answer then depends on the request alone. One
// that names refs or asks for the tags that come along depends on where the refs are.
func isCheckout(body string) bool {
	command, shallow := false, false
	for body != "" {
		if len(body) < 4 {
			return false
		}
		size, err := strconv.ParseUint(body[:4], 16, 16)
		if err != nil || int(size) > len(body) {
			return false
		}
		if size < 4 { // a flush, delimiter or response-end packet
			body = body[4:]
			continue
		}
		line := strings.TrimSuffix(body[4:size], "\n")
		body = body[size:]
		switch {
		case line == "command=fetch":
			command = true
		case strings.HasPrefix(line, "deepen "):
			shallow = true
		case line == "include-tag", strings.HasPrefix(line, "have "), strings.HasPrefix(line, "want-ref "), strings.HasPrefix(line, "deepen-not "):
			return false
		}
	}
	return command && shallow
}
