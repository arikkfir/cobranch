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
			kit, err := harness.NewIssueWork(tt.files).Prepare(t.Context(), agents.Work{OrgSlug: "acme",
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
