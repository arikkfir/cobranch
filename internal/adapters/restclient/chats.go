package restclient

import (
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/restclient/chatsclient"
	"cobranch.dev/internal/services/harness"
)

// reply is what a call of a chat answered: the value it decoded, nil when it refused, its status and its body.
type reply[T any] struct {
	value  *T
	status int
	body   []byte
}

// Thread lists the messages of a thread of one of the organization's chats, a branch's, an archived branch's, a
// delivery's, an issue's or a private conversation, in the order they were posted (harness.Cobranch).
func (c *API) Thread(ctx context.Context, org string, chat harness.Chat, threadID uuid.UUID) ([]harness.ChatMessage, error) {
	r, err := c.thread(ctx, org, chat, threadID)
	if err != nil {
		return nil, fmt.Errorf("reading thread %s: %w", threadID, err)
	}
	if r.value == nil {
		return nil, refused("reading thread "+threadID.String(), r.status, r.body)
	}
	var out []harness.ChatMessage
	if r.value.Messages != nil {
		for _, m := range *r.value.Messages {
			out = append(out, chatMessage(m))
		}
	}
	return out, nil
}

// thread reads one of the chat's threads.
func (c *API) thread(ctx context.Context, org string, chat harness.Chat, id uuid.UUID) (reply[chatsclient.ChatThread], error) {
	switch {
	case chat.InConversation && chat.AgentID != uuid.Nil:
		r, err := c.api.chats.GetAgentConversationThreadWithResponse(ctx, org, chat.AgentID, id, nil)
		if err != nil {
			return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // Thread wraps it
		}
		return reply[chatsclient.ChatThread]{r.JSON200, r.StatusCode(), r.Body}, nil
	case chat.InConversation && chat.Repo != "":
		r, err := c.api.chats.GetRepositoryConversationThreadWithResponse(ctx, org, chat.Repo, id, nil) //nolint:staticcheck // a task asked there answers there until KFIRS-1085
		if err != nil {
			return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // Thread wraps it
		}
		return reply[chatsclient.ChatThread]{r.JSON200, r.StatusCode(), r.Body}, nil
	case chat.InConversation:
		r, err := c.api.chats.GetOrganizationConversationThreadWithResponse(ctx, org, id, nil) //nolint:staticcheck // a task asked there answers there until KFIRS-1085
		if err != nil {
			return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // Thread wraps it
		}
		return reply[chatsclient.ChatThread]{r.JSON200, r.StatusCode(), r.Body}, nil
	case chat.ArchivedBranchID != uuid.Nil:
		r, err := c.api.chats.GetArchivedChatThreadWithResponse(ctx, org, chat.Repo, chat.ArchivedBranchID, id, nil)
		if err != nil {
			return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // Thread wraps it
		}
		return reply[chatsclient.ChatThread]{r.JSON200, r.StatusCode(), r.Body}, nil
	case chat.Branch != "":
		r, err := c.api.chats.GetChatThreadWithResponse(ctx, org, chat.Repo, chat.Branch, id, nil)
		if err != nil {
			return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // Thread wraps it
		}
		return reply[chatsclient.ChatThread]{r.JSON200, r.StatusCode(), r.Body}, nil
	case chat.DeliveryNumber != 0:
		r, err := c.api.chats.GetDeliveryChatThreadWithResponse(ctx, org, chat.Repo, chat.DeliveryNumber, id, nil)
		if err != nil {
			return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // Thread wraps it
		}
		return reply[chatsclient.ChatThread]{r.JSON200, r.StatusCode(), r.Body}, nil
	}
	r, err := c.api.chats.GetIssueChatThreadWithResponse(ctx, org, int(chat.IssueNumber), id, nil)
	if err != nil {
		return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // Thread wraps it
	}
	return reply[chatsclient.ChatThread]{r.JSON200, r.StatusCode(), r.Body}, nil
}

// StartThread starts thread id of one of the organization's chats with its first message, which names the artifact as
// its card unless it is uuid.Nil; starting it again changes nothing (harness.Cobranch).
func (c *API) StartThread(ctx context.Context, org string, chat harness.Chat, id uuid.UUID, body string, artifact uuid.UUID) error {
	r, err := c.start(ctx, org, chat, chatsclient.ChatThreadInput{Id: &id, Body: body, ArtifactID: card(artifact)})
	if err != nil {
		return fmt.Errorf("starting thread %s: %w", id, err)
	}
	if r.value == nil {
		return refused("starting thread "+id.String(), r.status, r.body)
	}
	return nil
}

// start starts one of the chat's threads.
func (c *API) start(ctx context.Context, org string, chat harness.Chat, in chatsclient.ChatThreadInput) (reply[chatsclient.ChatThread], error) {
	switch {
	case chat.InConversation && chat.AgentID != uuid.Nil:
		r, err := c.api.chats.StartAgentConversationThreadWithResponse(ctx, org, chat.AgentID, in)
		if err != nil {
			return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // StartThread wraps it
		}
		return reply[chatsclient.ChatThread]{r.JSON201, r.StatusCode(), r.Body}, nil
	case chat.InConversation && chat.Repo != "":
		r, err := c.api.chats.StartRepositoryConversationThreadWithResponse(ctx, org, chat.Repo, in)
		if err != nil {
			return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // StartThread wraps it
		}
		return reply[chatsclient.ChatThread]{r.JSON201, r.StatusCode(), r.Body}, nil
	case chat.InConversation:
		r, err := c.api.chats.StartOrganizationConversationThreadWithResponse(ctx, org, in)
		if err != nil {
			return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // StartThread wraps it
		}
		return reply[chatsclient.ChatThread]{r.JSON201, r.StatusCode(), r.Body}, nil
	case chat.ArchivedBranchID != uuid.Nil:
		r, err := c.api.chats.StartArchivedChatThreadWithResponse(ctx, org, chat.Repo, chat.ArchivedBranchID, in)
		if err != nil {
			return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // StartThread wraps it
		}
		return reply[chatsclient.ChatThread]{r.JSON201, r.StatusCode(), r.Body}, nil
	case chat.Branch != "":
		r, err := c.api.chats.StartChatThreadWithResponse(ctx, org, chat.Repo, chat.Branch, in)
		if err != nil {
			return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // StartThread wraps it
		}
		return reply[chatsclient.ChatThread]{r.JSON201, r.StatusCode(), r.Body}, nil
	case chat.DeliveryNumber != 0:
		r, err := c.api.chats.StartDeliveryChatThreadWithResponse(ctx, org, chat.Repo, chat.DeliveryNumber, in)
		if err != nil {
			return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // StartThread wraps it
		}
		return reply[chatsclient.ChatThread]{r.JSON201, r.StatusCode(), r.Body}, nil
	}
	r, err := c.api.chats.StartIssueChatThreadWithResponse(ctx, org, int(chat.IssueNumber), in)
	if err != nil {
		return reply[chatsclient.ChatThread]{}, err //nolint:wrapcheck // StartThread wraps it
	}
	return reply[chatsclient.ChatThread]{r.JSON201, r.StatusCode(), r.Body}, nil
}

// Post posts message id to a thread of one of the organization's chats, naming the artifact as its card unless it is
// uuid.Nil; posting it again changes nothing (harness.Cobranch).
func (c *API) Post(ctx context.Context, org string, chat harness.Chat, threadID, id uuid.UUID, body string, artifact uuid.UUID) error {
	r, err := c.post(ctx, org, chat, threadID, chatsclient.ChatMessageInput{Id: &id, Body: body, ArtifactID: card(artifact)})
	if err != nil {
		return fmt.Errorf("posting message %s: %w", id, err)
	}
	if r.value == nil {
		return refused("posting message "+id.String(), r.status, r.body)
	}
	return nil
}

// post posts a message to one of the chat's threads.
func (c *API) post(ctx context.Context, org string, chat harness.Chat, threadID uuid.UUID, in chatsclient.ChatMessageInput) (reply[chatsclient.ChatMessage], error) {
	switch {
	case chat.InConversation && chat.AgentID != uuid.Nil:
		r, err := c.api.chats.PostAgentConversationMessageWithResponse(ctx, org, chat.AgentID, threadID, in)
		if err != nil {
			return reply[chatsclient.ChatMessage]{}, err //nolint:wrapcheck // Post wraps it
		}
		return reply[chatsclient.ChatMessage]{r.JSON201, r.StatusCode(), r.Body}, nil
	case chat.InConversation && chat.Repo != "":
		r, err := c.api.chats.PostRepositoryConversationMessageWithResponse(ctx, org, chat.Repo, threadID, in)
		if err != nil {
			return reply[chatsclient.ChatMessage]{}, err //nolint:wrapcheck // Post wraps it
		}
		return reply[chatsclient.ChatMessage]{r.JSON201, r.StatusCode(), r.Body}, nil
	case chat.InConversation:
		r, err := c.api.chats.PostOrganizationConversationMessageWithResponse(ctx, org, threadID, in)
		if err != nil {
			return reply[chatsclient.ChatMessage]{}, err //nolint:wrapcheck // Post wraps it
		}
		return reply[chatsclient.ChatMessage]{r.JSON201, r.StatusCode(), r.Body}, nil
	case chat.ArchivedBranchID != uuid.Nil:
		r, err := c.api.chats.PostArchivedChatMessageWithResponse(ctx, org, chat.Repo, chat.ArchivedBranchID, threadID, in)
		if err != nil {
			return reply[chatsclient.ChatMessage]{}, err //nolint:wrapcheck // Post wraps it
		}
		return reply[chatsclient.ChatMessage]{r.JSON201, r.StatusCode(), r.Body}, nil
	case chat.Branch != "":
		r, err := c.api.chats.PostChatMessageWithResponse(ctx, org, chat.Repo, chat.Branch, threadID, in)
		if err != nil {
			return reply[chatsclient.ChatMessage]{}, err //nolint:wrapcheck // Post wraps it
		}
		return reply[chatsclient.ChatMessage]{r.JSON201, r.StatusCode(), r.Body}, nil
	case chat.DeliveryNumber != 0:
		r, err := c.api.chats.PostDeliveryChatMessageWithResponse(ctx, org, chat.Repo, chat.DeliveryNumber, threadID, in)
		if err != nil {
			return reply[chatsclient.ChatMessage]{}, err //nolint:wrapcheck // Post wraps it
		}
		return reply[chatsclient.ChatMessage]{r.JSON201, r.StatusCode(), r.Body}, nil
	}
	r, err := c.api.chats.PostIssueChatMessageWithResponse(ctx, org, int(chat.IssueNumber), threadID, in)
	if err != nil {
		return reply[chatsclient.ChatMessage]{}, err //nolint:wrapcheck // Post wraps it
	}
	return reply[chatsclient.ChatMessage]{r.JSON201, r.StatusCode(), r.Body}, nil
}

// card is the artifact a message names as its card; nil for uuid.Nil.
func card(artifact uuid.UUID) *uuid.UUID {
	if artifact == uuid.Nil {
		return nil
	}
	return &artifact
}

// chatMessage is m as the harness reads it.
func chatMessage(m chatsclient.ChatMessage) harness.ChatMessage {
	out := harness.ChatMessage{ID: m.Id, At: m.CreatedAt, Body: m.Body, Deleted: m.DeletedAt != nil, Task: deref(m.TaskNumber, 0)}
	if m.Readers != nil {
		for _, p := range *m.Readers {
			out.ReaderIDs = append(out.ReaderIDs, p.Id)
		}
	}
	if m.Author != nil {
		out.Author = m.Author.DisplayName
	}
	return out
}

// chatWait is how long a read of a chat's updates waits for one, the most the REST server waits.
const chatWait = 15

// threadsJSON and updatesJSON are what a page of a private conversation's threads and a read of its updates answer, and
// timelineJSON and entriesJSON what those of an activity do, as the generated client decodes them for each.
type (
	threadsJSON = struct {
		Threads       []chatsclient.ChatThread `json:"threads"`
		UpdatesCursor string                   `json:"updatesCursor"`
	}
	updatesJSON = struct {
		Updates       []chatsclient.ChatUpdate `json:"updates"`
		UpdatesCursor string                   `json:"updatesCursor"`
	}
	timelineJSON = struct {
		Counts        *chatsclient.TimelineCounts `json:"counts,omitempty"`
		Entries       []chatsclient.TimelineEntry `json:"entries"`
		UpdatesCursor string                      `json:"updatesCursor"`
	}
	entriesJSON = struct {
		Entries       []chatsclient.TimelineEntry `json:"entries"`
		UpdatesCursor string                      `json:"updatesCursor"`
	}
)

// ChatCursor answers where the updates of one of the organization's chats stand now: the updatesCursor of a page of a
// private conversation's threads, or of the activity of the branch, the delivery or the issue (harness.Cobranch).
func (c *API) ChatCursor(ctx context.Context, org string, chat harness.Chat) (string, error) {
	if !chat.InConversation {
		r, err := c.timeline(ctx, org, chat, chatsclient.ListBranchTimelineParams{Limit: new(1)})
		if err != nil {
			return "", fmt.Errorf("reading the activity: %w", err)
		}
		if r.value == nil {
			return "", refused("reading the activity", r.status, r.body)
		}
		return r.value.UpdatesCursor, nil
	}
	r, err := c.threads(ctx, org, chat, chatsclient.ListOrganizationConversationThreadsParams{Limit: new(1)})
	if err != nil {
		return "", fmt.Errorf("reading the conversation: %w", err)
	}
	if r.value == nil {
		return "", refused("reading the conversation", r.status, r.body)
	}
	return r.value.UpdatesCursor, nil
}

// threads reads a page of the private conversation's threads.
func (c *API) threads(ctx context.Context, org string, chat harness.Chat, p chatsclient.ListOrganizationConversationThreadsParams) (reply[threadsJSON], error) {
	switch {
	case chat.AgentID != uuid.Nil:
		params := chatsclient.ListAgentConversationThreadsParams(p)
		r, err := c.api.chats.ListAgentConversationThreadsWithResponse(ctx, org, chat.AgentID, &params)
		if err != nil {
			return reply[threadsJSON]{}, err //nolint:wrapcheck // ChatCursor wraps it
		}
		return reply[threadsJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
	case chat.Repo != "":
		params := chatsclient.ListRepositoryConversationThreadsParams(p)
		r, err := c.api.chats.ListRepositoryConversationThreadsWithResponse(ctx, org, chat.Repo, &params) //nolint:staticcheck // a task asked there answers there until KFIRS-1085
		if err != nil {
			return reply[threadsJSON]{}, err //nolint:wrapcheck // ChatCursor wraps it
		}
		return reply[threadsJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
	}
	r, err := c.api.chats.ListOrganizationConversationThreadsWithResponse(ctx, org, &p) //nolint:staticcheck // a task asked there answers there until KFIRS-1085
	if err != nil {
		return reply[threadsJSON]{}, err //nolint:wrapcheck // ChatCursor wraps it
	}
	return reply[threadsJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
}

// timeline reads a page of the activity of the chat's branch, delivery or issue.
func (c *API) timeline(ctx context.Context, org string, chat harness.Chat, p chatsclient.ListBranchTimelineParams) (reply[timelineJSON], error) {
	switch {
	case chat.ArchivedBranchID != uuid.Nil:
		params := chatsclient.ListArchivedBranchTimelineParams(p)
		r, err := c.api.chats.ListArchivedBranchTimelineWithResponse(ctx, org, chat.Repo, chat.ArchivedBranchID, &params)
		if err != nil {
			return reply[timelineJSON]{}, err //nolint:wrapcheck // its callers wrap it
		}
		return reply[timelineJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
	case chat.Branch != "":
		r, err := c.api.chats.ListBranchTimelineWithResponse(ctx, org, chat.Repo, chat.Branch, &p)
		if err != nil {
			return reply[timelineJSON]{}, err //nolint:wrapcheck // its callers wrap it
		}
		return reply[timelineJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
	case chat.DeliveryNumber != 0:
		params := chatsclient.ListDeliveryTimelineParams(p)
		r, err := c.api.chats.ListDeliveryTimelineWithResponse(ctx, org, chat.Repo, chat.DeliveryNumber, &params)
		if err != nil {
			return reply[timelineJSON]{}, err //nolint:wrapcheck // its callers wrap it
		}
		return reply[timelineJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
	}
	params := chatsclient.ListIssueTimelineParams(p)
	r, err := c.api.chats.ListIssueTimelineWithResponse(ctx, org, int(chat.IssueNumber), &params)
	if err != nil {
		return reply[timelineJSON]{}, err //nolint:wrapcheck // its callers wrap it
	}
	return reply[timelineJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
}

// ChatUpdates waits up to chatWait seconds for updates of one of the organization's chats after the cursor, and
// answers the threads they changed, in order and each once, and the cursor after them (harness.Cobranch).
func (c *API) ChatUpdates(ctx context.Context, org string, chat harness.Chat, after string) ([]uuid.UUID, string, error) {
	if !chat.InConversation {
		return c.timelineThreads(ctx, org, chat, after)
	}
	r, err := c.updates(ctx, org, chat, chatsclient.ListOrganizationConversationUpdatesParams{UpdatesCursor: after, WaitSeconds: new(chatWait)})
	if err != nil {
		return nil, "", fmt.Errorf("waiting for the conversation's updates: %w", err)
	}
	if r.value == nil {
		return nil, "", refused("waiting for the conversation's updates", r.status, r.body)
	}
	var changedIDs []uuid.UUID
	for _, u := range r.value.Updates {
		if !slices.Contains(changedIDs, u.Thread.Id) {
			changedIDs = append(changedIDs, u.Thread.Id)
		}
	}
	return changedIDs, r.value.UpdatesCursor, nil
}

// updates waits for the private conversation's updates.
func (c *API) updates(ctx context.Context, org string, chat harness.Chat, p chatsclient.ListOrganizationConversationUpdatesParams) (reply[updatesJSON], error) {
	switch {
	case chat.AgentID != uuid.Nil:
		params := chatsclient.ListAgentConversationUpdatesParams(p)
		r, err := c.api.chats.ListAgentConversationUpdatesWithResponse(ctx, org, chat.AgentID, &params)
		if err != nil {
			return reply[updatesJSON]{}, err //nolint:wrapcheck // ChatUpdates wraps it
		}
		return reply[updatesJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
	case chat.Repo != "":
		params := chatsclient.ListRepositoryConversationUpdatesParams(p)
		r, err := c.api.chats.ListRepositoryConversationUpdatesWithResponse(ctx, org, chat.Repo, &params) //nolint:staticcheck // a task asked there answers there until KFIRS-1085
		if err != nil {
			return reply[updatesJSON]{}, err //nolint:wrapcheck // ChatUpdates wraps it
		}
		return reply[updatesJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
	}
	r, err := c.api.chats.ListOrganizationConversationUpdatesWithResponse(ctx, org, &p) //nolint:staticcheck // a task asked there answers there until KFIRS-1085
	if err != nil {
		return reply[updatesJSON]{}, err //nolint:wrapcheck // ChatUpdates wraps it
	}
	return reply[updatesJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
}

// timelineThreads waits up to chatWait seconds for updates of an activity after the cursor, and answers the threads
// among them, and the cursor after them. The activity answers each entry once.
func (c *API) timelineThreads(ctx context.Context, org string, chat harness.Chat, after string) ([]uuid.UUID, string, error) {
	r, err := c.entries(ctx, org, chat, chatsclient.ListBranchTimelineUpdatesParams{UpdatesCursor: after, WaitSeconds: new(chatWait)})
	if err != nil {
		return nil, "", fmt.Errorf("waiting for the activity's updates: %w", err)
	}
	if r.value == nil {
		return nil, "", refused("waiting for the activity's updates", r.status, r.body)
	}
	var changedIDs []uuid.UUID
	for _, e := range r.value.Entries {
		if e.Thread != nil {
			changedIDs = append(changedIDs, e.Thread.Id)
		}
	}
	return changedIDs, r.value.UpdatesCursor, nil
}

// entries waits for updates of the activity of the chat's branch, delivery or issue.
func (c *API) entries(ctx context.Context, org string, chat harness.Chat, p chatsclient.ListBranchTimelineUpdatesParams) (reply[entriesJSON], error) {
	switch {
	case chat.ArchivedBranchID != uuid.Nil:
		params := chatsclient.ListArchivedBranchTimelineUpdatesParams(p)
		r, err := c.api.chats.ListArchivedBranchTimelineUpdatesWithResponse(ctx, org, chat.Repo, chat.ArchivedBranchID, &params)
		if err != nil {
			return reply[entriesJSON]{}, err //nolint:wrapcheck // timelineThreads wraps it
		}
		return reply[entriesJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
	case chat.Branch != "":
		r, err := c.api.chats.ListBranchTimelineUpdatesWithResponse(ctx, org, chat.Repo, chat.Branch, &p)
		if err != nil {
			return reply[entriesJSON]{}, err //nolint:wrapcheck // timelineThreads wraps it
		}
		return reply[entriesJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
	case chat.DeliveryNumber != 0:
		params := chatsclient.ListDeliveryTimelineUpdatesParams(p)
		r, err := c.api.chats.ListDeliveryTimelineUpdatesWithResponse(ctx, org, chat.Repo, chat.DeliveryNumber, &params)
		if err != nil {
			return reply[entriesJSON]{}, err //nolint:wrapcheck // timelineThreads wraps it
		}
		return reply[entriesJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
	}
	params := chatsclient.ListIssueTimelineUpdatesParams(p)
	r, err := c.api.chats.ListIssueTimelineUpdatesWithResponse(ctx, org, int(chat.IssueNumber), &params)
	if err != nil {
		return reply[entriesJSON]{}, err //nolint:wrapcheck // timelineThreads wraps it
	}
	return reply[entriesJSON]{r.JSON200, r.StatusCode(), r.Body}, nil
}
