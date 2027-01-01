package graphql

import (
	"context"
	"slices"
	"strings"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/issues"
)

// namedValues are the properties whose values a filter names in capitals in the schema, as the enums do, where the
// domain names them in lower case: kinds, statuses, priorities, estimates and where agents stand, and none and me for
// people, labels, repositories, epics, branches and related issues, whose IDs are the same in either case.
var namedValues = []issues.Property{issues.PropertyKind, issues.PropertyStatus, issues.PropertyPriority, issues.PropertyEstimate, issues.PropertyAssignee,
	issues.PropertyAgent, issues.PropertyCreator, issues.PropertyLabels, issues.PropertyRepository, issues.PropertyEpic, issues.PropertyBranches, issues.PropertyRelations}

// filterOf is a filter the schema takes, for the domain.
func filterOf(f *models.IssueFilter) issues.Filter {
	out := issues.Filter{}
	if f == nil {
		return out
	}
	if f.Match != nil {
		out.Match = issues.Match(strings.ToLower(string(*f.Match)))
	}
	for _, c := range f.Conditions {
		condition := issues.Condition{Property: issues.Property(strings.ToLower(string(c.Property))), Operator: issues.Operator(strings.ToLower(string(c.Operator)))}
		for _, value := range c.Values {
			if slices.Contains(namedValues, condition.Property) {
				value = strings.ToLower(value)
			}
			condition.Values = append(condition.Values, value)
		}
		out.Conditions = append(out.Conditions, condition)
	}
	return out
}

// groupByOf is a grouping the schema takes, for the domain.
func groupByOf(groupBy []models.IssueGroupProperty) []issues.Property {
	out := []issues.Property{}
	for _, p := range groupBy {
		out = append(out, issues.Property(strings.ToLower(string(p))))
	}
	return out
}

// groupByNames is a grouping as the schema shows it.
func groupByNames(groupBy []issues.Property) []models.IssueGroupProperty {
	out := []models.IssueGroupProperty{}
	for _, p := range groupBy {
		out = append(out, models.IssueGroupProperty(strings.ToUpper(string(p))))
	}
	return out
}

// sortOf is a sort the schema takes, for the domain.
func sortOf(sort []*models.IssueSortKey) []issues.SortKey {
	out := []issues.SortKey{}
	for _, k := range sort {
		out = append(out, issues.SortKey{Property: issues.Property(strings.ToLower(string(k.Property))), Descending: k.Descending != nil && *k.Descending})
	}
	return out
}

// listRequest is the request a list's arguments make, with the group, cursor and size of a page of it. The group's
// values may be in capitals, as a filter's may: a list groups only by namedValues.
func listRequest(ctx context.Context, view *string, filter *models.IssueFilter, groupBy []models.IssueGroupProperty, sort []*models.IssueSortKey, group []string,
	repositoryID *string, epicNumber *int) (issues.ListRequest, error) {
	req := issues.ListRequest{Group: mapAll(group, strings.ToLower), EpicNumber: epicNumber}
	if view != nil {
		req.View = *view
	}
	if filter != nil {
		f := filterOf(filter)
		req.Filter = &f
	}
	if groupBy != nil {
		g := groupByOf(groupBy)
		req.GroupBy = &g
	}
	if sort != nil {
		s := sortOf(sort)
		req.Sort = &s
	}
	var err error
	req.RepositoryID, err = optionalRepositoryID(ctx, repositoryID)
	return req, err
}

// optionalRepositoryID is the repository a list keeps to, nil for every one.
func optionalRepositoryID(ctx context.Context, id *string) (*uuid.UUID, error) {
	if id == nil {
		return nil, nil
	}
	repoID, err := parseID(ctx, *id, "repository")
	return &repoID, err
}

// issueGroupOf is g as the schema shows it.
func issueGroupOf(g issues.Group) *models.IssueGroup {
	out := &models.IssueGroup{Value: g.Value, Count: g.Count, Principal: issuePrincipal(g.Principal), Epic: issueEpic(g.Epic), Groups: mapAll(g.Groups, issueGroupOf)}
	if l := g.Label; l != nil {
		out.Label = &models.IssueLabel{ID: l.ID.String(), Name: l.Name, Color: labelColors[l.Color]}
	}
	if r := g.Repository; r != nil {
		out.Repository = &models.IssueRepository{ID: r.ID.String(), Slug: r.Slug, Name: r.Name}
	}
	return out
}
