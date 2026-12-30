package issues_test

import (
	"context"
	"fmt"
	"slices"
	"strconv"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/orgs"
)

// waits adds an issue of the repository whose agent waits for a person with needs, asking question.
func (f *agentFixture) waits(t *testing.T, title string, repoID uuid.UUID, needs issues.DriveNeed, question string) issues.Issue {
	t.Helper()
	issue := f.create(t, f.olivia, issues.Input{Title: title, RepositoryID: repoID})
	f.store.Issues[len(f.store.Issues)-1].Assignee = &issues.Principal{ID: f.builder.ID, IsAgent: true}
	f.store.Drives = append(f.store.Drives, issues.Drive{ID: uuid.New(), OrgID: f.acme.ID, IssueID: issue.ID, Agent: issues.Principal{ID: f.builder.ID}, State: issues.DriveNeedsYou, Needs: needs, Version: 1})
	f.store.Asked[issue.ID] = question
	return issue
}

// TestWaiting checks which issues' agents wait for a viewer: those of a person who may direct agents, in the
// repositories they read, but the paused ones, and the agent's question only where it needs an answer.
func TestWaiting(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	f.store.Asked = map[uuid.UUID]string{}
	f.waits(t, "Which logo?", f.website.ID, issues.NeedsAnswer, "The old one, or the new?")
	f.waits(t, "Read my plan", f.website.ID, issues.NeedsApproval, "Here is my plan.")
	f.waits(t, "Rotate the key", f.secret.ID, issues.NeedsAnswer, "Now?")
	paused := f.waits(t, "Not now", f.website.ID, issues.NeedsAnswer, "Go on?")
	for i := range f.store.Drives {
		if f.store.Drives[i].IssueID == paused.ID {
			f.store.Drives[i].PausedAt = &now
		}
	}
	tests := []struct {
		name    string
		viewer  issues.Viewer
		want    []string
		wantErr error
	}{
		{name: "one who reads every repository", viewer: f.olivia, want: []string{"Read my plan: ", "Rotate the key: Now?", "Which logo?: The old one, or the new?"}},
		{name: "one who reads one of them", viewer: f.max, want: []string{"Read my plan: ", "Which logo?: The old one, or the new?"}},
		{name: "one who may not assign agents", viewer: f.tara},
		{name: "an agent", viewer: f.builderViewer()},
		{name: "one who reads no issues", viewer: f.gwen, wantErr: auth.ErrForbidden},
		{name: "no member", viewer: f.nia, wantErr: orgs.ErrNotFound},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			waiting, err := f.service.Waiting(context.Background(), tt.viewer, f.acme.ID)
			if failed(t, "Waiting", err, tt.wantErr) {
				return
			}
			var got []string
			for _, w := range waiting.Issues {
				got = append(got, fmt.Sprintf("%s: %s", w.Issue.Title, w.Question))
			}
			slices.Sort(got)
			if !slices.Equal(got, tt.want) || waiting.Count != int64(len(tt.want)) {
				t.Errorf("Waiting() = %d, %q; want %q", waiting.Count, got, tt.want)
			}
		})
	}
}

// TestWaitingListed checks that Waiting lists 50 issues at most, and counts them all, more than it reads at once too.
func TestWaitingListed(t *testing.T) {
	t.Parallel()
	f := newAgentFixture(t)
	f.store.Asked = map[uuid.UUID]string{}
	for i := range 203 {
		f.waits(t, "Question "+strconv.Itoa(i), f.website.ID, issues.NeedsAnswer, "?")
	}
	if waiting, err := f.service.Waiting(context.Background(), f.max, f.acme.ID); err != nil || waiting.Count != 203 || len(waiting.Issues) != 50 {
		t.Errorf("Waiting() = %d, listing %d, %v; want 203, listing 50", waiting.Count, len(waiting.Issues), err)
	}
}
