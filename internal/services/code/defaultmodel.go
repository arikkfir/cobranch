package code

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
)

// DefaultModel is an organization's default model, which Cobranch asks for work of its own: its provider and name, the
// secret that holds its provider's key, uuid.Nil once that secret is deleted, and its prices in the catalog, nil when
// the catalog lacks them.
type DefaultModel struct {
	Provider string
	Model    string
	SecretID uuid.UUID
	Prices   []byte
}

// String is the model as IconFound.PickedBy and OverviewDue.Model name it: provider/model.
func (m DefaultModel) String() string { return m.Provider + "/" + m.Model }

// SpendPurpose is what Cobranch asked an organization's default model for.
type SpendPurpose string

// What Cobranch asks an organization's default model for: a repository's icon, and its overview.
const (
	SpendOnIcon     SpendPurpose = "icon"
	SpendOnOverview SpendPurpose = "overview"
)

// DefaultModelStore finds the organizations' default models, and records what Cobranch's own calls of them cost.
type DefaultModelStore interface {
	// DefaultModel finds the organization's default model, with the secret that holds its provider's key and its
	// prices; false when the organization has none that counts: one of a provider it has, which the catalog lists.
	DefaultModel(ctx context.Context, orgID uuid.UUID) (DefaultModel, bool, error)
	// RecordRepositorySpend records what a call of the organization's model about its repository read, wrote and cost.
	RecordRepositorySpend(ctx context.Context, spend RepositorySpend) error
}

// RepositorySpend is a call that Cobranch made of an organization's default model about one of its repositories: what it
// was for, and what it read, wrote and cost.
type RepositorySpend struct {
	OrgID   uuid.UUID
	RepoID  uuid.UUID
	Purpose SpendPurpose
	Model   DefaultModel
	Usage   agents.Usage
	Cost    agents.USD
}

// SecretOpener opens an organization's secret for Cobranch's own use, such as its provider's key: secrets.Service.
type SecretOpener interface {
	// Open opens the value of the secret id. It checks no permission.
	Open(ctx context.Context, id uuid.UUID) ([]byte, error)
}

// ModelAsker asks an organization's model for one answer, for Cobranch's own use: the models adapter.
type ModelAsker interface {
	// Ask asks the model of provider, with its provider's key, for its answer to prompt under system: its text, and
	// what the call read and wrote, which a call that fails may have paid for too. A provider that refuses the key is
	// agents.ErrKeyRefused.
	Ask(ctx context.Context, provider, model string, key []byte, system, prompt string) (string, agents.Usage, error)
}

// Why an organization's default model answered nothing.
var (
	errModelKeyMissing = errors.New("the model's provider has no key that opens")
	errModelFailed     = errors.New("the model answered nothing")
)

// modelQuestion is what askDefaultModel asks, about a repository of an organization.
type modelQuestion struct {
	orgID, repoID  uuid.UUID
	purpose        SpendPurpose
	system, prompt string
}

// modelAnswer is a model's answer, and what it read and wrote for it.
type modelAnswer struct {
	text  string
	model DefaultModel
	usage agents.Usage
}

// askDefaultModel asks the organization's default model q, and records what the call cost whenever the provider said,
// also when it failed: the answer then holds the call's usage. A provider without a key that opens is
// errModelKeyMissing, and a call that got no answer errModelFailed.
func (s *Service) askDefaultModel(ctx context.Context, q modelQuestion) (modelAnswer, error) {
	m, ok, err := s.store.DefaultModel(ctx, q.orgID)
	switch {
	case err != nil:
		return modelAnswer{}, fmt.Errorf("finding the organization's default model: %w", err)
	case !ok:
		return modelAnswer{}, errors.New("the organization has no default model with its provider")
	case m.SecretID == uuid.Nil:
		return modelAnswer{}, fmt.Errorf("asking %s: %w", m, errModelKeyMissing)
	}
	key, err := s.modelKeys.Open(ctx, m.SecretID)
	if err != nil {
		return modelAnswer{}, fmt.Errorf("opening the key of the organization's %s provider: %w: %w", m.Provider, errModelKeyMissing, err)
	}
	text, usage, askErr := s.models.Ask(ctx, m.Provider, m.Model, key, q.system, q.prompt)
	if askErr != nil {
		askErr = fmt.Errorf("asking %s: %w: %w", m, errModelFailed, askErr)
	}
	answer := modelAnswer{text: text, model: m, usage: usage}
	if usage.InputTokens+usage.OutputTokens == 0 {
		return answer, askErr
	}
	// What was spent is recorded though ctx ended while the model answered.
	if err := s.recordRepositorySpend(context.WithoutCancel(ctx), q, m, usage); err != nil {
		return modelAnswer{}, errors.Join(askErr, err)
	}
	return answer, askErr
}

// recordRepositorySpend records what the call of m that asked q cost, at the catalog's prices; nothing but its tokens
// when the catalog lacks them.
func (s *Service) recordRepositorySpend(ctx context.Context, q modelQuestion, m DefaultModel, u agents.Usage) error {
	var cost agents.USD
	if m.Prices != nil {
		prices, err := agents.ParsePrices(m.Prices)
		if err != nil {
			return fmt.Errorf("reading the prices of %s: %w", m, err)
		}
		cost = max(prices.Cost(m.Provider, u, time.Now()), 0)
	}
	err := s.store.RecordRepositorySpend(ctx, RepositorySpend{OrgID: q.orgID, RepoID: q.repoID, Purpose: q.purpose, Model: m, Usage: u, Cost: cost})
	if err != nil {
		return fmt.Errorf("recording what the call of %s cost: %w", m, err)
	}
	return nil
}
