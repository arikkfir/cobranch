package chats_test

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/repos"
)

// mentioned is the lines of the messages that mention v and that v hasn't opened, the latest first.
func (f *issueFixture) mentioned(t *testing.T, v chats.Viewer) []string {
	t.Helper()
	got, err := f.service.Mentions(t.Context(), v, f.org)
	if err != nil || got.Count != int64(len(got.Mentions)) {
		t.Fatalf("Mentions() = %+v, %v; want as many as it counts", got, err)
	}
	var lines []string
	for _, m := range got.Mentions {
		lines = append(lines, m.Message.Body)
	}
	return lines
}

// at mentions v, as renderer reads it.
func at(v chats.Viewer) string { return "@" + v.ID.String() }

// open opens v's mention in the thread's first message.
func (f *issueFixture) open(t *testing.T, v chats.Viewer, th chats.Thread) {
	t.Helper()
	if err := f.service.OpenMention(t.Context(), v, f.org, th.Messages[0].ID); err != nil {
		t.Fatal(err)
	}
}

// edit has Oz's first message of the thread say body.
func (f *issueFixture) edit(t *testing.T, th chats.Thread, body string) {
	t.Helper()
	if _, err := f.service.Edit(t.Context(), f.oz, f.issue, th.ID, th.Messages[0].ID, body, chats.AnyVersion); err != nil {
		t.Fatal(err)
	}
}

// TestMentions checks who hears of a message: whom it mentions, but its writer, as long as it mentions them, they read it
// and they haven't opened it.
func TestMentions(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name string
		// change is what happens after Oz's message, which mentions Mem and Oz.
		change func(t *testing.T, f *issueFixture, th chats.Thread)
		// wantTold is whether Mem is told of the message, and wantGus whether Gus is.
		wantTold, wantGus bool
	}{
		{name: "whom it mentions", wantTold: true},
		{name: "opened", change: func(t *testing.T, f *issueFixture, th chats.Thread) { f.open(t, f.mem, th) }},
		{name: "opened by another, whom it doesn't mention", wantTold: true, change: func(t *testing.T, f *issueFixture, th chats.Thread) { f.open(t, f.gus, th) }},
		{name: "opened, then edited", change: func(t *testing.T, f *issueFixture, th chats.Thread) {
			f.open(t, f.mem, th)
			f.edit(t, th, "Look again "+at(f.mem))
		}},
		{name: "an edit takes it out", change: func(t *testing.T, f *issueFixture, th chats.Thread) { f.edit(t, th, "Never mind") }},
		{name: "an edit adds one", wantTold: true, wantGus: true, change: func(t *testing.T, f *issueFixture, th chats.Thread) {
			f.grants.o.Grant(f.gus.ID, auth.RoleReader, auth.ScopeRepository, f.website)
			f.edit(t, th, "Look "+at(f.mem)+" "+at(f.gus))
		}},
		{name: "of one who doesn't read the issue", wantTold: true, change: func(t *testing.T, f *issueFixture, th chats.Thread) {
			f.edit(t, th, "Look "+at(f.mem)+" "+at(f.gus))
		}},
		{name: "deleted", change: func(t *testing.T, f *issueFixture, th chats.Thread) {
			if err := f.service.Delete(t.Context(), f.oz, f.issue, th.ID, th.Messages[0].ID, chats.AnyVersion); err != nil {
				t.Fatal(err)
			}
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newIssueFixture(t)
			th := f.start(t, f.oz, "Look "+at(f.mem)+" "+at(f.oz))
			if tt.change != nil {
				tt.change(t, f, th)
			}
			if told := len(f.mentioned(t, f.mem)) == 1; told != tt.wantTold {
				t.Errorf("Mem is told: %t, want %t", told, tt.wantTold)
			}
			if told := len(f.mentioned(t, f.gus)) == 1; told != tt.wantGus {
				t.Errorf("Gus is told: %t, want %t", told, tt.wantGus)
			}
			if lines := f.mentioned(t, f.oz); lines != nil {
				t.Errorf("Oz is told of %q, their own message", lines)
			}
		})
	}
}

// TestMentionLine checks which words of a message its mention shows: the line that names them, or the first.
func TestMentionLine(t *testing.T) {
	t.Parallel()
	long := strings.Repeat("é", 1001)
	tests := []struct {
		name string
		body string // after which each message mentions Mem on a line of its own
		want string
	}{
		{name: "the line that names them", body: "Hi all\n\n  Can @Mem look?  \nThanks", want: "Can @Mem look?"},
		{name: "not one that names somebody whose username theirs starts", body: "Can @memo look?\n@mem-2 too\nAnd you, @mem.", want: "And you, @mem."},
		{name: "not one that holds their name in an address, a host or code", body: "mem@mem.example\nhttps://x.example/@mem\n@mem.example\nRun `npm i @mem`\n(@mem) see above", want: "(@mem) see above"},
		{name: "the first that says anything", body: "\n \nThe old name\nMore", want: "The old name"},
		{name: "its first 1,000 characters", body: long, want: long[:2000]},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newIssueFixture(t)
			f.mem.Username = "mem"
			f.start(t, f.oz, tt.body+"\n"+at(f.mem))
			if got := f.mentioned(t, f.mem); !slices.Equal(got, []string{tt.want}) {
				t.Errorf("Mentions() = %q, want %q", got, tt.want)
			}
		})
	}
}

// TestMentionsRefused checks that an outsider and a visitor learn nothing of the organization, though a message mentions
// one of them.
func TestMentionsRefused(t *testing.T) {
	t.Parallel()
	f := newIssueFixture(t)
	publicIssues(t, f)
	id := f.start(t, f.oz, "Look "+at(f.nia)).Messages[0].ID
	for _, v := range []chats.Viewer{f.nia, {Principal: auth.Anonymous}} {
		if got, err := f.service.Mentions(t.Context(), v, f.org); !errors.Is(err, repos.ErrNotFound) {
			t.Errorf("%s: Mentions() = %+v, %v; want %v", v.DisplayName, got, err, repos.ErrNotFound)
		}
		if err := f.service.OpenMention(t.Context(), v, f.org, id); !errors.Is(err, repos.ErrNotFound) {
			t.Errorf("%s: OpenMention() = %v, want %v", v.DisplayName, err, repos.ErrNotFound)
		}
	}
}

// TestPrivateConversationsMentionNobody checks that a message of a private conversation, and an edit of it, tell nobody
// they name, not even who reads the repository it is about.
func TestPrivateConversationsMentionNobody(t *testing.T) {
	t.Parallel()
	f := newConversationFixture(t)
	f.o.Grant(f.rae.ID, auth.RoleGuest, auth.ScopeOrganization, f.org)
	mine := f.mine(t, f.mem, chats.KindRepository)
	th, err := f.service.StartThread(t.Context(), f.mem, mine, chats.ThreadInput{Body: "Ask " + at(f.rae)})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.Edit(t.Context(), f.mem, mine, th.ID, th.Messages[0].ID, "Or not "+at(f.rae), chats.AnyVersion); err != nil {
		t.Fatal(err)
	}
	if got, err := f.service.Mentions(t.Context(), f.rae, f.org); err != nil || got.Count != 0 {
		t.Errorf("Mentions() = %+v, %v; want none", got, err)
	}
}
