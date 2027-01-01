package rest

import (
	"context"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/chatsapi"
	"cobranch.dev/internal/services/chats"
)

// agentConversation finds the viewer's own conversation with the organization's agent the path names, for a viewer
// with org.read there.
func (a api) agentConversation(ctx context.Context, orgSlug string, agentID uuid.UUID) (chats.Viewer, chats.Subject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	org, err := a.org(ctx, v, orgSlug)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	subj, err := a.chats.Agent(ctx, v, org.ID, agentID)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, fail(err, "agent")
	}
	return v, subj, nil
}

// ListAgentConversationThreads lists a page of the viewer's conversation with an agent, and links the next.
func (a api) ListAgentConversationThreads(ctx context.Context, req chatsapi.ListAgentConversationThreadsRequestObject) (chatsapi.ListAgentConversationThreadsResponseObject, error) {
	v, subj, err := a.agentConversation(ctx, req.Org, req.AgentID)
	if err != nil {
		return nil, err
	}
	out := chatsapi.ListAgentConversationThreads200JSONResponse{}
	out.Body.Threads, out.Body.UpdatesCursor, out.Headers.Link, err = a.chatPage(ctx, v, subj, req.Params.Cursor, req.Params.Limit)
	if err != nil {
		return nil, err
	}
	return out, nil
}

// StartAgentConversationThread starts a thread on the viewer's conversation with an agent for the viewer.
func (a api) StartAgentConversationThread(ctx context.Context, req chatsapi.StartAgentConversationThreadRequestObject) (chatsapi.StartAgentConversationThreadResponseObject, error) {
	v, subj, err := a.agentConversation(ctx, req.Org, req.AgentID)
	if err != nil {
		return nil, err
	}
	body, tag, location, err := a.startThread(ctx, v, subj, *req.Body)
	if err != nil {
		return nil, err
	}
	return chatsapi.StartAgentConversationThread201JSONResponse{Body: body, Headers: chatsapi.StartAgentConversationThread201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// GetAgentConversationThread answers one of the threads of the viewer's conversation with an agent with its messages.
func (a api) GetAgentConversationThread(ctx context.Context, req chatsapi.GetAgentConversationThreadRequestObject) (chatsapi.GetAgentConversationThreadResponseObject, error) {
	v, subj, err := a.agentConversation(ctx, req.Org, req.AgentID)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.thread(ctx, v, subj, req.ThreadID)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return chatsapi.GetAgentConversationThread304Response{Headers: chatsapi.GetAgentConversationThread304ResponseHeaders{ETag: tag}}, nil
	}
	return chatsapi.GetAgentConversationThread200JSONResponse{Body: body, Headers: chatsapi.GetAgentConversationThread200ResponseHeaders{ETag: tag}}, nil
}

// UpdateAgentConversationThread resolves one of the threads of the viewer's conversation with an agent, or opens it again.
func (a api) UpdateAgentConversationThread(ctx context.Context, req chatsapi.UpdateAgentConversationThreadRequestObject) (chatsapi.UpdateAgentConversationThreadResponseObject, error) {
	v, subj, err := a.agentConversation(ctx, req.Org, req.AgentID)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.resolveThread(ctx, v, subj, req.ThreadID, req.Body.Resolved, req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	return chatsapi.UpdateAgentConversationThread200JSONResponse{Body: body, Headers: chatsapi.UpdateAgentConversationThread200ResponseHeaders{ETag: tag}}, nil
}

// PostAgentConversationMessage posts a message to one of the threads of the viewer's conversation with an agent for the viewer.
func (a api) PostAgentConversationMessage(ctx context.Context, req chatsapi.PostAgentConversationMessageRequestObject) (chatsapi.PostAgentConversationMessageResponseObject, error) {
	v, subj, err := a.agentConversation(ctx, req.Org, req.AgentID)
	if err != nil {
		return nil, err
	}
	body, tag, location, err := a.postMessage(ctx, v, subj, req.ThreadID, *req.Body)
	if err != nil {
		return nil, err
	}
	return chatsapi.PostAgentConversationMessage201JSONResponse{Body: body, Headers: chatsapi.PostAgentConversationMessage201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// GetAgentConversationMessage answers one of the messages of one of the threads of the viewer's conversation with an agent.
func (a api) GetAgentConversationMessage(ctx context.Context, req chatsapi.GetAgentConversationMessageRequestObject) (chatsapi.GetAgentConversationMessageResponseObject, error) {
	v, subj, err := a.agentConversation(ctx, req.Org, req.AgentID)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.message(ctx, v, subj, req.ThreadID, req.MessageID)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return chatsapi.GetAgentConversationMessage304Response{Headers: chatsapi.GetAgentConversationMessage304ResponseHeaders{ETag: tag}}, nil
	}
	return chatsapi.GetAgentConversationMessage200JSONResponse{Body: body, Headers: chatsapi.GetAgentConversationMessage200ResponseHeaders{ETag: tag}}, nil
}

// EditAgentConversationMessage changes the body of one of the viewer's messages in their conversation with an agent.
func (a api) EditAgentConversationMessage(ctx context.Context, req chatsapi.EditAgentConversationMessageRequestObject) (chatsapi.EditAgentConversationMessageResponseObject, error) {
	v, subj, err := a.agentConversation(ctx, req.Org, req.AgentID)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.editMessage(ctx, v, subj, req.ThreadID, req.MessageID, req.Body.Body, req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	return chatsapi.EditAgentConversationMessage200JSONResponse{Body: body, Headers: chatsapi.EditAgentConversationMessage200ResponseHeaders{ETag: tag}}, nil
}

// DeleteAgentConversationMessage deletes a message in their conversation with an agent, keeping its place in its thread.
func (a api) DeleteAgentConversationMessage(ctx context.Context, req chatsapi.DeleteAgentConversationMessageRequestObject) (chatsapi.DeleteAgentConversationMessageResponseObject, error) {
	v, subj, err := a.agentConversation(ctx, req.Org, req.AgentID)
	if err != nil {
		return nil, err
	}
	if err := a.deleteMessage(ctx, v, subj, req.ThreadID, req.MessageID, req.Params.IfMatch); err != nil {
		return nil, err
	}
	return chatsapi.DeleteAgentConversationMessage204Response{}, nil
}

// ListAgentConversationUpdates lists the changes to the viewer's conversation with an agent after a cursor, waiting for one when there is none yet.
func (a api) ListAgentConversationUpdates(ctx context.Context, req chatsapi.ListAgentConversationUpdatesRequestObject) (chatsapi.ListAgentConversationUpdatesResponseObject, error) {
	v, subj, err := a.agentConversation(ctx, req.Org, req.AgentID)
	if err != nil {
		return nil, err
	}
	updates, after, err := a.chatUpdates(ctx, v, subj, req.Params.UpdatesCursor, req.Params.WaitSeconds)
	if err != nil {
		return nil, err
	}
	return chatsapi.ListAgentConversationUpdates200JSONResponse{Updates: updates, UpdatesCursor: after}, nil
}
