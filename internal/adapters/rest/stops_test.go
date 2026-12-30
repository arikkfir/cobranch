package rest

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
)

// stopsQueued are the stops of a branch first in the merge queue, approved by Dana, and stopsLive of one a visitor reads
// once its merge runs in production. queuedBody and liveBody are how the API writes them.
var (
	stopsAt     = time.Date(2026, 12, 29, 9, 0, 0, 0, time.UTC)
	stopsDana   = &code.Principal{ID: uuid.MustParse("00000000-0000-4000-8000-0000000000da"), DisplayName: "Dana", Username: "dana"}
	stopsQueued = &code.BranchStops{At: code.StopQueue, Push: code.PushStop{State: code.StopDone, CommitCount: new(4), PushedAt: stopsAt},
		Checks: code.ChecksStop{State: code.StopDone, Count: 3, PassedCount: 1, RunningCount: 1, RequiredCount: 1, RequiredPassedCount: 1, FailedNames: []string{"ci/lint"}},
		Preview: code.PreviewStop{State: code.StopWaiting, Environments: []code.StopEnvironment{{Name: "previews", URL: "https://feature.example.com"}, {Name: "docs"}},
			Paused: true},
		Review: code.ReviewStop{State: code.StopDone, ApprovalCount: 2, RequiredCount: 1, By: stopsDana},
		Queue:  &code.QueueStop{State: code.StopRunning, AutoMergeOn: true, Position: 1, Since: &stopsAt, Testing: true},
		Live:   code.LiveStop{State: code.StopNotStarted, Environments: []code.StopEnvironment{{Name: "production"}}}}
	stopsLive = &code.BranchStops{At: code.StopLive, Push: code.PushStop{State: code.StopDone, PushedAt: stopsAt},
		Checks: code.ChecksStop{State: code.StopSkipped}, Preview: code.PreviewStop{State: code.StopDone, TornDown: true},
		Review: code.ReviewStop{State: code.StopSkipped}, Queue: &code.QueueStop{State: code.StopDone, MergedBy: stopsDana, MergedAt: &stopsAt},
		Live: code.LiveStop{State: code.StopDone, Environments: []code.StopEnvironment{{Name: "production"}}, Since: &stopsAt}}
)

const (
	dana       = `{"displayName":"Dana","id":"00000000-0000-4000-8000-0000000000da","username":"dana"}`
	queuedBody = `"stops":{"at":"queue","checks":{"count":3,"failedNames":["ci/lint"],"passedCount":1,"requiredCount":1,"requiredPassedCount":1,"runningCount":1,"state":"done"},` +
		`"live":{"environments":[{"name":"production"}],"paused":false,"state":"not_started"},` +
		`"preview":{"environments":[{"name":"previews","url":"https://feature.example.com"},{"name":"docs"}],"paused":true,"state":"waiting","tornDown":false},` +
		`"push":{"commitCount":4,"conflicting":false,"issueMissing":false,"pushedAt":"2026-12-29T09:00:00Z","state":"done"},` +
		`"queue":{"autoMergeOn":true,"position":1,"since":"2026-12-29T09:00:00Z","state":"running","testing":true},` +
		`"review":{"approvalCount":2,"by":` + dana + `,"openThreadCount":0,"requiredCount":1,"state":"done"}}`
	liveBody = `"stops":{"at":"live","checks":{"count":0,"failedNames":[],"passedCount":0,"requiredCount":0,"requiredPassedCount":0,"runningCount":0,"state":"skipped"},` +
		`"live":{"environments":[{"name":"production"}],"paused":false,"since":"2026-12-29T09:00:00Z","state":"done"},` +
		`"preview":{"environments":[],"paused":false,"state":"done","tornDown":true},` +
		`"push":{"conflicting":false,"issueMissing":false,"pushedAt":"2026-12-29T09:00:00Z","state":"done"},` +
		`"queue":{"autoMergeOn":false,"mergedAt":"2026-12-29T09:00:00Z","mergedBy":` + dana + `,"state":"done","testing":false},` +
		`"review":{"approvalCount":0,"openThreadCount":0,"requiredCount":0,"state":"skipped"}}`
)

// withStops is viewer once website's feature stands in the merge queue, its archived feature/two is live, and both are
// linked to ACME-1.
func withStops(viewer func(f *orgFixture) *auth.Authentication) func(f *orgFixture) *auth.Authentication {
	return withArchived(withLinks(withArchivedLink(func(f *orgFixture) *auth.Authentication {
		f.codeStore.UpdateBranch(f.website.ID, "feature", func(b *code.Branch) { b.Stops = stopsQueued })
		f.codeStore.Archived[f.website.ID][1].Stops = stopsLive
		for id, b := range f.issueStore.Live {
			if b.Name == "feature" {
				f.issueStore.Stops[id] = stopsQueued
			}
		}
		f.issueStore.Stops[archivedID(2)] = stopsLive
		return viewer(f)
	})))
}

// TestBranchStopsAPI checks that every read that answers a branch, live or archived, alone, in a list or linked to an
// issue, answers its stops, and that one without any leaves them out.
func TestBranchStopsAPI(t *testing.T) {
	t.Parallel()
	const website = "/v1/orgs/acme/repos/website"
	runOrgCases(t, []orgCase{
		{name: "a branch", viewer: withStops(olivia), method: http.MethodGet, path: fixed(website + "/branches/feature"), wantStatus: 200, check: bodyHolds(queuedBody)},
		{name: "main has none", viewer: withStops(olivia), method: http.MethodGet, path: fixed(website + "/branches/main"), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				if b := decode[commonapi.Branch](t, body); b.Stops != nil {
					t.Errorf("main = %s, want no stops", body)
				}
			}},
		{name: "the branches", viewer: withStops(olivia), method: http.MethodGet, path: fixed(website + "/branches"), wantStatus: 200, check: bodyHolds(queuedBody)},
		{name: "an archived branch", viewer: withStops(olivia), method: http.MethodGet, path: fixed(website + "/archived-branches/" + archivedID(2).String()), wantStatus: 200,
			check: bodyHolds(liveBody)},
		{name: "the archived branches", viewer: withStops(olivia), method: http.MethodGet, path: fixed(website + "/archived-branches"), wantStatus: 200, check: bodyHolds(liveBody)},
		{name: "an issue", viewer: withStops(maxim), method: http.MethodGet, path: fixed("/v1/orgs/acme/issues/1"), wantStatus: 200, check: bodyHolds(queuedBody, liveBody)},
		{name: "the issues", viewer: withStops(maxim), method: http.MethodGet, path: fixed("/v1/orgs/acme/issues"), wantStatus: 200, check: bodyHolds(queuedBody, liveBody)},
		{name: "an issue's branches", viewer: withStops(maxim), method: http.MethodGet, path: fixed("/v1/orgs/acme/issues/1/branches"), wantStatus: 200, check: bodyHolds(queuedBody)},
	})
}

// TestIssueTagFollowsItsBranches checks that an issue's ETag changes with each thing it shows of a branch linked to it.
func TestIssueTagFollowsItsBranches(t *testing.T) {
	t.Parallel()
	moved := *stopsQueued
	moved.Queue = &code.QueueStop{State: code.StopRunning, AutoMergeOn: true, Position: 2, Since: &stopsAt}
	seen := map[string]string{}
	for _, b := range []issues.BranchSummary{{}, {Number: 1}, {Name: "feature"}, {Status: "ready"}, {Deleted: true}, {Stage: issues.StageMerged},
		{Repository: issues.Repository{Slug: "website"}}, {Stops: stopsQueued}, {Stops: &moved}, {Stops: stopsLive}} {
		tag := issueTag(issues.Issue{Branches: []issues.BranchSummary{b}})
		body, err := json.Marshal(issueBranchSummary(b))
		if err != nil {
			t.Fatal(err)
		}
		if other, taken := seen[tag]; taken {
			t.Errorf("branches %s and %s give one ETag, %s", body, other, tag)
		}
		seen[tag] = string(body)
	}
}
