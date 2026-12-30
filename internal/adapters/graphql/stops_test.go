package graphql

import (
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
)

// withStops is viewer once website's feature, linked to ACME-1, stands in the merge queue, approved by Dana, and its
// archived feature/two is live.
func withStops(viewer func(f *orgFixture) *auth.Authentication) func(f *orgFixture) *auth.Authentication {
	at := time.Date(2026, 12, 29, 9, 0, 0, 0, time.UTC)
	dana := &code.Principal{ID: uuid.New(), DisplayName: "Dana"}
	queued := &code.BranchStops{At: code.StopQueue, Push: code.PushStop{State: code.StopDone, CommitCount: new(4), PushedAt: at},
		Checks:  code.ChecksStop{State: code.StopDone, Count: 3, PassedCount: 1, RunningCount: 1, RequiredCount: 1, RequiredPassedCount: 1, FailedNames: []string{"ci/lint"}},
		Preview: code.PreviewStop{State: code.StopWaiting, Environments: []code.StopEnvironment{{Name: "previews", URL: "https://feature.example.com"}, {Name: "docs"}}, Paused: true},
		Review:  code.ReviewStop{State: code.StopDone, ApprovalCount: 2, RequiredCount: 1, By: dana},
		Queue:   &code.QueueStop{State: code.StopRunning, AutoMergeOn: true, Position: 1, Since: &at, Testing: true}, Live: code.LiveStop{State: code.StopNotStarted}}
	live := &code.BranchStops{At: code.StopLive, Push: code.PushStop{State: code.StopDone, PushedAt: at}, Checks: code.ChecksStop{State: code.StopSkipped},
		Preview: code.PreviewStop{State: code.StopDone, TornDown: true}, Review: code.ReviewStop{State: code.StopSkipped},
		Queue: &code.QueueStop{State: code.StopDone, MergedBy: dana, MergedAt: &at},
		Live:  code.LiveStop{State: code.StopDone, Environments: []code.StopEnvironment{{Name: "production"}}, Since: &at}}
	return withLinks(func(f *orgFixture) *auth.Authentication {
		f.codeStore.UpdateBranch(f.website.ID, "feature", func(b *code.Branch) { b.Stops = queued })
		f.codeStore.Archived[f.website.ID] = []code.ArchivedBranch{{ID: archivedID(2), Number: 12, Name: "feature/two", Head: shaOf("d"), CreatedAt: at,
			ArchivedAt: at, Cause: git.ArchivePushed, Merge: &code.Merge{Head: shaOf("d"), At: at}, Stops: live}}
		for id, b := range f.issueStore.Live {
			if b.Name == "feature" {
				f.issueStore.Stops[id] = queued
			}
		}
		return viewer(f)
	})
}

// TestBranchStops checks that a branch, live or archived or linked to an issue, answers its stops, and main none.
func TestBranchStops(t *testing.T) {
	const fields = `stops { at push { state commitCount pushedAt issueMissing conflicting } ` +
		`checks { state count passedCount runningCount requiredCount requiredPassedCount failedNames } ` +
		`preview { state environments { name url } paused tornDown } review { state approvalCount requiredCount openThreadCount by { displayName } } ` +
		`queue { state autoMergeOn position since testing message mergedBy { displayName } mergedAt } live { state environments { name url } paused since } }`
	const queued = `"stops":{"at":"QUEUE","push":{"state":"DONE","commitCount":4,"pushedAt":"2026-12-29T09:00:00Z","issueMissing":false,"conflicting":false},` +
		`"checks":{"state":"DONE","count":3,"passedCount":1,"runningCount":1,"requiredCount":1,"requiredPassedCount":1,"failedNames":["ci/lint"]},` +
		`"preview":{"state":"WAITING","environments":[{"name":"previews","url":"https://feature.example.com"},{"name":"docs","url":null}],"paused":true,"tornDown":false},` +
		`"review":{"state":"DONE","approvalCount":2,"requiredCount":1,"openThreadCount":0,"by":{"displayName":"Dana"}},` +
		`"queue":{"state":"RUNNING","autoMergeOn":true,"position":1,"since":"2026-12-29T09:00:00Z","testing":true,"message":null,"mergedBy":null,"mergedAt":null},` +
		`"live":{"state":"NOT_STARTED","environments":[],"paused":false,"since":null}}`
	repository := func(fields string) func(*orgFixture) string {
		return fixed(`{ organization(slug: "acme") { repository(slug: "website") { ` + fields + ` } } }`)
	}
	runOrgCases(t, []orgCase{
		{name: "a branch", viewer: withStops(olivia), document: repository(`branch(name: "feature") { ` + fields + ` }`), want: []string{queued}},
		{name: "main", viewer: withStops(olivia), document: repository(`branch(name: "main") { stops { at } }`), want: []string{`"stops":null`}},
		{name: "an archived branch", viewer: withStops(olivia), document: repository(`archivedBranch(id: "` + archivedID(2).String() + `") { ` + fields + ` }`),
			want: []string{`"stops":{"at":"LIVE","push":{"state":"DONE","commitCount":null,`, `"failedNames":[]`, `"tornDown":true`, `"by":null`, `"position":null`,
				`"mergedBy":{"displayName":"Dana"},"mergedAt":"2026-12-29T09:00:00Z"`,
				`"live":{"state":"DONE","environments":[{"name":"production","url":null}],"paused":false,"since":"2026-12-29T09:00:00Z"}`}},
		{name: "an issue's branches", viewer: withStops(maxim), document: fixed(`{ organization(slug: "acme") { issue(number: 1) { branches { name ` + fields + ` } } } }`),
			want: []string{`"name":"feature",` + queued}},
	})
}
