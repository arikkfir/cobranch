package models

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
)

// abandonedTurnTimeout is how long the provider's answer to a turn is still read once the harness has gone away.
const abandonedTurnTimeout = 10 * time.Minute

// outliving is ctx for a turn on its way to the provider: it ends abandonedTurnTimeout after ctx does. The provider
// charges for a turn also when its harness goes away, and only the answer's end says how much, so the proxy reads on. The
// timeout is for a provider that hangs, which would hold back every later turn.
func outliving(ctx context.Context) (context.Context, context.CancelFunc) {
	turnCtx, cancel := context.WithCancel(context.WithoutCancel(ctx))
	stop := context.AfterFunc(ctx, func() { time.AfterFunc(abandonedTurnTimeout, cancel) })
	return turnCtx, func() {
		stop()
		cancel()
	}
}

// streamedAnswer is the body of a turn's streamed answer. It hands on each piece as it arrives, and reads from its
// server-sent events what the turn read and wrote. It passes that to record once, when the stream ends and before its
// reader learns of the end. Closed earlier, because the harness went away, it reads the rest first.
type streamedAnswer struct {
	body   io.ReadCloser
	record func(answerUsage)
	usage  answerUsage
	line   []byte // what has arrived of the current line
	ended  bool
}

func (s *streamedAnswer) Read(p []byte) (int, error) {
	n, err := s.body.Read(p)
	for piece := p[:n]; len(piece) > 0; {
		line, rest, whole := bytes.Cut(piece, []byte("\n"))
		s.line = append(s.line, line...)
		if whole || len(s.line) > maxAnswer { // cut off a line that would fill the memory
			s.readLine()
		}
		piece = rest
	}
	if err != nil && !s.ended {
		s.ended = true
		s.readLine()
		s.record(s.usage)
	}
	return n, err //nolint:wrapcheck // a reader looks for io.EOF itself
}

// readLine takes what the current line says that the turn read and wrote, and starts the next line. A line that isn't
// JSON, such as the [DONE] that ends OpenAI's streams, says nothing.
func (s *streamedAnswer) readLine() {
	if data, ok := bytes.CutPrefix(s.line, []byte("data:")); ok {
		_ = s.usage.read(data) // recordStream logs a stream that never said what its turn spent
	}
	s.line = s.line[:0]
}

func (s *streamedAnswer) Close() error {
	if !s.ended {
		_, _ = io.Copy(io.Discard, struct{ io.Reader }{s}) // Read records what arrived before a failure too
	}
	if err := s.body.Close(); err != nil {
		return fmt.Errorf("closing the provider's answer: %w", err)
	}
	return nil
}

// recordStream reports what a streamed turn's answer said that the turn read and wrote, once the answer has ended. The
// harness has the answer by then. So a report that fails is kept, and no other turn goes before it lands.
func (m *metered) recordStream(ctx context.Context, said answerUsage) {
	u := said.tokens()
	if u == (agents.Usage{}) {
		slog.ErrorContext(ctx, "A streamed turn ended without saying what it spent", "provider", m.provider)
	}
	u.ID, u.Model = uuid.New(), m.model
	if err := m.report(ctx, u); err != nil && !m.ended {
		slog.WarnContext(ctx, "Reporting a streamed call's spend failed: the next turn waits for it", "error", err)
		m.pending = &u
	}
}
