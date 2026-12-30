package code

import (
	"cmp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
)

// Stop is one of the six steps a branch takes from its push to where its merge runs
// (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/branch-status.mdx, "The six stops").
type Stop string

// The six stops, in their order. Checks, a preview and a review run side by side: the order is the one they are told in.
const (
	StopPush    Stop = "push"
	StopChecks  Stop = "checks"
	StopPreview Stop = "preview"
	StopReview  Stop = "review"
	StopQueue   Stop = "queue"
	StopLive    Stop = "live"
)

// StopState is how one of a branch's stops stands.
type StopState string

// The states of a stop.
const (
	// StopNotStarted is a stop nothing has happened at yet.
	StopNotStarted StopState = "not_started"
	// StopRunning is a machine or an agent at work on it.
	StopRunning StopState = "running"
	// StopWaiting is a stop that waits for a person.
	StopWaiting StopState = "waiting"
	// StopFailed is a stop that went wrong: a failed check, changes requested, a branch the merge queue took out.
	StopFailed StopState = "failed"
	// StopDone is a stop the branch passed.
	StopDone StopState = "done"
	// StopSkipped is a stop the branch doesn't go through, such as the preview of a branch with no environment.
	StopSkipped StopState = "skipped"
)

// BranchStops are how far a branch got on its way from its push to where its merge runs, for a list, an issue and the
// branch's own page to tell the same. At is the stop it stands at, the first whose requirement it doesn't meet, so it
// always agrees with the branch's status: a Ready branch stands at the queue, and a merged one at live.
type BranchStops struct {
	At      Stop
	Push    PushStop
	Checks  ChecksStop
	Preview PreviewStop
	Review  ReviewStop
	// Queue is nil for a visitor until the branch merged, since they read neither auto-merges nor the merge queue.
	Queue *QueueStop
	Live  LiveStop
}

// PushStop is what a branch brings: how many commits its base lacks, or lacked when it merged, nil when that isn't
// known, and when a push last moved it. IssueMissing is whether its base requires a linked issue and it has none,
// and Conflicting whether it conflicts with its base, which only another push solves.
type PushStop struct {
	State        StopState
	CommitCount  *int
	PushedAt     time.Time
	IssueMissing bool
	Conflicting  bool
}

// ChecksStop counts the annotations on a branch's head and those its base requires, the deliveries' left out, and names
// the failed ones, the required first. While its base requires any, its state is theirs alone.
type ChecksStop struct {
	State               StopState
	Count               int
	PassedCount         int
	RunningCount        int
	RequiredCount       int
	RequiredPassedCount int
	FailedNames         []string
}

// StopEnvironment is an environment a branch runs in: its target's name and where it answers, empty without a URL.
type StopEnvironment struct {
	Name string
	URL  string
}

// PreviewStop is where a branch runs before it merges. Paused is whether a member paused one that isn't at its head,
// and TornDown whether its environments are gone, or going.
type PreviewStop struct {
	State        StopState
	Environments []StopEnvironment
	Paused       bool
	TornDown     bool
}

// ReviewStop is what the reviews of a branch's head say. ApprovalCount counts the approvals that count, RequiredCount
// those its base requires, and OpenThreadCount the review comments that wait to be resolved, 0 while its base doesn't
// require it. By is who the state is about, the latest: who approved it once done, who asked for changes once failed, and
// the agent that reads it while running; nil otherwise, and while running for a visitor, who reads no agent's work.
type ReviewStop struct {
	State           StopState
	ApprovalCount   int
	RequiredCount   int
	OpenThreadCount int
	By              *Principal
}

// QueueStop is a branch's way through its base's merge queue: its place, from 1, 0 outside the queue, since when it has
// it, and whether the queue tests it now; whether its auto-merge is on; why the queue took it out, for a failed one; and
// who merged it and when.
type QueueStop struct {
	State       StopState
	AutoMergeOn bool
	Position    int
	Since       *time.Time
	Testing     bool
	Message     string
	MergedBy    *Principal
	MergedAt    *time.Time
}

// LiveStop is where a branch's merge runs: the environments that follow its base, whether a member paused one of them
// before it took the merge, and since when all of them hold it, nil when nobody recorded it.
type LiveStop struct {
	State        StopState
	Environments []StopEnvironment
	Paused       bool
	Since        *time.Time
}

// StopFacts are what a branch's stops follow from.
type StopFacts struct {
	// Status and Checks are the branch's as a request to merge, "" and none until a push worked them out.
	Status BranchStatus
	Checks []Check
	// PushPending is whether a push that moved it or its base waits to be worked out, until which Checks are those of
	// before it.
	PushPending bool
	// CommitCount is how many commits it brings, or brought once it merged; nil when unknown.
	CommitCount *int
	PushedAt    time.Time
	// Head is the commit it is at, or was at when it was archived.
	Head     string
	Archived bool
	// Merged is whether a merge took Head into its base.
	Merged   bool
	MergedBy *Principal
	MergedAt *time.Time
	// Annotations, Reviews and Authors are its head's: its reviews in the order they were submitted, and who wrote and
	// first pushed it, whose approvals don't count.
	Annotations []Annotation
	Reviews     []Review
	Authors     []uuid.UUID
	// Reader is the agent whose review task of Head is queued or runs; nil for none, and for a visitor.
	Reader *Principal
	// Previews are the environments of the branch, those that ended included, and Followers those that follow its base;
	// neither holds one that runs dry, which applies nothing.
	Previews  []EnvironmentFacts
	Followers []EnvironmentFacts
	// DeliveredAt is when every environment that followed its base held its merge; nil before.
	DeliveredAt *time.Time
	// DeliveredSomewhere is whether any environment followed its base at DeliveredAt.
	DeliveredSomewhere bool
	// Queue is what the merge queue says of it; nil for a visitor.
	Queue *QueueFacts
}

// EnvironmentFacts are what an environment says of the commits a branch brings to it. Ended is whether a teardown
// deleted what it held, or is about to, or the next branch of the branch's name took it over.
type EnvironmentFacts struct {
	StopEnvironment
	Revision string
	Sync     Sync
	Health   Health
	Paused   bool
	Ended    bool
}

// QueueFacts are what a branch's auto-merge and its base's merge queue say of it. RefusedMessage is why its merge was
// refused at its head as it is now, "" when it wasn't.
type QueueFacts struct {
	AutoMergeOn    bool
	Position       int
	Since          *time.Time
	Testing        bool
	Refused        bool
	RefusedMessage string
}

// StopsOf works out a branch's stops from f.
func StopsOf(f StopFacts) BranchStops {
	if f.waitsForPush() {
		f.Checks = headChecks(f)
	}
	stops := BranchStops{At: stopAt(f), Push: pushStop(f), Checks: checksStop(f), Preview: previewStop(f), Review: reviewStop(f), Queue: queueStop(f), Live: liveStop(f)}
	if f.Archived && !f.Merged {
		for _, state := range []*StopState{&stops.Checks.State, &stops.Preview.State, &stops.Review.State} {
			if *state == StopRunning || *state == StopWaiting {
				*state = StopNotStarted // nobody works on it any more, and nobody is awaited
			}
		}
	}
	return stops
}

// stopAt is the stop a branch stands at: the first with a requirement that isn't met, then the queue, and live once it
// merged.
func stopAt(f StopFacts) Stop {
	unmet := func(is func(Check) bool) bool {
		return slices.ContainsFunc(f.Checks, func(c Check) bool { return !c.Met && is(c) })
	}
	switch {
	case f.Merged:
		return StopLive
	case f.Status == StatusReady:
		return StopQueue
	case f.Status == StatusEmpty, f.waitsForPush(), unmet(func(c Check) bool { return c.Kind == CheckIssue || c.Kind == CheckConflict }):
		return StopPush
	case unmet(isJobCheck):
		return StopChecks
	case unmet(isDeliveryCheck):
		return StopPreview
	case unmet(isReviewCheck):
		return StopReview
	}
	return StopQueue
}

// waitsForPush is whether the branch waits for a push to be worked out.
func (f StopFacts) waitsForPush() bool {
	return !f.Archived && (f.Status == "" || f.PushPending)
}

// headChecks are f's checks as the annotations and the reviews of its head meet them, for a branch that waits for a push:
// those it has may be of the commit it was at before.
func headChecks(f StopFacts) []Check {
	latest := Latest(f.Reviews)
	checks := make([]Check, 0, len(f.Checks))
	for _, c := range f.Checks {
		switch c.Kind {
		case CheckAnnotation:
			c.Status = ""
			if i := slices.IndexFunc(f.Annotations, func(a Annotation) bool { return a.Name == c.Name }); i >= 0 {
				c.Status = f.Annotations[i].Status
			}
			c.Met = c.Status == AnnotationSuccessful
		case CheckApprovals:
			c = approvalsCheck(c.Required, latest, f.Authors, nil)
		case CheckReviewer:
			c.Reviewer = ""
			c.Met = slices.ContainsFunc(latest, func(r Review) bool { return approvesAsOther(r, f.Authors) && r.Reviewer.ID == c.PrincipalID })
		}
		checks = append(checks, c)
	}
	return checks
}

// isJobCheck is whether c is of an annotation other than a delivery's.
func isJobCheck(c Check) bool {
	return c.Kind == CheckAnnotation && !isDeliveryAnnotation(c.Name)
}

// isDeliveryCheck is whether c is of a delivery's annotation.
func isDeliveryCheck(c Check) bool {
	return c.Kind == CheckAnnotation && isDeliveryAnnotation(c.Name)
}

// isReviewCheck is whether c is of a head's reviews or of their comments.
func isReviewCheck(c Check) bool {
	return c.Kind == CheckApprovals || c.Kind == CheckReviewer || c.Kind == CheckThreads
}

// isDeliveryAnnotation is whether name is the one a target sets on each commit delivered to it.
func isDeliveryAnnotation(name string) bool {
	return strings.HasPrefix(name, DeliveryAnnotation(""))
}

// pushStop is a branch's first stop: done once it brings a commit, unless it conflicts with its base or lacks an issue its
// base requires.
func pushStop(f StopFacts) PushStop {
	stop := PushStop{State: StopDone, CommitCount: f.CommitCount, PushedAt: f.PushedAt}
	stop.IssueMissing = !f.Merged && slices.ContainsFunc(f.Checks, func(c Check) bool { return c.Kind == CheckIssue && !c.Met })
	stop.Conflicting = !f.Merged && !f.waitsForPush() && slices.ContainsFunc(f.Checks, func(c Check) bool { return c.Kind == CheckConflict })
	switch {
	case f.Merged:
	case f.waitsForPush():
		stop.State = StopRunning
	case f.Status == StatusEmpty:
		stop.State = StopNotStarted
	case stop.Conflicting:
		stop.State = StopFailed
	case stop.IssueMissing:
		stop.State = StopWaiting
	}
	return stop
}

// checksStop is how the annotations on a branch's head stand. Those its base requires decide its state, so that one it
// doesn't require holds nothing back; without any, all of them do.
func checksStop(f StopFacts) ChecksStop {
	stop := ChecksStop{FailedNames: []string{}}
	statuses, required := checkStatusesOf(f)
	runningCount, failedCount := 0, 0 // of those that decide
	for name, status := range statuses {
		stop.Count++
		decides := required[name] || len(required) == 0
		switch status {
		case AnnotationSuccessful:
			stop.PassedCount++
			if required[name] {
				stop.RequiredPassedCount++
			}
		case AnnotationFailed:
			stop.FailedNames = append(stop.FailedNames, name)
			if decides {
				failedCount++
			}
		case AnnotationPending, AnnotationInProgress:
			stop.RunningCount++
			if decides {
				runningCount++
			}
		}
	}
	stop.RequiredCount = len(required)
	slices.SortFunc(stop.FailedNames, func(a, b string) int {
		if required[a] != required[b] {
			if required[a] {
				return -1
			}
			return 1
		}
		return cmp.Compare(a, b)
	})
	stop.State = checksState(f, stop, failedCount, runningCount)
	return stop
}

// checkStatusesOf are the statuses of the annotations on a branch's head and of those its base requires, which have an
// empty one until they report, by name, and which of them its base requires. A delivery's is a preview's to tell.
func checkStatusesOf(f StopFacts) (statuses map[string]AnnotationStatus, required map[string]bool) {
	statuses, required = map[string]AnnotationStatus{}, map[string]bool{}
	for _, c := range f.Checks {
		if isJobCheck(c) {
			statuses[c.Name], required[c.Name] = c.Status, true
		}
	}
	for _, a := range f.Annotations {
		if !isDeliveryAnnotation(a.Name) {
			statuses[a.Name] = a.Status
		}
	}
	return statuses, required
}

// checksState is the state of a checks stop whose counts stop holds, of which failedCount failed and runningCount run
// among those that decide it.
func checksState(f StopFacts, stop ChecksStop, failedCount, runningCount int) StopState {
	switch {
	case f.Status == StatusEmpty:
		return StopNotStarted
	case failedCount > 0:
		return StopFailed
	case runningCount > 0:
		return StopRunning
	case stop.RequiredPassedCount < stop.RequiredCount:
		return StopNotStarted // a check its base requires hasn't reported
	case stop.Count == 0:
		return StopSkipped
	}
	return StopDone
}

// previewStop is how a branch's own environments hold its head, or, before one is made, what the deliveries its base
// requires say.
func previewStop(f StopFacts) PreviewStop {
	stop := PreviewStop{Environments: []StopEnvironment{}}
	live := make([]EnvironmentFacts, 0, len(f.Previews))
	for _, e := range f.Previews {
		if !e.Ended {
			live = append(live, e)
			stop.Environments = append(stop.Environments, e.StopEnvironment)
		}
	}
	states := make([]StopState, 0, len(live))
	for _, e := range live {
		state := e.stateAt(e.Revision == f.Head)
		stop.Paused = stop.Paused || state == StopWaiting
		states = append(states, state)
	}
	for _, c := range f.Checks {
		if isDeliveryCheck(c) && !c.Met && !f.Merged {
			states = append(states, deliveryState(c.Status))
		}
	}
	switch {
	case f.Status == StatusEmpty:
		stop.State = StopNotStarted
	case len(states) > 0:
		stop.State = worst(states)
	case len(f.Previews) > 0:
		stop.State, stop.TornDown = StopDone, true
	default:
		stop.State = StopSkipped
	}
	return stop
}

// deliveryState is the state of a stop whose delivery's annotation has status, "" before it is set.
func deliveryState(status AnnotationStatus) StopState {
	switch status {
	case AnnotationFailed:
		return StopFailed
	case AnnotationPending, AnnotationInProgress:
		return StopRunning
	}
	return StopNotStarted
}

// stateAt is how far e is with the commits a branch brings to it, which it holds or not: what holds them can only be
// unhealthy, and what doesn't waits for a member who paused it, or gave up, or is being delivered.
func (e EnvironmentFacts) stateAt(holds bool) StopState {
	switch {
	case e.Health == Degraded:
		return StopFailed
	case holds:
		return StopDone
	case e.Paused:
		return StopWaiting
	case e.Sync == SyncError:
		return StopFailed
	}
	return StopRunning
}

// stopOrder ranks the states several environments leave one stop in, the one that needs someone most first.
var stopOrder = []StopState{StopFailed, StopWaiting, StopRunning, StopNotStarted, StopDone}

// worst is the first of states in stopOrder; there is at least one.
func worst(states []StopState) StopState {
	return slices.MinFunc(states, func(a, b StopState) int {
		return cmp.Compare(slices.Index(stopOrder, a), slices.Index(stopOrder, b))
	})
}

// reviewStop is what the reviews of a branch's head come to. While its base requires approvals, those decide; without
// any, the reviews there are do, and a branch nobody reviewed skips the stop.
func reviewStop(f StopFacts) ReviewStop {
	stop := ReviewStop{}
	required, met, reading := false, true, f.Reader != nil
	for _, c := range f.Checks {
		if !isReviewCheck(c) {
			continue
		}
		met = met && c.Met
		required = required || c.Kind != CheckThreads
		reading = reading || c.Reviewer == ReviewerQueued || c.Reviewer == ReviewerRunning
		switch c.Kind {
		case CheckApprovals:
			stop.RequiredCount = c.Required
		case CheckThreads:
			stop.OpenThreadCount = c.Count
		}
	}
	latest := Latest(f.Reviews)
	slices.SortStableFunc(latest, func(a, b Review) int { return b.SubmittedAt.Compare(a.SubmittedAt) })
	first := func(is func(Review) bool) *Principal {
		if i := slices.IndexFunc(latest, is); i >= 0 {
			return latest[i].Reviewer
		}
		return nil
	}
	approves := func(r Review) bool { return approvesAsOther(r, f.Authors) }
	for _, r := range latest {
		if approves(r) {
			stop.ApprovalCount++
		}
	}
	objector := first(func(r Review) bool { return r.State == ReviewChangesRequested })
	switch {
	case f.Status == StatusEmpty:
		stop.State = StopNotStarted
	case f.Merged || (met && required):
		stop.State, stop.By = StopDone, first(approves)
		if f.Merged && !required && len(latest) == 0 {
			stop.State = StopSkipped
		}
	case objector != nil:
		stop.State, stop.By = StopFailed, objector
	case reading:
		stop.State, stop.By = StopRunning, f.Reader
	case !met:
		stop.State = StopWaiting
	case len(latest) > 0:
		stop.State, stop.By = StopDone, cmp.Or(first(approves), latest[0].Reviewer)
	default:
		stop.State = StopSkipped
	}
	return stop
}

// queueStop is how far a branch is with its merge; nil when its facts leave the queue out, for a visitor, unless it
// merged, which they read of the branch itself.
func queueStop(f StopFacts) *QueueStop {
	q := f.Queue
	switch {
	case f.Merged:
		return &QueueStop{State: StopDone, MergedBy: f.MergedBy, MergedAt: f.MergedAt}
	case q == nil:
		return nil
	case f.Archived:
		return &QueueStop{State: StopSkipped}
	}
	stop := &QueueStop{State: StopNotStarted, AutoMergeOn: q.AutoMergeOn}
	switch {
	case q.Position > 0:
		stop.State, stop.Position, stop.Since, stop.Testing = StopRunning, q.Position, q.Since, q.Testing
	case q.Refused:
		stop.State, stop.Message = StopFailed, q.RefusedMessage
	case f.Status == StatusReady && q.AutoMergeOn:
		stop.State = StopRunning // the queue takes it in a moment
	case f.Status == StatusReady:
		stop.State = StopWaiting
	}
	return stop
}

// liveStop is whether the environments that follow a branch's base hold its merge. With none of them, and none when the
// merge was recorded delivered, the branch goes nowhere from its base.
func liveStop(f StopFacts) LiveStop {
	stop := LiveStop{Environments: []StopEnvironment{}, State: StopNotStarted}
	if f.Archived && !f.Merged {
		stop.State = StopSkipped
		return stop
	}
	states := make([]StopState, 0, len(f.Followers))
	for _, e := range f.Followers {
		stop.Environments = append(stop.Environments, e.StopEnvironment)
		states = append(states, e.stateAt(e.Sync == Synced && e.Health == Healthy)) // at its base's head, which has the merge
	}
	switch {
	case f.Merged && f.DeliveredAt != nil && f.DeliveredSomewhere:
		stop.State, stop.Since = StopDone, LiveSince(f.MergedAt, f.DeliveredAt)
	case len(f.Followers) == 0:
		stop.State = StopSkipped
	case f.Merged && f.DeliveredAt != nil:
		stop.State = StopDone // by an environment made later, of which no time was recorded
	case f.Merged:
		stop.State, stop.Paused = worst(states), slices.Contains(states, StopWaiting)
		if stop.State == StopDone {
			stop.State = StopRunning // the last of them took it a moment ago, and it is yet to be recorded
		}
	}
	return stop
}

// LiveSince is since when a merge made at mergedAt and recorded delivered at deliveredAt is live. The merges made before
// Cobranch recorded deliveries carry the time of their merge, which isn't when they went live: of those, and of one that
// isn't delivered, it is nil.
func LiveSince(mergedAt, deliveredAt *time.Time) *time.Time {
	if deliveredAt == nil || (mergedAt != nil && deliveredAt.Equal(*mergedAt)) {
		return nil
	}
	return deliveredAt
}
