package graphql

import (
	"strings"

	"cobranch.dev/internal/services/code"
)

// branchStops are a branch's stops as the schema shows them, whichever field answers the branch; nil for none.
func branchStops(s *code.BranchStops) *BranchStops {
	if s == nil {
		return nil
	}
	return &BranchStops{At: BranchStop(strings.ToUpper(string(s.At))),
		Push: &PushStop{State: stopState(s.Push.State), CommitCount: s.Push.CommitCount, PushedAt: s.Push.PushedAt.UTC(), IssueMissing: s.Push.IssueMissing,
			Conflicting: s.Push.Conflicting},
		Checks: &ChecksStop{State: stopState(s.Checks.State), Count: s.Checks.Count, PassedCount: s.Checks.PassedCount, RunningCount: s.Checks.RunningCount,
			RequiredCount: s.Checks.RequiredCount, RequiredPassedCount: s.Checks.RequiredPassedCount, FailedNames: append([]string{}, s.Checks.FailedNames...)},
		Preview: &PreviewStop{State: stopState(s.Preview.State), Environments: mapAll(s.Preview.Environments, stopEnvironment), Paused: s.Preview.Paused, TornDown: s.Preview.TornDown},
		Review: &ReviewStop{State: stopState(s.Review.State), ApprovalCount: s.Review.ApprovalCount, RequiredCount: s.Review.RequiredCount,
			OpenThreadCount: s.Review.OpenThreadCount, By: commitPrincipal(s.Review.By)},
		Queue: queueStop(s.Queue),
		Live:  &LiveStop{State: stopState(s.Live.State), Environments: mapAll(s.Live.Environments, stopEnvironment), Paused: s.Live.Paused, Since: utc(s.Live.Since)}}
}

func stopState(s code.StopState) StopState {
	return StopState(strings.ToUpper(string(s)))
}

func stopEnvironment(e code.StopEnvironment) *StopEnvironment {
	return &StopEnvironment{Name: e.Name, URL: optional(e.URL)}
}

func queueStop(q *code.QueueStop) *QueueStop {
	if q == nil {
		return nil
	}
	out := &QueueStop{State: stopState(q.State), AutoMergeOn: q.AutoMergeOn, Since: utc(q.Since), Testing: q.Testing, Message: optional(q.Message),
		MergedBy: commitPrincipal(q.MergedBy), MergedAt: utc(q.MergedAt)}
	if q.Position > 0 {
		out.Position = &q.Position
	}
	return out
}
