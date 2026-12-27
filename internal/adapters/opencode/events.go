package opencode

import (
	"bufio"
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"cobranch.dev/internal/adapters/models"
	"cobranch.dev/internal/services/harness"
)

// The events of OpenCode's server that the steps are read from, of every conversation.
const (
	eventCreated     = "session.created"
	eventStarted     = "session.execution.started"
	eventSucceeded   = "session.execution.succeeded"
	eventFailed      = "session.execution.failed"
	eventInterrupted = "session.execution.interrupted"
	eventEnqueued    = "session.inbox.enqueued"
	eventDelivered   = "session.inbox.delivered"
	eventReasoning   = "session.reasoning.ended"
	eventText        = "session.text.ended"
	eventToolNamed   = "session.tool.input.started"
	eventToolCalled  = "session.tool.called"
	eventToolSuccess = "session.tool.success"
	eventToolFailed  = "session.tool.failed"
	eventStreamed    = "session.step.streamed"
	eventStepEnded   = "session.step.ended"
	eventJob         = "experimental.job.updated"
)

// errorTransport is the type of the error of a provider that couldn't be reached, or whose answer broke off.
const errorTransport = "provider.transport"

// eventTypes are the events the server is asked for: without the rest, such as each piece of a text as it streams, a
// reader is never so far behind that the server drops it.
var eventTypes = []string{eventCreated, eventStarted, eventSucceeded, eventFailed, eventInterrupted, eventEnqueued, eventDelivered,
	eventReasoning, eventText, eventToolNamed, eventToolCalled, eventToolSuccess, eventToolFailed, eventStreamed, eventStepEnded, eventJob}

// event is one of the server's events, with the fields of its data that any of eventTypes carries.
type event struct {
	Type string `json:"type"`
	Data struct {
		SessionID string `json:"sessionID"`
		// ParentID, Title and Agent are a created conversation's: a subagent's names its parent.
		ParentID string `json:"parentID"`
		Title    string `json:"title"`
		Agent    string `json:"agent"`
		// InboxID names a message given to a conversation, until it is delivered to the model.
		InboxID string `json:"inboxID"`
		// ID and Name are a call's, Input its arguments, Content its result and Error its failure, or a conversation's.
		ID      string          `json:"id"`
		Name    string          `json:"name"`
		Input   json.RawMessage `json:"input"`
		Text    string          `json:"text"`
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
		Error struct {
			Type    string `json:"type"`
			Message string `json:"message"`
			Status  int    `json:"status"`
		} `json:"error"`
		// Info is a background job's: a subagent's is the work it does for its parent.
		Info struct {
			Kind   string `json:"kind"`
			ID     string `json:"id"`
			Status string `json:"status"`
		} `json:"info"`
	} `json:"data"`
}

// events subscribes to the server's events, and answers their stream, which ends with ctx.
func (w *work) events(ctx context.Context) (io.ReadCloser, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, w.base+"/api/event?"+url.Values{"types": eventTypes}.Encode(), nil)
	if err != nil {
		return nil, fmt.Errorf("writing the request for OpenCode's events: %w", err)
	}
	req.SetBasicAuth("opencode", w.password)
	req.Header.Set("Accept", "text/event-stream")
	res, err := w.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("asking for OpenCode's events: %w", err)
	}
	if res.StatusCode != http.StatusOK {
		_ = res.Body.Close() // nothing of the refusal is read
		return nil, fmt.Errorf("asking for OpenCode's events: it answered %d", res.StatusCode)
	}
	return res.Body, nil
}

// read reads the stream's events into steps until it ends, and then closes the steps with why it did.
func (w *work) read(ctx context.Context, stream io.ReadCloser) {
	defer func() { _ = stream.Close() }() // a stream that ended has nothing to report
	pending := make(chan harness.Step)
	go relay(pending, w.steps, w.done)
	defer close(pending)
	t := newTranslator(w.session)
	lines := bufio.NewReader(stream)
	for {
		line, err := lines.ReadBytes('\n')
		if data, ok := bytes.CutPrefix(line, []byte("data:")); ok {
			var e event
			if json.Unmarshal(bytes.TrimSpace(data), &e) == nil { // a line that is no event of ours says nothing
				for _, step := range t.translate(e) {
					select {
					case pending <- step:
					case <-ctx.Done():
						w.eventsErr = ctx.Err()
						return
					}
				}
			}
		}
		if err != nil {
			w.eventsErr = err
			if errors.Is(err, io.EOF) {
				w.eventsErr = errors.New("the server closed them")
			}
			return
		}
	}
}

// relay passes the steps of in on to out in order, holding those out has no room for, so that the reader of the
// events never waits for whoever records the steps. It closes out once in closed and all were passed on, or done
// closed.
func relay(in <-chan harness.Step, out chan<- harness.Step, done <-chan struct{}) {
	defer close(out)
	var held []harness.Step
	for in != nil || len(held) > 0 {
		var next harness.Step
		var send chan<- harness.Step
		if len(held) > 0 {
			next, send = held[0], out
		}
		select {
		case step, ok := <-in:
			if !ok {
				in = nil
				continue
			}
			held = append(held, step)
		case send <- next:
			held = held[1:]
		case <-done:
			return
		}
	}
}

// translator reads the events of OpenCode's conversations into the harness's steps.
type translator struct {
	// session is the task's own conversation, and conversations every one seen, by its ID.
	session       string
	conversations map[string]*conversation
	// running are the conversations at work, jobs the subagents whose answer their parent still waits for, and inbox
	// the task's conversation's messages that its model hasn't got yet.
	running, jobs, inbox map[string]bool
}

// conversation is one of OpenCode's conversations, and the turn its model is taking.
type conversation struct {
	// subagent names it when it is a subagent's; empty for the task's own.
	subagent string
	// names are its calls' tools, by the call's ID.
	names    map[string]string
	thoughts []string
	text     []string
	calls    []harness.Call
	// open is whether the turn has anything to report yet.
	open bool
}

// newTranslator returns the translator of the events of session and its subagents.
func newTranslator(session string) *translator {
	return &translator{session: session, conversations: map[string]*conversation{}, running: map[string]bool{}, jobs: map[string]bool{},
		inbox: map[string]bool{}}
}

// translate reads one event into the steps it completes: none for most.
func (t *translator) translate(e event) []harness.Step {
	d := e.Data
	switch e.Type {
	case eventCreated:
		if d.ParentID != "" {
			t.conversation(d.SessionID).subagent = cmp.Or(d.Title, d.Agent, subagentName)
		}
	case eventJob:
		if d.Info.Kind == "subagent" {
			return t.settle(t.jobs, d.Info.ID, d.Info.Status == "running")
		}
	case eventEnqueued, eventDelivered:
		if d.SessionID == t.session {
			return t.settle(t.inbox, d.InboxID, e.Type == eventEnqueued)
		}
	case eventStarted:
		t.running[d.SessionID] = true
	case eventSucceeded, eventInterrupted:
		return append(t.conversation(d.SessionID).turn(), t.settle(t.running, d.SessionID, false)...)
	case eventFailed:
		if d.SessionID == t.session {
			return append(t.conversation(d.SessionID).turn(),
				harness.Step{Failure: failure(d.Error.Message, d.Error.Status), Outage: d.Error.Type == errorTransport || models.Retryable(d.Error.Status)})
		}
		return append(t.conversation(d.SessionID).turn(), t.settle(t.running, d.SessionID, false)...)
	default:
		return t.conversation(d.SessionID).step(e)
	}
	return nil
}

// settle records whether one of the things that keep the task at work is under way, in set by its id, and answers the
// step that says nothing is any more: no conversation works, none waits for a subagent, and the model has every
// message.
func (t *translator) settle(set map[string]bool, id string, underWay bool) []harness.Step {
	if underWay {
		set[id] = true
		return nil
	}
	delete(set, id)
	if len(t.running)+len(t.jobs)+len(t.inbox) > 0 {
		return nil
	}
	return []harness.Step{{Idle: true}}
}

// conversation is the conversation of id: a subagent's unless it is the task's own, since only those have others.
func (t *translator) conversation(id string) *conversation {
	c, ok := t.conversations[id]
	if !ok {
		c = &conversation{names: map[string]string{}}
		if id != t.session {
			c.subagent = subagentName
		}
		t.conversations[id] = c
	}
	return c
}

// step reads an event of the model's turn into the steps it completes: the turn, once the model has said all of it,
// and each call's result, after the turn that asked for it.
func (c *conversation) step(e event) []harness.Step {
	d := e.Data
	switch e.Type {
	case eventReasoning:
		// Empty from a provider that keeps its model's thoughts to itself, or sends them encrypted.
		if d.Text != "" {
			c.open = true
			c.thoughts = append(c.thoughts, d.Text)
		}
	case eventText:
		c.open = true
		if d.Text != "" {
			c.text = append(c.text, d.Text)
		}
	case eventToolNamed:
		c.names[d.ID] = strings.TrimPrefix(d.Name, harness.ToolPrefix)
	case eventToolCalled:
		c.open = true
		args := d.Input
		if len(args) == 0 {
			args = json.RawMessage(`{}`)
		}
		c.calls = append(c.calls, harness.Call{ID: d.ID, Name: c.names[d.ID], Arguments: args})
	case eventStreamed, eventStepEnded:
		if e.Type == eventStreamed {
			c.open = true
		}
		return c.turn()
	case eventToolSuccess, eventToolFailed:
		var parts []string
		if e.Type == eventToolFailed && d.Error.Message != "" {
			parts = append(parts, d.Error.Message)
		}
		for _, part := range d.Content {
			if part.Type == "text" && part.Text != "" {
				parts = append(parts, part.Text)
			}
		}
		res := harness.Result{CallID: d.ID, Name: c.names[d.ID], Text: strings.Join(parts, "\n\n"), Failed: e.Type == eventToolFailed}
		delete(c.names, d.ID)
		return append(c.turn(), harness.Step{Subagent: c.subagent, Result: &res})
	}
	return nil
}

// turn is the step of the turn the model is taking, once: none when it has reported it already.
func (c *conversation) turn() []harness.Step {
	if !c.open {
		return nil
	}
	turn := &harness.Turn{Thoughts: strings.Join(c.thoughts, "\n\n"), Text: strings.Join(c.text, "\n\n"), Calls: c.calls}
	c.open, c.thoughts, c.text, c.calls = false, nil, nil, nil
	return []harness.Step{{Subagent: c.subagent, Turn: turn}}
}

// failure is why a conversation failed, with the status of the answer that failed it, when one did.
func failure(message string, status int) string {
	if message == "" {
		message = "it gave no reason"
	}
	if status != 0 {
		message += fmt.Sprintf(" (status %d)", status)
	}
	return message
}
