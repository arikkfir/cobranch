// Package issuestest holds a fake of the issues domain's port, for the tests of its service and of the adapters that
// serve it: a Store in memory over an orgstest.Store, which keeps the organizations, members and grants the authorizer
// reads.
package issuestest

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents/agentstest"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/orgs/orgstest"
	"cobranch.dev/internal/services/repos"
)

// Store is an issues.Store in memory. Repos are the repositories issues may be about, by ID, Live their live
// branches, by ID, each with its links, which an issue shows, Archived their archived ones, by ID, each with the
// links it kept, and Labels the repositories' labels, by ID. Agents are the organizations' agents, whom issues may
// be assigned to too, by ID, each with its organization, and Tasks, when set, keeps their tasks. Drives are the agents'
// drives, oldest first, Heads the repositories' default heads, by ID, and AutoMergesEnded the issues whose agents'
// auto-merges went off. Pairs are the relations between issues, oldest first. Fail, when set, fails every write.
type Store struct {
	Orgs   *orgstest.Store
	Repos  map[uuid.UUID]repos.Repository
	Issues []issues.Issue
	Events map[uuid.UUID][]issues.Event
	// Comments holds the comments issues were imported with, by the issue's ID.
	Comments map[uuid.UUID][]issues.ImportedComment
	Live     map[uuid.UUID]issues.Branch
	// Archived holds the repositories' archived branches, by ID.
	Archived map[uuid.UUID]issues.Branch
	Kept     map[uuid.UUID]issues.Label
	Pairs    []Pair
	// Orders holds the orders of epics' issues, by the epic's ID.
	Orders map[uuid.UUID][]uuid.UUID
	Agents map[uuid.UUID]uuid.UUID
	Tasks  *agentstest.Store
	Drives []issues.Drive
	Heads  map[uuid.UUID]string
	// Asked holds what the agents of the drives last wrote to whoever they wait for, by the issue's ID.
	Asked map[uuid.UUID]string

	AutoMergesEnded []uuid.UUID

	last map[uuid.UUID]int
	// Stages holds the stages of the live branches, by ID: Active for one it doesn't hold.
	Stages map[uuid.UUID]issues.Stage
	// Stops holds the stops of the branches, by ID: none for one it doesn't hold.
	Stops map[uuid.UUID]*code.BranchStops
	// linkOrder orders the live branches' links, by branch and issue, the higher the newer, up to links.
	linkOrder map[[2]uuid.UUID]int
	links     int
	Fail      error
	// Meanwhile, unless nil, runs once, after the next transaction or writing of notes, before the caller reads again.
	Meanwhile func()
	views
	attachments
}

var _ issues.Store = (*Store)(nil)

// Pair is a relation the store keeps: its issues by ID, its kind, and who added it.
type Pair struct {
	From, To  uuid.UUID
	Kind      issues.RelationKind
	CreatedBy uuid.UUID
}

// NewStore returns an empty Store over o.
func NewStore(o *orgstest.Store) *Store {
	s := &Store{Orgs: o, Repos: map[uuid.UUID]repos.Repository{}, Events: map[uuid.UUID][]issues.Event{}, Comments: map[uuid.UUID][]issues.ImportedComment{},
		Live: map[uuid.UUID]issues.Branch{}, Archived: map[uuid.UUID]issues.Branch{}, Kept: map[uuid.UUID]issues.Label{}, Agents: map[uuid.UUID]uuid.UUID{}, last: map[uuid.UUID]int{},
		Orders: map[uuid.UUID][]uuid.UUID{},
		Stages: map[uuid.UUID]issues.Stage{}, Stops: map[uuid.UUID]*code.BranchStops{}, linkOrder: map[[2]uuid.UUID]int{},
		views:       views{saved: map[uuid.UUID]issues.View{}, orgOf: map[uuid.UUID]uuid.UUID{}, pins: map[[2]uuid.UUID]bool{}},
		attachments: attachments{known: map[uuid.UUID]issues.AttachedArtifact{}}}
	o.OpenOn, o.IssueAt = s.openOn, s.issueAt
	return s
}

// taskOf finds the newest task the agent works on the issue in; nil for none.
func (s *Store) taskOf(issueID, agentID uuid.UUID) *issues.Task {
	for _, t := range slices.Backward(s.Tasks.KeptTasks()) {
		if t.IssueID == issueID && t.Agent.ID == agentID {
			return &issues.Task{Number: t.Number, State: t.State, RepoID: t.RepoID}
		}
	}
	return nil
}

// issueAt finds where the issue is, for the authorizer.
func (s *Store) issueAt(issueID uuid.UUID) (orgstest.IssueScope, bool) {
	issue, ok := s.byID(issueID)
	return orgstest.IssueScope{OrgID: issue.OrgID, RepoID: repoOf(issue.Repository)}, ok
}

// Named answers the key and number that name the issue of id, and its repository, as an agents' fake's IssueOf takes
// them; "", 0 and uuid.Nil for none.
func (s *Store) Named(id uuid.UUID) (string, int64, uuid.UUID) {
	for _, i := range s.Issues {
		if i.ID == id {
			repoID := uuid.Nil
			if i.Repository != nil {
				repoID = i.Repository.ID
			}
			return s.Orgs.Orgs[i.OrgID].IssueKey, int64(i.Number), repoID
		}
	}
	return "", 0, uuid.Nil
}

// AddRepository makes repo one of its organization's, for the store and the authorizer.
func (s *Store) AddRepository(repo repos.Repository) {
	s.Repos[repo.ID], s.Orgs.Repos[repo.ID] = repo, repo.OrgID
}

// AddBranch makes a live branch of the repository, with no links, and returns it.
func (s *Store) AddBranch(repoID uuid.UUID, name string) issues.Branch {
	r := s.Repos[repoID]
	b := issues.Branch{ID: uuid.New(), OrgID: r.OrgID, Repository: issues.Repository{ID: r.ID, Slug: r.Slug, Name: r.Name}, Name: name}
	s.Live[b.ID] = b
	return b
}

// filled is issue with its organization's slug and key, and the names of who and what it refers to.
func (s *Store) filled(issue issues.Issue) issues.Issue {
	org := s.Orgs.Orgs[issue.OrgID]
	issue.OrgSlug, issue.Key = org.Slug, org.IssueKey
	for _, p := range []**issues.Principal{&issue.Assignee, &issue.CreatedBy} {
		if *p != nil {
			*p = &issues.Principal{ID: (*p).ID, DisplayName: s.Orgs.Names[(*p).ID], IsAgent: s.Agents[(*p).ID] != uuid.Nil}
		}
	}
	issue.Task, issue.Drive = nil, nil
	if a := issue.Assignee; a != nil && a.IsAgent && s.Tasks != nil {
		issue.Task, issue.Drive = s.taskOf(issue.ID, a.ID), s.summaryOf(issue.ID)
	}
	if issue.Repository != nil {
		r := s.Repos[issue.Repository.ID]
		issue.Repository = &issues.Repository{ID: r.ID, Slug: r.Slug, Name: r.Name}
	}
	if issue.Kind == "" {
		issue.Kind = issues.KindIssue
	}
	issue.Epic, issue.Tallies = s.epicOf(issue), s.talliesOf(issue.ID)
	issue.Branches = s.branchesOf(issue.ID)
	var labels []issues.IssueLabel
	for _, l := range issue.Labels {
		if label, ok := s.Kept[l.ID]; ok {
			labels = append(labels, issues.IssueLabel{ID: label.ID, Name: label.Name, Color: label.Color})
		}
	}
	slices.SortFunc(labels, func(a, b issues.IssueLabel) int {
		return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	issue.Labels = labels
	issue.Blockers = nil
	for _, p := range s.Pairs {
		if p.Kind != issues.RelationBlocks || p.To != issue.ID {
			continue
		}
		if blocker, ok := s.byID(p.From); ok && !blocker.Status.Closed() {
			issue.Blockers = append(issue.Blockers, issues.Blocker{ID: blocker.ID, Number: blocker.Number, RepositoryID: repoOf(blocker.Repository)})
		}
	}
	return issue
}

// byID finds the issue of id as the store keeps it.
func (s *Store) byID(id uuid.UUID) (issues.Issue, bool) {
	i := slices.IndexFunc(s.Issues, func(i issues.Issue) bool { return i.ID == id })
	if i < 0 {
		return issues.Issue{}, false
	}
	return s.Issues[i], true
}

func (s *Store) event(actor, issueID uuid.UUID, kind string, changes []issues.Change) {
	s.Events[issueID] = append(s.Events[issueID], issues.Event{ID: uuid.New(), Kind: kind,
		Actor: &issues.Principal{ID: actor, DisplayName: s.Orgs.Names[actor]}, Changes: changes})
}

func (s *Store) linkEvent(actor, issueID uuid.UUID, kind string, b issues.Branch, event issues.EventBranch) {
	event.RepositoryID, event.RepositorySlug, event.Name = b.Repository.ID, b.Repository.Slug, b.Name
	s.Events[issueID] = append(s.Events[issueID], issues.Event{ID: uuid.New(), Kind: kind,
		Actor: &issues.Principal{ID: actor, DisplayName: s.Orgs.Names[actor]}, Branch: &event})
}

// Create numbers and records the issue, and links the branches that name it.
func (s *Store) Create(ctx context.Context, actor uuid.UUID, issue issues.Issue) (issues.Issue, error) {
	if s.Fail != nil {
		return issues.Issue{}, s.Fail
	}
	s.last[issue.OrgID]++
	issue.Number = s.last[issue.OrgID]
	created := s.insert(ctx, actor, issue, "issue.created")
	s.followIssue(actor, created, created.Epic, issues.IssueJoined)
	return s.filled(created), nil
}

// Import records the issue under its number with its comments, and links the branches that name it. As the database does,
// it leaves the epic the issue is in as it was.
func (s *Store) Import(ctx context.Context, actor uuid.UUID, issue issues.Issue, comments []issues.ImportedComment) (issues.Issue, error) {
	if s.Fail != nil {
		return issues.Issue{}, s.Fail
	}
	if s.index(issue.OrgID, issue.Number) >= 0 {
		return issues.Issue{}, issues.ErrNumberTaken
	}
	s.last[issue.OrgID] = max(s.last[issue.OrgID], issue.Number)
	s.Comments[issue.ID] = comments
	epic := issue.Epic
	issue.Epic = nil
	s.insert(ctx, actor, issue, "issue.imported")
	i := s.index(issue.OrgID, issue.Number)
	s.Issues[i].Epic = epic
	return s.filled(s.Issues[i]), nil
}

// insert records the issue and event kind, and links the branches that name it.
func (s *Store) insert(ctx context.Context, actor uuid.UUID, issue issues.Issue, kind string) issues.Issue {
	s.Issues = append(s.Issues, issue)
	s.event(actor, issue.ID, kind, nil)
	// As the database does, the organization's live branches whose names name the issue link to it, unless it is an epic.
	for _, b := range s.Live {
		n, ok := issues.IssueNumberIn(b.Name, s.Orgs.Orgs[issue.OrgID].IssueKey, s.epicNumbers(issue.OrgID)...)
		if ok && n == issue.Number && b.OrgID == issue.OrgID {
			s.add(ctx, actor, b, issues.BranchLink{IssueID: issue.ID, Verb: issues.VerbFixes, LinkOrigin: issues.LinkOriginName,
				VerbOrigin: issues.VerbOriginText})
		}
	}
	created, _ := s.byID(issue.ID)
	return s.filled(created)
}

func (s *Store) index(orgID uuid.UUID, number int) int {
	return slices.IndexFunc(s.Issues, func(i issues.Issue) bool { return i.OrgID == orgID && i.Number == number })
}

// Get finds an issue by number.
func (s *Store) Get(_ context.Context, orgID uuid.UUID, number int) (issues.Issue, error) {
	i := s.index(orgID, number)
	if i < 0 {
		return issues.Issue{}, issues.ErrNotFound
	}
	return s.filled(s.Issues[i]), nil
}

// listRow is an issue as a list lists it, under one of its groupings.
type listRow struct {
	issue issues.Issue
	in    grouping
}

// List lists the issues q matches as the database does: by their groups, then by q's sort, then newest first.
func (s *Store) List(_ context.Context, orgID uuid.UUID, q issues.Query) ([]issues.Issue, bool, error) {
	rows := s.listRows(orgID, q)
	slices.SortStableFunc(rows, func(a, b listRow) int { return s.compareRows(a, b, q) })
	out := make([]issues.Issue, 0, len(rows))
	for _, r := range rows {
		out = append(out, r.issue)
	}
	out = out[min(q.Offset, len(out)):]
	if len(out) > q.Limit {
		return out[:q.Limit], true, nil
	}
	return out, false, nil
}

// listRows holds each issue that q matches, once under each of its groupings that q lists.
func (s *Store) listRows(orgID uuid.UUID, q issues.Query) []listRow {
	var rows []listRow
	for _, i := range s.Issues {
		if i.OrgID != orgID || !s.matches(i, q) {
			continue
		}
		listed := s.filled(i)
		for _, in := range s.groupsOf(listed, q) {
			if !slices.Equal(in.values[:len(q.Group)], q.Group) {
				continue
			}
			if len(q.GroupBy) > 0 {
				listed.Group = in.values
			}
			rows = append(rows, listRow{listed, in})
		}
	}
	return rows
}

// compareRows orders two rows by their groups, then by q's sort keys or the epic's own order, then the newest first.
func (s *Store) compareRows(a, b listRow, q issues.Query) int {
	if n := compareGroupings(a.in, b.in); n != 0 {
		return n
	}
	for _, k := range q.Sort {
		if n := compareKeys(s.sortKey(a.issue, k.Property, q), s.sortKey(b.issue, k.Property, q), k.Descending); n != 0 {
			return n
		}
	}
	if q.OrderedByHand {
		return s.compareByHand(a.issue, b.issue)
	}
	return b.issue.Number - a.issue.Number
}

// Groups counts the issues q matches, in all and in the groups of each level, each issue once in a group, in the
// list's order.
func (s *Store) Groups(_ context.Context, orgID uuid.UUID, q issues.Query) (issues.Groups, error) {
	out := issues.Groups{Groups: []issues.Group{}}
	ranks := map[string]string{}
	for _, i := range s.Issues {
		if i.OrgID != orgID || !s.matches(i, q) {
			continue
		}
		out.Count++
		i = s.filled(i)
		counted := map[string]bool{}
		for _, in := range s.groupsOf(i, q) {
			if len(in.values) == 0 {
				break
			}
			first := in.values[0]
			ranks["1/"+first] = in.ranks[0]
			if !counted[first] {
				counted[first] = true
				out.Groups = counted1(out.Groups, named(i, q.GroupBy[0], first))
			}
			if len(in.values) > 1 && !counted[first+"/"+in.values[1]] {
				counted[first+"/"+in.values[1]] = true
				ranks["2/"+in.values[1]] = in.ranks[1]
				n := slices.IndexFunc(out.Groups, func(g issues.Group) bool { return g.Value == first })
				out.Groups[n].Groups = counted1(out.Groups[n].Groups, named(i, q.GroupBy[1], in.values[1]))
			}
		}
	}
	byRank := func(level string) func(a, b issues.Group) int {
		return func(a, b issues.Group) int {
			return compareGroupings(grouping{[]string{a.Value}, []string{ranks[level+a.Value]}}, grouping{[]string{b.Value}, []string{ranks[level+b.Value]}})
		}
	}
	slices.SortStableFunc(out.Groups, byRank("1/"))
	for n := range out.Groups {
		slices.SortStableFunc(out.Groups[n].Groups, byRank("2/"))
	}
	return out, nil
}

// counted1 counts one more issue in group among groups, adding it at their end if it is new.
func counted1(groups []issues.Group, group issues.Group) []issues.Group {
	n := slices.IndexFunc(groups, func(g issues.Group) bool { return g.Value == group.Value })
	if n < 0 {
		group.Count = 1
		return append(groups, group)
	}
	groups[n].Count++
	return groups
}

// named is the group of value, a value of the issue's p, with what its ID names, as the database's issue_group_info
// gives it.
func named(i issues.Issue, p issues.Property, value string) issues.Group {
	g := issues.Group{Value: value}
	switch {
	case value == issues.ValueNone:
	case p == issues.PropertyAssignee:
		g.Principal = i.Assignee
	case p == issues.PropertyCreator:
		g.Principal = i.CreatedBy
	case p == issues.PropertyRepository:
		g.Repository = i.Repository
	case p == issues.PropertyEpic:
		g.Epic = i.Epic
	case p == issues.PropertyLabels:
		if n := slices.IndexFunc(i.Labels, func(l issues.IssueLabel) bool { return strings.ToLower(l.Name) == value }); n >= 0 {
			g.Label = &i.Labels[n]
		}
	}
	return g
}

// grouping is the value of each level of a group an issue falls in, with the rank each comes in, as the database's
// issue_groups gives them: "" ranks a group of issues without the property, last.
type grouping struct {
	values, ranks []string
}

// compareGroupings orders two groups as the database does: by rank, a group without a rank last, then by value.
func compareGroupings(a, b grouping) int {
	for n := range a.values {
		if c := compareKeys(a.ranks[n], b.ranks[n], false); c != 0 {
			return c
		}
		if c := strings.Compare(a.values[n], b.values[n]); c != 0 {
			return c
		}
	}
	return 0
}

// compareKeys orders two sort keys, from the smallest or the largest, with an issue without one, "", last either way.
func compareKeys(a, b string, descending bool) int {
	switch {
	case a == b:
		return 0
	case a == "":
		return 1
	case b == "":
		return -1
	case descending:
		return strings.Compare(b, a)
	}
	return strings.Compare(a, b)
}

// groupsOf lists the groups a list that groups as q does lists the issue under: the values of each level, one list
// of them for each label group it falls in. Without a grouping, it is one empty list.
func (s *Store) groupsOf(i issues.Issue, q issues.Query) []grouping {
	out := []grouping{{}}
	for _, p := range q.GroupBy {
		held := s.values(i, p, q)
		if p == issues.PropertyLabels {
			held = namesOf(i.Labels)
		}
		ranks := []string{}
		for _, value := range held {
			switch p {
			case issues.PropertyLabels:
				ranks = append(ranks, value)
			case issues.PropertyPriority:
				ranks = append(ranks, strconv.Itoa(int(i.Priority)))
			default:
				ranks = append(ranks, s.sortKey(i, p, q))
			}
		}
		if len(held) == 0 {
			held, ranks = []string{issues.ValueNone}, []string{""}
		}
		var next []grouping
		for _, prefix := range out {
			for n, value := range held {
				next = append(next, grouping{append(slices.Clone(prefix.values), value), append(slices.Clone(prefix.ranks), ranks[n])})
			}
		}
		out = next
	}
	return out
}

// namesOf are the labels' names in lower case, as the database groups and filters by them.
func namesOf(labels []issues.IssueLabel) []string {
	out := make([]string, 0, len(labels))
	for _, l := range labels {
		out = append(out, strings.ToLower(l.Name))
	}
	return out
}

// sortKey is what orders issues by p, as the database's issue_sort_key gives it: "" for an issue without it.
func (s *Store) sortKey(i issues.Issue, p issues.Property, q issues.Query) string {
	at := func(t *time.Time) string {
		if t == nil {
			return ""
		}
		return t.UTC().Format("2006-01-02T15:04:05.000000")
	}
	name := func(p *issues.Principal) string {
		if p == nil {
			return ""
		}
		return strings.ToLower(p.DisplayName)
	}
	switch p {
	case issues.PropertyIdentifier:
		return fmt.Sprintf("%010d", i.Number)
	case issues.PropertyTitle:
		return strings.ToLower(i.Title)
	case issues.PropertyStatus:
		return fmt.Sprintf("%02d", slices.Index(issues.Statuses, i.Status))
	case issues.PropertyPriority:
		if i.Priority == issues.PriorityNone {
			return ""
		}
		return strconv.Itoa(int(issues.PriorityLow - i.Priority))
	case issues.PropertyEstimate:
		if i.Estimate == issues.EstimateNone {
			return ""
		}
		return strconv.Itoa(slices.Index(issues.Estimates, i.Estimate))
	case issues.PropertyAssignee:
		return name(i.Assignee)
	case issues.PropertyAgent:
		if d := s.summaryOf(i.ID); d != nil {
			return strconv.Itoa(slices.Index(issues.AgentStates, d.AgentState()))
		}
	case issues.PropertyCreator:
		return name(i.CreatedBy)
	case issues.PropertyRepository:
		if i.Repository == nil || !slices.Contains(q.ReadableIDs, i.Repository.ID) {
			return ""
		}
		return strings.ToLower(i.Repository.Name)
	case issues.PropertyEpic:
		if len(s.values(i, p, q)) == 0 {
			return ""
		}
		return strings.ToLower(s.epicOf(i).Title)
	case issues.PropertyCreated:
		return at(&i.CreatedAt)
	case issues.PropertyUpdated:
		return at(&i.UpdatedAt)
	case issues.PropertyClosed:
		return at(i.ClosedAt)
	}
	return ""
}

// inScopes reports whether the issue is one of scopeIDs, or in a repository that is.
func inScopes(i issues.Issue, scopeIDs []uuid.UUID) bool {
	return slices.Contains(scopeIDs, i.ID) || (i.Repository != nil && slices.Contains(scopeIDs, i.Repository.ID))
}

// matches reports whether the store lists the issue for q: one it reaches, about its repository, meeting its filter.
func (s *Store) matches(i issues.Issue, q issues.Query) bool {
	switch {
	case i.Kind == issues.KindEpic && !q.EpicsListed:
		return false
	case q.EpicID != nil && (i.Epic == nil || i.Epic.ID != *q.EpicID):
		return false
	case q.RepositoryID != nil && *q.RepositoryID != repoOf(i.Repository):
		return false
	case q.ScopeIDs != nil && !inScopes(i, q.ScopeIDs):
		return false
	}
	met := 0
	for _, c := range q.Filter.Conditions {
		if s.meets(i, c, q) {
			met++
		}
	}
	if q.Filter.Match == issues.MatchAny {
		return met > 0 || len(q.Filter.Conditions) == 0
	}
	return met == len(q.Filter.Conditions)
}

// meets reports whether the issue meets one resolved condition, as the database's issue_meets does.
func (s *Store) meets(i issues.Issue, c issues.Condition, q issues.Query) bool {
	held := s.values(i, c.Property, q)
	anyOf := slices.ContainsFunc(held, func(v string) bool { return slices.Contains(c.Values, v) }) ||
		(len(held) == 0 && slices.Contains(c.Values, issues.ValueNone))
	switch c.Operator {
	case issues.OperatorAnyOf:
		return anyOf
	case issues.OperatorNoneOf:
		return !anyOf
	case issues.OperatorIsSet:
		return len(held) > 0
	case issues.OperatorIsNotSet:
		return len(held) == 0
	case issues.OperatorContains:
		text := strings.ToLower(strings.TrimSpace(c.Values[0]))
		n, _ := issues.ParseIdentifier(c.Values[0])
		return strings.Contains(strings.ToLower(i.Title), text) || strings.Contains(strings.ToLower(i.Description), text) || i.Number == n
	}
	return s.meetsTime(i, c)
}

// meetsTime reports whether the issue meets a resolved condition on a time.
func (s *Store) meetsTime(i issues.Issue, c issues.Condition) bool {
	at := map[issues.Property]*time.Time{issues.PropertyCreated: &i.CreatedAt, issues.PropertyUpdated: &i.UpdatedAt, issues.PropertyClosed: i.ClosedAt}[c.Property]
	when, err := time.Parse(time.RFC3339Nano, c.Values[0])
	switch {
	case at == nil || err != nil:
		return false
	case c.Operator == issues.OperatorBefore:
		return at.Before(when)
	}
	return at.After(when)
}

// values is what the issue holds of a property, as the database's issue_values answers it for q.
func (s *Store) values(i issues.Issue, p issues.Property, q issues.Query) []string {
	one := func(value string, set bool) []string {
		if !set {
			return nil
		}
		return []string{value}
	}
	switch p {
	case issues.PropertyIdentifier:
		return []string{strconv.Itoa(i.Number)}
	case issues.PropertyKind:
		return []string{string(s.filled(i).Kind)}
	case issues.PropertyEpic:
		epic := s.epicOf(i)
		if epic == nil || (q.ScopeIDs != nil && !slices.Contains(q.ScopeIDs, epic.RepositoryID) && !slices.Contains(q.ScopeIDs, epic.ID)) {
			return nil
		}
		return []string{strconv.Itoa(epic.Number)}
	case issues.PropertyStatus:
		return []string{string(i.Status)}
	case issues.PropertyPriority:
		return one(i.Priority.String(), i.Priority != issues.PriorityNone)
	case issues.PropertyEstimate:
		return one(i.Estimate.String(), i.Estimate != issues.EstimateNone)
	case issues.PropertyAssignee:
		return one(idOf(i.Assignee).String(), i.Assignee != nil)
	case issues.PropertyAgent:
		if d := s.summaryOf(i.ID); d != nil {
			return []string{d.AgentState()}
		}
	case issues.PropertyCreator:
		return one(idOf(i.CreatedBy).String(), i.CreatedBy != nil)
	case issues.PropertyRepository:
		return one(repoOf(i.Repository).String(), i.Repository != nil && slices.Contains(q.ReadableIDs, i.Repository.ID))
	case issues.PropertyLabels:
		out := namesOf(i.Labels)
		for _, l := range i.Labels {
			out = append(out, l.ID.String())
		}
		return out
	case issues.PropertyBranches:
		return s.linked(i.ID, q.ReadableIDs)
	case issues.PropertyRelations:
		return s.relatives(i.ID, q.ScopeIDs)
	case issues.PropertyClosed:
		return one("closed", i.ClosedAt != nil)
	}
	return nil
}

// linked lists the IDs of the branches linked to the issue of id, live or archived, of the repositories in repoIDs.
func (s *Store) linked(id uuid.UUID, repoIDs []uuid.UUID) []string {
	var out []string
	for _, branches := range []map[uuid.UUID]issues.Branch{s.Live, s.Archived} {
		for _, b := range branches {
			if l, ok := linkOf(b, id); ok && !l.Unlinked && slices.Contains(repoIDs, b.Repository.ID) {
				out = append(out, b.ID.String())
			}
		}
	}
	return out
}

// relatives lists the IDs of the issues that relate to the issue of id, in the scopes of scopeIDs, or of any when
// it is nil.
func (s *Store) relatives(id uuid.UUID, scopeIDs []uuid.UUID) []string {
	var out []string
	for _, p := range s.Pairs {
		otherID := p.To
		switch id {
		case p.From:
		case p.To:
			otherID = p.From
		default:
			continue
		}
		if other, ok := s.byID(otherID); ok && (scopeIDs == nil || inScopes(other, scopeIDs)) {
			out = append(out, otherID.String())
		}
	}
	return out
}

func idOf(p *issues.Principal) uuid.UUID {
	if p == nil {
		return uuid.Nil
	}
	return p.ID
}

func repoOf(r *issues.Repository) uuid.UUID {
	if r == nil {
		return uuid.Nil
	}
	return r.ID
}

// Update writes the issue over the one at version.
func (s *Store) Update(ctx context.Context, actor uuid.UUID, issue issues.Issue, version int64, changes []issues.Change) (issues.Issue, error) {
	if s.Fail != nil {
		return issues.Issue{}, s.Fail
	}
	i := s.index(issue.OrgID, issue.Number)
	switch {
	case i < 0:
		return issues.Issue{}, issues.ErrNotFound
	case s.Issues[i].Version != version:
		return issues.Issue{}, issues.ErrChanged
	}
	issue.Version = version + 1
	s.Issues[i] = issue
	if len(changes) > 0 {
		s.event(actor, issue.ID, "issue.changed", changes)
	}
	if slices.ContainsFunc(changes, func(c issues.Change) bool { return c.Field == "assignee" }) {
		s.endDrive(ctx, actor, issue.ID, issues.EndReassigned)
	} else if issue.Status.Closed() {
		s.endDrive(ctx, actor, issue.ID, issues.EndIssueClosed)
	}
	s.followChanges(actor, issue, changes)
	return s.filled(issue), nil
}

// Delete deletes the issue at version, with its events.
func (s *Store) Delete(ctx context.Context, actor uuid.UUID, issue issues.Issue, version int64) error {
	if s.Fail != nil {
		return s.Fail
	}
	i := s.index(issue.OrgID, issue.Number)
	switch {
	case i < 0:
		return issues.ErrNotFound
	case s.Issues[i].Version != version:
		return issues.ErrChanged
	}
	s.endDrive(ctx, actor, issue.ID, issues.EndIssueClosed)
	s.Drives = slices.DeleteFunc(s.Drives, func(d issues.Drive) bool { return d.IssueID == issue.ID })
	s.Issues = slices.Delete(s.Issues, i, i+1)
	delete(s.Events, issue.ID)
	s.takeGrants(issue.ID, uuid.Nil)
	s.Pairs = slices.DeleteFunc(s.Pairs, func(p Pair) bool { return p.From == issue.ID || p.To == issue.ID })
	s.empty(actor, issue)
	s.followIssue(actor, issue, issue.Epic, issues.IssueDeleted)
	return nil
}

// LockRepositoryIssues answers the numbers of the repository's issues, its epics last, and locks nothing.
func (s *Store) LockRepositoryIssues(_ context.Context, orgID, repoID uuid.UUID) ([]int, error) {
	if s.Fail != nil {
		return nil, s.Fail
	}
	var numbers, epicNumbers []int
	for _, i := range s.Issues {
		switch {
		case i.OrgID != orgID || repoOf(i.Repository) != repoID:
		case i.Kind == issues.KindEpic:
			epicNumbers = append(epicNumbers, i.Number)
		default:
			numbers = append(numbers, i.Number)
		}
	}
	return append(numbers, epicNumbers...), nil
}

// Activity lists the issue's events, each relation's other issue, and each epic and cause, as it is now.
func (s *Store) Activity(_ context.Context, issueID uuid.UUID) ([]issues.Event, error) {
	events := slices.Clone(s.Events[issueID])
	for i, e := range events {
		events[i].IssueRepositoryIDs = s.namedRepositories(e)
		if e.Relation == nil {
			continue
		}
		rel := *e.Relation
		if other, ok := s.byID(rel.Issue.ID); ok {
			rel.Issue.RepositoryID = repoOf(other.Repository)
		} else {
			rel.IssueDeleted = true
		}
		events[i].Relation = &rel
	}
	return events, nil
}

// IssuesByID finds those of the organization's issues that ids name.
func (s *Store) IssuesByID(_ context.Context, orgID uuid.UUID, ids []uuid.UUID) ([]issues.RelatedIssue, error) {
	var list []issues.RelatedIssue
	for _, id := range ids {
		if i, ok := s.byID(id); ok && i.OrgID == orgID {
			list = append(list, issues.RelatedIssue{ID: i.ID, Key: i.Key, Number: i.Number, Title: i.Title, Status: i.Status, RepositoryID: repoOf(i.Repository)})
		}
	}
	return list, nil
}

// Assignee finds one of the organization's members or agents.
func (s *Store) Assignee(_ context.Context, orgID, principalID uuid.UUID) (issues.Principal, error) {
	agent := s.Agents[principalID] == orgID
	if !agent && !slices.Contains(s.Orgs.Memberships[orgID], principalID) {
		return issues.Principal{}, issues.ErrNotFound
	}
	return issues.Principal{ID: principalID, DisplayName: s.Orgs.Names[principalID], IsAgent: agent}, nil
}

// Transact runs fn, and puts the issues, their events, their relations and their drives back as they were when it fails.
func (s *Store) Transact(ctx context.Context, _ uuid.UUID, fn func(ctx context.Context) error) error {
	issues, pairs, events, drives := slices.Clone(s.Issues), slices.Clone(s.Pairs), maps.Clone(s.Events), slices.Clone(s.Drives)
	for id, list := range events {
		events[id] = slices.Clone(list)
	}
	if err := fn(ctx); err != nil {
		s.Issues, s.Pairs, s.Events, s.Drives = issues, pairs, events, drives
		return err
	}
	s.happen()
	return nil
}

// Lock locks nothing: the store serves one test at a time.
func (s *Store) Lock(context.Context, ...uuid.UUID) error {
	return nil
}

// Relations lists the issue's relations, each named as the issue shows it, oldest first.
func (s *Store) Relations(_ context.Context, issueID uuid.UUID) ([]issues.Relation, error) {
	var out []issues.Relation
	for _, p := range s.Pairs {
		kind, otherID := p.Kind, p.To
		switch issueID {
		case p.From:
		case p.To:
			kind, otherID = p.Kind.Inverse(), p.From
		default:
			continue
		}
		other, ok := s.byID(otherID)
		if !ok {
			continue
		}
		related := issues.RelatedIssue{ID: other.ID, Key: s.Orgs.Orgs[other.OrgID].IssueKey, Number: other.Number, Title: other.Title,
			Status: other.Status, RepositoryID: repoOf(other.Repository)}
		out = append(out, issues.Relation{Kind: kind, Issue: related,
			CreatedBy: &issues.Principal{ID: p.CreatedBy, DisplayName: s.Orgs.Names[p.CreatedBy]}})
	}
	return out, nil
}

// Relate records the relation, as the database does, and refuses one between issues that relate already.
func (s *Store) Relate(_ context.Context, actor uuid.UUID, p issues.Pair) error {
	if s.Fail != nil {
		return s.Fail
	}
	if slices.ContainsFunc(s.Pairs, func(q Pair) bool {
		return q.From == p.From.ID && q.To == p.To.ID || q.From == p.To.ID && q.To == p.From.ID
	}) {
		return errors.New("the issues relate already")
	}
	s.Pairs = append(s.Pairs, Pair{From: p.From.ID, To: p.To.ID, Kind: p.Kind, CreatedBy: actor})
	s.relationEvent(actor, "issue.relation_added", p)
	return nil
}

// Unrelate removes the relation, and reports whether it was there.
func (s *Store) Unrelate(_ context.Context, actor uuid.UUID, p issues.Pair) (bool, error) {
	if s.Fail != nil {
		return false, s.Fail
	}
	i := slices.IndexFunc(s.Pairs, func(q Pair) bool { return q.From == p.From.ID && q.To == p.To.ID && q.Kind == p.Kind })
	if i < 0 {
		return false, nil
	}
	s.Pairs = slices.Delete(s.Pairs, i, i+1)
	s.relationEvent(actor, "issue.relation_removed", p)
	return true, nil
}

// relationEvent records event kind about p on each of its issues, naming the other.
func (s *Store) relationEvent(actor uuid.UUID, kind string, p issues.Pair) {
	for _, e := range []struct {
		issue, other issues.RelatedIssue
		kind         issues.RelationKind
	}{{p.From, p.To, p.Kind}, {p.To, p.From, p.Kind.Inverse()}} {
		s.Events[e.issue.ID] = append(s.Events[e.issue.ID], issues.Event{ID: uuid.New(), Kind: kind,
			Actor:    &issues.Principal{ID: actor, DisplayName: s.Orgs.Names[actor]},
			Relation: &issues.EventRelation{Kind: e.kind, Issue: issues.RelatedIssue{ID: e.other.ID, Number: e.other.Number}}})
	}
}

// Repository finds one of the organization's repositories.
func (s *Store) Repository(_ context.Context, orgID, repoID uuid.UUID) (issues.Repository, error) {
	r, ok := s.Repos[repoID]
	if !ok || r.OrgID != orgID {
		return issues.Repository{}, issues.ErrNotFound
	}
	return issues.Repository{ID: r.ID, Slug: r.Slug, Name: r.Name}, nil
}

// ByID finds an issue by its ID.
func (s *Store) ByID(_ context.Context, issueID uuid.UUID) (issues.Issue, error) {
	i := slices.IndexFunc(s.Issues, func(i issues.Issue) bool { return i.ID == issueID })
	if i < 0 {
		return issues.Issue{}, issues.ErrNotFound
	}
	return s.filled(s.Issues[i]), nil
}

// Branches lists the branches linked to the issue, by repository and name.
func (s *Store) Branches(_ context.Context, issueID uuid.UUID) ([]issues.LinkedBranch, error) {
	var out []issues.LinkedBranch
	for _, b := range s.Live {
		if l, ok := linkOf(b, issueID); ok && !l.Unlinked {
			out = append(out, issues.LinkedBranch{Repository: b.Repository, Name: b.Name, Stage: s.stage(b.ID), Stops: s.Stops[b.ID], Verb: l.Verb, LinkOrigin: l.LinkOrigin,
				VerbOrigin: l.VerbOrigin})
		}
	}
	slices.SortFunc(out, func(a, b issues.LinkedBranch) int {
		return strings.Compare(a.Repository.Slug+"/"+a.Name, b.Repository.Slug+"/"+b.Name)
	})
	return out, nil
}

// linkOf is b's link to the issue, linked or unlinked, and whether it has one.
func linkOf(b issues.Branch, issueID uuid.UUID) (issues.BranchLink, bool) {
	i := slices.IndexFunc(b.Links, func(l issues.BranchLink) bool { return l.IssueID == issueID })
	if i < 0 {
		return issues.BranchLink{}, false
	}
	return b.Links[i], true
}

// branchesOf are the branches linked to the issue, as an issue shows them: the live ones first, and of each kind the one
// linked last first.
func (s *Store) branchesOf(issueID uuid.UUID) []issues.BranchSummary {
	var out []issues.BranchSummary
	for _, kept := range []map[uuid.UUID]issues.Branch{s.Live, s.Archived} {
		var linked []issues.Branch
		for _, b := range kept {
			if l, ok := linkOf(b, issueID); ok && !l.Unlinked {
				linked = append(linked, b)
			}
		}
		slices.SortFunc(linked, func(a, b issues.Branch) int {
			return cmp.Or(cmp.Compare(s.linkOrder[[2]uuid.UUID{b.ID, issueID}], s.linkOrder[[2]uuid.UUID{a.ID, issueID}]), strings.Compare(a.Name, b.Name))
		})
		for _, b := range linked {
			_, live := s.Live[b.ID]
			out = append(out, issues.BranchSummary{Repository: issues.Repository{ID: b.Repository.ID, Slug: b.Repository.Slug}, Name: b.Name, Deleted: !live, Stage: s.stage(b.ID), Stops: s.Stops[b.ID]})
		}
	}
	return out
}

// Branch finds a live branch by name.
func (s *Store) Branch(_ context.Context, orgID, repoID uuid.UUID, name string) (issues.Branch, error) {
	for _, b := range s.Live {
		if b.OrgID == orgID && b.Repository.ID == repoID && b.Name == name {
			return b, nil
		}
	}
	return issues.Branch{}, issues.ErrBranchNotFound
}

// LinkedIssues lists the issues that those of the repository's branches that branchIDs names work on, by branch: those a
// branch fixes first, then those it is part of, each by number.
func (s *Store) LinkedIssues(_ context.Context, repoIDs, branchIDs []uuid.UUID) (map[uuid.UUID][]issues.RelatedIssue, error) {
	if s.Fail != nil {
		return nil, s.Fail
	}
	out := map[uuid.UUID][]issues.RelatedIssue{}
	for _, id := range branchIDs {
		b, live := s.Live[id]
		if !live {
			b = s.Archived[id]
		}
		if !slices.Contains(repoIDs, b.Repository.ID) {
			continue
		}
		for _, verb := range []issues.Verb{issues.VerbFixes, issues.VerbPartOf} {
			out[id] = append(out[id], s.linkedBy(b, verb)...)
		}
	}
	return out, nil
}

// linkedBy lists the issues that b's links with verb name, by number.
func (s *Store) linkedBy(b issues.Branch, verb issues.Verb) []issues.RelatedIssue {
	var out []issues.RelatedIssue
	for _, l := range b.Links {
		if i, ok := s.byID(l.IssueID); ok && l.Verb == verb && !l.Unlinked {
			out = append(out, issues.RelatedIssue{ID: i.ID, Key: s.Orgs.Orgs[i.OrgID].IssueKey, Number: i.Number, Title: i.Title, Status: i.Status,
				RepositoryID: repoOf(i.Repository)})
		}
	}
	slices.SortFunc(out, func(a, b issues.RelatedIssue) int { return a.Number - b.Number })
	return out
}

// ArchivedBranch finds an archived branch by its ID.
func (s *Store) ArchivedBranch(_ context.Context, orgID, repoID, branchID uuid.UUID) (issues.Branch, error) {
	if b, ok := s.Archived[branchID]; ok && b.OrgID == orgID && b.Repository.ID == repoID {
		return b, nil
	}
	return issues.Branch{}, issues.ErrBranchNotFound
}

// Link links the branch to the issue by hand, or sets the verb of its link by hand, and has the issue follow its
// branches. A new link without a verb is one of fixes, since a fake branch has no description.
func (s *Store) Link(ctx context.Context, actor uuid.UUID, branch issues.Branch, issueID uuid.UUID, verb issues.Verb) (issues.BranchLink, error) {
	if s.Fail != nil {
		return issues.BranchLink{}, s.Fail
	}
	cur, ok := s.Live[branch.ID]
	if !ok {
		return issues.BranchLink{}, issues.ErrBranchNotFound
	}
	l, ok := linkOf(cur, issueID)
	if ok && !l.Unlinked {
		if verb != "" {
			was := l.Verb
			l.Verb, l.VerbOrigin = verb, issues.VerbOriginHand
			s.put(cur, l)
			if was != verb {
				s.linkEvent(actor, issueID, "issue.branch_linked", cur, issues.EventBranch{Origin: issues.LinkOriginHand, Verb: verb, PreviousVerb: was})
				s.follow(ctx, actor, issueID, cur, issues.BranchVerbChanged)
			}
		}
		return l, nil
	}
	l = issues.BranchLink{IssueID: issueID, Verb: issues.VerbFixes, LinkOrigin: issues.LinkOriginHand, VerbOrigin: issues.VerbOriginText}
	if verb != "" {
		l.Verb, l.VerbOrigin = verb, issues.VerbOriginHand
	}
	s.add(ctx, actor, cur, l)
	return l, nil
}

// Unlink unlinks the branch from the issue by hand, and has the issue follow the branches it has left.
func (s *Store) Unlink(ctx context.Context, actor uuid.UUID, branch issues.Branch, issueID uuid.UUID) error {
	if s.Fail != nil {
		return s.Fail
	}
	cur, ok := s.Live[branch.ID]
	if !ok {
		return issues.ErrBranchNotFound
	}
	l, ok := linkOf(cur, issueID)
	linked := ok && !l.Unlinked
	l.IssueID, l.Unlinked = issueID, true
	s.put(cur, l)
	if linked {
		s.linkEvent(actor, issueID, "issue.branch_unlinked", cur, issues.EventBranch{Origin: issues.LinkOriginHand})
		s.follow(ctx, actor, issueID, cur, issues.BranchUnlinked)
	}
	return nil
}

// put writes the branch's link to l's issue, in place of the one it had.
func (s *Store) put(b issues.Branch, l issues.BranchLink) {
	b.Links = slices.DeleteFunc(slices.Clone(b.Links), func(c issues.BranchLink) bool { return c.IssueID == l.IssueID })
	b.Links = append(b.Links, l)
	s.Live[b.ID] = b
}

// add links the branch as l says, when it has no link to l's issue, linked or unlinked, and starts the issue.
func (s *Store) add(ctx context.Context, actor uuid.UUID, b issues.Branch, l issues.BranchLink) {
	if current, ok := linkOf(b, l.IssueID); ok && (!current.Unlinked || l.LinkOrigin != issues.LinkOriginHand) {
		return // linked already, or unlinked by hand, which only a hand links again
	}
	s.put(b, l)
	s.links++
	s.linkOrder[[2]uuid.UUID{b.ID, l.IssueID}] = s.links
	s.linkEvent(actor, l.IssueID, "issue.branch_linked", b, issues.EventBranch{Origin: l.LinkOrigin, Verb: l.Verb})
	s.follow(ctx, actor, l.IssueID, b, issues.BranchLinked)
}

// DeliverMerges delivers nothing: the fake keeps no environments.
func (s *Store) DeliverMerges(context.Context) (int, error) {
	return 0, s.Fail
}

// stage is the stage of the live branch of id: Active unless Stages holds another.
func (s *Store) stage(id uuid.UUID) issues.Stage {
	if stage, ok := s.Stages[id]; ok {
		return stage
	}
	return issues.StageActive
}

// follow has the issue follow the live branches linked to it, as the database does after what happened to b, and
// records issue.changed naming b when that moves it.
func (s *Store) follow(ctx context.Context, actor, issueID uuid.UUID, b issues.Branch, event issues.CauseEvent) {
	i := slices.IndexFunc(s.Issues, func(i issues.Issue) bool { return i.ID == issueID })
	if i < 0 {
		return
	}
	var branches []issues.FollowedBranch
	for _, live := range s.Live {
		if l, ok := linkOf(live, issueID); ok && !l.Unlinked {
			branches = append(branches, issues.FollowedBranch{Verb: l.Verb, Stage: s.stage(live.ID)})
		}
	}
	from := s.Issues[i].Status
	to := issues.Follow(from, s.Issues[i].StatusOrigin, branches)
	if to == from {
		return
	}
	s.move(i, to, issues.StatusOriginBranches)
	if to.Closed() {
		s.endDrive(ctx, actor, issueID, issues.EndIssueClosed)
	}
	s.Events[issueID] = append(s.Events[issueID], issues.Event{ID: uuid.New(), Kind: "issue.changed",
		Actor:   &issues.Principal{ID: actor, DisplayName: s.Orgs.Names[actor]},
		Changes: []issues.Change{{Field: "status", From: string(from), To: string(to)}}, StatusOrigin: issues.StatusOriginBranches,
		Cause: &issues.EventCause{RepositoryID: b.Repository.ID, RepositorySlug: b.Repository.Slug, Branch: b.Name, Event: event}})
	s.followIssue(actor, s.Issues[i], s.Issues[i].Epic, issues.IssueStatusChanged)
}

// Labels lists the labels of the organization's repositories by name, or those of repoID's alone unless it is nil, as
// far as issueScopeIDs reaches.
func (s *Store) Labels(_ context.Context, orgID uuid.UUID, repoID *uuid.UUID, issueScopeIDs []uuid.UUID) ([]issues.Label, error) {
	var out []issues.Label
	for _, l := range s.Kept {
		if l.OrgID == orgID && (repoID == nil || l.RepoID == *repoID) && s.labelInScopes(l, issueScopeIDs) {
			out = append(out, s.counted(l, issueScopeIDs))
		}
	}
	slices.SortFunc(out, func(a, b issues.Label) int { return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)) })
	return out, nil
}

// labelInScopes reports whether the repository of l is in the scopes of issueScopeIDs, or has an issue that is; nil is
// every one.
func (s *Store) labelInScopes(l issues.Label, issueScopeIDs []uuid.UUID) bool {
	return issueScopeIDs == nil || slices.Contains(issueScopeIDs, l.RepoID) || slices.ContainsFunc(s.Issues, func(i issues.Issue) bool {
		return repoOf(i.Repository) == l.RepoID && slices.Contains(issueScopeIDs, i.ID)
	})
}

// counted is l with how many issues in the scopes of issueScopeIDs carry it, or of all of them for nil.
func (s *Store) counted(l issues.Label, issueScopeIDs []uuid.UUID) issues.Label {
	l.IssueCount = 0
	for _, i := range s.Issues {
		if issueScopeIDs != nil && !inScopes(i, issueScopeIDs) {
			continue
		}
		if slices.ContainsFunc(i.Labels, func(c issues.IssueLabel) bool { return c.ID == l.ID }) {
			l.IssueCount++
		}
	}
	return l
}

// Label finds one of the labels that Labels lists.
func (s *Store) Label(_ context.Context, orgID, labelID uuid.UUID, issueScopeIDs []uuid.UUID) (issues.Label, error) {
	l, ok := s.Kept[labelID]
	if !ok || l.OrgID != orgID || !s.labelInScopes(l, issueScopeIDs) {
		return issues.Label{}, issues.ErrLabelNotFound
	}
	return s.counted(l, issueScopeIDs), nil
}

// LabelsNamedAs finds the repository's labels that have the names of the labels ids, by name.
func (s *Store) LabelsNamedAs(ctx context.Context, orgID, repoID uuid.UUID, ids []uuid.UUID) ([]issues.IssueLabel, error) {
	var namesakeIDs []uuid.UUID
	for _, l := range s.Kept {
		if l.RepoID == repoID && slices.ContainsFunc(ids, func(id uuid.UUID) bool { return strings.EqualFold(s.Kept[id].Name, l.Name) }) {
			namesakeIDs = append(namesakeIDs, l.ID)
		}
	}
	return s.LabelsOf(ctx, orgID, repoID, namesakeIDs)
}

// LabelsOf finds those of ids that are the repository's labels, by name.
func (s *Store) LabelsOf(_ context.Context, orgID, repoID uuid.UUID, ids []uuid.UUID) ([]issues.IssueLabel, error) {
	var out []issues.IssueLabel
	for _, id := range ids {
		if l, ok := s.Kept[id]; ok && l.OrgID == orgID && l.RepoID == repoID {
			out = append(out, issues.IssueLabel{ID: l.ID, Name: l.Name, Color: l.Color})
		}
	}
	slices.SortFunc(out, func(a, b issues.IssueLabel) int {
		return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	return out, nil
}

// taken reports whether another of the repository's labels than id is named name, whatever their case.
func (s *Store) taken(repoID, id uuid.UUID, name string) bool {
	for _, l := range s.Kept {
		if l.RepoID == repoID && l.ID != id && strings.EqualFold(l.Name, name) {
			return true
		}
	}
	return false
}

// CreateLabel records the label.
func (s *Store) CreateLabel(_ context.Context, _ uuid.UUID, label issues.Label) (issues.Label, error) {
	if s.Fail != nil {
		return issues.Label{}, s.Fail
	}
	if s.taken(label.RepoID, label.ID, label.Name) {
		return issues.Label{}, issues.ErrLabelTaken
	}
	s.Kept[label.ID] = label
	return label, nil
}

// UpdateLabel writes the label over the one at version, and counts a change on its issues when its name or colour
// changes.
func (s *Store) UpdateLabel(_ context.Context, _ uuid.UUID, label issues.Label, version int64) (issues.Label, error) {
	if s.Fail != nil {
		return issues.Label{}, s.Fail
	}
	cur, ok := s.Kept[label.ID]
	switch {
	case !ok:
		return issues.Label{}, issues.ErrLabelNotFound
	case cur.Version != version:
		return issues.Label{}, issues.ErrLabelChanged
	case s.taken(label.RepoID, label.ID, label.Name):
		return issues.Label{}, issues.ErrLabelTaken
	}
	label.Version = version + 1
	s.Kept[label.ID] = label
	if cur.Name != label.Name || cur.Color != label.Color {
		s.renew(label.ID)
	}
	return label, nil
}

// DeleteLabel deletes the label at version, which takes it off its issues.
func (s *Store) DeleteLabel(_ context.Context, _ uuid.UUID, label issues.Label, version int64) error {
	if s.Fail != nil {
		return s.Fail
	}
	cur, ok := s.Kept[label.ID]
	switch {
	case !ok:
		return issues.ErrLabelNotFound
	case cur.Version != version:
		return issues.ErrLabelChanged
	}
	s.renew(label.ID)
	delete(s.Kept, label.ID)
	for i := range s.Issues {
		s.Issues[i].Labels = slices.DeleteFunc(s.Issues[i].Labels, func(l issues.IssueLabel) bool { return l.ID == label.ID })
	}
	return nil
}

// renew counts a change on the issues that carry the label.
func (s *Store) renew(labelID uuid.UUID) {
	for i := range s.Issues {
		if slices.ContainsFunc(s.Issues[i].Labels, func(l issues.IssueLabel) bool { return l.ID == labelID }) {
			s.Issues[i].Version++
		}
	}
}
