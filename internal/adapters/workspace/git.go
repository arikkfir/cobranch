package workspace

import (
	"cmp"
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/harness"
)

// Git is how the workspace's Git reaches Cobranch's Git server: its URL, and the file the task's token is in, which
// the controller renews in place.
type Git struct {
	URL, TokenFile string
}

var _ harness.Checkout = (*Workspace)(nil)

// WithGit has the workspace clone the task's repository from g, and its Git push there as the task's token, and
// answers it.
func (w *Workspace) WithGit(g Git) *Workspace {
	w.git = g
	return w
}

// Prepare readies the workspace for the task: Git's configuration, which names the agent as the author of its
// commits and gives the Git server the task's token, read from its file each time; and, when the task names a
// repository, the repository, cloned on the branch the task's work goes to, unless an earlier pod left its files there
// (reuse). A task that names no branch gets one of its own, which a clone of an earlier pod of the task may have
// pushed already; one that works at a commit, such as a review or an archived branch's head, gets the clone at that
// commit, detached, fetched by its SHA, since no ref may reach it (harness.Checkout).
func (w *Workspace) Prepare(ctx context.Context, work agents.Work) (harness.Clone, error) {
	if err := fit(); err != nil {
		return harness.Clone{}, err
	}
	if err := w.configure(ctx, work); err != nil {
		return harness.Clone{}, err
	}
	t, branch := work.Task, work.Branch()
	if branch == "" {
		return harness.Clone{}, nil
	}
	if w.git.URL == "" {
		slog.WarnContext(ctx, "The installation gives its agents no Git server, so the task's repository isn't cloned", "repository", t.RepoSlug)
		return harness.Clone{}, nil
	}
	files, err := os.ReadDir(w.dir)
	if err != nil {
		return harness.Clone{}, fmt.Errorf("reading the workspace: %w", err)
	}
	if len(files) > 0 && !holds(files, cloneDir(work)) {
		if clone, ok, err := w.reuse(ctx, work, files); ok || err != nil {
			return clone, err
		}
	}
	if err := w.clone(ctx, work, files); err != nil {
		return harness.Clone{}, err
	}
	slog.InfoContext(ctx, "Cloned the task's repository", "repository", t.RepoSlug, "branch", branch, "commit", t.SHA)
	return harness.Clone{Branch: branch, Commit: t.SHA, Fresh: true}, nil
}

// holds reports whether files, a directory's, has one of name.
func holds(files []os.DirEntry, name string) bool {
	return slices.ContainsFunc(files, func(f os.DirEntry) bool { return f.Name() == name })
}

// repositoryKey is where a clone's Git configuration names the repository it is of, by ID, which a new slug or a new
// address of the Git server leaves as it is.
const repositoryKey = "cobranch.repositoryid"

// branchKey is where a clone's Git configuration names the branch that Prepare moved it to for the task's own work,
// whatever became of the branch since.
const branchKey = "cobranch.branch"

// reuse readies files, which an earlier pod left in the workspace, for the task, and answers the clone they hold; false
// when the task's is to replace them. A task that has no drive finds its own files, and gets them as they are. The tasks
// of a drive take turns in one clone, which reuse fetches: one that plans gets it at its commit, and the first that works
// moves it to the drive's branch. From then on the files are the work itself, and every task, one that plans again too,
// gets them as the last one left them.
func (w *Workspace) reuse(ctx context.Context, work agents.Work, files []os.DirEntry) (harness.Clone, bool, error) {
	clone := harness.Clone{Branch: work.Branch(), Commit: work.Task.SHA}
	if work.Drive == nil {
		return clone, true, nil
	}
	if ok, err := w.ofRepository(ctx, work, files); err != nil || !ok {
		return harness.Clone{}, false, err
	}
	if err := w.fetch(ctx, work); err != nil {
		return harness.Clone{}, false, err
	}
	begun, err := w.begun(ctx, work.OwnBranch())
	switch {
	case err != nil:
		return harness.Clone{}, false, err
	case begun:
		clone, err = w.left(ctx, clone, work.OwnBranch())
	default:
		err = w.renew(ctx, clone)
	}
	if err != nil {
		return harness.Clone{}, false, fmt.Errorf("readying the drive's clone: %w", err)
	}
	return clone, true, nil
}

// ofRepository reports whether files hold a clone of the task's repository: none when the drive's last task removed it,
// or when it planned before the repository had a commit, and another repository's when the issue moved to the task's.
func (w *Workspace) ofRepository(ctx context.Context, work agents.Work, files []os.DirEntry) (bool, error) {
	if !holds(files, ".git") {
		slog.WarnContext(ctx, "The drive's workspace holds no clone, so one replaces its files", "repository", work.Task.RepoSlug)
		return false, nil
	}
	repoID := work.Task.RepoID.String()
	heldRepoID, err := w.run(ctx, "config", "--local", "--default", repoID, "--get", repositoryKey)
	if err != nil {
		return false, fmt.Errorf("finding which repository the workspace holds: %w", err)
	}
	if heldRepoID != repoID {
		slog.WarnContext(ctx, "The drive's issue moved to another repository, whose clone replaces the workspace's files", "repository", work.Task.RepoSlug)
	}
	return heldRepoID == repoID, nil
}

// begun reports whether a task of the drive began its work in the clone, on branch.
func (w *Workspace) begun(ctx context.Context, branch string) (bool, error) {
	heldBranch, err := w.run(ctx, "config", "--local", "--default", "", "--get", branchKey)
	if err != nil {
		return false, fmt.Errorf("finding whether the work on %s began: %w", branch, err)
	}
	return heldBranch == branch, nil
}

// left is clone as the drive's last task left it: at the commit it was at, for a task that works at one, and on branch,
// the drive's, unless that task left it elsewhere. It stays there, since going back could lose a rebase that isn't done.
func (w *Workspace) left(ctx context.Context, clone harness.Clone, branch string) (harness.Clone, error) {
	head, err := w.run(ctx, "branch", "--show-current")
	if err != nil {
		return harness.Clone{}, fmt.Errorf("finding the branch the clone is on: %w", err)
	}
	clone.Branch = branch
	if head != branch {
		clone.Head = cmp.Or(head, harness.NoBranch)
	}
	if clone.Commit != "" {
		commit, err := w.run(ctx, "rev-parse", "--revs-only", "HEAD") // nothing on a branch without commits
		if err != nil {
			return harness.Clone{}, fmt.Errorf("finding the commit the clone is at: %w", err)
		}
		clone.Commit = cmp.Or(commit, harness.NoCommit)
	}
	return clone, nil
}

// fetch brings the clone's branches of origin up to date, from where the Git server has the repository now.
func (w *Workspace) fetch(ctx context.Context, work agents.Work) error {
	if _, err := w.run(ctx, "config", "--local", "remote.origin.url", w.remote(work)); err != nil {
		return fmt.Errorf("setting the clone's origin: %w", err)
	}
	if _, err := w.run(ctx, "fetch", "--quiet", "--no-tags", "origin"); err != nil {
		return fmt.Errorf("fetching repository %s: %w", work.Task.RepoSlug, err)
	}
	return nil
}

// renew puts the workspace's clone, which only tasks that planned had, at clone's commit, or on its branch when it has
// none. What those tasks left goes, but for the files Git ignores, such as the dependencies they installed.
func (w *Workspace) renew(ctx context.Context, clone harness.Clone) error {
	const defaultHead = "refs/remotes/origin/" + git.DefaultBranch
	if clone.Commit != "" {
		if err := w.detach(ctx, clone.Commit); err != nil {
			return err
		}
	} else if ref, err := w.run(ctx, "for-each-ref", "--format=%(refname)", defaultHead); err != nil {
		return fmt.Errorf("finding %s's head: %w", git.DefaultBranch, err)
	} else if ref != "" { // a repository without commits has none
		if err := w.checkOut(ctx, defaultHead); err != nil {
			return err
		}
	}
	if _, err := w.run(ctx, "clean", "--quiet", "--force", "-d"); err != nil {
		return fmt.Errorf("removing what the last plan's task left: %w", err)
	}
	if clone.Commit != "" {
		return nil
	}
	return w.own(ctx, clone.Branch)
}

// cloneDir is the workspace's directory the clone of work's task is made in. It stays until the clone is whole, so a pod
// that finds it knows that an earlier one died halfway. The workspace's ID keeps it apart from what the repository holds.
func cloneDir(work agents.Work) string { return ".cobranch-clone-" + work.WorkspaceID().String() }

// clone clones the task's repository into the workspace, in place of partial, what an earlier pod that died halfway
// left of its clone.
func (w *Workspace) clone(ctx context.Context, work agents.Work, partial []os.DirEntry) error {
	t := work.Task
	dir := filepath.Join(w.dir, cloneDir(work))
	for _, f := range partial {
		if f.Name() == cloneDir(work) {
			continue // last, below: without it the rest would pass for the task's files
		}
		if err := os.RemoveAll(filepath.Join(w.dir, f.Name())); err != nil {
			return fmt.Errorf("removing a clone an earlier pod didn't finish: %w", err)
		}
	}
	if err := os.RemoveAll(dir); err != nil {
		return fmt.Errorf("removing a clone an earlier pod didn't finish: %w", err)
	}
	args := []string{"clone", "--quiet", "--no-tags", "--config", repositoryKey + "=" + t.RepoID.String()}
	if t.Branch != "" && t.SHA == "" {
		args = append(args, "--branch", t.Branch)
	}
	if _, err := w.run(ctx, append(args, "--", w.remote(work), dir)...); err != nil {
		return fmt.Errorf("cloning repository %s: %w", t.RepoSlug, err)
	}
	files, err := os.ReadDir(dir)
	if err != nil {
		return fmt.Errorf("reading the clone: %w", err)
	}
	for _, f := range files {
		if err := os.Rename(filepath.Join(dir, f.Name()), filepath.Join(w.dir, f.Name())); err != nil {
			return fmt.Errorf("moving the clone into the workspace: %w", err)
		}
	}
	switch {
	case t.SHA != "":
		err = w.detach(ctx, t.SHA)
	case t.Branch == "":
		err = w.own(ctx, work.Branch())
	}
	if err != nil {
		return err
	}
	if err := os.Remove(dir); err != nil {
		return fmt.Errorf("marking the clone whole: %w", err)
	}
	return nil
}

// detach fetches commit sha by its SHA and puts the clone at it, detached.
func (w *Workspace) detach(ctx context.Context, sha string) error {
	if _, err := w.run(ctx, "fetch", "--quiet", "--no-tags", "origin", sha); err != nil {
		return fmt.Errorf("fetching commit %s: %w", sha, err)
	}
	return w.checkOut(ctx, sha)
}

// checkOut puts the clone at commit, detached, over any change to the files Git follows.
func (w *Workspace) checkOut(ctx context.Context, commit string) error {
	if _, err := w.run(ctx, "checkout", "--quiet", "--force", "--detach", commit); err != nil {
		return fmt.Errorf("checking out commit %s: %w", commit, err)
	}
	return nil
}

// needed are the commands the harness runs in any task's workspace: the model's shell, and Git.
var needed = []string{"sh", "git"}

// fit checks that the image the harness runs in has the commands it runs, and answers a *harness.UnfitError naming
// the first it lacks: every task in that image would fail the same way.
func fit() error {
	for _, name := range needed {
		if _, err := exec.LookPath(name); err != nil {
			return &harness.UnfitError{Reason: fmt.Sprintf("The agent's image has no %s on its PATH: an agent's image needs sh and git.", name)}
		}
	}
	return nil
}

// own puts the clone on branch, the task's own: the Git server's, when an earlier pod of the task pushed it, or a new
// one from the default branch's head.
func (w *Workspace) own(ctx context.Context, branch string) error {
	remoteRefs, err := w.run(ctx, "for-each-ref", "--format=%(refname)", "refs/remotes/origin/"+branch)
	if err != nil {
		return fmt.Errorf("finding the task's branch %s: %w", branch, err)
	}
	args := []string{"switch", "--quiet", "--force-create", branch} // over one a pod that died here made
	if remoteRefs != "" {
		args = []string{"switch", "--quiet", branch}
	}
	if _, err := w.run(ctx, args...); err != nil {
		return fmt.Errorf("switching to the task's branch %s: %w", branch, err)
	}
	if _, err := w.run(ctx, "config", "--local", branchKey, branch); err != nil {
		return fmt.Errorf("naming the task's branch %s in the clone: %w", branch, err)
	}
	return nil
}

// configure writes the workspace's Git configuration for the task: the agent as author and committer, the task's
// token as the Git server's credential, read from its file at each request so a renewed one is used, and the
// workspace, which the pod's volume makes and another user may own, as safe. New branches push to the remote's branch
// of their name.
func (w *Workspace) configure(ctx context.Context, work agents.Work) error {
	settings := [][2]string{
		{"user.name", work.Task.Agent.DisplayName},
		{"user.email", work.AgentEmail},
		{"safe.directory", w.dir},
		{"push.autoSetupRemote", "true"},
	}
	if w.git.URL != "" && w.git.TokenFile != "" {
		helper := "!f() { test \"$1\" = get || exit 0; echo username=task; printf 'password=%s\\n' \"$(cat " + quote(w.git.TokenFile) + ")\"; }; f"
		settings = append(settings, [2]string{"credential." + strings.TrimSuffix(w.git.URL, "/") + "/.helper", helper})
	}
	for _, s := range settings {
		if _, err := w.run(ctx, "config", "--file", w.gitConfig(), "--replace-all", s[0], s[1]); err != nil {
			return fmt.Errorf("setting Git's %s: %w", s[0], err)
		}
	}
	return nil
}

// remote is the HTTPS URL of the task's repository on the Git server.
func (w *Workspace) remote(work agents.Work) string {
	return strings.TrimSuffix(w.git.URL, "/") + "/" + work.OrgSlug + "/" + work.Task.RepoSlug + ".git"
}

// run runs git with args in the workspace, never prompting, and answers what it printed, trimmed, or that with its
// failure.
func (w *Workspace) run(ctx context.Context, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir, cmd.Env = w.dir, append(w.Environment(), "GIT_TERMINAL_PROMPT=0")
	out, err := cmd.CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("git %s: %w: %s", args[0], err, strings.TrimSpace(string(out)))
	}
	return strings.TrimSpace(string(out)), nil
}

// quote is s quoted for sh.
func quote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}
