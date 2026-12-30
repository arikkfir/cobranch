package rest

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/reposapi"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/code"
)

// onWrittenOverview is path with website's overview written from its commit b, and a newer one that failed.
func onWrittenOverview(path string) func(*orgFixture) string {
	return func(f *orgFixture) string {
		at := time.Date(2026, 11, 2, 14, 20, 0, 0, time.UTC)
		f.codeStore.Overviews.Facts = map[uuid.UUID]code.OverviewFacts{f.website.ID: {OrgID: f.acme.ID, HasMain: true, WritesOverviews: true, HasModel: true,
			Look: &code.OverviewLook{Needed: true, Text: &code.OverviewText{Markdown: "See [the server](./cmd/server/).", Commit: shaOf("b"), WrittenAt: at},
				Failure: &code.OverviewFailure{FailedAt: at.Add(time.Hour), Reason: code.OverviewKeyRefused, Provider: "anthropic"}}}}
		return path
	}
}

func TestWrittenOverview(t *testing.T) {
	t.Parallel()
	const overview = "/v1/orgs/acme/repos/website/written-overview"
	at := time.Date(2026, 11, 2, 14, 20, 0, 0, time.UTC)
	runOrgCases(t, []orgCase{
		{name: "one written, and a newer one that failed, for who may change the models", viewer: olivia, method: "GET", path: onWrittenOverview(overview), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				got := decode[reposapi.WrittenOverview](t, body)
				if got.State != reposapi.WrittenOverviewStateFailed || got.Text == nil || *got.Text != "See [the server](./cmd/server/)." || got.Commit == nil || *got.Commit != shaOf("b") ||
					got.WrittenAt == nil || !got.WrittenAt.Equal(at) || got.Html == nil || !strings.Contains(*got.Html, `href="/acme/website/tree/`) {
					t.Errorf("written overview = %s", body)
				}
				if got.Failure == nil || *got.Failure != (reposapi.WrittenOverviewFailure{FailedAt: at.Add(time.Hour), Reason: reposapi.WrittenOverviewFailureReasonKeyRefused, Provider: "anthropic"}) {
					t.Errorf("written overview = %s, want the failure of a refused key", body)
				}
			}},
		{name: "the same for who may not", viewer: maxReading, method: "GET", path: onWrittenOverview(overview), wantStatus: 200,
			check: func(t *testing.T, _ *orgFixture, body []byte) {
				if got := decode[reposapi.WrittenOverview](t, body); got.State != reposapi.WrittenOverviewStateFailed || got.Text == nil || got.Failure != nil {
					t.Errorf("written overview = %s, want it without its failure", body)
				}
			}},
		{name: "what the caller holds", viewer: olivia, method: "GET", path: onWrittenOverview(overview), wantStatus: 304,
			headerFor: func(f *orgFixture) http.Header { return held(olivia, onWrittenOverview(overview))(f) }},
		{name: "one that was searched for secrets, for a visitor of a public repository", viewer: nia, method: "GET", path: func(f *orgFixture) string {
			publicAcme(f)
			f.store.Grant(auth.AnonymousID, auth.RolePublicReader, auth.ScopeRepository, f.website.ID)
			f.codeStore.Overviews.Public = map[uuid.UUID]*code.OverviewText{f.website.ID: {Markdown: "It launches rockets.", Commit: shaOf("b"), WrittenAt: at}}
			return onWrittenOverview(overview)(f)
		}, wantStatus: 200, check: func(t *testing.T, _ *orgFixture, body []byte) {
			got := decode[reposapi.WrittenOverview](t, body)
			if got.State != reposapi.WrittenOverviewStateWritten || got.Text == nil || *got.Text != "It launches rockets." || got.Html == nil || got.Failure != nil {
				t.Errorf("written overview = %s, want the public one", body)
			}
		}},
		{name: "as an outsider", viewer: nia, method: "GET", path: onWrittenOverview(overview), wantStatus: 404, wantCode: "repository.not_found"},
	})
}
