package overview_test

import (
	"context"
	"errors"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/limits"
	"cobranch.dev/internal/services/live/livetest"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/overview"
	"cobranch.dev/internal/services/publication"
	"cobranch.dev/internal/services/repos"
	"cobranch.dev/internal/services/reviewers"
)

// fixedLimits are the limits of every organization.
type fixedLimits limits.Limits

func (l *fixedLimits) Organization(context.Context, uuid.UUID) (limits.Limits, error) {
	return limits.Limits(*l), nil
}

// fillSettings gives the fixture's organization settings that hold something in every part, and answers what they hold.
func (f *fixture) fillSettings() overview.SettingsCounts {
	invitationCount, joinRequestCount := int64(2), int64(1)
	counts := overview.SettingsCounts{
		Members:       overview.MembersSummary{MemberCount: 6, InvitationCount: &invitationCount, JoinRequestCount: &joinRequestCount},
		Roles:         overview.RolesSummary{RoleCount: 5, OwnRoleCount: 1},
		APIKeys:       overview.APIKeysSummary{APIKeyCount: 3, UnusedAPIKeyCount: 1},
		ConnectedApps: overview.ConnectedAppsSummary{AppCount: 2},
		Secrets:       overview.SecretsSummary{SecretCount: 9},
		Webhooks:      overview.WebhooksSummary{WebhookCount: 2, FailingWebhookCount: 1},
		Agents:        overview.AgentsSummary{AgentCount: 4},
		Reviewers:     overview.ReviewersSummary{ReviewerCount: 2, RequiredReviewerCount: 1},
		Models:        overview.ModelsSummary{ProviderCount: 2, BrokenProviderCount: 1, UsedModelCount: 3},
	}
	f.store.Settings[f.org] = counts
	return counts
}

// openedParts names the parts of s that a viewer without their permission doesn't get.
func openedParts(s overview.SettingsSummary) []string {
	var opened []string
	for _, part := range []struct {
		name     string
		isOpened bool
	}{{"invitations", s.Members.InvitationCount != nil}, {"requests", s.Members.JoinRequestCount != nil}, {"API keys", s.APIKeys != nil}, {"apps", s.ConnectedApps != nil},
		{"secrets", s.Secrets != nil}, {"webhooks", s.Webhooks != nil}, {"publication", s.Publication != nil}} {
		if part.isOpened {
			opened = append(opened, part.name)
		}
	}
	return opened
}

// TestSettingsSummary checks that a viewer gets the parts of the settings they may open and no trace of the others,
// and that whoever can't read the organization gets nothing.
func TestSettingsSummary(t *testing.T) {
	t.Parallel()
	boom := errors.New("boom")
	tests := []struct {
		name        string
		permissions []string
		fail        error
		wantOpened  []string
		wantErr     error
	}{
		{name: "a member", permissions: []string{"org.view", "org.read"}},
		{name: "who manages members", permissions: []string{"org.read", "org.members.manage"}, wantOpened: []string{"invitations", "requests"}},
		{name: "who manages API keys", permissions: []string{"org.read", "org.principals.manage"}, wantOpened: []string{"API keys", "apps"}},
		{name: "who manages secrets", permissions: []string{"org.read", "secrets.manage"}, wantOpened: []string{"secrets"}},
		{name: "who manages webhooks", permissions: []string{"org.read", "webhooks.manage"}, wantOpened: []string{"webhooks"}},
		{name: "who manages the organization", permissions: []string{"org.read", "org.manage"}, wantOpened: []string{"publication"}},
		{name: "a visitor", permissions: []string{"org.view"}, wantErr: orgs.ErrNotFound},
		{name: "nobody of the organization's", wantErr: orgs.ErrNotFound},
		{name: "the store failing", permissions: []string{"org.read"}, fail: boom, wantErr: boom},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newFixture(t)
			counts := f.fillSettings()
			f.store.Fail = tt.fail
			role := orgs.Role{ID: uuid.New(), Name: "Keeper", Permissions: tt.permissions}
			f.grants.RoleList = append(f.grants.RoleList, role)
			f.grants.Grant(f.nia.ID, role.ID, auth.ScopeOrganization, f.org)
			got, err := f.service.SettingsSummary(context.Background(), f.nia, f.org)
			if !errors.Is(err, tt.wantErr) {
				t.Fatalf("SettingsSummary() error = %v, want %v", err, tt.wantErr)
			}
			if tt.wantErr != nil {
				return
			}
			if opened := openedParts(got); !slices.Equal(opened, tt.wantOpened) {
				t.Errorf("SettingsSummary() opens %v, want %v", opened, tt.wantOpened)
			}
			if got.Members.MemberCount != 6 || got.Roles != counts.Roles || got.Agents != counts.Agents || got.Reviewers != counts.Reviewers || got.Models != counts.Models {
				t.Errorf("SettingsSummary() = %+v, want what %+v holds of what every member opens", got, counts)
			}
		})
	}
}

// TestSettingsSummaryCounts checks that whoever manages everything gets every count as the store has it.
func TestSettingsSummaryCounts(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	counts := f.fillSettings()
	got, err := f.service.SettingsSummary(context.Background(), f.ona, f.org)
	if err != nil {
		t.Fatalf("SettingsSummary() error = %v", err)
	}
	if opened := openedParts(got); len(opened) != 7 {
		t.Fatalf("SettingsSummary() opens %v to an owner, want every part", opened)
	}
	if *got.Members.InvitationCount != 2 || *got.Members.JoinRequestCount != 1 || *got.APIKeys != counts.APIKeys || *got.ConnectedApps != counts.ConnectedApps ||
		*got.Secrets != counts.Secrets || *got.Webhooks != counts.Webhooks || got.Models != counts.Models {
		t.Errorf("SettingsSummary() = %+v, want %+v", got, counts)
	}
	if got.Publication.NewestCheck != nil || got.NearestLimit != nil {
		t.Errorf("SettingsSummary() has check %+v and limit %+v, want neither before the first check and without limits", got.Publication.NewestCheck, got.NearestLimit)
	}
}

// fillRepositorySettings gives website what its settings sum up: a policy that archives its merged branches at once, Max,
// Gus, Ona and an agent who reach it, style, which it declares its reviewer, a required reviewer of the organization's,
// and its publication check.
func (f *fixture) fillRepositorySettings(counts overview.RepositorySettingsCounts, check publication.Check) {
	policy := code.DefaultArchivePolicy()
	f.branches.Policies = map[uuid.UUID]*code.ArchivePolicy{f.website: &policy}
	agentID := uuid.New()
	f.grants.AgentOrgs[agentID] = f.org
	f.grants.Grant(agentID, auth.RoleDeveloper, auth.ScopeRepository, f.website)
	f.repoStore.Repos[f.website] = repos.Repository{ID: f.website, OrgID: f.org, Slug: "website"}
	f.reviewerStore.Declared[f.website] = []reviewers.Declared{{Agent: "style"}}
	f.reviewerStore.Add(reviewers.Reviewer{ID: uuid.New(), OrgID: f.org, Required: true, Rules: reviewers.Rules{Repositories: []string{"**"}}})
	check.OrgID, check.RepoID = f.org, f.website
	f.checkStore.Add(check)
	f.store.RepositorySettings[f.website] = counts
}

// newestCheckID is the check that a summary's publication names, uuid.Nil without one.
func newestCheckID(summary *overview.PublicationSummary) uuid.UUID {
	if summary == nil || summary.NewestCheck == nil {
		return uuid.Nil
	}
	return summary.NewestCheck.ID
}

// TestRepositorySettingsSummary checks that a viewer gets the parts of a repository's settings they may open and no trace
// of the others, and that whoever doesn't read the repository on their own gets nothing.
func TestRepositorySettingsSummary(t *testing.T) {
	t.Parallel()
	boom := errors.New("boom")
	counts := overview.RepositorySettingsCounts{Secrets: overview.SecretsSummary{SecretCount: 3}, Webhooks: overview.WebhooksSummary{WebhookCount: 2, FailingWebhookCount: 1},
		Mirrors: overview.MirrorsSummary{MirrorCount: 4, WaitingMirrorCount: 1, FailingMirrorCount: 2}}
	check := publication.Check{ID: uuid.New(), State: publication.StateDone}
	tests := []struct {
		name        string
		permissions []string
		public      bool
		fail        error
		want        overview.RepositorySettingsSummary
		wantCheckID uuid.UUID
		wantErr     error
	}{
		{name: "who reads it", permissions: []string{"repo.read"}},
		{name: "who manages its secrets", permissions: []string{"repo.read", "secrets.manage"}, want: overview.RepositorySettingsSummary{Secrets: &counts.Secrets}},
		{name: "who manages its webhooks", permissions: []string{"repo.read", "webhooks.manage"}, want: overview.RepositorySettingsSummary{Webhooks: &counts.Webhooks}},
		{name: "who manages it", permissions: []string{"repo.read", "repo.manage"}, wantCheckID: check.ID},
		{name: "a visitor of a public one", public: true, wantErr: auth.ErrForbidden},
		{name: "somebody who can't see it", wantErr: repos.ErrNotFound},
		{name: "the store failing", permissions: []string{"repo.read"}, fail: boom, wantErr: boom},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newFixture(t)
			f.fillRepositorySettings(counts, check)
			if tt.permissions != nil {
				role := orgs.Role{ID: uuid.New(), Name: "Keeper", Permissions: tt.permissions}
				f.grants.RoleList = append(f.grants.RoleList, role)
				f.grants.Grant(f.nia.ID, role.ID, auth.ScopeRepository, f.website)
			}
			if tt.public {
				f.publish(f.website)
			}
			f.store.Fail = tt.fail
			got, err := f.service.RepositorySettingsSummary(context.Background(), f.nia, f.org, f.website)
			if !errors.Is(err, tt.wantErr) {
				t.Fatalf("RepositorySettingsSummary() error = %v, want %v", err, tt.wantErr)
			}
			if tt.wantErr != nil {
				return
			}
			want := tt.want
			want.ArchivePolicy, want.Access, want.Mirrors = f.branches.Policies[f.website], overview.AccessSummary{MemberCount: 4, AgentCount: 1}, counts.Mirrors
			want.Reviewers = overview.ReviewersSummary{ReviewerCount: 2, RequiredReviewerCount: 1}
			if checkID := newestCheckID(got.Publication); checkID != tt.wantCheckID {
				t.Errorf("RepositorySettingsSummary() has check %v, want %v", checkID, tt.wantCheckID)
			}
			got.Publication = nil
			if !reflect.DeepEqual(got, want) {
				t.Errorf("RepositorySettingsSummary() = %+v, want %+v", got, want)
			}
		})
	}
}

// TestSettingsSummaryNearestLimit checks which of an organization's limits its settings name: the one it has used the
// largest share of.
func TestSettingsSummaryNearestLimit(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name   string
		limits limits.Limits
		want   *overview.NearestLimit
	}{
		{name: "none that caps anything"},
		{name: "the only one", limits: limits.Limits{RepositoriesPerOrganization: 20},
			want: &overview.NearestLimit{Resource: overview.LimitedRepositories, Quota: limits.Quota{Used: 2, Limit: 20}}},
		{name: "the fullest of several", limits: limits.Limits{RepositoriesPerOrganization: 20, GitDataPerOrganization: 1000, ArtifactsPerOrganization: 1000},
			want: &overview.NearestLimit{Resource: overview.LimitedGitData, Quota: limits.Quota{Used: 610, Limit: 1000}}},
		{name: "one that is exceeded", limits: limits.Limits{GitDataPerOrganization: 1000, ArtifactsPerOrganization: 10, RunArtifactsPerOrganization: 40},
			want: &overview.NearestLimit{Resource: overview.LimitedArtifacts, Quota: limits.Quota{Used: 30, Limit: 10}}},
		{name: "what the runs kept", limits: limits.Limits{RunArtifactsPerOrganization: 40},
			want: &overview.NearestLimit{Resource: overview.LimitedRunArtifacts, Quota: limits.Quota{Used: 20, Limit: 40}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newFixture(t)
			f.limits = fixedLimits(tt.limits)
			for _, id := range []uuid.UUID{f.website, f.secret} {
				f.repoStore.Repos[id] = repos.Repository{ID: id, OrgID: f.org}
				f.repoStore.GitData[id] = 305
			}
			f.repoStore.ArtifactBytes = map[uuid.UUID]int64{f.org: 30}
			f.repoStore.RunArtifacts = map[uuid.UUID]int64{f.org: 20}
			got, err := f.service.SettingsSummary(context.Background(), f.max, f.org)
			if err != nil {
				t.Fatalf("SettingsSummary() error = %v", err)
			}
			if (got.NearestLimit == nil) != (tt.want == nil) || got.NearestLimit != nil && *got.NearestLimit != *tt.want {
				t.Errorf("SettingsSummary().NearestLimit = %+v, want %+v", got.NearestLimit, tt.want)
			}
		})
	}
}

// TestFollowSettingsSummary checks that a follower of the settings hears of the newest check of the organization, and
// that an outsider can't follow them.
func TestFollowSettingsSummary(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f := newFixture(t)
	notifier := &livetest.Notifier{}
	f.service.WithNotifier(notifier)
	if _, err := f.service.FollowSettingsSummary(ctx, f.nia, f.org); !errors.Is(err, orgs.ErrNotFound) {
		t.Errorf("an outsider follows them: %v; want %v", err, orgs.ErrNotFound)
	}
	add := func(id, repoID uuid.UUID, state publication.State) {
		f.checkStore.Now = f.checkStore.Now.Add(time.Minute)
		f.checkStore.Add(publication.Check{ID: id, OrgID: f.org, RepoID: repoID, State: state})
	}
	first, second := uuid.New(), uuid.New()
	add(first, uuid.Nil, publication.StateDone)
	add(uuid.New(), f.website, publication.StateFailed)
	summaries, err := f.service.FollowSettingsSummary(ctx, f.ona, f.org)
	if err != nil {
		t.Fatal(err)
	}
	next := func() uuid.UUID {
		t.Helper()
		select {
		case s := <-summaries:
			return s.Publication.NewestCheck.ID
		case <-time.After(5 * time.Second):
			t.Fatal("the follower sent nothing")
			return uuid.Nil
		}
	}
	if got := next(); got != first {
		t.Errorf("first = check %s; want %s, the organization's own", got, first)
	}
	add(second, uuid.Nil, publication.StatePending)
	notifier.Wake(f.org)
	if got := next(); got != second {
		t.Errorf("after another check began = %s; want %s", got, second)
	}
}
