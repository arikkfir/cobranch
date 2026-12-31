package rest

import (
	"cobranch.dev/internal/adapters/rest/chatsapi"
	"context"
)

// ListArchivedChatThreads lists a page of an archived branch's chat, and links the next: deprecated for ListArchivedBranchTimeline.
func (a api) ListArchivedChatThreads(ctx context.Context, req chatsapi.ListArchivedChatThreadsRequestObject) (chatsapi.ListArchivedChatThreadsResponseObject, error) {
	v, subj, err := a.archivedChat(ctx, req.Org, req.Repo, req.ArchivedBranchID)
	if err != nil {
		return nil, err
	}
	deprecation, sunset := chatListsDeprecation, chatListsSunset
	out := chatsapi.ListArchivedChatThreads200JSONResponse{Headers: chatsapi.ListArchivedChatThreads200ResponseHeaders{Deprecation: &deprecation, Sunset: &sunset}}
	out.Body.Threads, out.Body.UpdatesCursor, out.Headers.Link, err = a.chatPage(ctx, v, subj, req.Params.Cursor, req.Params.Limit)
	if err != nil {
		return nil, err
	}
	return out, nil
}

// StartArchivedChatThread starts a thread on an archived branch's chat for the viewer.
func (a api) StartArchivedChatThread(ctx context.Context, req chatsapi.StartArchivedChatThreadRequestObject) (chatsapi.StartArchivedChatThreadResponseObject, error) {
	v, subj, err := a.archivedChat(ctx, req.Org, req.Repo, req.ArchivedBranchID)
	if err != nil {
		return nil, err
	}
	body, tag, location, err := a.startThread(ctx, v, subj, *req.Body)
	if err != nil {
		return nil, err
	}
	return chatsapi.StartArchivedChatThread201JSONResponse{Body: body, Headers: chatsapi.StartArchivedChatThread201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// GetArchivedChatThread answers one of an archived branch's chat threads with its messages.
func (a api) GetArchivedChatThread(ctx context.Context, req chatsapi.GetArchivedChatThreadRequestObject) (chatsapi.GetArchivedChatThreadResponseObject, error) {
	v, subj, err := a.archivedChat(ctx, req.Org, req.Repo, req.ArchivedBranchID)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.thread(ctx, v, subj, req.ThreadID)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return chatsapi.GetArchivedChatThread304Response{Headers: chatsapi.GetArchivedChatThread304ResponseHeaders{ETag: tag}}, nil
	}
	return chatsapi.GetArchivedChatThread200JSONResponse{Body: body, Headers: chatsapi.GetArchivedChatThread200ResponseHeaders{ETag: tag}}, nil
}

// UpdateArchivedChatThread resolves one of an archived branch's chat threads, or opens it again.
func (a api) UpdateArchivedChatThread(ctx context.Context, req chatsapi.UpdateArchivedChatThreadRequestObject) (chatsapi.UpdateArchivedChatThreadResponseObject, error) {
	v, subj, err := a.archivedChat(ctx, req.Org, req.Repo, req.ArchivedBranchID)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.resolveThread(ctx, v, subj, req.ThreadID, req.Body.Resolved, req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	return chatsapi.UpdateArchivedChatThread200JSONResponse{Body: body, Headers: chatsapi.UpdateArchivedChatThread200ResponseHeaders{ETag: tag}}, nil
}

// PostArchivedChatMessage posts a message to one of an archived branch's chat threads for the viewer.
func (a api) PostArchivedChatMessage(ctx context.Context, req chatsapi.PostArchivedChatMessageRequestObject) (chatsapi.PostArchivedChatMessageResponseObject, error) {
	v, subj, err := a.archivedChat(ctx, req.Org, req.Repo, req.ArchivedBranchID)
	if err != nil {
		return nil, err
	}
	body, tag, location, err := a.postMessage(ctx, v, subj, req.ThreadID, *req.Body)
	if err != nil {
		return nil, err
	}
	return chatsapi.PostArchivedChatMessage201JSONResponse{Body: body, Headers: chatsapi.PostArchivedChatMessage201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// GetArchivedChatMessage answers one of the messages of one of an archived branch's chat threads.
func (a api) GetArchivedChatMessage(ctx context.Context, req chatsapi.GetArchivedChatMessageRequestObject) (chatsapi.GetArchivedChatMessageResponseObject, error) {
	v, subj, err := a.archivedChat(ctx, req.Org, req.Repo, req.ArchivedBranchID)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.message(ctx, v, subj, req.ThreadID, req.MessageID)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return chatsapi.GetArchivedChatMessage304Response{Headers: chatsapi.GetArchivedChatMessage304ResponseHeaders{ETag: tag}}, nil
	}
	return chatsapi.GetArchivedChatMessage200JSONResponse{Body: body, Headers: chatsapi.GetArchivedChatMessage200ResponseHeaders{ETag: tag}}, nil
}

// EditArchivedChatMessage changes the body of one of the viewer's messages on an archived branch's chat.
func (a api) EditArchivedChatMessage(ctx context.Context, req chatsapi.EditArchivedChatMessageRequestObject) (chatsapi.EditArchivedChatMessageResponseObject, error) {
	v, subj, err := a.archivedChat(ctx, req.Org, req.Repo, req.ArchivedBranchID)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.editMessage(ctx, v, subj, req.ThreadID, req.MessageID, req.Body.Body, req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	return chatsapi.EditArchivedChatMessage200JSONResponse{Body: body, Headers: chatsapi.EditArchivedChatMessage200ResponseHeaders{ETag: tag}}, nil
}

// DeleteArchivedChatMessage deletes a message of an archived branch's chat, keeping its place in its thread.
func (a api) DeleteArchivedChatMessage(ctx context.Context, req chatsapi.DeleteArchivedChatMessageRequestObject) (chatsapi.DeleteArchivedChatMessageResponseObject, error) {
	v, subj, err := a.archivedChat(ctx, req.Org, req.Repo, req.ArchivedBranchID)
	if err != nil {
		return nil, err
	}
	if err := a.deleteMessage(ctx, v, subj, req.ThreadID, req.MessageID, req.Params.IfMatch); err != nil {
		return nil, err
	}
	return chatsapi.DeleteArchivedChatMessage204Response{}, nil
}

// ListArchivedChatUpdates lists the changes to an archived branch's chat after a cursor, waiting for one when there is none yet:
// deprecated for ListArchivedBranchTimelineUpdates.
func (a api) ListArchivedChatUpdates(ctx context.Context, req chatsapi.ListArchivedChatUpdatesRequestObject) (chatsapi.ListArchivedChatUpdatesResponseObject, error) {
	v, subj, err := a.archivedChat(ctx, req.Org, req.Repo, req.ArchivedBranchID)
	if err != nil {
		return nil, err
	}
	updates, after, err := a.chatUpdates(ctx, v, subj, req.Params.UpdatesCursor, req.Params.WaitSeconds)
	if err != nil {
		return nil, err
	}
	deprecation, sunset := chatListsDeprecation, chatListsSunset
	out := chatsapi.ListArchivedChatUpdates200JSONResponse{Headers: chatsapi.ListArchivedChatUpdates200ResponseHeaders{Deprecation: &deprecation, Sunset: &sunset}}
	out.Body.Updates, out.Body.UpdatesCursor = updates, after
	return out, nil
}
