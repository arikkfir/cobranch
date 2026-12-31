package graphql

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/overview"
)

// onToday readies website's figures (onFigures), and an issue of website whose agent, Scout, asks Olivia something; and
// what she answered today.
func onToday(f *orgFixture) {
	onFigures(fixed(""))(f)
	withIssues(olivia)(f)
	issue := &f.issueStore.Issues[0]
	issue.Assignee = &issues.Principal{ID: f.scout.ID, DisplayName: "Scout", IsAgent: true}
	f.issueStore.Drives = append(f.issueStore.Drives, issues.Drive{ID: uuid.New(), OrgID: f.acme.ID, IssueID: issue.ID, Agent: *issue.Assignee, State: issues.DriveNeedsYou, Needs: issues.NeedsAnswer, Version: 1})
	f.issueStore.Asked = map[uuid.UUID]string{issue.ID: "The old logo, or the new?"}
	f.overviewStore.AnsweredBy[f.olivia.User.ID] = overview.Answered{ReviewCount: 2, PlanCount: 1, QuestionCount: 3, MergedBranchCount: 4}
}

// mentionOlivia has Max mention her on ACME-1, then on branch feature/login, then on website's delivery 1.
func mentionOlivia(f *orgFixture) {
	ctx := context.Background()
	issue, issueErr := f.chatStore.Issue(ctx, f.acme.ID, 1)
	branch, branchErr := f.chatStore.Subject(ctx, f.website.ID, "feature/login")
	delivery, deliveryErr := f.chatStore.Delivery(ctx, f.website.ID, 1)
	if err := errors.Join(issueErr, branchErr, deliveryErr); err != nil {
		panic(err)
	}
	for _, subj := range []chats.Subject{issue, branch, delivery} {
		if _, _, err := f.chatStore.StartThread(ctx, chats.Poster{ID: f.max.User.ID}, subj, uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), nil,
			chats.MessageContent{Body: "Is it yours?", MentionedIDs: []uuid.UUID{f.olivia.User.ID}}); err != nil {
			panic(err)
		}
	}
}

// TestMentionQueries checks who reads that they were mentioned, and that opening a mention takes it off their list.
func TestMentionQueries(t *testing.T) {
	ask := ofAcme(`today { mentions { count mentions { author { displayName } text issue { identifier } branch { repository name } delivery { repository number } } } }`)
	open := func(f *orgFixture) string {
		mentions, err := f.chats.Mentions(context.Background(), f.olivia.User, f.acme.ID)
		if err != nil {
			panic(err)
		}
		return `mutation { openMention(organizationID: "` + f.acme.ID.String() + `", messageID: "` + mentions.Mentions[0].Message.ID.String() + `") }`
	}
	left := func(want int64) func(*testing.T, *orgFixture, string) {
		return func(t *testing.T, f *orgFixture, _ string) {
			if got, err := f.chats.Mentions(context.Background(), f.olivia.User, f.acme.ID); err != nil || got.Count != want {
				t.Errorf("Olivia has %d mentions left, %v; want %d", got.Count, err, want)
			}
		}
	}
	runOrgCases(t, []orgCase{
		{name: "whom they mention", viewer: olivia, before: mentionOlivia, document: ask,
			want: []string{`"mentions":{"count":3,"mentions":[{"author":{"displayName":"Max"},"text":"Is it yours?","issue":null,"branch":null,"delivery":{"repository":"website","number":1}}`,
				`"issue":null,"branch":{"repository":"website","name":"feature/login"},"delivery":null}`, `"issue":{"identifier":"ACME-1"},"branch":null,"delivery":null}`}},
		{name: "anyone else", viewer: maxim, before: mentionOlivia, document: ask, want: []string{`"mentions":{"count":0,"mentions":[]}`}},
		{name: "opening one", viewer: olivia, before: mentionOlivia, document: open, want: []string{`"openMention":true`}, check: left(2)},
		{name: "opening another's", viewer: maxim, before: mentionOlivia, document: open, want: []string{`"openMention":true`}, check: left(3)},
		{name: "opening one as an outsider", viewer: nia, before: mentionOlivia, document: open, wantCode: notFound, check: left(3)},
	})
}

// TestTodayQueries checks Organization.today for each kind of viewer, as TestOrganizationToday does GET
// /v1/orgs/{org}/today.
func TestTodayQueries(t *testing.T) {
	ask := func(args string) string {
		return `today` + args + ` { moving { count needsViewerCount nextCursor branches { need repository branch { name status } issues { number } } } ` +
			`issues { count issues { question issue { identifier } } } landed { count branches { name status } } mains { repository main { state } } ` +
			`answered { reviewCount planCount questionCount mergedBranchCount } }`
	}
	runOrgCases(t, []orgCase{
		{name: "what moves, what waits, where main runs and what one answered", viewer: olivia, before: onToday, document: ofAcme(ask(`(zone: "Asia/Jerusalem")`)),
			want: []string{`"moving":{"count":2,"needsViewerCount":1,"nextCursor":null,"branches":[{"need":"FIX","repository":"website","branch":{"name":"feature","status":"BLOCKED"},"issues":[]}`,
				`{"need":null,"repository":"website","branch":{"name":"feature/login","status":"PROCESSING"},"issues":[]}]}`,
				`"issues":{"count":1,"issues":[{"question":"The old logo, or the new?","issue":{"identifier":"ACME-1"}}]},"landed":{"count":0,"branches":[]}`,
				`"state":"UNDELIVERED"}},{"repository":"website","main":{"state":"DELIVERING"}}]`,
				`"answered":{"reviewCount":2,"planCount":1,"questionCount":3,"mergedBranchCount":4}`}},
		{name: "what landed", viewer: olivia, document: ofAcme(ask("")), want: []string{`"landed":{"count":1,"branches":[{"name":"feature","status":"MERGED"}]}`},
			before: func(f *orgFixture) {
				f.codeStore.UpdateBranch(f.website.ID, "feature", func(b *code.Branch) {
					b.Status, b.Merge = code.StatusMerged, &code.Merge{Head: b.Head, By: &code.Principal{ID: f.olivia.User.ID}, At: justNow}
				})
			}},
		{name: "one principal's branches", viewer: olivia, before: onToday, want: []string{`"moving":{"count":0,"needsViewerCount":0,"nextCursor":null,"branches":[]}`},
			document: func(f *orgFixture) string { return ofAcme(ask(`(principalID: "` + f.max.User.ID.String() + `")`))(f) }},
		{name: "a cursor nobody answered", viewer: olivia, document: ofAcme(ask(`(after: "x")`)), wantCode: badUserInput, wantReason: "cursor.invalid"},
		{name: "a zone that isn't one", viewer: olivia, document: ofAcme(ask(`(zone: "Mars/Olympus")`)), wantCode: badUserInput, wantReason: "overview.zone_invalid"},
		{name: "as an outsider", viewer: nia, document: ofAcme(ask("")), want: []string{`"organization":null`}},
	})
}

func TestRepositoryStandingsQueries(t *testing.T) {
	ask := ofAcme(`repositoryStandings { repository standing { main { state } branches { openCount movingCount needsViewerCount queuedCount } } }`)
	runOrgCases(t, []orgCase{
		{name: "each repository the viewer reads", viewer: olivia, document: onFigures(ask),
			want: []string{`"repositoryStandings":[{"repository":"website","standing":{"main":{"state":"DELIVERING"},"branches":{"openCount":2,"movingCount":1,"needsViewerCount":1,"queuedCount":0}}}]`}},
		{name: "as a visitor, whom nothing waits for", before: pushedPublicWebsite, document: onFigures(ask),
			want: []string{`"branches":{"openCount":2,"movingCount":1,"needsViewerCount":null,"queuedCount":null}}}]`}},
		{name: "as an outsider", viewer: nia, document: ask, want: []string{`"organization":null`}},
	})
}
