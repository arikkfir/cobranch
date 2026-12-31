package harness

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
)

// askSpec describes ask, the chat's tool that waits for people, to the model.
var askSpec = Spec{
	Name: "ask",
	Description: "Asks a question in the thread of the chat this task talks in, and waits for the answer: what people post " +
		"there after it comes back as this call's result. Ask only what you can't go on without. The task waits meanwhile, " +
		"however long the answer takes, and its pod may stop and start again: it keeps the files of the workspace and of " +
		"your home directory, and nothing else, such as a process or a file in /tmp.",
	Parameters: json.RawMessage(`{"type":"object","properties":{` +
		`"question":{"type":"string","description":"The question, in Markdown"}},"required":["question"]}`),
}

// askArgs are ask's arguments.
type askArgs struct {
	Question string `json:"question"`
}

// askThread posts the question to the task's thread, moves the task to waiting, waits for the messages others post
// after it, and moves the task back to running. A pod that stops while it waits records nothing: the task waits on, and
// its next pod reads the answer.
func (r *run) askThread(ctx context.Context, c Call) (string, error) {
	var a askArgs
	if err := decode(c.Arguments, &a); err != nil {
		return "", err
	}
	question, err := r.post(ctx, a.Question, uuid.Nil)
	if err != nil {
		return "", err
	}
	if err := r.moveTo(ctx, agents.TaskWaiting); err != nil {
		return "", err
	}
	return r.answer(ctx, question)
}

// answer waits for the messages others post in the task's thread after the question, moves the task back to running,
// and answers them as the model reads them.
func (r *run) answer(ctx context.Context, question uuid.UUID) (string, error) {
	answers, err := r.await(ctx, question)
	if ctx.Err() != nil {
		return "", fmt.Errorf("waiting for an answer: %w", ctx.Err())
	}
	if moveErr := r.moveTo(ctx, agents.TaskRunning); moveErr != nil {
		return "", errors.Join(err, moveErr)
	}
	if err != nil {
		return "", err
	}
	return answeredAfter + r.showThread(answers), nil
}

// answeredAfter is what the model reads before the messages that answer its question.
const answeredAfter = "Answered, in the thread after your question:\n\n"

// errQuestionGone says that the task's thread no longer holds the question whose answer the task waits for.
var errQuestionGone = errors.New("the question isn't in the thread any more")

// answered is what the model of a pod that started again reads of the question an earlier pod's waited on: the
// answer, once someone gave it, until when the task waits on as that call did. A program doesn't make again a call
// its earlier pod stopped in, so the answer reaches its model here. The task stays waiting: it runs again once the
// program has the answer, which a pod that stops before then must not lose. Only a question that is gone is said to
// the model: any other failure to read the answer is the pod's, whose next one reads again. Empty for a task that
// doesn't wait.
func (r *run) answered(ctx context.Context) (string, error) {
	chat, ok := r.chat()
	if !ok || r.thread == uuid.Nil || r.state() != agents.TaskWaiting {
		return "", nil
	}
	messages, err := r.cobranch.Thread(ctx, r.work.OrgSlug, chat, r.thread)
	if err != nil {
		return "", fmt.Errorf("reading the thread: %w", err)
	}
	// The question is the last message the task posted, since it posts nothing while it waits. One that is deleted,
	// or hasn't the words of the call the earlier pod stopped in, is a question that is gone: no older message stands
	// in for it.
	words, known := r.asked()
	var question uuid.UUID
	for _, m := range messages {
		if m.Task != r.work.Task.Number {
			continue
		}
		question = uuid.Nil
		if !m.Deleted && (!known || strings.TrimSpace(m.Body) == words) {
			question = m.ID
		}
	}
	answers, err := r.await(ctx, question)
	switch {
	case ctx.Err() != nil:
		return "", fmt.Errorf("waiting for an answer: %w", ctx.Err())
	case errors.Is(err, errQuestionGone):
		return askedBefore + "Reading the answer failed: " + err.Error() + ". Read the thread.", nil
	case err != nil:
		return "", fmt.Errorf("waiting for an answer: %w", err)
	}
	return askedBefore + answeredAfter + r.showThread(answers), nil
}

// asked is the question of the ask an earlier pod stopped in, as the thread holds it, where the transcript holds that
// call with its words: a pod can stop before it records the turn that asked, and records one too large without them.
func (r *run) asked() (string, bool) {
	var a askArgs
	if r.interrupted == nil || r.interrupted.Name != askSpec.Name || r.interrupted.Dropped || json.Unmarshal(r.interrupted.Arguments, &a) != nil {
		return "", false
	}
	return strings.TrimSpace(a.Question), true
}

// moveTo records that the task moves to state, unless it is there already.
func (r *run) moveTo(ctx context.Context, state agents.TaskState) error {
	if r.state() == state {
		return nil
	}
	return r.append(ctx, agents.EntryState, agents.StateChange{State: state})
}

// state is the task's state: as its transcript last changed it, or as it was when the harness took it.
func (r *run) state() agents.TaskState {
	r.recording.Lock()
	defer r.recording.Unlock()
	for i := len(r.entries) - 1; i >= 0; i-- {
		var c agents.StateChange
		if r.entries[i].Kind == agents.EntryState && json.Unmarshal(r.entries[i].Body, &c) == nil {
			return c.State
		}
	}
	return r.work.Task.State
}

// await answers the messages others posted in the task's thread after the question, once there are any: it reads the
// thread, and while that holds none, waits for the chat's next change to it.
func (r *run) await(ctx context.Context, questionID uuid.UUID) ([]ChatMessage, error) {
	chat, _ := r.chat()
	for {
		after, err := r.cobranch.ChatCursor(ctx, r.work.OrgSlug, chat)
		if err != nil {
			return nil, fmt.Errorf("following the chat: %w", err)
		}
		messages, err := r.cobranch.Thread(ctx, r.work.OrgSlug, chat, r.thread)
		if err != nil {
			return nil, fmt.Errorf("reading the thread: %w", err)
		}
		answers, err := r.answers(messages, questionID)
		if err != nil || len(answers) > 0 {
			return answers, err
		}
		if err := r.awaitChange(ctx, chat, after); err != nil {
			return nil, err
		}
	}
}

// awaitChange waits until the chat's updates after the cursor change the task's thread.
func (r *run) awaitChange(ctx context.Context, chat Chat, after string) error {
	for {
		changedIDs, next, err := r.cobranch.ChatUpdates(ctx, r.work.OrgSlug, chat, after)
		if err != nil {
			return fmt.Errorf("waiting for the chat's updates: %w", err)
		}
		if slices.Contains(changedIDs, r.thread) {
			return nil
		}
		after = next
	}
}

// answers are the messages of the thread after the question, the thread's first when it started the thread, that
// others posted and nobody deleted, for the readers of the question: a message for others talks to them, not to the task.
func (r *run) answers(messages []ChatMessage, question uuid.UUID) ([]ChatMessage, error) {
	at := slices.IndexFunc(messages, func(m ChatMessage) bool { return m.ID == question })
	if at < 0 && question == r.thread && len(messages) > 0 {
		at = 0
	}
	if at < 0 {
		return nil, errQuestionGone
	}
	var out []ChatMessage
	for _, m := range messages[at+1:] {
		if !m.Deleted && m.Task != r.work.Task.Number && slices.Equal(m.ReaderIDs, messages[at].ReaderIDs) {
			out = append(out, m)
		}
	}
	return out, nil
}
