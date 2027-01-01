package graphql

import (
	"context"

	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/chats"
)

// conversationOf is the viewer and the viewer's own conversation that a mutation or a subscription names.
func (r *Resolver) conversationOf(ctx context.Context, s models.ConversationScope) (chats.Viewer, chats.Subject, error) {
	return r.conversation(ctx, s.OrganizationID, s.AgentID)
}

// conversation is the viewer and their own conversation with the agent agentIDText names, of the organization
// organizationID names.
func (r *Resolver) conversation(ctx context.Context, organizationID, agentIDText string) (chats.Viewer, chats.Subject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	orgID, err := parseID(ctx, organizationID, "organization")
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	agentID, err := parseID(ctx, agentIDText, "agent")
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, err
	}
	subj, err := r.Chats.Agent(ctx, v.User, orgID, agentID)
	if err != nil {
		return chats.Viewer{}, chats.Subject{}, fail(ctx, err, string(chats.KindAgent), "finding the conversation")
	}
	return v.User, subj, nil
}
