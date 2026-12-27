package harness

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
)

// RulesFile is the file a repository keeps its rules for agents in.
const RulesFile = "AGENTS.md"

// maxRules is the most bytes of a repository's rules that a task's model reads; the rest is cut.
const maxRules = 256 << 10

// ErrNotFound is what Cobranch's API answers for a branch, file or directory that isn't there.
var ErrNotFound = errors.New("not found")

// Files reads a repository's files through Cobranch's API.
type Files interface {
	// File answers the file at path of the commit ref names; ErrNotFound for one that isn't there.
	File(ctx context.Context, org, repo, ref, path string) (code.File, error)
}

// Drives reads agents' work on issues through Cobranch's API.
type Drives interface {
	// NotesTask answers the number of the task that last wrote the notes of the work on the organization's issue; 0 for
	// none.
	NotesTask(ctx context.Context, org string, issueNumber int64) (int64, error)
}

// RepositoryRules are the repository's own rules for agents, as main holds them, for a program that reads them beside
// the prompt: never a branch's copy, which its change may rewrite. Empty when main has none.
func RepositoryRules(ctx context.Context, files Files, org, repo string) (string, error) {
	f, err := files.File(ctx, org, repo, git.DefaultBranch, RulesFile)
	if errors.Is(err, ErrNotFound) || err == nil && (f.Binary || f.Kind != code.KindBlob) {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("reading %s's %s: %w", git.DefaultBranch, RulesFile, err)
	}
	if len(f.Text) > maxRules {
		return strings.ToValidUTF8(f.Text[:maxRules], "") + fmt.Sprintf("\n\n[Cut: the file holds more than %d bytes.]", maxRules), nil
	}
	return f.Text, nil
}

// IssueWork is the harness's Kind for the tasks of an agent's work on an issue: agents.KindPlan, which only reads, and
// the tasks that do what its approved plan says. Their instructions, the task's own, say which is which
// (https://github.com/arikkfir-org/cobranch/blob/main/docs/cobranch/designs/issues.mdx, "Agents").
type IssueWork struct {
	files  Files
	drives Drives
}

var _ Kind = IssueWork{}

// NewIssueWork returns the IssueWork that reads the rules of the tasks' repositories from files, and from drives whether
// a task wrote its notes.
func NewIssueWork(files Files, drives Drives) IssueWork {
	return IssueWork{files: files, drives: drives}
}

// Prepare gives the task its repository's rules. One that plans gets no tools that change files, and one that works
// can't succeed before it wrote its notes (Kind).
func (k IssueWork) Prepare(ctx context.Context, w agents.Work) (Kit, error) {
	rules, err := RepositoryRules(ctx, k.files, w.OrgSlug, w.Task.RepoSlug)
	if err != nil {
		return Kit{}, err
	}
	if w.Task.Kind == agents.KindPlan {
		return Kit{Rules: rules, ReadOnly: true}, nil
	}
	return Kit{Rules: rules, Unfinished: func(ctx context.Context) (string, error) { return k.unwritten(ctx, w) }}, nil
}

// unwritten asks for the notes of the task w, which works in a drive, until it wrote them.
func (k IssueWork) unwritten(ctx context.Context, w agents.Work) (string, error) {
	if w.Drive == nil {
		return "", nil
	}
	taskNumber, err := k.drives.NotesTask(ctx, w.OrgSlug, w.IssueNumber)
	if err != nil {
		return "", fmt.Errorf("reading the notes on the work: %w", err)
	}
	if taskNumber == w.Task.Number {
		return "", nil
	}
	return "rewrite your notes first, with Cobranch's tool write_issue_notes: what you did, what you decided and what is next", nil
}
