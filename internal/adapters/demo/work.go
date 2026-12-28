package demo

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"cobranch.dev/internal/adapters/blob"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/deliverer"
	"cobranch.dev/internal/services/jobs"
	"cobranch.dev/internal/services/repos"
)

// results are how what a push started ends: why its test failed and why its delivery did, empty for what passed.
type results struct {
	testFailure, deliveryFailure string
}

// The containers whose logs a run of a script and the render of a delivery's root leave.
const (
	scriptContainer = "main"
	renderContainer = "render"
)

// errNotTaken is work a worker would have found taken by another.
var errNotTaken = errors.New("it isn't queued")

// finish runs what waits in the storefront, its runs and then its deliveries, and ends each as ended says.
func (s *story) finish(ctx context.Context, tests []string, ended results) error {
	v := s.people[rosa].User
	page, err := s.code.Runs(ctx, v, s.storefront.ID, code.RunsQuery{States: []jobs.State{jobs.StateQueued}})
	if err != nil {
		return fmt.Errorf("listing the queued runs: %w", err)
	}
	for _, run := range slices.Backward(page.Runs) {
		log, failed := buildLog, false
		if run.Job.DisplayName == "test" {
			log, failed = testLog(tests, ended.testFailure), ended.testFailure != ""
			s.newestTestLog = log
		}
		if err := s.finishRun(ctx, run, log, failed); err != nil {
			return fmt.Errorf("ending run #%d: %w", run.Number, err)
		}
	}
	environments, err := s.code.Environments(ctx, v, s.storefront.ID, "")
	if err != nil {
		return fmt.Errorf("listing the environments: %w", err)
	}
	for _, env := range environments {
		if env.Latest == nil || env.Latest.State != code.DeliveryQueued {
			continue
		}
		if err := s.finishDelivery(ctx, env, ended.deliveryFailure); err != nil {
			return fmt.Errorf("ending delivery #%d: %w", env.Latest.Number, err)
		}
	}
	return nil
}

// finishRun runs a queued run and ends it, failed or not, with log.
func (s *story) finishRun(ctx context.Context, run code.Run, log string, failed bool) error {
	if err := s.pass(ctx, 4*time.Second); err != nil {
		return err
	}
	if marked, err := s.runs.MarkRunning(ctx, run.ID); err != nil || !marked {
		return errors.Join(err, notTaken(marked))
	}
	startedAt := s.clock.at.Add(3 * time.Second)
	if err := s.pass(ctx, 24*time.Second); err != nil {
		return err
	}
	step, state := jobs.Step{Name: scriptContainer, State: jobs.StepSucceeded, StartedAt: &startedAt, EndedAt: new(s.clock.at)}, jobs.StateSucceeded
	reason := ""
	if failed {
		step.State, step.ExitCode, step.Reason, state = jobs.StepFailed, 1, "Error", jobs.StateFailed
		reason = "container " + scriptContainer + " exited 1: Error"
	}
	if err := s.runs.KeepSteps(ctx, run.ID, []jobs.Step{step}); err != nil {
		return fmt.Errorf("keeping its steps: %w", err)
	}
	if finished, err := s.runs.Finish(ctx, run.ID, state, reason); err != nil || !finished {
		return errors.Join(err, notTaken(finished))
	}
	s.logs = append(s.logs, containerLog{repoID: run.RepoID, ownerID: run.ID, container: scriptContainer, text: log})
	return nil
}

func notTaken(taken bool) error {
	if taken {
		return nil
	}
	return errNotTaken
}

// finishDelivery delivers what env's newest delivery waits to: its roots render, and apply unless failure says why they
// don't.
func (s *story) finishDelivery(ctx context.Context, env code.Environment, failure string) error {
	if err := s.pass(ctx, 5*time.Second); err != nil {
		return err
	}
	d := deliverer.Delivery{ID: env.Latest.ID, OrgID: s.org.ID, RepoID: s.storefront.ID, EnvironmentID: env.ID, Number: env.Latest.Number, Kind: code.DeliverCommit,
		Target: env.Target.DisplayName, Branch: env.Branch, SHA: env.Latest.SHA, OrgSlug: s.org.Slug, RepoSlug: s.storefront.Slug, Namespace: env.Namespace}
	roots, err := s.demo.PlanRoots(ctx, d)
	if err != nil {
		return fmt.Errorf("planning its roots: %w", err)
	}
	if marked, err := s.deliveries.MarkRendering(ctx, d.ID); err != nil || !marked {
		return errors.Join(err, notTaken(marked))
	}
	applied := s.shopObjects()
	for _, root := range roots {
		if err := s.finishRoot(ctx, d, root, applied, failure); err != nil {
			return fmt.Errorf("root %s: %w", root.Name, err)
		}
	}
	if failure != "" {
		_, err := s.deliveries.Finish(ctx, d.ID, code.DeliveryFailed, failure)
		return wrap("failing it", err)
	}
	return wrap("recording it", s.deliveries.Record(ctx, deliverer.Outcome{
		Apply:     deliverer.Apply{ID: d.ID, OrgID: d.OrgID, RepoID: d.RepoID, EnvironmentID: d.EnvironmentID, Number: d.Number, Kind: d.Kind, SHA: d.SHA},
		Inventory: applied, Health: code.Healthy, State: code.DeliverySucceeded,
		Report: code.AnnotationInput{Status: code.AnnotationSuccessful, Summary: "Healthy"},
	}))
}

// finishRoot renders one of delivery d's roots, and applies it unless failure says why it doesn't.
func (s *story) finishRoot(ctx context.Context, d deliverer.Delivery, root deliverer.Root, applied []deliverer.Object, failure string) error {
	if started, err := s.deliveries.StartRoot(ctx, root.ID); err != nil || !started {
		return errors.Join(err, notTaken(started))
	}
	if err := s.pass(ctx, 11*time.Second); err != nil {
		return err
	}
	s.logs = append(s.logs, containerLog{repoID: d.RepoID, ownerID: root.ID, container: renderContainer, text: "Uploaded the render, 1121 bytes.\n"})
	if failure != "" {
		return wrap("failing it", s.deliveries.EndRoot(ctx, root.ID, deliverer.RootFailed, failure))
	}
	if err := s.deliveries.KeepRootObjects(ctx, root.ID, applied); err != nil {
		return fmt.Errorf("keeping what it applied: %w", err)
	}
	return wrap("ending it", s.deliveries.EndRoot(ctx, root.ID, deliverer.RootSucceeded, ""))
}

// shopObjects are what the storefront's deploy/ holds, as its cluster runs it now.
func (s *story) shopObjects() []deliverer.Object {
	object := func(group, kind, ready string) deliverer.Object {
		return deliverer.Object{Group: group, Version: "v1", Kind: kind, Namespace: s.storefront.Slug, Name: s.storefront.Slug, Root: "web",
			Action: code.ActionConfigured, Health: code.Healthy, Ready: ready, CreatedAt: new(s.clock.at)}
	}
	return []deliverer.Object{object("apps", "Deployment", fmt.Sprintf("%d/%[1]d", s.replicaCount)), object("", "Service", "")}
}

// writeLogs writes the logs of what ended to the object store.
func (s *story) writeLogs(ctx context.Context) error {
	for _, l := range s.logs {
		if err := (blob.Logs{Bucket: s.bucket}).Put(ctx, l.repoID, l.ownerID, l.container, []byte(l.text)); err != nil {
			return fmt.Errorf("keeping a log: %w", err)
		}
	}
	return nil
}

// wrap returns err in what's context, nil for none.
func wrap(what string, err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%s: %w", what, err)
}

// buildLog is what the storefront's npm run build writes.
const buildLog = `
> storefront@ build
> mkdir -p dist && cp -r index.html styles.css src dist/

`

// testLog is what the storefront's npm test writes of tests, the last of which fails for failure unless that is empty.
func testLog(tests []string, failure string) string {
	var log strings.Builder
	log.WriteString("\n> storefront@ test\n> node --test\n\n")
	failedCount := 0
	for i, name := range tests {
		mark := "✔"
		if failure != "" && i == len(tests)-1 {
			mark, failedCount = "✖", 1
		}
		fmt.Fprintf(&log, "%s %s (%.1fms)\n", mark, name, 0.3+0.2*float64(i))
	}
	fmt.Fprintf(&log, "ℹ tests %d\nℹ pass %d\nℹ fail %d\n", len(tests), len(tests)-failedCount, failedCount)
	if failedCount > 0 {
		fmt.Fprintf(&log, "\n✖ failing tests:\n\n✖ %s\n%s\n", tests[len(tests)-1], failure)
	}
	return log.String()
}

// repository creates one of the organization's repositories, by its owner.
func (s *story) repository(ctx context.Context, slug, name, description string) (repos.Repository, error) {
	repo, err := s.repos.Create(ctx, s.people[rosa].User, s.org.ID, repos.Input{Slug: slug, Name: name, Description: description})
	return repo, wrap("creating repository "+slug, err)
}
