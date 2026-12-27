package opencode

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"

	"cobranch.dev/internal/services/harness"
)

// toolServerName is the MCP server OpenCode knows the task's tools as: it puts the name and an underscore before each
// tool's, which is the prefix the harness tells the model.
const toolServerName = "task"

// toolServer serves a task's tools to OpenCode over MCP, on this pod alone. Each call runs in the harness's own
// process, so a tool reads the task's token as the harness does, and finish reaches the run it ends.
type toolServer struct {
	listener net.Listener
	server   *http.Server
	// secret is what OpenCode sends with each request, so that nothing else in the pod calls the tools by chance.
	secret string
	// closed closes once the server is closed, which closing does once.
	closed  chan struct{}
	closing sync.Once
	// running is held for reading by each call while it runs, so that close can wait for them.
	running sync.RWMutex
}

// serveTools serves tools on a port of the loopback interface, until the server is closed.
func serveTools(ctx context.Context, tools []harness.Tool, version, secret string) (*toolServer, error) {
	listener, err := (&net.ListenConfig{}).Listen(ctx, "tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("listening for OpenCode's tool calls: %w", err)
	}
	s := &toolServer{listener: listener, secret: secret, closed: make(chan struct{})}
	server := mcp.NewServer(&mcp.Implementation{Name: "cobranch-task", Version: version}, nil)
	for _, t := range tools {
		spec := t.Spec()
		server.AddTool(&mcp.Tool{Name: spec.Name, Description: spec.Description, InputSchema: spec.Parameters}, s.handler(t))
	}
	served := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true})
	s.server = &http.Server{Handler: s.admitted(served), ReadHeaderTimeout: 10 * time.Second,
		// A call lasts as long as its tool does, and one that asks a person waits for the answer.
		BaseContext: func(net.Listener) context.Context { return context.WithoutCancel(ctx) }}
	go func() { _ = s.server.Serve(listener) }() // Serve ends once close closes the server, which is all it reports
	return s, nil
}

// admitted lets through the requests that carry the secret.
func (s *toolServer) admitted(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+s.secret)) != 1 {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// url is where OpenCode reaches the server.
func (s *toolServer) url() string {
	return "http://" + s.listener.Addr().String() + "/"
}

// close stops the server, cutting short the calls it runs, and returns once they ended: one that still recorded
// something would do so beside the task's next program.
func (s *toolServer) close() error {
	s.closing.Do(func() { close(s.closed) })
	err := s.server.Close()
	s.running.Lock()
	defer s.running.Unlock()
	if err != nil {
		return fmt.Errorf("closing the tool server: %w", err)
	}
	return nil
}

// errClosed answers a call that reaches the server as it closes.
var errClosed = errors.New("the task's tools are closed")

// handler runs t for a call of OpenCode's, each with a key of its own: a failure is the call's result, which the model
// reads. The call ends with the server at the latest: a connection that closes doesn't end it, and a call left
// running would go on beside the task's next program.
func (s *toolServer) handler(t harness.Tool) mcp.ToolHandler {
	name := t.Spec().Name
	return func(ctx context.Context, req *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		s.running.RLock()
		defer s.running.RUnlock()
		select {
		case <-s.closed:
			return nil, errClosed
		default:
		}
		served, cancel := context.WithCancel(ctx)
		defer cancel()
		go func() {
			select {
			case <-s.closed:
				cancel()
			case <-served.Done():
			}
		}()
		ctx, span := tracer.Start(served, "opencode.tool", trace.WithAttributes(attribute.String("cobranch.harness.tool", name)))
		defer span.End()
		key, err := uuid.NewV7()
		if err != nil {
			span.RecordError(err)
			span.SetStatus(codes.Error, err.Error())
			return nil, fmt.Errorf("naming a call: %w", err)
		}
		args := req.Params.Arguments
		if len(args) == 0 {
			args = json.RawMessage(`{}`)
		}
		out, err := t.Run(ctx, harness.Call{ID: key.String(), Name: name, Arguments: args, Key: key.String()})
		if err != nil {
			span.RecordError(err)
			text := name + " failed: " + err.Error()
			if out != "" {
				text += "\n\n" + out
			}
			return &mcp.CallToolResult{IsError: true, Content: []mcp.Content{&mcp.TextContent{Text: cut(text)}}}, nil
		}
		return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: cut(out)}}}, nil
	}
}

// cut is s as a result holds it: at most harness.MaxOutput bytes with the word on what it left out, so that the
// harness, which cuts a longer result itself, records that word and the output's own size.
func cut(s string) string {
	if len(s) <= harness.MaxOutput {
		return s
	}
	n := harness.MaxOutput - cutRoom
	for n > 0 && s[n]&0xC0 == 0x80 { // not inside a character
		n--
	}
	return s[:n] + fmt.Sprintf("\n\n[Cut: the output was %d bytes, and this is its first %d.]", len(s), n)
}

// cutRoom is the room cut keeps for its word, whose two sizes take at most 20 digits each.
const cutRoom = 128
