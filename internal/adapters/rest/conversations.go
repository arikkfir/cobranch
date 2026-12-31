package rest

import (
	"context"
	"net/http"
	"strings"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/chatsapi"
	"cobranch.dev/internal/services/chats"
)

// endingRouter is the mux of the chats' operations, which has every answer about the viewer's conversation about an
// organization or a repository say when its route goes (RFC 9745 and RFC 8594): only the conversations with agents stay.
// It wraps the whole route, since a middleware of the operations misses the requests refused before they are read.
type endingRouter struct{ *http.ServeMux }

// HandleFunc adds a route (chatsapi.ServeMux).
func (m endingRouter) HandleFunc(pattern string, handle func(http.ResponseWriter, *http.Request)) {
	if !strings.Contains(pattern, "/orgs/{org}/conversation") && !strings.Contains(pattern, "/repos/{repo}/conversation") {
		m.ServeMux.HandleFunc(pattern, handle)
		return
	}
	m.ServeMux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Deprecation", chatListsDeprecation)
		w.Header().Set("Sunset", chatListsSunset)
		handle(w, r)
	})
}

// organizationConversation finds the viewer's own conversation about the organization the path names, for a viewer
// with org.read there.
func (a api) organizationConversation(ctx context.Context, orgSlug string) (chats.Viewer, chats.Subject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	org, err := a.org(ctx, v, orgSlug)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	subj, err := a.chats.Organization(ctx, v, org.ID)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, fail(err, "organization")
	}
	return v, subj, nil
}

// repositoryConversation finds the viewer's own conversation about the repository the path names, for a viewer with
// repo.read on it.
func (a api) repositoryConversation(ctx context.Context, orgSlug, slug string) (chats.Viewer, chats.Subject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	repo, err := a.codeRepo(ctx, v, orgSlug, slug)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	subj, err := a.chats.Repository(ctx, v, repo.OrgID, repo.ID)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, fail(err, "repository")
	}
	return v, subj, nil
}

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

// ListOrganizationConversationThreads lists a page of the viewer's conversation about an organization, and links the next.
func (a api) ListOrganizationConversationThreads(ctx context.Context, req chatsapi.ListOrganizationConversationThreadsRequestObject) (chatsapi.ListOrganizationConversationThreadsResponseObject, error) {
	v, subj, err := a.organizationConversation(ctx, req.Org)
	if err != nil {
		return nil, err
	}
	out := chatsapi.ListOrganizationConversationThreads200JSONResponse{}
	out.Body.Threads, out.Body.UpdatesCursor, out.Headers.Link, err = a.chatPage(ctx, v, subj, req.Params.Cursor, req.Params.Limit)
	if err != nil {
		return nil, err
	}
	return out, nil
}

// StartOrganizationConversationThread starts a thread on the viewer's conversation about an organization for the viewer.
func (a api) StartOrganizationConversationThread(ctx context.Context, req chatsapi.StartOrganizationConversationThreadRequestObject) (chatsapi.StartOrganizationConversationThreadResponseObject, error) {
	v, subj, err := a.organizationConversation(ctx, req.Org)
	if err != nil {
		return nil, err
	}
	body, tag, location, err := a.startThread(ctx, v, subj, *req.Body)
	if err != nil {
		return nil, err
	}
	return chatsapi.StartOrganizationConversationThread201JSONResponse{Body: body, Headers: chatsapi.StartOrganizationConversationThread201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// GetOrganizationConversationThread answers one of the threads of the viewer's conversation about an organization with its messages.
func (a api) GetOrganizationConversationThread(ctx context.Context, req chatsapi.GetOrganizationConversationThreadRequestObject) (chatsapi.GetOrganizationConversationThreadResponseObject, error) {
	v, subj, err := a.organizationConversation(ctx, req.Org)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.thread(ctx, v, subj, req.ThreadID)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return chatsapi.GetOrganizationConversationThread304Response{Headers: chatsapi.GetOrganizationConversationThread304ResponseHeaders{ETag: tag}}, nil
	}
	return chatsapi.GetOrganizationConversationThread200JSONResponse{Body: body, Headers: chatsapi.GetOrganizationConversationThread200ResponseHeaders{ETag: tag}}, nil
}

// UpdateOrganizationConversationThread resolves one of the threads of the viewer's conversation about an organization, or opens it again.
func (a api) UpdateOrganizationConversationThread(ctx context.Context, req chatsapi.UpdateOrganizationConversationThreadRequestObject) (chatsapi.UpdateOrganizationConversationThreadResponseObject, error) {
	v, subj, err := a.organizationConversation(ctx, req.Org)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.resolveThread(ctx, v, subj, req.ThreadID, req.Body.Resolved, req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	return chatsapi.UpdateOrganizationConversationThread200JSONResponse{Body: body, Headers: chatsapi.UpdateOrganizationConversationThread200ResponseHeaders{ETag: tag}}, nil
}

// PostOrganizationConversationMessage posts a message to one of the threads of the viewer's conversation about an organization for the viewer.
func (a api) PostOrganizationConversationMessage(ctx context.Context, req chatsapi.PostOrganizationConversationMessageRequestObject) (chatsapi.PostOrganizationConversationMessageResponseObject, error) {
	v, subj, err := a.organizationConversation(ctx, req.Org)
	if err != nil {
		return nil, err
	}
	body, tag, location, err := a.postMessage(ctx, v, subj, req.ThreadID, *req.Body)
	if err != nil {
		return nil, err
	}
	return chatsapi.PostOrganizationConversationMessage201JSONResponse{Body: body, Headers: chatsapi.PostOrganizationConversationMessage201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// GetOrganizationConversationMessage answers one of the messages of one of the threads of the viewer's conversation about an organization.
func (a api) GetOrganizationConversationMessage(ctx context.Context, req chatsapi.GetOrganizationConversationMessageRequestObject) (chatsapi.GetOrganizationConversationMessageResponseObject, error) {
	v, subj, err := a.organizationConversation(ctx, req.Org)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.message(ctx, v, subj, req.ThreadID, req.MessageID)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return chatsapi.GetOrganizationConversationMessage304Response{Headers: chatsapi.GetOrganizationConversationMessage304ResponseHeaders{ETag: tag}}, nil
	}
	return chatsapi.GetOrganizationConversationMessage200JSONResponse{Body: body, Headers: chatsapi.GetOrganizationConversationMessage200ResponseHeaders{ETag: tag}}, nil
}

// EditOrganizationConversationMessage changes the body of one of the viewer's messages in their conversation about an organization.
func (a api) EditOrganizationConversationMessage(ctx context.Context, req chatsapi.EditOrganizationConversationMessageRequestObject) (chatsapi.EditOrganizationConversationMessageResponseObject, error) {
	v, subj, err := a.organizationConversation(ctx, req.Org)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.editMessage(ctx, v, subj, req.ThreadID, req.MessageID, req.Body.Body, req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	return chatsapi.EditOrganizationConversationMessage200JSONResponse{Body: body, Headers: chatsapi.EditOrganizationConversationMessage200ResponseHeaders{ETag: tag}}, nil
}

// DeleteOrganizationConversationMessage deletes a message in their conversation about an organization, keeping its place in its thread.
func (a api) DeleteOrganizationConversationMessage(ctx context.Context, req chatsapi.DeleteOrganizationConversationMessageRequestObject) (chatsapi.DeleteOrganizationConversationMessageResponseObject, error) {
	v, subj, err := a.organizationConversation(ctx, req.Org)
	if err != nil {
		return nil, err
	}
	if err := a.deleteMessage(ctx, v, subj, req.ThreadID, req.MessageID, req.Params.IfMatch); err != nil {
		return nil, err
	}
	return chatsapi.DeleteOrganizationConversationMessage204Response{}, nil
}

// ListOrganizationConversationUpdates lists the changes to the viewer's conversation about an organization after a cursor, waiting for one when there is none yet.
func (a api) ListOrganizationConversationUpdates(ctx context.Context, req chatsapi.ListOrganizationConversationUpdatesRequestObject) (chatsapi.ListOrganizationConversationUpdatesResponseObject, error) {
	v, subj, err := a.organizationConversation(ctx, req.Org)
	if err != nil {
		return nil, err
	}
	updates, after, err := a.chatUpdates(ctx, v, subj, req.Params.UpdatesCursor, req.Params.WaitSeconds)
	if err != nil {
		return nil, err
	}
	return chatsapi.ListOrganizationConversationUpdates200JSONResponse{Updates: updates, UpdatesCursor: after}, nil
}

// ListRepositoryConversationThreads lists a page of the viewer's conversation about a repository, and links the next.
func (a api) ListRepositoryConversationThreads(ctx context.Context, req chatsapi.ListRepositoryConversationThreadsRequestObject) (chatsapi.ListRepositoryConversationThreadsResponseObject, error) {
	v, subj, err := a.repositoryConversation(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	out := chatsapi.ListRepositoryConversationThreads200JSONResponse{}
	out.Body.Threads, out.Body.UpdatesCursor, out.Headers.Link, err = a.chatPage(ctx, v, subj, req.Params.Cursor, req.Params.Limit)
	if err != nil {
		return nil, err
	}
	return out, nil
}

// StartRepositoryConversationThread starts a thread on the viewer's conversation about a repository for the viewer.
func (a api) StartRepositoryConversationThread(ctx context.Context, req chatsapi.StartRepositoryConversationThreadRequestObject) (chatsapi.StartRepositoryConversationThreadResponseObject, error) {
	v, subj, err := a.repositoryConversation(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	body, tag, location, err := a.startThread(ctx, v, subj, *req.Body)
	if err != nil {
		return nil, err
	}
	return chatsapi.StartRepositoryConversationThread201JSONResponse{Body: body, Headers: chatsapi.StartRepositoryConversationThread201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// GetRepositoryConversationThread answers one of the threads of the viewer's conversation about a repository with its messages.
func (a api) GetRepositoryConversationThread(ctx context.Context, req chatsapi.GetRepositoryConversationThreadRequestObject) (chatsapi.GetRepositoryConversationThreadResponseObject, error) {
	v, subj, err := a.repositoryConversation(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.thread(ctx, v, subj, req.ThreadID)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return chatsapi.GetRepositoryConversationThread304Response{Headers: chatsapi.GetRepositoryConversationThread304ResponseHeaders{ETag: tag}}, nil
	}
	return chatsapi.GetRepositoryConversationThread200JSONResponse{Body: body, Headers: chatsapi.GetRepositoryConversationThread200ResponseHeaders{ETag: tag}}, nil
}

// UpdateRepositoryConversationThread resolves one of the threads of the viewer's conversation about a repository, or opens it again.
func (a api) UpdateRepositoryConversationThread(ctx context.Context, req chatsapi.UpdateRepositoryConversationThreadRequestObject) (chatsapi.UpdateRepositoryConversationThreadResponseObject, error) {
	v, subj, err := a.repositoryConversation(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.resolveThread(ctx, v, subj, req.ThreadID, req.Body.Resolved, req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	return chatsapi.UpdateRepositoryConversationThread200JSONResponse{Body: body, Headers: chatsapi.UpdateRepositoryConversationThread200ResponseHeaders{ETag: tag}}, nil
}

// PostRepositoryConversationMessage posts a message to one of the threads of the viewer's conversation about a repository for the viewer.
func (a api) PostRepositoryConversationMessage(ctx context.Context, req chatsapi.PostRepositoryConversationMessageRequestObject) (chatsapi.PostRepositoryConversationMessageResponseObject, error) {
	v, subj, err := a.repositoryConversation(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	body, tag, location, err := a.postMessage(ctx, v, subj, req.ThreadID, *req.Body)
	if err != nil {
		return nil, err
	}
	return chatsapi.PostRepositoryConversationMessage201JSONResponse{Body: body, Headers: chatsapi.PostRepositoryConversationMessage201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// GetRepositoryConversationMessage answers one of the messages of one of the threads of the viewer's conversation about a repository.
func (a api) GetRepositoryConversationMessage(ctx context.Context, req chatsapi.GetRepositoryConversationMessageRequestObject) (chatsapi.GetRepositoryConversationMessageResponseObject, error) {
	v, subj, err := a.repositoryConversation(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.message(ctx, v, subj, req.ThreadID, req.MessageID)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return chatsapi.GetRepositoryConversationMessage304Response{Headers: chatsapi.GetRepositoryConversationMessage304ResponseHeaders{ETag: tag}}, nil
	}
	return chatsapi.GetRepositoryConversationMessage200JSONResponse{Body: body, Headers: chatsapi.GetRepositoryConversationMessage200ResponseHeaders{ETag: tag}}, nil
}

// EditRepositoryConversationMessage changes the body of one of the viewer's messages in their conversation about a repository.
func (a api) EditRepositoryConversationMessage(ctx context.Context, req chatsapi.EditRepositoryConversationMessageRequestObject) (chatsapi.EditRepositoryConversationMessageResponseObject, error) {
	v, subj, err := a.repositoryConversation(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	body, tag, err := a.editMessage(ctx, v, subj, req.ThreadID, req.MessageID, req.Body.Body, req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	return chatsapi.EditRepositoryConversationMessage200JSONResponse{Body: body, Headers: chatsapi.EditRepositoryConversationMessage200ResponseHeaders{ETag: tag}}, nil
}

// DeleteRepositoryConversationMessage deletes a message in their conversation about a repository, keeping its place in its thread.
func (a api) DeleteRepositoryConversationMessage(ctx context.Context, req chatsapi.DeleteRepositoryConversationMessageRequestObject) (chatsapi.DeleteRepositoryConversationMessageResponseObject, error) {
	v, subj, err := a.repositoryConversation(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	if err := a.deleteMessage(ctx, v, subj, req.ThreadID, req.MessageID, req.Params.IfMatch); err != nil {
		return nil, err
	}
	return chatsapi.DeleteRepositoryConversationMessage204Response{}, nil
}

// ListRepositoryConversationUpdates lists the changes to the viewer's conversation about a repository after a cursor, waiting for one when there is none yet.
func (a api) ListRepositoryConversationUpdates(ctx context.Context, req chatsapi.ListRepositoryConversationUpdatesRequestObject) (chatsapi.ListRepositoryConversationUpdatesResponseObject, error) {
	v, subj, err := a.repositoryConversation(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	updates, after, err := a.chatUpdates(ctx, v, subj, req.Params.UpdatesCursor, req.Params.WaitSeconds)
	if err != nil {
		return nil, err
	}
	return chatsapi.ListRepositoryConversationUpdates200JSONResponse{Updates: updates, UpdatesCursor: after}, nil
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
