package rest

import (
	"context"

	"cobranch.dev/internal/adapters/rest/chatsapi"
	"cobranch.dev/internal/services/chats"
)

// deliveryChat finds the chat of the repository's delivery the path names, for a viewer with repo.read there.
func (a api) deliveryChat(ctx context.Context, orgSlug, slug string, number int64) (chats.Viewer, chats.Subject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	repo, err := a.codeRepo(ctx, v, orgSlug, slug)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	subj, err := a.chats.Delivery(ctx, v, repo.ID, int(number))
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, fail(err, "delivery")
	}
	return v, subj, nil
}

// StartDeliveryChatThread starts a thread on a delivery's chat for the viewer.
func (a api) StartDeliveryChatThread(ctx context.Context, req chatsapi.StartDeliveryChatThreadRequestObject) (chatsapi.StartDeliveryChatThreadResponseObject, error) {
	v, subj, err := a.deliveryChat(ctx, req.Org, req.Repo, req.Number)
	if err != nil {
		return nil, err
	}
	body, tag, location, err := a.startThread(ctx, v, subj, *req.Body)
	if err != nil {
		return nil, err
	}
	return chatsapi.StartDeliveryChatThread201JSONResponse{Body: body, Headers: chatsapi.StartDeliveryChatThread201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// GetDeliveryChatThread answers one of a delivery's chat threads with its messages.
func (a api) GetDeliveryChatThread(ctx context.Context, req chatsapi.GetDeliveryChatThreadRequestObject) (chatsapi.GetDeliveryChatThreadResponseObject, error) {
	v, subj, err := a.deliveryChat(ctx, req.Org, req.Repo, req.Number)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.thread(ctx, v, subj, req.ThreadID)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return chatsapi.GetDeliveryChatThread304Response{Headers: chatsapi.GetDeliveryChatThread304ResponseHeaders{ETag: tag}}, nil
	}
	return chatsapi.GetDeliveryChatThread200JSONResponse{Body: body, Headers: chatsapi.GetDeliveryChatThread200ResponseHeaders{ETag: tag}}, nil
}

// PostDeliveryChatMessage posts a message to one of a delivery's chat threads for the viewer.
func (a api) PostDeliveryChatMessage(ctx context.Context, req chatsapi.PostDeliveryChatMessageRequestObject) (chatsapi.PostDeliveryChatMessageResponseObject, error) {
	v, subj, err := a.deliveryChat(ctx, req.Org, req.Repo, req.Number)
	if err != nil {
		return nil, err
	}
	body, tag, location, err := a.postMessage(ctx, v, subj, req.ThreadID, *req.Body)
	if err != nil {
		return nil, err
	}
	return chatsapi.PostDeliveryChatMessage201JSONResponse{Body: body, Headers: chatsapi.PostDeliveryChatMessage201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// GetDeliveryChatMessage answers one of the messages of one of a delivery's chat threads.
func (a api) GetDeliveryChatMessage(ctx context.Context, req chatsapi.GetDeliveryChatMessageRequestObject) (chatsapi.GetDeliveryChatMessageResponseObject, error) {
	v, subj, err := a.deliveryChat(ctx, req.Org, req.Repo, req.Number)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.message(ctx, v, subj, req.ThreadID, req.MessageID)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return chatsapi.GetDeliveryChatMessage304Response{Headers: chatsapi.GetDeliveryChatMessage304ResponseHeaders{ETag: tag}}, nil
	}
	return chatsapi.GetDeliveryChatMessage200JSONResponse{Body: body, Headers: chatsapi.GetDeliveryChatMessage200ResponseHeaders{ETag: tag}}, nil
}

// EditDeliveryChatMessage changes the body of one of the viewer's messages on a delivery.
func (a api) EditDeliveryChatMessage(ctx context.Context, req chatsapi.EditDeliveryChatMessageRequestObject) (chatsapi.EditDeliveryChatMessageResponseObject, error) {
	v, subj, err := a.deliveryChat(ctx, req.Org, req.Repo, req.Number)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.editMessage(ctx, v, subj, req.ThreadID, req.MessageID, req.Body.Body, req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	return chatsapi.EditDeliveryChatMessage200JSONResponse{Body: body, Headers: chatsapi.EditDeliveryChatMessage200ResponseHeaders{ETag: tag}}, nil
}

// DeleteDeliveryChatMessage deletes a message on a delivery, keeping its place in its thread.
func (a api) DeleteDeliveryChatMessage(ctx context.Context, req chatsapi.DeleteDeliveryChatMessageRequestObject) (chatsapi.DeleteDeliveryChatMessageResponseObject, error) {
	v, subj, err := a.deliveryChat(ctx, req.Org, req.Repo, req.Number)
	if err != nil {
		return nil, err
	}
	if err := a.deleteMessage(ctx, v, subj, req.ThreadID, req.MessageID, req.Params.IfMatch); err != nil {
		return nil, err
	}
	return chatsapi.DeleteDeliveryChatMessage204Response{}, nil
}
