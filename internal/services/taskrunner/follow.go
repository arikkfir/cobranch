package taskrunner

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/jobs"
	"cobranch.dev/internal/services/orgs"
	"cobranch.dev/internal/services/runner"
)

// Follow keeps the running tasks' pods: it renews each task's token every RenewEvery, fails a task that outlived its
// timeout, starts a task's pod again when it died, vanished or ended while the task hadn't, failing the task once it
// has had MaxPods, stops the pod of a task that waited IdleTimeout for an answer, starting its next once one comes, and
// keeps what a pod the cluster hasn't started waits for. A task it fails to follow is followed again on the next pass;
// Follow goes on with the rest and answers what failed.
func (s *Service) Follow(ctx context.Context) (err error) {
	ctx, span := tracer.Start(ctx, "taskrunner.Service.Follow")
	defer span.End()
	defer func() { record(span, err) }()
	active, err := s.store.Active(ctx)
	if err != nil {
		return fmt.Errorf("listing the running tasks: %w", err)
	}
	span.SetAttributes(attribute.Int("cobranch.tasks.count", len(active)))
	byOrg := map[uuid.UUID][]ActiveTask{}
	for _, a := range active {
		byOrg[a.OrgID] = append(byOrg[a.OrgID], a)
	}
	var errs []error
	for orgID, tasks := range byOrg {
		pods, err := s.cluster.TaskPods(ctx, orgID)
		if err != nil {
			errs = append(errs, fmt.Errorf("listing organization %s's task pods: %w", orgID, err))
			continue
		}
		for _, a := range tasks {
			if err := s.follow(ctx, a, pods[a.ID]); err != nil {
				errs = append(errs, err)
			}
		}
	}
	return errors.Join(errs...)
}

// follow keeps a's pod, which pod reports when it is a's newest: it fails a that outlived its timeout, wakes a whose
// pod stopped once it has an answer, starts its pod again when it died, stops the pod of a that waited too long for an
// answer, and otherwise keeps what its pod waits for and renews its token.
func (s *Service) follow(ctx context.Context, a ActiveTask, pod Pod) error {
	now := s.now()
	ok := pod.Number == a.Pod
	switch {
	case now.Sub(a.StartedAt) > s.settings.Timeout:
		return s.end(ctx, a, "timed out after "+s.settings.Timeout.String())
	case a.Stopped:
		return s.rest(ctx, a, pod.Number == a.Pod)
	case !ok && now.Sub(a.PodStartedAt) < s.settings.VanishGrace:
		return nil
	case !ok:
		return s.restart(ctx, a, "its pod vanished")
	case pod.Outcome == runner.Failed:
		return s.restart(ctx, a, pod.Reason)
	case pod.Outcome == runner.Succeeded:
		return s.restart(ctx, a, "its harness exited while the task hadn't ended")
	case a.State == agents.TaskWaiting && !a.Answered && now.Sub(a.StateAt) >= s.settings.IdleTimeout:
		return s.stop(ctx, a)
	}
	failed, changed := jobs.NextPodWait(pod.Wait, a.PodWait, now, a.StartedAt.Add(s.settings.Timeout))
	if changed {
		if err := s.store.KeepPodWait(ctx, a.ID, a.Pod, failed); err != nil {
			return fmt.Errorf("keeping what task %s's pod waits for: %w", a.ID, err)
		}
	}
	if now.Sub(a.TokenAt) >= RenewEvery {
		return s.renew(ctx, a)
	}
	return nil
}

// restart starts a's next pod in place of the one that died for reason, or fails a once it has had MaxPods, counting
// no pod started again after a stop.
func (s *Service) restart(ctx context.Context, a ActiveTask, reason string) error {
	if died := a.Pod - a.Stops; died >= MaxPods {
		return s.end(ctx, a, fmt.Sprintf("its pod died %d times; the last time, %s", died, reason))
	}
	return s.replace(ctx, a)
}

// replace removes a's pods and starts its next. Every controller follows every task, so it first leases the
// replacement: of the controllers that saw a's pod die, or a woken, one starts the next pod, and the others leave it
// be. A task that ended meanwhile leaves its pods to the sweep.
func (s *Service) replace(ctx context.Context, a ActiveTask) error {
	leased, err := s.store.LeaseRestart(ctx, a.ID, a.Pod, s.now().Add(s.settings.Lease))
	if err != nil || !leased {
		return wrapIf(err, "leasing task "+a.ID.String()+"'s restart")
	}
	t, err := s.store.Task(ctx, a.ID)
	switch {
	case errors.Is(err, orgs.ErrNotFound):
		return nil
	case err != nil:
		return fmt.Errorf("reading task %s to start its pod again: %w", a.ID, err)
	}
	if err := s.cluster.RemoveTask(ctx, a.OrgID, a.ID); err != nil {
		return fmt.Errorf("removing task %s's pod %d: %w", a.ID, a.Pod, err)
	}
	_, err = s.startPod(ctx, t, a.Pod+1)
	return err
}

// stop stops the pod of a, which waited IdleTimeout for an answer: its next starts once someone posts in its thread. It stops
// only the pod it saw, so that a pass that read a before another controller woke it leaves the newer pod be.
func (s *Service) stop(ctx context.Context, a ActiveTask) error {
	stopped, err := s.store.Stop(ctx, a.ID, a.Pod)
	switch {
	case err != nil:
		return fmt.Errorf("stopping task %s's pod: %w", a.ID, err)
	case !stopped:
		return nil
	}
	return wrapIf(s.cluster.RemoveTask(ctx, a.OrgID, a.ID), "removing waiting task "+a.ID.String()+"'s pod")
}

// rest keeps a, whose pod stopped while it waited: it starts a's next pod once someone answered, or a no longer waits,
// and otherwise removes the stopped pod, when a stop left it behind (present). A newer pod, which another controller
// started after this pass read a, is that controller's. The quota may keep the next pod waiting for room, until a
// later pass.
func (s *Service) rest(ctx context.Context, a ActiveTask, present bool) error {
	switch {
	case a.Answered || a.State != agents.TaskWaiting:
		return s.replace(ctx, a)
	case present:
		return wrapIf(s.cluster.RemoveTask(ctx, a.OrgID, a.ID), "removing waiting task "+a.ID.String()+"'s pod")
	}
	return nil
}

// renew issues a a new token and writes it into its pod's Secret; the one it holds stays valid until it expires.
func (s *Service) renew(ctx context.Context, a ActiveTask) error {
	token, err := s.token(ctx, a.ID)
	if err != nil {
		return err
	}
	if err := s.cluster.Renew(ctx, a.OrgID, a.ID, a.Pod, token); err != nil {
		return fmt.Errorf("renewing task %s's token: %w", a.ID, err)
	}
	return nil
}

// end fails a for reason, unless it ended already, and removes its pods.
func (s *Service) end(ctx context.Context, a ActiveTask, reason string) error {
	if _, err := s.store.Fail(ctx, a.ID, reason); err != nil {
		return fmt.Errorf("failing task %s: %w", a.ID, err)
	}
	if err := s.cluster.RemoveTask(ctx, a.OrgID, a.ID); err != nil {
		return fmt.Errorf("removing task %s's pods: %w", a.ID, err)
	}
	return nil
}

// Sweep removes the pods of tasks that ended, or are gone, and the volumes nothing needs any more: a task its agent
// finished, or someone cancelled, leaves its pod to the sweep, though its harness exits once Cobranch refuses its token,
// and every task and drive leaves it its volume. It answers what failed, having gone on with the rest.
func (s *Service) Sweep(ctx context.Context) (err error) {
	ctx, span := tracer.Start(ctx, "taskrunner.Service.Sweep")
	defer span.End()
	defer func() { record(span, err) }()
	orgs, err := s.cluster.Namespaces(ctx)
	if err != nil {
		return fmt.Errorf("listing the job namespaces: %w", err)
	}
	var errs []error
	for _, orgID := range orgs {
		if err := s.sweepPods(ctx, orgID); err != nil {
			errs = append(errs, err)
		}
		if err := s.sweepVolumes(ctx, orgID); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// sweepPods removes the organization's pods of tasks that ended or are gone. A queued task's pod stays: a controller
// is starting it.
func (s *Service) sweepPods(ctx context.Context, orgID uuid.UUID) error {
	pods, err := s.cluster.TaskPods(ctx, orgID)
	if err != nil {
		return fmt.Errorf("listing organization %s's task pods: %w", orgID, err)
	}
	ids, err := s.ended(ctx, orgID, slices.Collect(maps.Keys(pods)))
	if err != nil {
		return err
	}
	var errs []error
	for _, id := range ids {
		if err := s.cluster.RemoveTask(ctx, orgID, id); err != nil {
			errs = append(errs, fmt.Errorf("removing task %s's pods: %w", id, err))
		}
	}
	return errors.Join(errs...)
}

// sweepVolumes removes the organization's volumes of tasks that ended or are gone, and of drives that are gone or ended
// DriveVolumeTTL ago. It alone removes a volume, by what the cluster holds and how the tasks and the drives stand now, so
// a volume goes within a sweep of its time however the task or the drive ended, and one that a controller left behind as
// it died goes the same way.
func (s *Service) sweepVolumes(ctx context.Context, orgID uuid.UUID) error {
	volumes, err := s.cluster.Volumes(ctx, orgID)
	if err != nil {
		return fmt.Errorf("listing organization %s's volumes: %w", orgID, err)
	}
	if len(volumes) == 0 {
		return nil
	}
	kept, err := s.store.KeptVolumes(ctx, volumes, s.now().Add(-DriveVolumeTTL))
	if err != nil {
		return fmt.Errorf("finding which of organization %s's volumes stay: %w", orgID, err)
	}
	var errs []error
	for _, id := range volumes {
		if slices.Contains(kept, id) {
			continue
		}
		if err := s.cluster.RemoveVolume(ctx, orgID, id); err != nil {
			errs = append(errs, fmt.Errorf("removing volume %s: %w", id, err))
		}
	}
	return errors.Join(errs...)
}

// ended answers those of the organization's tasks ids that ended or are gone, in order.
func (s *Service) ended(ctx context.Context, orgID uuid.UUID, ids []uuid.UUID) ([]uuid.UUID, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	states, err := s.store.States(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("finding organization %s's tasks: %w", orgID, err)
	}
	out := slices.DeleteFunc(slices.Clone(ids), func(id uuid.UUID) bool {
		state, ok := states[id]
		return ok && state.Active()
	})
	slices.SortFunc(out, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	return out, nil
}
