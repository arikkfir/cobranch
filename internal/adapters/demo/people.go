package demo

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/reviewers"
	"cobranch.dev/internal/services/secrets"
)

// The demo users, by the subjects of their seed identities, which are their usernames too: the owner of the
// organization, two of its members, and someone who asks to join it.
const (
	rosa = "rosa"
	theo = "theo"
	ines = "ines"
	sam  = "sam"
)

// The model the organization's agents run on.
const (
	modelProvider = "anthropic"
	model         = "claude-opus-5-5"
)

// browser is where people sign in from, at an address of the range documentation uses.
var browser = auth.Client{UserAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15",
	IP: "203.0.113.24"}

// signUp signs up demo user subject, whose identity the sign-in page of a demo installation offers, and signs them in.
func (s *story) signUp(ctx context.Context, subject, name string, grants ...auth.Grant) error {
	id, err := uuid.NewV7()
	if err != nil {
		return fmt.Errorf("making an ID: %w", err)
	}
	email := subject + "@orchard.example"
	if err := s.accounts.SignUp(ctx, auth.SignUp{Principal: auth.Principal{ID: id, Kind: auth.KindUser, DisplayName: name, Username: subject},
		Identity: auth.Identity{Issuer: auth.SeedIssuer, Subject: subject, UserID: id, Email: email, EmailVerified: true, Name: name, LastSignInAt: s.clock.at},
		Grants:   grants}); err != nil {
		return fmt.Errorf("signing %s up: %w", subject, err)
	}
	session, err := s.sessions.SignInSeeded(ctx, subject, "/", browser)
	if err != nil {
		return fmt.Errorf("signing %s in: %w", subject, err)
	}
	person, err := s.signedIn(ctx, session.SessionToken)
	if err != nil {
		return err
	}
	s.people[subject] = &person
	return nil
}

// foundOrganization has Rosa found Orchard and its people join it.
func (s *story) foundOrganization(ctx context.Context) error {
	if err := s.signUp(ctx, rosa, "Rosa Ruiz", auth.Grant{RoleID: auth.RoleInstallationUser, Source: auth.SourceSelfServe}); err != nil {
		return err
	}
	owner := s.people[rosa].User
	org, err := s.orgs.Create(ctx, owner, "orchard", "Orchard")
	for number := 2; errors.Is(err, orgs.ErrSlugTaken); number++ { // someone's own Orchard
		org, err = s.orgs.Create(ctx, owner, fmt.Sprintf("orchard-%d", number), "Orchard")
	}
	if err != nil {
		return fmt.Errorf("creating the organization: %w", err)
	}
	if s.org, err = s.orgs.Update(ctx, owner, org.ID, org.Version, orgs.Settings{Slug: org.Slug, Name: org.Name, MembershipRoleID: auth.RoleMember,
		AcceptsJoinRequests: true, IssueKey: "ORCH"}); err != nil {
		return fmt.Errorf("setting the organization up: %w", err)
	}
	if _, err := s.orgs.CreateRole(ctx, owner, org.ID, orgs.RoleInput{Name: "Packer", Description: "Reads the shop's code and issues, for whoever packs the boxes",
		Permissions: []string{"org.read", "repo.read", "issues.read"}}); err != nil {
		return fmt.Errorf("creating role Packer: %w", err)
	}
	for _, member := range []struct{ subject, name string }{{theo, "Theo Tan"}, {ines, "Ines Ito"}} {
		subject := member.subject
		if err := s.signUp(ctx, subject, member.name); err != nil {
			return err
		}
		invitation, err := s.orgs.Invite(ctx, owner, org.ID, s.people[subject].email(), auth.RoleMember)
		if err != nil {
			return fmt.Errorf("inviting %s: %w", subject, err)
		}
		if _, err := s.orgs.AcceptInvitation(ctx, s.people[subject].User, invitation.ID); err != nil {
			return fmt.Errorf("having %s accept: %w", subject, err)
		}
	}
	return nil
}

// repositoryLabel names a label: two repositories may each have one of a name.
type repositoryLabel struct {
	repoID uuid.UUID
	name   string
}

// labelIDs are the IDs of a repository's labels of those names.
func (s *story) labelIDs(repoID uuid.UUID, names ...string) []uuid.UUID {
	labelIDs := make([]uuid.UUID, 0, len(names))
	for _, name := range names {
		labelIDs = append(labelIDs, s.labels[repositoryLabel{repoID: repoID, name: name}])
	}
	return labelIDs
}

// nameLabels makes the labels the shop's issues carry beside the built-in ones. An issue takes its repository's labels.
func (s *story) nameLabels(ctx context.Context) error {
	owner := s.people[rosa].User
	for _, in := range []issues.LabelInput{
		{RepositoryID: s.storefront.ID, Name: "Checkout", Color: issues.ColorBlue, Description: "Between a full basket and a paid order"},
		{RepositoryID: s.storefront.ID, Name: "Packing", Color: issues.ColorGreen, Description: "What the people at the bench see"},
		{RepositoryID: s.handbook.ID, Name: "Packing", Color: issues.ColorGreen, Description: "What the people at the bench do"},
	} {
		if _, err := s.issues.CreateLabel(ctx, owner, s.org.ID, in); err != nil {
			return fmt.Errorf("creating label %s: %w", in.Name, err)
		}
	}
	labels, err := s.issues.Labels(ctx, owner, s.org.ID, nil)
	if err != nil {
		return fmt.Errorf("listing the labels: %w", err)
	}
	s.labels = map[repositoryLabel]uuid.UUID{}
	for _, l := range labels {
		s.labels[repositoryLabel{repoID: l.RepoID, name: l.Name}] = l.ID
	}
	return nil
}

// hireAgents has Rosa add a model provider and the two agents that work with it: Builder, who writes code, and Critic,
// who reviews every branch of the storefront.
func (s *story) hireAgents(ctx context.Context) error {
	owner := s.people[rosa].User
	key, err := s.secrets.Create(ctx, owner, s.org.ID, uuid.Nil, secrets.Input{Name: "anthropic-key", Value: "a demo, which calls no model"})
	if err != nil {
		return fmt.Errorf("keeping the provider's key: %w", err)
	}
	if _, _, err := s.agents.SetModelProvider(ctx, owner, s.org.ID, modelProvider, key.ID, agents.NoVersion); err != nil {
		return fmt.Errorf("adding the model provider: %w", err)
	}
	builder, err := s.hire(ctx, agents.Input{Name: "Builder", Description: "Plans and writes changes to the shop",
		Instructions: "Keep the page free of frameworks. Write a test for what you change, and run npm test before you push.",
		Grants:       []agents.Grant{{RoleID: auth.RoleDeveloper, RepoID: s.storefront.ID}}})
	if err != nil {
		return err
	}
	critic, err := s.hire(ctx, agents.Input{Name: "Critic", Description: "Reviews every branch before a person does",
		Instructions: "Say what breaks for a customer first. Leave style to the formatter.",
		Grants:       []agents.Grant{{RoleID: auth.RoleOrgAutomation}}})
	if err != nil {
		return err
	}
	s.builder, s.critic = builder.ID, critic.ID
	_, err = s.reviewers.Create(ctx, owner, s.org.ID, reviewers.Input{Agent: critic.Username, Rules: reviewers.Rules{Repositories: []string{s.storefront.Slug},
		Branches: []string{"**", "!main"}, Paths: []string{"**"}, Instructions: strings.TrimSpace(`
Read the change as a customer would meet it, and check that its tests fail without it.`)}})
	return wrap("having Critic review the storefront", err)
}

// hire has Rosa add an agent, which runs on the organization's model.
func (s *story) hire(ctx context.Context, in agents.Input) (agents.Agent, error) {
	owner := s.people[rosa].User
	agent, err := s.agents.CreateAgent(ctx, owner, s.org.ID, in)
	if err != nil {
		return agents.Agent{}, fmt.Errorf("creating agent %s: %w", in.Name, err)
	}
	_, err = s.agents.SetModel(ctx, owner, s.org.ID, agent.ID, modelProvider, model, agents.AnyVersion)
	return agent, wrap("putting agent "+in.Name+" on its model", err)
}
