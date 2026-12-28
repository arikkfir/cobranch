package demo

import (
	"cobranch.dev/internal/adapters/blob"
	"cobranch.dev/internal/adapters/gitinternal"
	"cobranch.dev/internal/adapters/markdown"
	"cobranch.dev/internal/adapters/models"
	"cobranch.dev/internal/adapters/postgres"
	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/artifacts"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/deliverer"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/mirrors"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/repos"
	"cobranch.dev/internal/services/reviewers"
	"cobranch.dev/internal/services/secrets"
	"cobranch.dev/internal/services/webhooks"
)

// services are the domain's services the story goes through, wired as the API servers wire them but for the limits,
// which hold back no demo, and the live updates, which nobody follows.
type services struct {
	sessions  *auth.Service
	orgs      *orgs.Service
	repos     *repos.Service
	code      *code.Service
	issues    *issues.Service
	chats     *chats.Service
	agents    *agents.Service
	artifacts *artifacts.Service
	secrets   *secrets.Service
	reviewers *reviewers.Service
	webhooks  *webhooks.Service
	mirrors   *mirrors.Service
	pushes    *git.Service
}

// stores are the stores the story reaches where no service does what a worker would: a person's sign-up without a
// provider, and the start and the end of runs, deliveries and tasks.
type stores struct {
	demo       *postgres.DemoStore
	accounts   *postgres.AuthStore
	icons      *postgres.CodeStore
	runs       *postgres.RunStore
	deliveries *postgres.DeliveryStore
	tasks      *postgres.TaskPodStore
}

// newStores returns the stores over cfg's database.
func newStores(cfg Config) stores {
	return stores{demo: postgres.NewDemoStore(cfg.Pool), accounts: postgres.NewAuthStore(cfg.Pool), icons: postgres.NewCodeStore(cfg.Pool),
		runs: postgres.NewRunStore(cfg.Pool), deliveries: postgres.NewDeliveryStore(cfg.Pool, deliverer.Backoff{}), tasks: postgres.NewTaskPodStore(cfg.Pool)}
}

// newServices wires the services over cfg's database, with the story's clock, reading repositories through objects.
func newServices(cfg Config, clock *clock, objects *gitinternal.Client) services {
	orgStore := postgres.NewOrgStore(cfg.Pool)
	authorizer := auth.NewAuthorizer(orgStore)
	renderer := markdown.New(nil, nil).WithReferences(postgres.NewReferenceStore(cfg.Pool))
	agentStore, chatStore, gitStore := postgres.NewAgentStore(cfg.Pool), postgres.NewChatStore(cfg.Pool), postgres.NewGitStore(cfg.Pool)
	s := services{
		sessions:  auth.NewService(postgres.NewAuthStore(cfg.Pool), nil, auth.Settings{Seed: true}),
		orgs:      orgs.NewService(orgStore, authorizer),
		repos:     repos.NewService(postgres.NewRepoStore(cfg.Pool), authorizer),
		code:      code.NewService(postgres.NewCodeStore(cfg.Pool), objects, renderer, authorizer),
		agents:    agents.NewService(agentStore, authorizer).WithProviders(models.Providers()...).WithMarkdown(renderer),
		artifacts: artifacts.NewService(postgres.NewArtifactStore(cfg.Pool), authorizer, renderer).WithFiles(blob.Files{Bucket: cfg.Bucket}),
		secrets:   secrets.NewService(postgres.NewSecretStore(cfg.Pool), authorizer, cfg.Sealer),
		reviewers: reviewers.NewService(postgres.NewReviewerStore(cfg.Pool), authorizer),
		webhooks:  webhooks.NewService(postgres.NewWebhookStore(cfg.Pool), authorizer, cfg.Sealer),
		mirrors:   mirrors.NewService(postgres.NewMirrorStore(cfg.Pool), authorizer),
		pushes:    git.NewService(gitStore).WithArchiving(gitStore),
	}
	s.issues = issues.NewService(postgres.NewIssueStore(cfg.Pool), renderer, authorizer).WithAgents(s.agents, agentStore, chatStore).WithFiles(s.artifacts)
	s.chats = chats.NewService(chatStore, nil, renderer, authorizer).WithLines(s.code).WithAgents(s.agents, agentStore)
	s.repos.WithIssues(s.issues)
	s.sessions.OfferOAuth(plannerDocument{}, authorizer, auth.OAuthSettings{})
	s.sessions.SetClock(clock.now)
	s.orgs.SetClock(clock.now)
	s.repos.SetClock(clock.now)
	s.issues.SetClock(clock.now)
	return s
}
