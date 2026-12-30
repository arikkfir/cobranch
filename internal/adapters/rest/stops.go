package rest

import (
	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/services/code"
)

// branchStops are a branch's stops as the API shows them, whichever read answers the branch; nil for none.
func branchStops(s *code.BranchStops) *commonapi.BranchStops {
	if s == nil {
		return nil
	}
	return &commonapi.BranchStops{At: commonapi.BranchStopsAt(s.At),
		Push: commonapi.PushStop{State: commonapi.StopState(s.Push.State), CommitCount: s.Push.CommitCount, PushedAt: s.Push.PushedAt.UTC(), IssueMissing: s.Push.IssueMissing,
			Conflicting: s.Push.Conflicting},
		Checks: commonapi.ChecksStop{State: commonapi.StopState(s.Checks.State), Count: s.Checks.Count, PassedCount: s.Checks.PassedCount, RunningCount: s.Checks.RunningCount,
			RequiredCount: s.Checks.RequiredCount, RequiredPassedCount: s.Checks.RequiredPassedCount, FailedNames: nonNil(s.Checks.FailedNames)},
		Preview: commonapi.PreviewStop{State: commonapi.StopState(s.Preview.State), Environments: mapAll(s.Preview.Environments, stopEnvironment), Paused: s.Preview.Paused, TornDown: s.Preview.TornDown},
		Review: commonapi.ReviewStop{State: commonapi.StopState(s.Review.State), ApprovalCount: s.Review.ApprovalCount, RequiredCount: s.Review.RequiredCount,
			OpenThreadCount: s.Review.OpenThreadCount, By: principal(s.Review.By)},
		Queue: queueStop(s.Queue),
		Live:  commonapi.LiveStop{State: commonapi.StopState(s.Live.State), Environments: mapAll(s.Live.Environments, stopEnvironment), Paused: s.Live.Paused, Since: utc(s.Live.Since)}}
}

func stopEnvironment(e code.StopEnvironment) commonapi.StopEnvironment {
	return commonapi.StopEnvironment{Name: e.Name, Url: optional(e.URL)}
}

func queueStop(q *code.QueueStop) *commonapi.QueueStop {
	if q == nil {
		return nil
	}
	out := &commonapi.QueueStop{State: commonapi.StopState(q.State), AutoMergeOn: q.AutoMergeOn, Since: utc(q.Since), Testing: q.Testing, Message: optional(q.Message),
		MergedBy: principal(q.MergedBy), MergedAt: utc(q.MergedAt)}
	if q.Position > 0 {
		out.Position = &q.Position
	}
	return out
}
