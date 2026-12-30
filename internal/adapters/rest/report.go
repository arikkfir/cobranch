package rest

import (
	"context"
	"time"

	"cobranch.dev/internal/adapters/rest/agentsapi"
	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/services/agents"
)

// GetOrganizationSpend answers what the organization's agents spent in a month, in a time zone, this month in UTC by
// default, or 304 while the caller holds that answer.
func (a api) GetOrganizationSpend(ctx context.Context, req agentsapi.GetOrganizationSpendRequestObject) (agentsapi.GetOrganizationSpendResponseObject, error) {
	v, orgID, _, err := a.agentOrg(ctx, req.Org)
	if err != nil {
		return nil, err
	}
	month, err := agents.MonthIn(orEmpty(req.Params.Month), orEmpty(req.Params.Zone), time.Now())
	if err != nil {
		return nil, fail(err, "organization")
	}
	report, err := a.agents.Spend(ctx, v, orgID, month.Since, month.Until)
	if err != nil {
		return nil, fail(err, "organization")
	}
	body := organizationSpend(month, report)
	tag, err := bodyTag("spend", body, nil)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return agentsapi.GetOrganizationSpend304Response{Headers: agentsapi.GetOrganizationSpend304ResponseHeaders{ETag: tag}}, nil
	}
	return agentsapi.GetOrganizationSpend200JSONResponse{Body: body, Headers: agentsapi.GetOrganizationSpend200ResponseHeaders{ETag: tag}}, nil
}

// organizationSpend is what the agents spent in month, as the API shows it.
func organizationSpend(month agents.Month, r agents.Report) agentsapi.OrganizationSpend {
	return agentsapi.OrganizationSpend{Month: month.Name, Zone: month.Zone, Since: r.Since.UTC(), Until: r.Until.UTC(),
		Agents: mapAll(r.Agents, func(s agents.AgentSpend) agentsapi.AgentSpend {
			out := agentsapi.AgentSpend{Agent: *agentPrincipal(&s.Agent), Provider: optional(s.Provider), Model: optional(s.Model), Cap: optionalUSD(s.Cap),
				Tasks: s.TaskCount, FailedOnCap: s.Outcomes.CappedCount, Active: s.Outcomes.ActiveCount, Outcomes: taskOutcomes(s.Outcomes), SpentUSD: usd(s.Spent)}
			if s.Costliest != nil {
				out.CostliestTask = &agentsapi.TaskCost{Number: s.Costliest.Number, Title: s.Costliest.Title, SpentUSD: usd(s.Costliest.Spent)}
			}
			return out
		}),
		Models: mapAll(r.Models, func(m agents.ModelSpend) agentsapi.ModelSpend {
			return agentsapi.ModelSpend{Provider: m.Provider, Model: m.Model, Tasks: m.TaskCount, InputTokens: m.InputTokens, CacheReadTokens: m.CacheReadTokens,
				CacheWriteTokens: m.CacheWriteTokens, OutputTokens: m.OutputTokens, SpentUSD: usd(m.Spent)}
		})}
}

// taskOutcomes is o as the API shows it.
func taskOutcomes(o agents.TaskOutcomes) commonapi.TaskOutcomes {
	return commonapi.TaskOutcomes{SucceededCount: o.SucceededCount, FailedCount: o.FailedCount, CappedCount: o.CappedCount, CancelledCount: o.CancelledCount, ActiveCount: o.ActiveCount}
}
