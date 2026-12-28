package demo

import (
	"bytes"
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/repos"
)

// history holds the commits of the story's repositories, each the patch git am takes, from its subject on: who wrote it
// and when is the story's to say.
//
//go:embed history/*.patch
var history embed.FS

// commit commits patch to the working copy of repo, as by, on branch, which starts at main when it is new.
func (s *story) commit(ctx context.Context, by actor, repo repos.Repository, branch, patch string) error {
	if err := s.checkOut(ctx, by, repo, branch); err != nil {
		return err
	}
	change, err := fs.ReadFile(history, "history/"+patch+".patch")
	if err != nil {
		return fmt.Errorf("reading patch %s: %w", patch, err)
	}
	// The line git format-patch starts a patch with, which git am knows one by.
	mail := fmt.Sprintf("From %040d Mon Sep 17 00:00:00 2001\nFrom: %s <%s>\nDate: %s\n%s", 0, by.DisplayName, by.email(),
		s.clock.at.Format(time.RFC1123Z), change)
	return s.git(ctx, by, repo, []byte(mail), "am", "--quiet")
}

// merge merges branch into main in the working copy of repo, as by.
func (s *story) merge(ctx context.Context, by actor, repo repos.Repository, branch string) error {
	if err := s.checkOut(ctx, by, repo, mainBranch); err != nil {
		return err
	}
	return s.git(ctx, by, repo, nil, "merge", "--quiet", "--no-ff", "--message", "Merge branch '"+branch+"'", branch)
}

// mainBranch is each repository's default branch.
const mainBranch = "main"

// checkOut switches the working copy of repo, which it makes when there is none, to branch, new from main when it isn't
// there.
func (s *story) checkOut(ctx context.Context, by actor, repo repos.Repository, branch string) error {
	head := filepath.Join(s.workingCopy(repo), ".git", "refs", "heads", branch)
	_, err := os.Stat(head)
	switch {
	case err == nil:
		return s.git(ctx, by, repo, nil, "checkout", "--quiet", branch)
	case !errors.Is(err, fs.ErrNotExist):
		return fmt.Errorf("looking for branch %s: %w", branch, err)
	case branch != mainBranch:
		return s.git(ctx, by, repo, nil, "checkout", "--quiet", "-b", branch, mainBranch)
	}
	if err := os.MkdirAll(s.workingCopy(repo), 0o700); err != nil {
		return fmt.Errorf("making the working copy of %s: %w", repo.Slug, err)
	}
	return s.git(ctx, by, repo, nil, "init", "--quiet", "--initial-branch", mainBranch)
}

// push pushes refspec, a branch or :branch to delete one, to repo as by, and does the push worker's work.
func (s *story) push(ctx context.Context, by actor, repo repos.Repository, refspec string) error {
	_, password, err := s.sessions.IssueGitCredential(by.calling(ctx), by.auth, s.org.ID, repo.ID, auth.GitWrite)
	if err != nil {
		return fmt.Errorf("making a credential for the push: %w", err)
	}
	remote := s.gitURL.JoinPath(s.org.Slug, repo.Slug+".git")
	remote.User = url.UserPassword(by.Username, password)
	s.transaction.Unlock()
	err = s.git(ctx, by, repo, nil, "push", "--quiet", remote.String(), refspec)
	s.transaction.Lock()
	if err != nil {
		return err
	}
	pushStore := s.demo.Pushes(repo.ID)
	worker := git.NewService(pushStore).WithArchiving(pushStore)
	for {
		processed, err := worker.Process(ctx)
		if err != nil {
			return fmt.Errorf("processing the pushes: %w", err)
		}
		if !processed {
			return wrap("dating the push", s.demo.BackdatePushes(ctx, repo.ID, s.clock.at))
		}
	}
}

// workingCopy is the directory of the working copy of repo.
func (s *story) workingCopy(repo repos.Repository) string {
	return filepath.Join(s.dir, repo.Slug)
}

// git runs git with args in the working copy of repo, as by at the story's time, with stdin.
func (s *story) git(ctx context.Context, by actor, repo repos.Repository, stdin []byte, args ...string) error {
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = s.workingCopy(repo)
	date := s.clock.at.Format(time.RFC3339)
	// Nothing of the environment but the PATH: no proxy between the story and its Git server, and nobody's settings.
	cmd.Env = []string{"PATH=" + os.Getenv("PATH"), "HOME=" + s.dir, "GIT_CONFIG_NOSYSTEM=1", "GIT_TERMINAL_PROMPT=0",
		"GIT_AUTHOR_NAME=" + by.DisplayName, "GIT_AUTHOR_EMAIL=" + by.email(), "GIT_AUTHOR_DATE=" + date,
		"GIT_COMMITTER_NAME=" + by.DisplayName, "GIT_COMMITTER_EMAIL=" + by.email(), "GIT_COMMITTER_DATE=" + date}
	cmd.Stdin = bytes.NewReader(stdin)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("git %s in %s: %w: %s", args[0], repo.Slug, err, strings.TrimSpace(string(out)))
	}
	return nil
}

// email is the email a's commits carry, which says whose they are.
func (a actor) email() string {
	if a.Kind == auth.KindAgent {
		return agents.Email(a.ID)
	}
	return a.Emails[0].Email
}
