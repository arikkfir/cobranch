// Package workspace prepares the directory a task works in: its repository, cloned and checked out, and Git set up there
// as the agent. It opens and saves the files the harness's tools move for the model, keeping to the directory, symbolic
// links included.
package workspace

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// Workspace is the directory a task works in.
type Workspace struct {
	dir  string
	root *os.Root
	git  Git
	// gitDir holds the Git configuration that every git the workspace runs, the model's commands' included, reads in
	// place of the user's own (gitConfig). It lies outside the home directory, so that running the harness by hand
	// leaves the user's configuration as it was.
	gitDir string
}

// New returns the Workspace of dir.
func New(dir string) (*Workspace, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return nil, fmt.Errorf("finding the workspace %s: %w", dir, err)
	}
	root, err := os.OpenRoot(abs)
	if err != nil {
		return nil, fmt.Errorf("opening the workspace %s: %w", abs, err)
	}
	gitDir, err := os.MkdirTemp("", "cobranch-git-")
	if err != nil {
		_ = root.Close() // opened for reading only; the error that matters is the one above
		return nil, fmt.Errorf("making a directory for the workspace's Git configuration: %w", err)
	}
	return &Workspace{dir: abs, root: root, gitDir: gitDir}, nil
}

// Close closes the workspace's directory, and removes its Git configuration.
func (w *Workspace) Close() error {
	var errs []error
	if err := w.root.Close(); err != nil {
		errs = append(errs, fmt.Errorf("closing the workspace: %w", err))
	}
	if err := os.RemoveAll(w.gitDir); err != nil {
		errs = append(errs, fmt.Errorf("removing the workspace's Git configuration: %w", err))
	}
	return errors.Join(errs...)
}

// gitConfig is the file of the workspace's Git configuration, which every git it runs reads as the user's.
func (w *Workspace) gitConfig() string {
	return filepath.Join(w.gitDir, "config")
}

// Environment is the harness's environment without Cobranch's own variables, which hold where the task's token is, with
// Git reading the workspace's configuration as the user's: what the program that takes the task's turns runs with, and
// so each command of the model's.
func (w *Workspace) Environment() []string {
	var env []string
	for _, kv := range os.Environ() {
		if !strings.HasPrefix(kv, "COBRANCH_") && !strings.HasPrefix(kv, "GIT_CONFIG_GLOBAL=") {
			env = append(env, kv)
		}
	}
	return append(env, "GIT_CONFIG_GLOBAL="+w.gitConfig())
}

// rel is path, relative to the workspace or absolute within it, as a path relative to it: "." for the workspace.
func (w *Workspace) rel(path string) (string, error) {
	if path == "" {
		return ".", nil
	}
	r := filepath.Clean(path)
	if filepath.IsAbs(path) {
		var err error
		if r, err = filepath.Rel(w.dir, path); err != nil {
			r = ".."
		}
	}
	if r == ".." || strings.HasPrefix(r, "../") {
		return "", fmt.Errorf("%s is outside the workspace, %s", path, w.dir)
	}
	return r, nil
}
