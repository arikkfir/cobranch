package code

import (
	"encoding/json"
	"reflect"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
)

// The commits that the branch of the tests of stops, and main, are at.
const branchHead, mainHead = "aaaa", "bbbb"

var (
	stopsPushedAt          = time.Date(2026, 12, 29, 9, 0, 0, 0, time.UTC)
	fourCommits, noCommits = 4, 0
	noChecks               = ChecksStop{State: StopSkipped, FailedNames: []string{}}
	// stopPeople are Alice, who wrote the branch and merges it, and who reviews it.
	stopPeople = struct{ alice, dana, reviewer Principal }{
		alice: Principal{ID: uuid.New(), DisplayName: "Alice"}, dana: Principal{ID: uuid.New(), DisplayName: "Dana"}, reviewer: Principal{ID: uuid.New(), DisplayName: "Reviewer"}}
)

// stopTime is so many minutes after the branch's push.
func stopTime(minutes int) *time.Time {
	at := stopsPushedAt.Add(time.Duration(minutes) * time.Minute)
	return &at
}

func submittedReview(by Principal, kind auth.Kind, state ReviewState, minutes int) Review {
	return Review{Reviewer: &by, ReviewerKind: kind, State: state, SubmittedAt: *stopTime(minutes)}
}

func annotatedCheck(name string, status AnnotationStatus) Check {
	return Check{Kind: CheckAnnotation, Name: name, Status: status, Met: status == AnnotationSuccessful}
}

func approvedCheck(count, required int) Check {
	return Check{Kind: CheckApprovals, Count: count, Required: required, Met: count >= required}
}

func issueCheck(linked bool) Check { return Check{Kind: CheckIssue, Met: linked} }

// conflictCheck is a branch's conflict with its base.
var conflictCheck = Check{Kind: CheckConflict, Paths: []string{"cart.js"}}

func threadsCheck(count int) Check { return Check{Kind: CheckThreads, Count: count, Met: count == 0} }

func environmentAt(name, revision string, sync Sync, health Health) EnvironmentFacts {
	return EnvironmentFacts{StopEnvironment: environmentLinks(name)[0], Revision: revision, Sync: sync, Health: health}
}

func pausedEnvironment(e EnvironmentFacts) EnvironmentFacts { e.Paused = true; return e }

func endedEnvironment(e EnvironmentFacts) EnvironmentFacts { e.Ended = true; return e }

// environmentLinks are the environments of names as a stop shows them.
func environmentLinks(names ...string) []StopEnvironment {
	environments := make([]StopEnvironment, 0, len(names))
	for _, name := range names {
		environments = append(environments, StopEnvironment{Name: name, URL: "https://" + name + ".example.com"})
	}
	return environments
}

// readyFacts are those of a branch that met every requirement, with a preview and an environment that follows main, as
// change leaves them.
func readyFacts(change func(*StopFacts)) StopFacts {
	f := StopFacts{Status: StatusReady, Checks: []Check{annotatedCheck("ci/test", AnnotationSuccessful), approvedCheck(1, 1), threadsCheck(0), issueCheck(true)},
		CommitCount: &fourCommits, PushedAt: stopsPushedAt, Head: branchHead, Annotations: []Annotation{{Name: "ci/test", Status: AnnotationSuccessful}},
		Reviews: []Review{submittedReview(stopPeople.dana, auth.KindUser, ReviewApproved, 5)}, Authors: []uuid.UUID{stopPeople.alice.ID},
		Previews: []EnvironmentFacts{environmentAt("preview", branchHead, Synced, Healthy)}, Followers: []EnvironmentFacts{environmentAt("production", mainHead, Synced, Healthy)}, Queue: &QueueFacts{}}
	change(&f)
	return f
}

// readyStops are what a member reads of readyFacts, as change leaves them.
func readyStops(change func(*BranchStops)) BranchStops {
	s := BranchStops{At: StopQueue, Push: PushStop{State: StopDone, CommitCount: &fourCommits, PushedAt: stopsPushedAt},
		Checks:  ChecksStop{State: StopDone, Count: 1, PassedCount: 1, RequiredCount: 1, RequiredPassedCount: 1, FailedNames: []string{}},
		Preview: PreviewStop{State: StopDone, Environments: environmentLinks("preview")},
		Review:  ReviewStop{State: StopDone, ApprovalCount: 1, RequiredCount: 1, By: &stopPeople.dana},
		Queue:   &QueueStop{State: StopWaiting}, Live: LiveStop{State: StopNotStarted, Environments: environmentLinks("production")}}
	change(&s)
	return s
}

// mergedFacts are readyFacts once Alice merged the branch.
func mergedFacts(change func(*StopFacts)) StopFacts {
	return readyFacts(func(f *StopFacts) {
		f.Status, f.Merged, f.MergedBy, f.MergedAt = StatusMerged, true, &stopPeople.alice, stopTime(10)
		change(f)
	})
}

// mergedStops are what a member reads of mergedFacts, as change leaves them.
func mergedStops(change func(*BranchStops)) BranchStops {
	return readyStops(func(s *BranchStops) {
		s.At, s.Queue = StopLive, &QueueStop{State: StopDone, MergedBy: &stopPeople.alice, MergedAt: stopTime(10)}
		change(s)
	})
}

// secondPushFacts are those of a branch whose second push isn't worked out yet: its new head has no annotation and no
// review, and its preview holds the head before, of which its requirements still say check and review.
func secondPushFacts(check, review Check) StopFacts {
	return readyFacts(func(f *StopFacts) {
		f.Status, f.PushPending, f.Checks = StatusProcessing, true, []Check{check, review, threadsCheck(0), issueCheck(true)}
		f.Annotations, f.Reviews, f.Previews = nil, nil, []EnvironmentFacts{environmentAt("preview", mainHead, Synced, Healthy)}
	})
}

// secondPushStops are what a member reads of secondPushFacts, whose base requires approvalCount approvals.
func secondPushStops(approvalCount int) BranchStops {
	return readyStops(func(s *BranchStops) {
		s.At, s.Push.State, s.Preview.State, s.Queue.State = StopPush, StopRunning, StopRunning, StopNotStarted
		s.Checks = ChecksStop{State: StopNotStarted, Count: 1, RequiredCount: 1, FailedNames: []string{}}
		s.Review = ReviewStop{State: StopWaiting, RequiredCount: approvalCount}
	})
}

// stopsTests are a branch from its push to where its merge runs, and those that stray from the way.
var stopsTests = []struct {
	name  string
	facts StopFacts
	want  BranchStops
}{
	{"Ready, and waiting for whoever merges it", readyFacts(func(*StopFacts) {}), readyStops(func(*BranchStops) {})},
	{"its push not worked out yet", StopFacts{PushedAt: stopsPushedAt, Head: branchHead, Queue: &QueueFacts{}},
		BranchStops{At: StopPush, Push: PushStop{State: StopRunning, PushedAt: stopsPushedAt}, Checks: noChecks, Preview: PreviewStop{State: StopSkipped, Environments: []StopEnvironment{}},
			Review: ReviewStop{State: StopSkipped}, Queue: &QueueStop{State: StopNotStarted}, Live: LiveStop{State: StopSkipped, Environments: []StopEnvironment{}}}},
	{"a push that moved its base not worked out yet", readyFacts(func(f *StopFacts) { f.Status, f.PushPending = StatusProcessing, true }), readyStops(func(s *BranchStops) {
		s.At, s.Push.State, s.Queue.State = StopPush, StopRunning, StopNotStarted
	})},
	{"a second push not worked out yet, once the first met every requirement", secondPushFacts(annotatedCheck("ci/test", AnnotationSuccessful), approvedCheck(1, 1)), secondPushStops(1)},
	{"a second push not worked out yet, while the checks of the first run", secondPushFacts(annotatedCheck("ci/test", AnnotationInProgress), approvedCheck(0, 1)), secondPushStops(1)},
	{"a second push not worked out yet, while an agent reads the first", secondPushFacts(annotatedCheck("ci/test", AnnotationSuccessful), Check{Kind: CheckReviewer, PrincipalID: stopPeople.dana.ID, Reviewer: ReviewerRunning}), secondPushStops(0)},
	{"a second push not worked out yet, once the required reviewer approved the first", secondPushFacts(annotatedCheck("ci/test", AnnotationSuccessful), Check{Kind: CheckReviewer, PrincipalID: stopPeople.dana.ID, Reviewer: ReviewerApproved, Met: true}), secondPushStops(0)},
	{"a push that moved its base not worked out yet, with its required reviewer's approval", readyFacts(func(f *StopFacts) {
		f.Status, f.PushPending, f.Checks[1] = StatusProcessing, true, Check{Kind: CheckReviewer, PrincipalID: stopPeople.dana.ID, Reviewer: ReviewerApproved, Met: true}
	}), readyStops(func(s *BranchStops) {
		s.At, s.Push.State, s.Queue.State, s.Review.RequiredCount = StopPush, StopRunning, StopNotStarted, 0
	})},
	{"nothing to merge", readyFacts(func(f *StopFacts) {
		f.Status, f.CommitCount, f.Annotations, f.Reviews, f.Previews = StatusEmpty, &noCommits, nil, nil, nil
		f.Checks = []Check{annotatedCheck("ci/test", ""), approvedCheck(0, 1)}
	}), readyStops(func(s *BranchStops) {
		s.At, s.Push.State, s.Push.CommitCount = StopPush, StopNotStarted, &noCommits
		s.Checks = ChecksStop{State: StopNotStarted, Count: 1, RequiredCount: 1, FailedNames: []string{}}
		s.Preview, s.Review, s.Queue = PreviewStop{State: StopNotStarted, Environments: []StopEnvironment{}}, ReviewStop{State: StopNotStarted, RequiredCount: 1}, &QueueStop{State: StopNotStarted}
	})},
	{"no linked issue", readyFacts(func(f *StopFacts) { f.Status, f.Checks[3] = StatusBlocked, issueCheck(false) }), readyStops(func(s *BranchStops) {
		s.At, s.Push.State, s.Push.IssueMissing, s.Queue.State = StopPush, StopWaiting, true, StopNotStarted
	})},
	{"a conflict with its base", readyFacts(func(f *StopFacts) { f.Status, f.Checks = StatusBlocked, append(f.Checks, conflictCheck) }), readyStops(func(s *BranchStops) {
		s.At, s.Push.State, s.Push.Conflicting, s.Queue.State = StopPush, StopFailed, true, StopNotStarted
	})},
	{"a push that may solve its conflict not worked out yet", readyFacts(func(f *StopFacts) {
		f.Status, f.PushPending, f.Checks = StatusProcessing, true, append(f.Checks, conflictCheck)
	}), readyStops(func(s *BranchStops) { s.At, s.Push.State, s.Queue.State = StopPush, StopRunning, StopNotStarted })},
	{"a required check that runs, and one that isn't required failed", readyFacts(func(f *StopFacts) {
		f.Status, f.Checks[0] = StatusProcessing, annotatedCheck("ci/test", AnnotationInProgress)
		f.Annotations = []Annotation{{Name: "ci/lint", Status: AnnotationFailed}, {Name: "ci/test", Status: AnnotationInProgress}}
	}), readyStops(func(s *BranchStops) {
		s.At, s.Queue.State = StopChecks, StopNotStarted
		s.Checks = ChecksStop{State: StopRunning, Count: 2, RunningCount: 1, RequiredCount: 1, FailedNames: []string{"ci/lint"}}
	})},
	{"a required check failed", readyFacts(func(f *StopFacts) {
		f.Status, f.Checks[0] = StatusBlocked, annotatedCheck("ci/test", AnnotationFailed)
		f.Annotations = []Annotation{{Name: "ci/lint", Status: AnnotationFailed}, {Name: "ci/test", Status: AnnotationFailed}, {Name: "ci/web", Status: AnnotationSuccessful}}
	}), readyStops(func(s *BranchStops) {
		s.At, s.Queue.State = StopChecks, StopNotStarted
		s.Checks = ChecksStop{State: StopFailed, Count: 3, PassedCount: 1, RequiredCount: 1, FailedNames: []string{"ci/test", "ci/lint"}}
	})},
	{"a required check that never reported", readyFacts(func(f *StopFacts) {
		f.Status, f.Checks[0], f.Annotations = StatusBlocked, annotatedCheck("ci/test", ""), nil
	}), readyStops(func(s *BranchStops) {
		s.At, s.Queue.State = StopChecks, StopNotStarted
		s.Checks = ChecksStop{State: StopNotStarted, Count: 1, RequiredCount: 1, FailedNames: []string{}}
	})},
	{"checks that nothing requires, one failed", readyFacts(func(f *StopFacts) {
		f.Checks = f.Checks[1:]
		f.Annotations = []Annotation{{Name: "ci/lint", Status: AnnotationFailed}, {Name: "ci/test", Status: AnnotationPending}}
	}), readyStops(func(s *BranchStops) {
		s.Checks = ChecksStop{State: StopFailed, Count: 2, RunningCount: 1, FailedNames: []string{"ci/lint"}}
	})},
	{"a required preview on its way", readyFacts(func(f *StopFacts) {
		f.Status, f.Previews = StatusProcessing, []EnvironmentFacts{environmentAt("preview", mainHead, OutOfSync, Healthy)}
		f.Checks = append(f.Checks, annotatedCheck("delivery/preview", AnnotationInProgress))
		f.Annotations = append(f.Annotations, Annotation{Name: "delivery/preview", Status: AnnotationInProgress})
	}), readyStops(func(s *BranchStops) {
		s.At, s.Preview.State, s.Queue.State = StopPreview, StopRunning, StopNotStarted
	})},
	{"a required preview not started, with no environment yet", readyFacts(func(f *StopFacts) {
		f.Status, f.Previews, f.Checks = StatusBlocked, nil, append(f.Checks, annotatedCheck("delivery/preview", ""))
	}), readyStops(func(s *BranchStops) {
		s.At, s.Preview, s.Queue.State = StopPreview, PreviewStop{State: StopNotStarted, Environments: []StopEnvironment{}}, StopNotStarted
	})},
	{"two previews, one delivered and one that failed", readyFacts(func(f *StopFacts) {
		f.Previews = []EnvironmentFacts{environmentAt("docs", branchHead, Synced, Healthy), environmentAt("preview", mainHead, SyncError, Healthy)}
	}), readyStops(func(s *BranchStops) {
		s.Preview = PreviewStop{State: StopFailed, Environments: environmentLinks("docs", "preview")}
	})},
	{"a preview at its head whose workloads fail", readyFacts(func(f *StopFacts) { f.Previews[0].Health = Degraded }), readyStops(func(s *BranchStops) { s.Preview.State = StopFailed })},
	{"a preview paused before its head", readyFacts(func(f *StopFacts) {
		f.Previews[0] = pausedEnvironment(environmentAt("preview", mainHead, OutOfSync, Healthy))
	}), readyStops(func(s *BranchStops) {
		s.Preview.State, s.Preview.Paused = StopWaiting, true
	})},
	{"no preview", readyFacts(func(f *StopFacts) { f.Previews = nil }), readyStops(func(s *BranchStops) {
		s.Preview = PreviewStop{State: StopSkipped, Environments: []StopEnvironment{}}
	})},
	{"an agent that reads it", readyFacts(func(f *StopFacts) {
		f.Status, f.Reviews, f.Reader = StatusProcessing, nil, &stopPeople.reviewer
		f.Checks[1] = Check{Kind: CheckApprovals, Required: 1, Reviewer: ReviewerRunning}
	}), readyStops(func(s *BranchStops) {
		s.At, s.Review, s.Queue.State = StopReview, ReviewStop{State: StopRunning, RequiredCount: 1, By: &stopPeople.reviewer}, StopNotStarted
	})},
	{"nobody approved it, but its author", readyFacts(func(f *StopFacts) {
		f.Status, f.Checks[1], f.Reviews = StatusBlocked, approvedCheck(0, 1), []Review{submittedReview(stopPeople.alice, auth.KindUser, ReviewApproved, 5)}
	}), readyStops(func(s *BranchStops) {
		s.At, s.Review, s.Queue.State = StopReview, ReviewStop{State: StopWaiting, RequiredCount: 1}, StopNotStarted
	})},
	{"changes requested by an agent", readyFacts(func(f *StopFacts) {
		f.Status, f.Checks[1], f.Reviews = StatusBlocked, approvedCheck(0, 1), []Review{submittedReview(stopPeople.reviewer, auth.KindAgent, ReviewChangesRequested, 5)}
	}), readyStops(func(s *BranchStops) {
		s.At, s.Review, s.Queue.State = StopReview, ReviewStop{State: StopFailed, RequiredCount: 1, By: &stopPeople.reviewer}, StopNotStarted
	})},
	{"approved with a comment left open", readyFacts(func(f *StopFacts) { f.Status, f.Checks[2] = StatusBlocked, threadsCheck(2) }), readyStops(func(s *BranchStops) {
		s.At, s.Review.State, s.Review.By, s.Review.OpenThreadCount, s.Queue.State = StopReview, StopWaiting, nil, 2, StopNotStarted
	})},
	{"two approvals, the latest of whom names it, where one is enough", readyFacts(func(f *StopFacts) {
		f.Reviews = append(f.Reviews, submittedReview(stopPeople.reviewer, auth.KindAgent, ReviewApproved, 7))
		f.Checks[1].Count = 2
	}), readyStops(func(s *BranchStops) { s.Review.ApprovalCount, s.Review.By = 2, &stopPeople.reviewer })},
	{"no review required, and none", readyFacts(func(f *StopFacts) { f.Checks, f.Reviews = f.Checks[:1], nil }), readyStops(func(s *BranchStops) { s.Review = ReviewStop{State: StopSkipped} })},
	{"no review required, and a comment", readyFacts(func(f *StopFacts) {
		f.Checks, f.Reviews = f.Checks[:1], []Review{submittedReview(stopPeople.dana, auth.KindUser, ReviewNeutral, 5)}
	}), readyStops(func(s *BranchStops) { s.Review = ReviewStop{State: StopDone, By: &stopPeople.dana} })},
	{"auto-merge on before it is Ready", readyFacts(func(f *StopFacts) {
		f.Status, f.Checks[3], f.Queue.AutoMergeOn = StatusBlocked, issueCheck(false), true
	}), readyStops(func(s *BranchStops) {
		s.At, s.Push.State, s.Push.IssueMissing, s.Queue = StopPush, StopWaiting, true, &QueueStop{State: StopNotStarted, AutoMergeOn: true}
	})},
	{"auto-merge on, about to enter the queue", readyFacts(func(f *StopFacts) { f.Queue.AutoMergeOn = true }), readyStops(func(s *BranchStops) { s.Queue = &QueueStop{State: StopRunning, AutoMergeOn: true} })},
	{"second in the queue", readyFacts(func(f *StopFacts) {
		f.Queue = &QueueFacts{AutoMergeOn: true, Position: 2, Since: stopTime(8), Testing: true}
	}), readyStops(func(s *BranchStops) {
		s.Queue = &QueueStop{State: StopRunning, AutoMergeOn: true, Position: 2, Since: stopTime(8), Testing: true}
	})},
	{"taken out of the queue", readyFacts(func(f *StopFacts) { f.Queue = &QueueFacts{Refused: true, RefusedMessage: "It conflicts with main."} }), readyStops(func(s *BranchStops) {
		s.Queue = &QueueStop{State: StopFailed, Message: "It conflicts with main."}
	})},
	{"read by a visitor", readyFacts(func(f *StopFacts) { f.Queue = nil }), readyStops(func(s *BranchStops) { s.Queue = nil })},
	{"merged, on its way to production", mergedFacts(func(f *StopFacts) { f.Followers[0].Sync = OutOfSync }), mergedStops(func(s *BranchStops) { s.Live.State = StopRunning })},
	{"merged, held by production a moment ago", mergedFacts(func(*StopFacts) {}), mergedStops(func(s *BranchStops) { s.Live.State = StopRunning })},
	{"merged, and production gave up", mergedFacts(func(f *StopFacts) {
		f.Followers = append(f.Followers, environmentAt("staging", mainHead, SyncError, Healthy))
	}), mergedStops(func(s *BranchStops) {
		s.Live = LiveStop{State: StopFailed, Environments: environmentLinks("production", "staging")}
	})},
	{"merged, and production paused", mergedFacts(func(f *StopFacts) {
		f.Followers[0] = pausedEnvironment(environmentAt("production", mainHead, OutOfSync, Healthy))
	}), mergedStops(func(s *BranchStops) {
		s.Live.State, s.Live.Paused = StopWaiting, true
	})},
	{"live, read by a visitor", mergedFacts(func(f *StopFacts) { f.DeliveredAt, f.DeliveredSomewhere, f.Queue = stopTime(14), true, nil }), mergedStops(func(s *BranchStops) {
		s.Live.State, s.Live.Since = StopDone, stopTime(14)
	})},
	{"live since before deliveries were recorded", mergedFacts(func(f *StopFacts) { f.DeliveredAt, f.DeliveredSomewhere = stopTime(10), true }), mergedStops(func(s *BranchStops) { s.Live.State = StopDone })},
	{"merged before an environment followed main", mergedFacts(func(f *StopFacts) { f.DeliveredAt = stopTime(10) }), mergedStops(func(s *BranchStops) { s.Live.State = StopDone })},
	{"merged where nothing follows main", mergedFacts(func(f *StopFacts) { f.DeliveredAt, f.Followers = stopTime(10), nil }), mergedStops(func(s *BranchStops) {
		s.Live = LiveStop{State: StopSkipped, Environments: []StopEnvironment{}}
	})},
	{"archived once it merged, its preview torn down", mergedFacts(func(f *StopFacts) {
		f.Archived, f.Previews[0], f.DeliveredAt, f.DeliveredSomewhere = true, endedEnvironment(f.Previews[0]), stopTime(14), true
	}), mergedStops(func(s *BranchStops) {
		s.Preview, s.Live.State, s.Live.Since = PreviewStop{State: StopDone, Environments: []StopEnvironment{}, TornDown: true}, StopDone, stopTime(14)
	})},
	{"merged with no review at all", mergedFacts(func(f *StopFacts) { f.Checks, f.Reviews = f.Checks[:1], nil }), mergedStops(func(s *BranchStops) {
		s.Review, s.Live.State = ReviewStop{State: StopSkipped}, StopRunning
	})},
	{"archived unmerged, with a check that never ended and nobody's approval", readyFacts(func(f *StopFacts) {
		f.Status, f.Archived, f.Previews, f.Reviews = StatusProcessing, true, nil, nil
		f.Checks[0], f.Checks[1] = annotatedCheck("ci/test", AnnotationInProgress), approvedCheck(0, 1)
		f.Annotations[0].Status = AnnotationInProgress
	}), readyStops(func(s *BranchStops) {
		s.At, s.Checks = StopChecks, ChecksStop{State: StopNotStarted, Count: 1, RunningCount: 1, RequiredCount: 1, FailedNames: []string{}}
		s.Preview, s.Review = PreviewStop{State: StopSkipped, Environments: []StopEnvironment{}}, ReviewStop{State: StopNotStarted, RequiredCount: 1}
		s.Queue, s.Live = &QueueStop{State: StopSkipped}, LiveStop{State: StopSkipped, Environments: []StopEnvironment{}}
	})},
}

func TestStopsOf(t *testing.T) {
	for _, tt := range stopsTests {
		t.Run(tt.name, func(t *testing.T) {
			got := StopsOf(tt.facts)
			if !reflect.DeepEqual(got, tt.want) {
				gotText, _ := json.Marshal(got) // their pointers read as what they point at
				wantText, _ := json.Marshal(tt.want)
				t.Errorf("StopsOf() =\n%s, want\n%s", gotText, wantText)
			}
		})
	}
}
