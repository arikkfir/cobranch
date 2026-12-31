package postgres

import (
	"context"
	"fmt"
	"strconv"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/chats"
)

// insertMentions has message id mention principalIDs, who are told of it, but its author and whoever is gone.
func insertMentions(ctx context.Context, q *queries.Queries, id uuid.UUID, principalIDs []uuid.UUID) error {
	if len(principalIDs) == 0 {
		return nil
	}
	if err := q.InsertMentions(ctx, principalIDs, id); err != nil {
		return fmt.Errorf("inserting whom message %s mentions: %w", id, err)
	}
	return nil
}

// changeMentions has message id mention principalIDs alone. Whom it mentioned before and still does stays told, or not
// told again once they opened it.
func changeMentions(ctx context.Context, q *queries.Queries, id uuid.UUID, principalIDs []uuid.UUID) error {
	// ALL of a null array is null, which would keep every mention.
	if err := q.DeleteMentionsBut(ctx, id, append([]uuid.UUID{}, principalIDs...)); err != nil {
		return fmt.Errorf("deleting whom message %s no longer mentions: %w", id, err)
	}
	return insertMentions(ctx, q, id, principalIDs)
}

// UnopenedMentions lists the latest limit of principalID's mentions in the organization that they haven't opened, of those
// on issues in the scopes of issueScopeIDs and on what the repositories of repoIDs hold, and counts them all
// (chats.Store).
func (s *ChatStore) UnopenedMentions(ctx context.Context, principalID, orgID uuid.UUID, issueScopeIDs, repoIDs []uuid.UUID, limit int) (chats.Mentions, error) {
	rows, err := s.db.In(orgID).UnopenedMentions(ctx, queries.UnopenedMentionsParams{OrgID: orgID, PrincipalID: principalID, RepoIDs: repoIDs, IssueScopeIDs: issueScopeIDs,
		Lim: int32(limit)}) //nolint:gosec // the service's own limit
	if err != nil {
		return chats.Mentions{}, fmt.Errorf("listing the mentions: %w", err)
	}
	var out chats.Mentions
	for _, r := range rows {
		out.Count = r.TotalCount
		out.Mentions = append(out.Mentions, mentionOf(orgID, r))
	}
	return out, nil
}

// mentionOf is the domain's view of a mention's row.
func mentionOf(orgID uuid.UUID, r queries.UnopenedMentionsRow) chats.Mention {
	m := chats.Mention{At: r.CreatedAt, IssueTitle: orEmpty(r.IssueTitle), TargetName: orEmpty(r.TargetName),
		Message: chats.Message{ID: r.MessageID, ThreadAnchored: r.ThreadAnchored, Body: r.Body, Author: principalOf(r.AuthorID, r.AuthorName, r.AuthorUsername)},
		Subject: chats.Subject{OrgID: orgID, OrgSlug: r.OrgSlug, RepoSlug: orEmpty(r.RepoSlug)}}
	switch {
	case r.IssueID != nil:
		m.Subject.IssueID, m.Subject.IssueRepoID, m.Subject.Number = *r.IssueID, *r.RepoID, int(*r.IssueNumber)
		m.Subject.IssueIdentifier = r.IssueKey + "-" + strconv.Itoa(m.Subject.Number)
	case r.DeliveryID != nil:
		m.Subject.DeliveryID, m.Subject.EnvironmentID, m.Subject.RepoID, m.Subject.Number = *r.DeliveryID, *r.EnvironmentID, *r.RepoID, int(*r.DeliveryNumber)
	default:
		m.Subject.BranchID, m.Subject.RepoID, m.Subject.Branch, m.Subject.Archived, m.BranchNumber = *r.BranchID, *r.RepoID, *r.Branch, r.Archived, *r.BranchNumber
	}
	return m
}

// OpenMention marks the mention of principalID in message messageID as opened, unless it is, or there is none (chats.Store).
func (s *ChatStore) OpenMention(ctx context.Context, principalID, orgID, messageID uuid.UUID) error {
	return s.db.In(orgID).Transact(ctx, "opening the mention", principalID, func(ctx context.Context, q *queries.Queries) error {
		if err := q.OpenMention(ctx, principalID, messageID, orgID); err != nil {
			return fmt.Errorf("opening the mention in message %s: %w", messageID, err)
		}
		return nil
	})
}
