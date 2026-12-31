package postgres

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/postgres/postgrestest"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
)

// mentioning is what a message that says body and mentions principalIDs says.
func mentioning(body string, principalIDs ...uuid.UUID) chats.MessageContent {
	return chats.MessageContent{Body: body, MentionedIDs: principalIDs}
}

// unopened is reader's mentions in Acme that they haven't opened, of those on every issue and on website's.
func (f *chatFixture) unopened(t *testing.T, reader uuid.UUID) chats.Mentions {
	t.Helper()
	got, err := f.s.UnopenedMentions(asReader(reader), reader, f.acme.ID, nil, []uuid.UUID{f.website.ID}, 50)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

// bodies are what the messages of the mentions say.
func bodies(m chats.Mentions) []string {
	var out []string
	for _, mention := range m.Mentions {
		out = append(out, mention.Message.Body)
	}
	return out
}

// TestMentionsOfEachSubject checks that a mention on an issue, a branch and a delivery says where it is and who wrote it,
// the latest first, and that each is there only for who reads what it is on.
func TestMentionsOfEachSubject(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	ctx := asReader(f.olivia)
	links := &linkFixture{gitFixture: f.gitFixture, is: NewIssueStore(f.pool), cs: NewCodeStore(f.pool)}
	issue, err := f.s.Issue(ctx, f.acme.ID, links.createIssue(t, "Log in", "todo").Number)
	if err != nil {
		t.Fatal(err)
	}
	for i, subj := range []chats.Subject{issue, f.feature, f.deliveryChat(t)} {
		if _, _, err := f.s.StartThread(ctx, chats.Poster{ID: f.olivia}, subj, v7(), v7(), nil, mentioning([]string{"issue", "branch", "delivery"}[i], f.nia, f.olivia)); err != nil {
			t.Fatal(err)
		}
	}
	got := f.unopened(t, f.nia)
	if !slices.Equal(bodies(got), []string{"delivery", "branch", "issue"}) || got.Count != 3 {
		t.Fatalf("UnopenedMentions() = %+v; want the delivery's, the branch's and the issue's", got)
	}
	delivery, branch, onIssue := got.Mentions[0], got.Mentions[1], got.Mentions[2]
	if s := delivery.Subject; s.Number != 1 || s.RepoSlug != "website" || delivery.TargetName != "production" || delivery.Message.Author == nil || delivery.Message.Author.ID != f.olivia {
		t.Errorf("the delivery's = %+v, want website's delivery 1 to production, by Olivia", delivery)
	}
	if s := branch.Subject; s.Branch != "feature" || s.BranchID != f.feature.BranchID || branch.BranchNumber == 0 || s.OrgSlug != f.acme.Slug {
		t.Errorf("the branch's = %+v, want feature with its number", branch)
	}
	if s := onIssue.Subject; s.IssueID != issue.IssueID || s.IssueIdentifier != issue.IssueIdentifier || onIssue.IssueTitle != "Log in" || onIssue.At.IsZero() {
		t.Errorf("the issue's = %+v, want %s, Log in", onIssue, issue.IssueIdentifier)
	}
	for _, tt := range []struct {
		name            string
		issues, repoIDs []uuid.UUID
		limit           int
		want            []string
		wantCount       int64
	}{
		{"who reads no issue", []uuid.UUID{}, []uuid.UUID{f.website.ID}, 50, []string{"delivery", "branch"}, 2},
		{"who reads website's issues alone", []uuid.UUID{f.website.ID}, nil, 50, []string{"issue"}, 1},
		{"whom the issue is shared with", []uuid.UUID{issue.IssueID}, nil, 50, []string{"issue"}, 1},
		{"who reads nothing here", []uuid.UUID{v7()}, []uuid.UUID{v7()}, 50, nil, 0},
		{"the latest one", nil, []uuid.UUID{f.website.ID}, 1, []string{"delivery"}, 3},
	} {
		got, err := f.s.UnopenedMentions(asReader(f.nia), f.nia, f.acme.ID, tt.issues, tt.repoIDs, tt.limit)
		if err != nil || !slices.Equal(bodies(got), tt.want) || got.Count != tt.wantCount {
			t.Errorf("%s: UnopenedMentions() = %q of %d, %v; want %q of %d", tt.name, bodies(got), got.Count, err, tt.want, tt.wantCount)
		}
	}
	if got := f.unopened(t, f.olivia); got.Count != 0 {
		t.Errorf("Olivia is told of her own messages: %q", bodies(got))
	}
}

// TestMentionsFollowTheirMessage checks what a mention becomes as its message changes, and once it is opened.
func TestMentionsFollowTheirMessage(t *testing.T) {
	t.Parallel()
	f := newChatFixture(t)
	ctx := context.Background()
	thread := f.started(t, f.max, "Hello")
	reply, _, err := f.s.Post(ctx, chats.Poster{ID: f.max}, f.feature, thread.ID, v7(), mentioning("Look", f.nia, f.nia, v7()))
	if err != nil {
		t.Fatal(err)
	}
	edit := func(body string, principalIDs ...uuid.UUID) func() error {
		return func() error {
			_, err := f.s.Edit(ctx, f.max, f.feature, reply.ID, chats.AnyVersion, body, principalIDs)
			return err
		}
	}
	for _, step := range []struct {
		name                  string
		change                func() error
		niaCount, oliviaCount int64
	}{
		{"posted", func() error { return nil }, 1, 0},
		{"edited, with one more", edit("Look, both", f.nia, f.olivia), 1, 1},
		{"opened by Nia", func() error { return f.s.OpenMention(ctx, f.nia, f.acme.ID, reply.ID) }, 0, 1},
		{"opened in another organization", func() error { return f.s.OpenMention(ctx, f.olivia, v7(), reply.ID) }, 0, 1},
		{"edited once opened", edit("Look, all", f.nia, f.olivia), 0, 1},
		{"edited without them", edit("Never mind"), 0, 0},
		{"named again", edit("Look after all", f.nia), 1, 0},
		{"deleted", func() error { return f.s.Delete(ctx, f.max, f.feature, reply.ID, chats.AnyVersion) }, 0, 0},
	} {
		if err := step.change(); err != nil {
			t.Fatalf("%s: %v", step.name, err)
		}
		if niaCount, oliviaCount := f.unopened(t, f.nia).Count, f.unopened(t, f.olivia).Count; niaCount != step.niaCount || oliviaCount != step.oliviaCount {
			t.Errorf("%s: Nia has %d and Olivia %d, want %d and %d", step.name, niaCount, oliviaCount, step.niaCount, step.oliviaCount)
		}
	}
}

// TestReviewsMention checks that a review's comments and replies tell whom they mention.
func TestReviewsMention(t *testing.T) {
	t.Parallel()
	f := newChatFixture(t)
	thread := f.started(t, f.max, "Ready?")
	if _, err := NewCodeStore(f.pool).SubmitReview(context.Background(), f.olivia, f.website.ID, shaC, code.ReviewInput{State: code.ReviewNeutral, Branch: "feature",
		Comments: []code.ReviewComment{{Anchor: chats.Anchor{SHA: shaC, Path: "README.md", StartLine: 1, EndLine: 1}, Body: "Yours?", MentionedIDs: []uuid.UUID{f.nia}}},
		Replies:  []code.ReviewReply{{ThreadID: thread.ID, Body: "Not yet", MentionedIDs: []uuid.UUID{f.max}}}}); err != nil {
		t.Fatal(err)
	}
	comment := f.unopened(t, f.nia)
	if !slices.Equal(bodies(comment), []string{"Yours?"}) || !comment.Mentions[0].Message.ThreadAnchored {
		t.Errorf("Nia's = %+v, want the comment, on its lines", comment)
	}
	if got := bodies(f.unopened(t, f.max)); !slices.Equal(got, []string{"Not yet"}) {
		t.Errorf("Max's = %q, want the reply", got)
	}
}

// TestMentionsForSome checks that a message for some tells only those of them it mentions, and nobody it isn't for.
func TestMentionsForSome(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	content := mentioning("Between us", f.nia, f.olivia)
	content.ReaderIDs = []uuid.UUID{f.max, f.nia}
	if _, _, err := f.s.StartThread(asReader(f.max), chats.Poster{ID: f.max}, f.feature, v7(), v7(), nil, content); err != nil {
		t.Fatal(err)
	}
	if niaCount, oliviaCount := f.unopened(t, f.nia).Count, f.unopened(t, f.olivia).Count; niaCount != 1 || oliviaCount != 0 {
		t.Errorf("Nia has %d mentions and Olivia %d, want 1 and none", niaCount, oliviaCount)
	}
}

// TestMentionsWake checks that a mention wakes who follows their own changes, and nobody else, and that opening it does too.
func TestMentionsWake(t *testing.T) {
	t.Parallel()
	f := newChatFixture(t)
	hub := ListenChanges(t.Context(), f.pool)
	nia, stopNia := hub.Watch(f.nia)
	defer stopNia()
	olivia, stopOlivia := hub.Watch(f.olivia)
	defer stopOlivia()
	postgrestest.Settle(t, f.pool)
	drain(nia)
	drain(olivia)
	id := v7()
	for _, step := range []struct {
		name   string
		change func() error
	}{
		{"a mention", func() error {
			_, _, err := f.s.StartThread(t.Context(), chats.Poster{ID: f.max}, f.feature, v7(), id, nil, mentioning("Look", f.nia))
			return err
		}},
		{"its opening", func() error { return f.s.OpenMention(t.Context(), f.nia, f.acme.ID, id) }},
	} {
		if err := step.change(); err != nil {
			t.Fatal(err)
		}
		select {
		case <-nia:
		case <-time.After(10 * time.Second):
			t.Fatalf("no wake on %s", step.name)
		}
	}
	select {
	case <-olivia:
		t.Error("Nia's mention woke Olivia")
	case <-time.After(200 * time.Millisecond):
	}
}
