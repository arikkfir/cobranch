package rest

import (
	"context"

	"cobranch.dev/internal/adapters/rest/chatsapi"
	"cobranch.dev/internal/services/chats"
)

// issueChat finds the chat of the organization's issue the path names, its comments, for a viewer with issues.read
// there.
func (a api) issueChat(ctx context.Context, orgSlug string, number int) (chats.Viewer, chats.Subject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	org, err := a.org(ctx, v, orgSlug)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	subj, err := a.chats.Issue(ctx, v, org.ID, number)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, fail(err, "issue")
	}
	return v, subj, nil
}

// ListIssueChatThreads lists a page of an issue's chat, and links the next: deprecated for ListIssueTimeline.
func (a api) ListIssueChatThreads(ctx context.Context, req chatsapi.ListIssueChatThreadsRequestObject) (chatsapi.ListIssueChatThreadsResponseObject, error) {
	v, subj, err := a.issueChat(ctx, req.Org, req.Number)
	if err != nil {
		return nil, err
	}
	deprecation, sunset := chatListsDeprecation, chatListsSunset
	out := chatsapi.ListIssueChatThreads200JSONResponse{Headers: chatsapi.ListIssueChatThreads200ResponseHeaders{Deprecation: &deprecation, Sunset: &sunset}}
	out.Body.Threads, out.Body.UpdatesCursor, out.Headers.Link, err = a.chatPage(ctx, v, subj, req.Params.Cursor, req.Params.Limit)
	if err != nil {
		return nil, err
	}
	return out, nil
}

// StartIssueChatThread starts a thread on an issue's chat for the viewer.
func (a api) StartIssueChatThread(ctx context.Context, req chatsapi.StartIssueChatThreadRequestObject) (chatsapi.StartIssueChatThreadResponseObject, error) {
	v, subj, err := a.issueChat(ctx, req.Org, req.Number)
	if err != nil {
		return nil, err
	}
	body, tag, location, err := a.startThread(ctx, v, subj, *req.Body)
	if err != nil {
		return nil, err
	}
	return chatsapi.StartIssueChatThread201JSONResponse{Body: body, Headers: chatsapi.StartIssueChatThread201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// GetIssueChatThread answers one of an issue's chat threads with its messages.
func (a api) GetIssueChatThread(ctx context.Context, req chatsapi.GetIssueChatThreadRequestObject) (chatsapi.GetIssueChatThreadResponseObject, error) {
	v, subj, err := a.issueChat(ctx, req.Org, req.Number)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.thread(ctx, v, subj, req.ThreadID)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return chatsapi.GetIssueChatThread304Response{Headers: chatsapi.GetIssueChatThread304ResponseHeaders{ETag: tag}}, nil
	}
	return chatsapi.GetIssueChatThread200JSONResponse{Body: body, Headers: chatsapi.GetIssueChatThread200ResponseHeaders{ETag: tag}}, nil
}

// UpdateIssueChatThread resolves one of an issue's chat threads, or opens it again.
func (a api) UpdateIssueChatThread(ctx context.Context, req chatsapi.UpdateIssueChatThreadRequestObject) (chatsapi.UpdateIssueChatThreadResponseObject, error) {
	v, subj, err := a.issueChat(ctx, req.Org, req.Number)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.resolveThread(ctx, v, subj, req.ThreadID, req.Body.Resolved, req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	return chatsapi.UpdateIssueChatThread200JSONResponse{Body: body, Headers: chatsapi.UpdateIssueChatThread200ResponseHeaders{ETag: tag}}, nil
}

// PostIssueChatMessage posts a message to one of an issue's chat threads for the viewer.
func (a api) PostIssueChatMessage(ctx context.Context, req chatsapi.PostIssueChatMessageRequestObject) (chatsapi.PostIssueChatMessageResponseObject, error) {
	v, subj, err := a.issueChat(ctx, req.Org, req.Number)
	if err != nil {
		return nil, err
	}
	body, tag, location, err := a.postMessage(ctx, v, subj, req.ThreadID, *req.Body)
	if err != nil {
		return nil, err
	}
	return chatsapi.PostIssueChatMessage201JSONResponse{Body: body, Headers: chatsapi.PostIssueChatMessage201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// GetIssueChatMessage answers one of the messages of one of an issue's chat threads.
func (a api) GetIssueChatMessage(ctx context.Context, req chatsapi.GetIssueChatMessageRequestObject) (chatsapi.GetIssueChatMessageResponseObject, error) {
	v, subj, err := a.issueChat(ctx, req.Org, req.Number)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.message(ctx, v, subj, req.ThreadID, req.MessageID)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return chatsapi.GetIssueChatMessage304Response{Headers: chatsapi.GetIssueChatMessage304ResponseHeaders{ETag: tag}}, nil
	}
	return chatsapi.GetIssueChatMessage200JSONResponse{Body: body, Headers: chatsapi.GetIssueChatMessage200ResponseHeaders{ETag: tag}}, nil
}

// EditIssueChatMessage changes the body of one of the viewer's messages on an issue.
func (a api) EditIssueChatMessage(ctx context.Context, req chatsapi.EditIssueChatMessageRequestObject) (chatsapi.EditIssueChatMessageResponseObject, error) {
	v, subj, err := a.issueChat(ctx, req.Org, req.Number)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.editMessage(ctx, v, subj, req.ThreadID, req.MessageID, req.Body.Body, req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	return chatsapi.EditIssueChatMessage200JSONResponse{Body: body, Headers: chatsapi.EditIssueChatMessage200ResponseHeaders{ETag: tag}}, nil
}

// DeleteIssueChatMessage deletes a message on an issue, keeping its place in its thread.
func (a api) DeleteIssueChatMessage(ctx context.Context, req chatsapi.DeleteIssueChatMessageRequestObject) (chatsapi.DeleteIssueChatMessageResponseObject, error) {
	v, subj, err := a.issueChat(ctx, req.Org, req.Number)
	if err != nil {
		return nil, err
	}
	if err := a.deleteMessage(ctx, v, subj, req.ThreadID, req.MessageID, req.Params.IfMatch); err != nil {
		return nil, err
	}
	return chatsapi.DeleteIssueChatMessage204Response{}, nil
}

// ListIssueChatUpdates lists the changes to an issue's chat after a cursor, waiting for one when there is none yet:
// deprecated for ListIssueTimelineUpdates.
func (a api) ListIssueChatUpdates(ctx context.Context, req chatsapi.ListIssueChatUpdatesRequestObject) (chatsapi.ListIssueChatUpdatesResponseObject, error) {
	v, subj, err := a.issueChat(ctx, req.Org, req.Number)
	if err != nil {
		return nil, err
	}
	updates, after, err := a.chatUpdates(ctx, v, subj, req.Params.UpdatesCursor, req.Params.WaitSeconds)
	if err != nil {
		return nil, err
	}
	deprecation, sunset := chatListsDeprecation, chatListsSunset
	out := chatsapi.ListIssueChatUpdates200JSONResponse{Headers: chatsapi.ListIssueChatUpdates200ResponseHeaders{Deprecation: &deprecation, Sunset: &sunset}}
	out.Body.Updates, out.Body.UpdatesCursor = updates, after
	return out, nil
}
