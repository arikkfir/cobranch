package harness_test

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/harness"
	"cobranch.dev/internal/services/issues"
)

// rulesFile is the Files of acme/website, whose main has one file: its rules for agents.
type rulesFile struct {
	file code.File
	err  error
}

func (f rulesFile) File(_ context.Context, org, repo, ref, path string) (code.File, error) {
	if org != "acme" || repo != "website" || ref != "main" || path != "AGENTS.md" {
		return code.File{}, fmt.Errorf("%s of %s/%s at %s: %w", path, org, repo, ref, harness.ErrNotFound)
	}
	return f.file, f.err
}

// notesTask is the Drives of acme, whose issue 42 has notes that task taskNumber wrote.
type notesTask struct {
	taskNumber int64
	err        error
}

func (n notesTask) NotesTask(_ context.Context, org string, issueNumber int64) (int64, error) {
	if org != "acme" || issueNumber != 42 {
		return 0, fmt.Errorf("issue %d of %s: %w", issueNumber, org, harness.ErrNotFound)
	}
	return n.taskNumber, n.err
}

// TestIssueWork checks what the tasks of an agent's work on an issue get: their repository's rules as main holds them,
// and for one that plans, no tools that change files.
func TestIssueWork(t *testing.T) {
	t.Parallel()
	const most = 256 << 10
	for _, tt := range []struct {
		name, taskKind, branch string
		files                  rulesFile
		wantRules, wantErr     string
		wantReadOnly           bool
	}{
		{name: "one that plans", taskKind: issues.KindPlanTask, files: rulesFile{file: code.File{Kind: code.KindBlob, Text: "Sweep north."}},
			wantRules: "Sweep north.", wantReadOnly: true},
		{name: "one that works, on a branch that may have rules of its own", taskKind: issues.KindTask, branch: "acme-42-task-7",
			files: rulesFile{file: code.File{Kind: code.KindBlob, Text: "Sweep north."}}, wantRules: "Sweep north."},
		{name: "a repository without rules", taskKind: issues.KindTask, files: rulesFile{err: harness.ErrNotFound}},
		{name: "rules that are no text", taskKind: issues.KindTask, files: rulesFile{file: code.File{Kind: code.KindBlob, Binary: true}}},
		{name: "a link in place of rules", taskKind: issues.KindTask, files: rulesFile{file: code.File{Kind: code.KindSymlink, Text: "CLAUDE.md"}}},
		{name: "rules longer than a model reads", taskKind: issues.KindTask,
			files:     rulesFile{file: code.File{Kind: code.KindBlob, Text: strings.Repeat("x", most-1) + "é"}},
			wantRules: strings.Repeat("x", most-1) + "\n\n[Cut: the file holds more than 262144 bytes.]"},
		{name: "rules that can't be read", taskKind: issues.KindTask, files: rulesFile{err: errors.New("bad gateway")}, wantErr: "reading main's AGENTS.md: bad gateway"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			kit, err := harness.NewIssueWork(tt.files, notesTask{}).Prepare(t.Context(), agents.Work{OrgSlug: "acme",
				Task: agents.Task{Kind: tt.taskKind, RepoSlug: "website", Branch: tt.branch}})
			if (err == nil) != (tt.wantErr == "") || err != nil && err.Error() != tt.wantErr {
				t.Fatalf("Prepare() = %v, want %q", err, tt.wantErr)
			}
			if kit.Rules != tt.wantRules || kit.ReadOnly != tt.wantReadOnly {
				t.Errorf("the kit has rules of %d bytes, read-only %t; want %d bytes, %t", len(kit.Rules), kit.ReadOnly, len(tt.wantRules), tt.wantReadOnly)
			}
		})
	}
}

// TestIssueWorkUnfinished checks that a task that works in a drive can't succeed before it wrote the drive's notes.
func TestIssueWorkUnfinished(t *testing.T) {
	t.Parallel()
	const asked = "rewrite your notes first, with Cobranch's tool write_issue_notes: what you did, what you decided and what is next"
	drive := &agents.WorkDrive{BranchTaskNumber: 7}
	for _, tt := range []struct {
		name, taskKind string
		drive          *agents.WorkDrive
		notes          notesTask
		want, wantErr  string
	}{
		{name: "no notes", taskKind: issues.KindTask, drive: drive, want: asked},
		{name: "an earlier task's", taskKind: issues.KindTask, drive: drive, notes: notesTask{taskNumber: 7}, want: asked},
		{name: "its own", taskKind: issues.KindTask, drive: drive, notes: notesTask{taskNumber: 9}},
		{name: "notes that can't be read", taskKind: issues.KindTask, drive: drive, notes: notesTask{err: errors.New("bad gateway")}, wantErr: "reading the notes on the work: bad gateway"},
		{name: "one of no drive", taskKind: issues.KindTask},
		{name: "one that plans", taskKind: issues.KindPlanTask, drive: drive},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			kit, err := harness.NewIssueWork(rulesFile{}, tt.notes).Prepare(t.Context(), agents.Work{OrgSlug: "acme", IssueNumber: 42, Drive: tt.drive,
				Task: agents.Task{Number: 9, Kind: tt.taskKind, RepoSlug: "website"}})
			if err != nil {
				t.Fatal(err)
			}
			var got string
			if kit.Unfinished != nil {
				got, err = kit.Unfinished(t.Context())
			}
			if got != tt.want || (err == nil) != (tt.wantErr == "") || err != nil && err.Error() != tt.wantErr {
				t.Errorf("Unfinished() = %q, %v; want %q, %q", got, err, tt.want, tt.wantErr)
			}
		})
	}
}
