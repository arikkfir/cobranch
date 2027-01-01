package demo

import (
	"context"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/blob"
	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/artifacts"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/jobs"
)

// reader reads what the seeding left as Rosa does, whose sign-in the sign-in page offers, through the services that the
// Console's screens are read through.
type reader struct {
	services
	viewer              auth.User
	orgID, storefrontID uuid.UUID
}

// newReader signs Rosa in on the installation of cfg.
func newReader(t *testing.T, cfg Config) (context.Context, reader) {
	t.Helper()
	r := reader{services: newServices(cfg, &clock{at: time.Now()}, nil)}
	r.code.WithRunLogs(blob.Logs{Bucket: cfg.Bucket}, nil, 1<<20)
	session, err := r.sessions.SignInSeeded(t.Context(), rosa, "/", browser)
	if err != nil {
		t.Fatal(err)
	}
	who, err := r.sessions.Authenticate(t.Context(), session.SessionToken)
	if err != nil {
		t.Fatal(err)
	}
	r.viewer = who.User
	memberships, err := r.orgs.Memberships(t.Context(), r.viewer)
	if err != nil || len(memberships) != 1 {
		t.Fatalf("Rosa is in %v, %v, want Orchard alone", memberships, err)
	}
	r.orgID = memberships[0].ID
	repositories, err := r.repos.List(t.Context(), r.viewer, r.orgID)
	if err != nil {
		t.Fatal(err)
	}
	for _, repo := range repositories {
		if repo.Slug == "storefront" {
			r.storefrontID = repo.ID
		}
	}
	return auth.WithViewer(t.Context(), who), r
}

// testScreens fails the test for each kind of data that Rosa finds none of.
func testScreens(t *testing.T, cfg Config) {
	ctx, r := newReader(t, cfg)
	v := r.viewer
	for _, tt := range []struct {
		name string
		find func() (int, error)
	}{
		{"runs that passed", func() (int, error) { return r.runs(ctx, jobs.StateSucceeded) }},
		{"runs that failed", func() (int, error) { return r.runs(ctx, jobs.StateFailed) }},
		{"the log of a run that failed", func() (int, error) { return r.runLog(ctx) }},
		{"deliveries that succeeded", func() (int, error) { return r.deliveries(ctx, code.DeliverySucceeded) }},
		{"deliveries that failed", func() (int, error) { return r.deliveries(ctx, code.DeliveryFailed) }},
		{"the logs of a delivery", func() (int, error) { return count(r.code.DeliveryLogs(ctx, v, r.storefrontID, 1, code.LineRange{})) }},
		{"branches that wait for their merge", func() (int, error) {
			branches, err := r.code.Branches(ctx, v, r.storefrontID)
			return count(slices.DeleteFunc(branches, func(b code.Branch) bool { return b.Name == mainBranch }), err)
		}},
		{"archived branches", func() (int, error) {
			page, err := r.code.ArchivedBranches(ctx, v, r.storefrontID, code.ArchivedFilter{}, code.ArchivedCursor{}, 1)
			return count(page.Branches, err)
		}},
		{"tasks with transcripts", func() (int, error) { return r.tasks(ctx) }},
		{"plans that were sent back", func() (int, error) { return r.plans(ctx, issues.PlanChangesAsked) }},
		{"plans that were approved", func() (int, error) { return r.plans(ctx, issues.PlanApproved) }},
		{"issues in the epic", func() (int, error) {
			page, err := r.issues.List(ctx, v, r.orgID, issues.ListRequest{EpicNumber: new(epicNumber)})
			return count(page.Issues, err)
		}},
		{"artifacts", func() (int, error) { return count(r.artifacts.ListOrganization(ctx, v, r.orgID, artifacts.Filter{})) }},
		{"answers of the agents", func() (int, error) { return r.answers(ctx) }},
		{"reviewers", func() (int, error) { return count(r.reviewers.List(ctx, v, r.orgID)) }},
		{"secrets", func() (int, error) { return count(r.secrets.List(ctx, v, r.orgID, r.storefrontID)) }},
		{"mirrors", func() (int, error) { return count(r.mirrors.List(ctx, v, r.orgID, r.storefrontID)) }},
		{"webhooks", func() (int, error) { return count(r.webhooks.List(ctx, v, r.orgID, uuid.Nil)) }},
		{"requests to join", func() (int, error) { return count(r.orgs.JoinRequests(ctx, v, r.orgID)) }},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if found, err := tt.find(); err != nil || found == 0 {
				t.Errorf("Rosa finds %d, %v, want some", found, err)
			}
		})
	}
}

// count counts what a read found.
func count[T any](found []T, err error) (int, error) { return len(found), err }

// runs counts the storefront's runs in state.
func (r reader) runs(ctx context.Context, state jobs.State) (int, error) {
	page, err := r.code.Runs(ctx, r.viewer, r.storefrontID, code.RunsQuery{States: []jobs.State{state}})
	return count(page.Runs, err)
}

// runLog counts the bytes that the storefront's newest failed run logged.
func (r reader) runLog(ctx context.Context) (int, error) {
	page, err := r.code.Runs(ctx, r.viewer, r.storefrontID, code.RunsQuery{States: []jobs.State{jobs.StateFailed}})
	if len(page.Runs) == 0 {
		return count(page.Runs, err)
	}
	log, err := r.code.RunLog(ctx, r.viewer, r.storefrontID, page.Runs[0].Number, scriptContainer, code.LineRange{})
	return count(log.Text, err)
}

// deliveries counts the deliveries to production, the storefront's one environment, that are in state.
func (r reader) deliveries(ctx context.Context, state code.DeliveryState) (int, error) {
	environments, err := r.code.Environments(ctx, r.viewer, r.storefrontID, "")
	if len(environments) == 0 {
		return count(environments, err)
	}
	page, err := r.code.Deliveries(ctx, r.viewer, r.storefrontID, environments[0].ID, nil, 0, 100)
	return count(slices.DeleteFunc(page.Deliveries, func(d code.Delivery) bool { return d.State != state }), err)
}

// tasks counts the agents' tasks that succeeded, or answers 0 when one of them has no transcript.
func (r reader) tasks(ctx context.Context) (int, error) {
	page, err := r.agents.Tasks(ctx, r.viewer, r.orgID, agents.TaskFilter{States: []agents.TaskState{agents.TaskSucceeded}}, agents.MaxPage)
	for _, task := range page.Tasks {
		if entryCount, err := count(r.agents.Transcript(ctx, r.viewer, r.orgID, task.Number, 0, agents.MaxPage)); err != nil || entryCount == 0 {
			return 0, err
		}
	}
	return count(page.Tasks, err)
}

// plans counts Builder's plans for the order history that are in state.
func (r reader) plans(ctx context.Context, state issues.PlanState) (int, error) {
	drive, err := r.issues.Drive(ctx, r.viewer, r.orgID, ordersNumber)
	return count(slices.DeleteFunc(drive.Plans, func(p issues.Plan) bool { return p.State != state }), err)
}

// answers counts the answers in the newest thread of each of Rosa's conversations with the agents.
func (r reader) answers(ctx context.Context) (int, error) {
	all, err := r.agents.Agents(ctx, r.viewer, r.orgID)
	if err != nil {
		return 0, fmt.Errorf("listing the agents: %w", err)
	}
	var answerCount int
	for _, agent := range all {
		conversation, err := r.chats.Agent(ctx, r.viewer, r.orgID, agent.ID)
		if err != nil {
			return 0, fmt.Errorf("finding the conversation with %s: %w", agent.Name, err)
		}
		page, err := r.chats.Threads(ctx, r.viewer, conversation, uuid.Nil, 1)
		if err != nil {
			return 0, fmt.Errorf("listing the threads with %s: %w", agent.Name, err)
		}
		for _, thread := range page.Threads {
			answerCount += len(thread.Messages[1:])
		}
	}
	return answerCount, nil
}
