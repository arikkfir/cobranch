package opencode_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/harness"
)

// talking is an installation whose task talks in the chat of issue 7: the thread the task starts, and what people
// post in it.
type talking struct {
	*installation
	messages []harness.ChatMessage
}

func (i *talking) Work(context.Context) (agents.Work, error) {
	i.mu.Lock()
	defer i.mu.Unlock()
	return i.work, nil
}

func (i *talking) Thread(_ context.Context, _ string, _ harness.Chat, threadID uuid.UUID) ([]harness.ChatMessage, error) {
	i.mu.Lock()
	defer i.mu.Unlock()
	if threadID != i.work.Task.ThreadID {
		return nil, errors.New("no such thread")
	}
	return slices.Clone(i.messages), nil
}

func (i *talking) StartThread(_ context.Context, _ string, _ harness.Chat, id uuid.UUID, body string, _ uuid.UUID) error {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.work.Task.ThreadID != uuid.Nil {
		return errors.New("the task has a thread")
	}
	i.work.Task.ThreadID = id
	i.messages = append(i.messages, harness.ChatMessage{ID: id, Author: "Critic", Task: i.work.Task.Number, At: time.Now(), Body: body})
	return nil
}

func (i *talking) Post(_ context.Context, _ string, _ harness.Chat, threadID, id uuid.UUID, body string, _ uuid.UUID) error {
	i.mu.Lock()
	defer i.mu.Unlock()
	if threadID != i.work.Task.ThreadID {
		return errors.New("no such thread")
	}
	if !slices.ContainsFunc(i.messages, func(m harness.ChatMessage) bool { return m.ID == id }) {
		i.messages = append(i.messages, harness.ChatMessage{ID: id, Author: "Critic", Task: i.work.Task.Number, At: time.Now(), Body: body})
	}
	return nil
}

func (i *talking) ChatCursor(context.Context, string, harness.Chat) (string, error) {
	i.mu.Lock()
	defer i.mu.Unlock()
	return strconv.Itoa(len(i.messages)), nil
}

// ChatUpdates answers the thread once the chat holds more messages than the cursor counts, and nothing after a
// second without one, as the API's wait does once its time is up.
func (i *talking) ChatUpdates(ctx context.Context, _ string, _ harness.Chat, after string) ([]uuid.UUID, string, error) {
	seenCount, err := strconv.Atoi(after)
	if err != nil {
		return nil, "", fmt.Errorf("reading the cursor: %w", err)
	}
	deadline := time.After(time.Second)
	for {
		i.mu.Lock()
		count, threadID := len(i.messages), i.work.Task.ThreadID
		i.mu.Unlock()
		if count > seenCount {
			return []uuid.UUID{threadID}, strconv.Itoa(count), nil
		}
		select {
		case <-ctx.Done():
			return nil, "", fmt.Errorf("waiting for the chat's updates: %w", ctx.Err())
		case <-deadline:
			return nil, after, nil
		case <-time.After(20 * time.Millisecond):
		}
	}
}

// answerOnce has a person answer the task's question with body, wait after the task asked it.
func (i *talking) answerOnce(ctx context.Context, question, body string, wait time.Duration) {
	for {
		i.mu.Lock()
		asked := slices.ContainsFunc(i.messages, func(m harness.ChatMessage) bool { return m.Body == question })
		i.mu.Unlock()
		if asked {
			break
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(20 * time.Millisecond):
		}
	}
	select {
	case <-ctx.Done():
		return
	case <-time.After(wait):
	}
	i.mu.Lock()
	defer i.mu.Unlock()
	i.messages = append(i.messages, harness.ChatMessage{ID: uuid.Must(uuid.NewV7()), Author: "Dana", At: time.Now(), Body: body})
}

// bodies are the bodies of the thread's messages, each after who posted it.
func (i *talking) bodies() []string {
	i.mu.Lock()
	defer i.mu.Unlock()
	var out []string
	for _, m := range i.messages {
		out = append(out, m.Author+": "+m.Body)
	}
	return out
}

// chatPlan is the scripted model of a task that talks: it posts a message, asks a question, and finishes once it read
// the answer, as a call's result or in a message.
func chatPlan(a asked) answer {
	switch {
	case a.ResultCount == 0:
		return answer{call: "task_post_message", args: `{"body":"On it."}`}
	case a.ResultCount == 1:
		return answer{call: "task_ask", args: `{"question":"Which colour?"}`}
	case strings.Contains(a.Results+a.Users, "Blue."):
		return answer{call: "task_finish", args: `{"outcome":"succeeded","summary":"Blue."}`}
	}
	return answer{call: "task_finish", args: `{"outcome":"failed","reason":"No answer reached the model."}`}
}

// apart is the transcript's lines without those of the task's states, and those by themselves. OpenCode makes a call
// while the harness follows its steps, which can reach it turns later, so a state that a call moves the task to is
// recorded anywhere among them.
func apart(lines []string) (steps, states []string) {
	for _, line := range lines {
		if strings.HasPrefix(line, "state ") {
			states = append(states, line)
		} else {
			steps = append(steps, line)
		}
	}
	return steps, states
}

// newTalking is an installation with a task of issue 7, which no thread talks of yet.
func newTalking() *talking {
	now := time.Now()
	return &talking{installation: &installation{work: agents.Work{OrgSlug: "acme", IssueNumber: 7, Task: agents.Task{ID: uuid.Must(uuid.NewV7()),
		Number: 9, Title: "Paint the fence", State: agents.TaskRunning, Agent: agents.Principal{ID: uuid.New(), DisplayName: "Critic"},
		CreatedAt: now.Add(-time.Minute), StartedAt: now}}}}
}

// TestChat has the harness work a task that talks, on OpenCode: the model posts in the task's thread, asks there and
// waits while nobody answers, and gets the answer as its call's result; the task waits meanwhile, and runs again.
// COBRANCH_TEST_ASK_WAIT sets how long nobody answers, to try a wait as long as a pod's.
func TestChat(t *testing.T) {
	t.Parallel()
	b := newBed(t, chatPlan)
	api := newTalking()
	wait := 3 * time.Second
	if given := os.Getenv("COBRANCH_TEST_ASK_WAIT"); given != "" {
		var err error
		if wait, err = time.ParseDuration(given); err != nil {
			t.Fatal(err)
		}
	}
	ctx, cancel := context.WithTimeout(t.Context(), wait+3*time.Minute)
	defer cancel()
	go api.answerOnce(ctx, "Which colour?", "Blue.", wait)
	if err := harness.New(api, b.program, 50).Run(ctx); err != nil {
		t.Fatalf("Run() = %v", err)
	}
	steps, states := apart(api.recorded(t))
	if want := []string{"input", "calls post_message", "result of post_message", "calls ask", "result of ask", "calls finish"}; !slices.Equal(steps, want) {
		t.Errorf("the transcript's steps:\n got %q\nwant %q", steps, want)
	}
	if want := []string{"state waiting", "state running", "state succeeded"}; !slices.Equal(states, want) {
		t.Errorf("the transcript's states:\n got %q\nwant %q", states, want)
	}
	if got, want := api.bodies(), []string{"Critic: On it.", "Critic: Which colour?", "Dana: Blue."}; !slices.Equal(got, want) {
		t.Errorf("the thread:\n got %q\nwant %q", got, want)
	}
	requests := b.model.requests()
	if last := requests[len(requests)-1]; !strings.Contains(last.Results, "Answered, in the thread after your question") ||
		!strings.Contains(last.Results, "From Dana") || !strings.Contains(last.Results, "Blue.") {
		t.Errorf("the results the model read are %q, without the answer", last.Results)
	}
}

// TestFinishBesideAMessage has the model post a message in the turn that finishes the task, after the finish: the
// message is posted, and recorded, before the task ends.
func TestFinishBesideAMessage(t *testing.T) {
	t.Parallel()
	b := newBed(t, func(a asked) answer {
		if a.ResultCount > 0 { // OpenCode may ask again before the harness stops it
			return answer{text: "Done."}
		}
		return answer{call: "task_finish", args: `{"outcome":"succeeded","summary":"Painted."}`, besideCall: "task_post_message", besideArgs: `{"body":"All done."}`}
	})
	api := newTalking()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
	defer cancel()
	if err := harness.New(api, b.program, 50).Run(ctx); err != nil {
		t.Fatalf("Run() = %v", err)
	}
	if got, want := api.recorded(t), []string{"input", "calls finish", "result of post_message", "state succeeded"}; !slices.Equal(got, want) {
		t.Errorf("the transcript:\n got %q\nwant %q", got, want)
	}
	if got, want := api.bodies(), []string{"Critic: All done."}; !slices.Equal(got, want) {
		t.Errorf("the thread:\n got %q\nwant %q", got, want)
	}
}

// TestAskedAcrossPods has a pod stop while its task waits for an answer, as one does that waited the idle timeout, and
// the next start once someone answered: OpenCode doesn't make the call again, and its model reads the answer in the
// message the pod opens with; the task runs again, and asks nothing twice.
func TestAskedAcrossPods(t *testing.T) {
	t.Parallel()
	b := newBed(t, chatPlan)
	api := newTalking()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
	defer cancel()
	first, stop := context.WithCancel(ctx)
	go func() {
		defer stop()
		for {
			// A transcript it can't read stops nothing here: the test's own read of it fails.
			if lines, _ := api.lines(); slices.Contains(lines, "state waiting") && slices.Contains(lines, "calls ask") {
				return
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(20 * time.Millisecond):
			}
		}
	}()
	if err := harness.New(api, b.program, 50).Run(first); !errors.Is(err, context.Canceled) {
		t.Fatalf("the first pod's Run() = %v, want it stopped", err)
	}
	left := api.recorded(t)
	steps, states := apart(left)
	if want := []string{"input", "calls post_message", "result of post_message", "calls ask"}; !slices.Equal(steps, want) || !slices.Equal(states, []string{"state waiting"}) {
		t.Fatalf("the transcript the first pod left:\n got %q and %q\nwant %q and the move to waiting", steps, states, want)
	}
	api.answerOnce(ctx, "Which colour?", "Blue.", 0)
	api.mu.Lock()
	api.work.Task.State = agents.TaskWaiting
	api.mu.Unlock()
	if err := harness.New(api, b.program, 50).Run(ctx); err != nil {
		t.Fatalf("the second pod's Run() = %v", err)
	}
	// OpenCode ends the call that its earlier process stopped in as failed: as that process stops, which nothing
	// records, or else as the next starts.
	got := slices.DeleteFunc(api.recorded(t)[len(left):], func(line string) bool { return strings.HasPrefix(line, "failed ask") })
	if want := []string{"input", "state running", "calls finish", "state succeeded"}; !slices.Equal(got, want) {
		t.Errorf("the transcript the second pod added:\n got %q\nwant %q", got, want)
	}
	if got, want := api.bodies(), []string{"Critic: On it.", "Critic: Which colour?", "Dana: Blue."}; !slices.Equal(got, want) {
		t.Errorf("the thread:\n got %q\nwant %q", got, want)
	}
	requests := b.model.requests()
	at := slices.IndexFunc(requests, func(a asked) bool {
		return strings.Contains(a.Users, "stopped while you waited for the answer to your question")
	})
	if at < 0 {
		t.Fatalf("the second pod's model was never told of its question: %+v", requests[len(requests)-1])
	}
	if next := requests[at]; !strings.Contains(next.Users, "Blue.") || next.ResultCount != 2 || !strings.Contains(next.Results, "ask") {
		t.Errorf("the second pod's model read %q and %d results, %q, want the answer, and the first call's result with the failure of the one "+
			"cut short", next.Users, next.ResultCount, next.Results)
	}
}
