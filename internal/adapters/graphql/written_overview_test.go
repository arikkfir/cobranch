package graphql

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/code"
)

func TestWrittenOverviewQuery(t *testing.T) {
	ask := ofAcme(`repository(slug: "website") { writtenOverview { state text html commit writtenAt failure { failedAt reason provider } } }`)
	at := time.Date(2026, 11, 2, 14, 20, 0, 0, time.UTC)
	with := func(facts code.OverviewFacts) func(*orgFixture) string {
		return func(f *orgFixture) string {
			facts.OrgID = f.acme.ID
			f.codeStore.Overviews.Facts = map[uuid.UUID]code.OverviewFacts{f.website.ID: facts}
			return ask(f)
		}
	}
	commit := strings.Repeat("b", 40)
	runOrgCases(t, []orgCase{
		{name: "one written, and a newer one that failed", viewer: olivia, document: with(code.OverviewFacts{HasMain: true, WritesOverviews: true, HasModel: true,
			Look: &code.OverviewLook{Needed: true, Text: &code.OverviewText{Markdown: "It launches rockets.", Commit: commit, WrittenAt: at},
				Failure: &code.OverviewFailure{FailedAt: at.Add(time.Hour), Reason: code.OverviewProviderFailed, Provider: "anthropic"}}}),
			want: []string{`"writtenOverview":{"state":"FAILED","text":"It launches rockets.","html":"`, `"commit":"` + commit + `","writtenAt":"2026-11-02T14:20:00Z",` +
				`"failure":{"failedAt":"2026-11-02T15:20:00Z","reason":"PROVIDER_FAILED","provider":"anthropic"}`}},
		{name: "turned off", viewer: olivia, document: with(code.OverviewFacts{HasMain: true}),
			want: []string{`"writtenOverview":{"state":"OFF","text":null,"html":null,"commit":null,"writtenAt":null,"failure":null}`}},
		{name: "as an outsider", viewer: nia, document: with(code.OverviewFacts{}), want: []string{`"organization":null`}},
	})
}
