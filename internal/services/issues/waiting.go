package issues

import (
	"context"
	"slices"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
)

// WaitingIssue is an issue whose agent waits for a person.
type WaitingIssue struct {
	Issue Issue
	// Question is the start of what the agent last wrote in its thread; empty unless its drive needs an answer.
	Question string
}

// WaitingIssues are the issues of an organization whose agents wait for a viewer: how many, and the 50 changed last.
type WaitingIssues struct {
	Count  int64
	Issues []WaitingIssue
}

// waitingListed is the most issues Waiting lists, and waitingRead how many it reads at once to count them.
const (
	waitingListed = 50
	waitingRead   = 200
)

// Waiting lists the organization's issues whose agents wait for a person, for a v who may answer them as directed says:
// none for anyone else, nor for a paused agent, which asks for nothing. The one changed last comes first. Today shows
// them. It takes issues.read, as List does.
func (s *Service) Waiting(ctx context.Context, v Viewer, orgID uuid.UUID) (WaitingIssues, error) {
	ctx, span := tracer.Start(ctx, "issues.Service.Waiting")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.organization.id", orgID.String()))
	g, err := s.reads(ctx, v, orgID)
	if err != nil {
		return WaitingIssues{}, recordFailure(span, "listing the issues that wait", err)
	}
	permissions, err := s.orgPermissions(ctx, v, orgID)
	if err != nil {
		return WaitingIssues{}, recordFailure(span, "listing the issues that wait", err)
	}
	if v.Kind == auth.KindAgent || !slices.Contains(permissions, agents.PermAssign) {
		return WaitingIssues{}, nil
	}
	waiting, err := s.waitingIn(ctx, orgID, g)
	if err != nil {
		return WaitingIssues{}, recordFailure(span, "listing the issues that wait", err)
	}
	ids := make([]uuid.UUID, 0, len(waiting.Issues))
	for _, w := range waiting.Issues {
		if w.Issue.Drive != nil && w.Issue.Drive.Needs == NeedsAnswer {
			ids = append(ids, w.Issue.ID)
		}
	}
	questions, err := s.store.Questions(ctx, orgID, ids)
	if err != nil {
		return WaitingIssues{}, recordFailure(span, "reading the agents' questions", err)
	}
	for i, w := range waiting.Issues {
		waiting.Issues[i].Question = questions[w.Issue.ID]
	}
	return waiting, nil
}

// waitingIn counts and lists the issues whose agents wait for a person, of those that the viewer of g may change in the
// repositories they read.
func (s *Service) waitingIn(ctx context.Context, orgID uuid.UUID, g sight) (WaitingIssues, error) {
	q := Query{Filter: Filter{Match: MatchAll, Conditions: []Condition{{Property: PropertyAgent, Operator: OperatorAnyOf, Values: []string{string(DriveNeedsYou)}}}},
		Sort: []SortKey{{Property: PropertyUpdated, Descending: true}}, ReadableIDs: append([]uuid.UUID{}, g.repoIDs...), ScopeIDs: g.readable.scopeIDs(), Limit: waitingRead}
	var waiting WaitingIssues
	for {
		list, more, err := s.store.List(ctx, orgID, q)
		if err != nil {
			return WaitingIssues{}, wrap("listing the issues", err)
		}
		for _, i := range list {
			if !g.writable.covers(i) || !slices.Contains(g.repoIDs, i.Repository.ID) {
				continue
			}
			if waiting.Count++; waiting.Count <= waitingListed {
				waiting.Issues = append(waiting.Issues, WaitingIssue{Issue: g.of(i)})
			}
		}
		if !more {
			return waiting, nil
		}
		q.Offset += len(list)
	}
}
