package workspace

import (
	"cmp"
	"context"
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/agents"
	"cobranch.dev/internal/services/harness"
)

// gitIn runs git with args in dir, and answers what it printed.
func gitIn(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v: %s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

// server makes the Git server's repository acme/website under a directory, with branches main, and tidy and tasks/7
// a commit behind, and the commit Retries, which no ref reaches since its branch was archived, as the Git server
// serves it by its SHA; and answers the directory's URL and Retries' SHA.
func server(t *testing.T) (string, string) {
	t.Helper()
	root, src := t.TempDir(), t.TempDir()
	commit := func(subject string) {
		gitIn(t, src, "-c", "user.name=Olivia", "-c", "user.email=olivia@example.com", "commit", "--quiet", "--allow-empty", "-m", subject)
	}
	gitIn(t, src, "init", "--quiet", "--initial-branch=main")
	commit("First")
	gitIn(t, src, "branch", "tidy")
	gitIn(t, src, "branch", "tasks/7")
	gitIn(t, src, "switch", "--quiet", "--create", "sso-retries")
	commit("Retries")
	retries := gitIn(t, src, "rev-parse", "HEAD")
	gitIn(t, src, "switch", "--quiet", "main")
	commit("Second")
	if err := os.MkdirAll(filepath.Join(root, "acme"), 0o755); err != nil {
		t.Fatal(err)
	}
	bare := filepath.Join(root, "acme", "website.git")
	gitIn(t, root, "clone", "--quiet", "--bare", src, bare)
	gitIn(t, bare, "branch", "--delete", "--force", "sso-retries")
	gitIn(t, bare, "config", "uploadpack.allowAnySHA1InWant", "true")
	return "file://" + root, retries
}

// work is a task of agent Scout's, on branch in repository repo of acme.
func work(repo, branch string) agents.Work {
	agent := uuid.MustParse("0190f1b2-0000-7000-8000-00000000000a")
	return agents.Work{OrgSlug: "acme", AgentEmail: agents.Email(agent),
		Task: agents.Task{Number: 7, Agent: agents.Principal{ID: agent, DisplayName: "Scout"}, RepoSlug: repo, Branch: branch}}
}

// prepareCase is a task's workspace to prepare, from a Git server's URL, and what it should hold.
type prepareCase struct {
	name        string
	url, branch string
	repo        string
	issue       bool
	// at is the commit the task works at, by its subject on the server; empty for none.
	at           string
	wantClone    harness.Clone
	wantErr      string
	wantSubject  string
	wantBranches string
}

// work is tc's task, which works on issue ACME-42 if tc says so.
func (tc prepareCase) work() agents.Work {
	w := work(tc.repo, tc.branch)
	if tc.issue {
		w.IssueKey, w.IssueNumber = "ACME", 42
	}
	return w
}

func TestPrepare(t *testing.T) {
	url, retries := server(t)
	first := gitIn(t, strings.TrimPrefix(url, "file://")+"/acme/website.git", "rev-parse", "main~1")
	tt := []prepareCase{
		{name: "the task's branch", url: url, repo: "website", branch: "tidy", wantClone: harness.Clone{Branch: "tidy", Fresh: true},
			wantSubject: "First", wantBranches: "tidy"},
		{name: "an issue's task's own branch, new from the default branch", url: url, repo: "website", issue: true,
			wantClone: harness.Clone{Branch: "acme-42-task-7", Fresh: true}, wantSubject: "Second", wantBranches: "acme-42-task-7\nmain"},
		{name: "a task's own branch, which an earlier pod pushed", url: url, repo: "website",
			wantClone: harness.Clone{Branch: "tasks/7", Fresh: true}, wantSubject: "First", wantBranches: "main\ntasks/7"},
		{name: "a task at a commit, behind its branch's head", url: url, repo: "website", branch: "main", at: first,
			wantClone: harness.Clone{Branch: "main", Commit: first, Fresh: true}, wantSubject: "First", wantBranches: "(HEAD detached at " + first[:7] + ")\nmain"},
		{name: "a task at an archived branch's head, which no ref reaches", url: url, repo: "website", branch: "sso-retries", at: retries,
			wantClone: harness.Clone{Branch: "sso-retries", Commit: retries, Fresh: true}, wantSubject: "Retries",
			wantBranches: "(HEAD detached at " + retries[:7] + ")\nmain"},
		{name: "a task without a repository", url: url},
		{name: "an installation without a Git server", repo: "website"},
		{name: "a branch the repository lacks", url: url, repo: "website", branch: "gone", wantErr: "cloning repository website"},
	}
	for _, tc := range tt {
		t.Run(tc.name, func(t *testing.T) {
			home := t.TempDir()
			t.Setenv("HOME", home)
			w, err := New(t.TempDir(), time.Second)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = w.Close() }()
			w.WithGit(Git{URL: tc.url, TokenFile: "/run/token"})
			work := tc.work()
			work.Task.SHA = tc.at
			clone, err := w.Prepare(context.Background(), work)
			if tc.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("Prepare() = %v, want %q", err, tc.wantErr)
				}
				return
			}
			if err != nil || clone != tc.wantClone {
				t.Fatalf("Prepare() = %+v, %v, want %+v", clone, err, tc.wantClone)
			}
			if _, err := os.Stat(filepath.Join(home, ".gitconfig")); !errors.Is(err, fs.ErrNotExist) {
				t.Errorf("the user's own Git configuration: %v, want none written", err)
			}
			checkPrepared(t, w, tc)
		})
	}
}

// checkPrepared checks that w's Git names the agent, and that its clone, if tc wants one, is at tc's commit, holds tc's
// branches, and isn't cloned again.
func checkPrepared(t *testing.T, w *Workspace, tc prepareCase) {
	t.Helper()
	if gitIn(t, w.dir, "config", "--file", w.gitConfig(), "user.email") != agents.Email(uuid.MustParse("0190f1b2-0000-7000-8000-00000000000a")) ||
		gitIn(t, w.dir, "config", "--file", w.gitConfig(), "user.name") != "Scout" {
		t.Errorf("Git names %s", gitIn(t, w.dir, "config", "--file", w.gitConfig(), "--list"))
	}
	if got, err := w.shell(context.Background(), shellArgs{Command: "git config --global user.name"}); err != nil || strings.TrimSpace(got) != "Scout" {
		t.Errorf("the model's git names %q, %v", got, err)
	}
	if !tc.wantClone.Fresh {
		return
	}
	if got := gitIn(t, w.dir, "log", "-1", "--format=%s"); got != tc.wantSubject {
		t.Errorf("the clone is at %q, want %q", got, tc.wantSubject)
	}
	if got := gitIn(t, w.dir, "branch", "--format=%(refname:short)"); got != tc.wantBranches {
		t.Errorf("the clone's branches are %q, want %q", got, tc.wantBranches)
	}
	again := tc.work()
	again.Task.SHA = tc.at
	if got, err := w.Prepare(context.Background(), again); err != nil || got != (harness.Clone{Branch: tc.wantClone.Branch, Commit: tc.at}) {
		t.Errorf("Prepare() again = %+v, %v, want the clone it holds", got, err)
	}
}

// TestCredential checks that Git hands the Git server, and no other host, the token in the file, read anew each time.
func TestCredential(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	token := filepath.Join(t.TempDir(), "it's the token")
	if err := os.WriteFile(token, []byte("cba_first\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	w, err := New(t.TempDir(), time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = w.Close() }()
	w.WithGit(Git{URL: "http://git.cobranch.test:8080/", TokenFile: token})
	if _, err := w.Prepare(context.Background(), work("", "")); err != nil {
		t.Fatal(err)
	}
	fill := func(url string) string {
		cmd := exec.Command("git", "credential", "fill")
		cmd.Dir, cmd.Stdin = w.dir, strings.NewReader("url="+url+"\n\n")
		cmd.Env = append(w.Environment(), "GIT_TERMINAL_PROMPT=0", "GIT_ASKPASS=", "SSH_ASKPASS=")
		out, _ := cmd.CombinedOutput() // a host without a credential fails, which the answer shows
		return string(out)
	}
	if got := fill("http://git.cobranch.test:8080/acme/website.git"); !strings.Contains(got, "password=cba_first\n") {
		t.Errorf("the Git server gets %q", got)
	}
	if err := os.WriteFile(token, []byte("cba_second\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := fill("http://git.cobranch.test:8080/acme/website.git"); !strings.Contains(got, "password=cba_second\n") {
		t.Errorf("after a renewal, the Git server gets %q", got)
	}
	if got := fill("https://example.com/other.git"); strings.Contains(got, "cba_") {
		t.Errorf("another host gets %q", got)
	}
}

func TestPrepareUnfitImage(t *testing.T) {
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("no sh here")
	}
	for _, tc := range []struct {
		name     string
		commands []string
		want     string
	}{
		{name: "no shell", want: "no sh on its PATH"},
		{name: "a shell without git", commands: []string{"sh"}, want: "no git on its PATH"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ws, err := New(t.TempDir(), time.Minute)
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = ws.Close() })
			bin := t.TempDir()
			for _, name := range tc.commands {
				if err := os.Symlink(sh, filepath.Join(bin, name)); err != nil {
					t.Fatal(err)
				}
			}
			url, _ := server(t)
			t.Setenv("PATH", bin)
			_, err = ws.WithGit(Git{URL: url}).Prepare(context.Background(), work("website", "tidy"))
			var unfit *harness.UnfitError
			if !errors.As(err, &unfit) || !strings.Contains(unfit.Reason, tc.want) {
				t.Errorf("Prepare() = %v, want an unfit workspace saying %q", err, tc.want)
			}
		})
	}
}

// TestPrepareAfterAnEarlierPod checks what a task's next pod makes of the files the one before left on the task's
// volume: the task's stay as they are, and a clone the earlier pod died in is made anew.
func TestPrepareAfterAnEarlierPod(t *testing.T) {
	url, _ := server(t)
	task := work("website", "tidy")
	partial := cloneDir(task)
	tests := []struct {
		name string
		// files are what the earlier pod left, by path.
		files     map[string]string
		wantFresh bool
		// wantFiles are the files the workspace then holds, at its root.
		wantFiles []string
	}{
		{name: "the clone and what the task wrote", files: map[string]string{".git/HEAD": "ref: refs/heads/tidy", "notes.md": "half done"},
			wantFiles: []string{".git", "notes.md"}},
		{name: "files of a task that removed its clone", files: map[string]string{"notes.md": "half done"}, wantFiles: []string{"notes.md"}},
		{name: "a clone it died making", files: map[string]string{partial + "/.git/HEAD": "ref: refs/heads/tidy"}, wantFresh: true, wantFiles: []string{".git"}},
		{name: "a clone it died moving", files: map[string]string{partial + "/README.md": "", ".git/HEAD": "ref: refs/heads/tidy"},
			wantFresh: true, wantFiles: []string{".git"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir := t.TempDir()
			writeFiles(t, dir, tt.files)
			w, err := New(dir, time.Second)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = w.Close() }()
			clone, err := w.WithGit(Git{URL: url}).Prepare(context.Background(), task)
			if err != nil || clone != (harness.Clone{Branch: "tidy", Fresh: tt.wantFresh}) {
				t.Fatalf("Prepare() = %+v, %v, want fresh %t", clone, err, tt.wantFresh)
			}
			if names := fileNames(t, dir); !slices.Equal(names, tt.wantFiles) {
				t.Errorf("the workspace holds %v, want %v", names, tt.wantFiles)
			}
			if tt.wantFresh && gitIn(t, dir, "log", "-1", "--format=%s") != "First" {
				t.Error("the clone isn't at its branch's head")
			}
		})
	}
}

// pushed pushes a commit of file README.md to branch of acme/website at url, from main's head, and answers its SHA.
func pushed(t *testing.T, url, branch, subject string) string {
	t.Helper()
	dir := t.TempDir()
	gitIn(t, dir, "clone", "--quiet", url+"/acme/website.git", ".")
	writeFiles(t, dir, map[string]string{"README.md": subject})
	gitIn(t, dir, "add", "README.md")
	gitIn(t, dir, "-c", "user.name=Olivia", "-c", "user.email=olivia@example.com", "commit", "--quiet", "-m", subject)
	gitIn(t, dir, "push", "--quiet", "origin", "HEAD:refs/heads/"+branch)
	return gitIn(t, dir, "rev-parse", "HEAD")
}

// driveCase is a drive's next task, in the workspace where the drive's first planned at a commit of main whose
// README.md is "Second, for the plan", before main moved on to Third.
type driveCase struct {
	name string
	// left is what the drive's tasks left in dir since; nil for nothing.
	left func(t *testing.T, dir string)
	// plans says the task plans, at Third; branchTask is the number of the drive's first task that works, 0 for none.
	plans      bool
	branchTask int64
	// repo is the slug of the task's repository, website when empty, and moved says it isn't the first plan's.
	repo  string
	moved bool
	// want is the clone the task gets, its Commit by its subject, and wantReadme what README.md then says.
	want       harness.Clone
	wantReadme string
	// wantLoose says a file the last task made and never committed is still there.
	wantLoose bool
}

// ofDrive is the drive's task of number, on ACME-42: one that plans at commit sha, or one that works, without it.
func ofDrive(number, branchTask int64, sha string) agents.Work {
	w := work("website", "")
	w.IssueKey, w.IssueNumber, w.Task.ID, w.Task.Number = "ACME", 42, uuid.New(), number
	w.Drive = &agents.WorkDrive{ID: uuid.MustParse("0190f1b2-0000-7000-8000-00000000000d"), BranchTaskNumber: branchTask}
	if sha != "" {
		w.Task.Kind, w.Task.SHA = agents.KindPlan, sha
	}
	return w
}

// driveCases are TestPrepareForADrive's.
func driveCases() []driveCase {
	edited := func(t *testing.T, dir string) {
		writeFiles(t, dir, map[string]string{"README.md": "A try", "notes/try.md": "Loose"})
	}
	half := func(t *testing.T, dir string) {
		gitIn(t, dir, "switch", "--quiet", "--create", "acme-42-task-8")
		gitIn(t, dir, "config", "--local", branchKey, "acme-42-task-8")
		gitIn(t, dir, "-c", "user.name=Scout", "-c", "user.email=scout@example.com", "commit", "--quiet", "--allow-empty", "-m", "Half")
		edited(t, dir)
	}
	elsewhere := func(t *testing.T, dir string) {
		half(t, dir)
		gitIn(t, dir, "switch", "--quiet", "--create", "try")
	}
	detached := func(t *testing.T, dir string) {
		half(t, dir)
		gitIn(t, dir, "switch", "--quiet", "--detach")
	}
	return []driveCase{
		{name: "plans again, at main's new head, without what the last plan's task changed", left: edited, plans: true,
			want: harness.Clone{Branch: "main", Commit: "Third"}, wantReadme: "Third"},
		{name: "begins the work, on a branch from main's new head", left: edited, branchTask: 8, want: harness.Clone{Branch: "acme-42-task-8"}, wantReadme: "Third"},
		{name: "begins the work, which a pod that died moving to its branch hadn't", left: func(t *testing.T, dir string) {
			gitIn(t, dir, "switch", "--quiet", "--create", "acme-42-task-8")
		}, branchTask: 8, want: harness.Clone{Branch: "acme-42-task-8"}, wantReadme: "Third"},
		{name: "goes on with the work, as the last task left it", left: half, branchTask: 8, want: harness.Clone{Branch: "acme-42-task-8"}, wantReadme: "A try", wantLoose: true},
		{name: "goes on with work that the last task left on another branch", left: elsewhere, branchTask: 8,
			want: harness.Clone{Branch: "acme-42-task-8", Head: "try"}, wantReadme: "A try", wantLoose: true},
		{name: "goes on with work that the last task left on no branch", left: detached, branchTask: 8,
			want: harness.Clone{Branch: "acme-42-task-8", Head: harness.NoBranch}, wantReadme: "A try", wantLoose: true},
		{name: "plans again where the last task left another branch", left: elsewhere, plans: true, branchTask: 8,
			want: harness.Clone{Branch: "acme-42-task-8", Head: "try", Commit: "Half"}, wantReadme: "A try", wantLoose: true},
		{name: "goes on with work that only the Git server has", branchTask: 7, want: harness.Clone{Branch: "acme-42-task-7"}, wantReadme: "Pushed"},
		{name: "plans again in the middle of the work, which stays", left: half, plans: true, branchTask: 8,
			want: harness.Clone{Branch: "acme-42-task-8", Commit: "Half"}, wantReadme: "A try", wantLoose: true},
		{name: "finds a clone that an earlier task's pod died making", left: func(t *testing.T, dir string) {
			writeFiles(t, dir, map[string]string{cloneDir(ofDrive(9, 0, "")) + "/README.md": ""})
		}, branchTask: 8, want: harness.Clone{Branch: "acme-42-task-8", Fresh: true}, wantReadme: "Third"},
		{name: "works in the repository its issue moved to", left: half, branchTask: 8, repo: "docs", moved: true,
			want: harness.Clone{Branch: "acme-42-task-8", Fresh: true}, wantReadme: "Third"},
		{name: "goes on in its repository under another slug", left: half, branchTask: 8, repo: "docs",
			want: harness.Clone{Branch: "acme-42-task-8"}, wantReadme: "A try", wantLoose: true},
		{name: "gets a new clone where the last task removed it", left: func(t *testing.T, dir string) {
			half(t, dir)
			if err := os.RemoveAll(filepath.Join(dir, ".git")); err != nil {
				t.Fatal(err)
			}
		}, branchTask: 8, want: harness.Clone{Branch: "acme-42-task-8", Fresh: true}, wantReadme: "Third"},
	}
}

// TestPrepareForADrive checks what each next task of a drive makes of the workspace that the drive's tasks share.
func TestPrepareForADrive(t *testing.T) {
	for _, tt := range driveCases() {
		t.Run(tt.name, func(t *testing.T) {
			url, _ := server(t)
			second := pushed(t, url, "main", "Second, for the plan")
			dir, w := t.TempDir(), (*Workspace)(nil)
			var err error
			if w, err = New(dir, time.Second); err != nil {
				t.Fatal(err)
			}
			defer func() { _ = w.Close() }()
			w.WithGit(Git{URL: url})
			planned := harness.Clone{Branch: "main", Commit: second, Fresh: true}
			if clone, err := w.Prepare(context.Background(), ofDrive(7, 0, second)); err != nil || clone != planned {
				t.Fatalf("Prepare() for the first plan = %+v, %v, want %+v", clone, err, planned)
			}
			third := pushed(t, url, "main", "Third")
			pushed(t, url, "acme-42-task-7", "Pushed")
			root := strings.TrimPrefix(url, "file://") + "/acme/"
			gitIn(t, root, "clone", "--quiet", "--bare", root+"website.git", root+"docs.git")
			if tt.left != nil {
				tt.left(t, dir)
			}
			task := ofDrive(9, tt.branchTask, "")
			if tt.plans {
				task = ofDrive(9, tt.branchTask, third)
			}
			task.Task.RepoSlug = cmp.Or(tt.repo, "website")
			if tt.moved {
				task.Task.RepoID = uuid.New()
			}
			tt.checkPrepare(t, w, dir, task)
		})
	}
}

// TestPrepareForADriveWithoutCommits checks the workspace of a drive in a repository that has no commit: a plan has
// nothing to read there, and the work begins on a branch without one, which the next pods find.
func TestPrepareForADriveWithoutCommits(t *testing.T) {
	root := t.TempDir()
	gitIn(t, root, "init", "--quiet", "--bare", "--initial-branch=main", filepath.Join(root, "acme", "website.git"))
	url, dir := "file://"+root, t.TempDir()
	w, err := New(dir, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = w.Close() }()
	w.WithGit(Git{URL: url})
	prepare := func(what string, task agents.Work, want harness.Clone) {
		t.Helper()
		if clone, err := w.Prepare(context.Background(), task); err != nil || clone != want {
			t.Fatalf("Prepare() for %s = %+v, %v, want %+v", what, clone, err, want)
		}
	}
	plan := ofDrive(7, 0, "")
	plan.Task.Kind = agents.KindPlan
	prepare("the plan", plan, harness.Clone{})
	writeFiles(t, dir, map[string]string{"try.md": "What the plan's task tried"})
	prepare("the first that works", ofDrive(8, 8, ""), harness.Clone{Branch: "acme-42-task-8", Fresh: true})
	writeFiles(t, dir, map[string]string{"README.md": "Not committed yet"})
	prepare("the next pod", ofDrive(8, 8, ""), harness.Clone{Branch: "acme-42-task-8"})
	first := pushed(t, url, "main", "First")
	prepare("a plan once main has a commit", ofDrive(9, 8, first), harness.Clone{Branch: "acme-42-task-8", Commit: harness.NoCommit})
	gitIn(t, dir, "switch", "--quiet", "--orphan", "try")
	prepare("a plan on another branch without commits", ofDrive(10, 8, first), harness.Clone{Branch: "acme-42-task-8", Head: "try", Commit: harness.NoCommit})
	gitIn(t, dir, "add", "README.md")
	gitIn(t, dir, "-c", "user.name=Scout", "-c", "user.email=scout@example.com", "commit", "--quiet", "-m", "A try")
	prepare("the work, committed on another branch", ofDrive(11, 8, ""), harness.Clone{Branch: "acme-42-task-8", Head: "try"})
	if readme, err := os.ReadFile(filepath.Join(dir, "README.md")); err != nil || string(readme) != "Not committed yet" {
		t.Errorf("README.md holds %q, %v, want what the first task that works wrote", readme, err)
	}
}

// checkPrepare checks what w, on dir, readies for task: the clone, README.md, and whether the last task's loose file
// is still there.
func (tt driveCase) checkPrepare(t *testing.T, w *Workspace, dir string, task agents.Work) {
	t.Helper()
	clone, err := w.Prepare(context.Background(), task)
	if clone.Commit != "" {
		clone.Commit = gitIn(t, dir, "log", "-1", "--format=%s", clone.Commit)
	}
	readme, readErr := os.ReadFile(filepath.Join(dir, "README.md"))
	if err != nil || clone != tt.want || readErr != nil || string(readme) != tt.wantReadme {
		t.Errorf("Prepare() = %+v, %v, with README.md %q, %v; want %+v and %q", clone, err, readme, readErr, tt.want, tt.wantReadme)
	}
	if tt.repo != "" {
		if origin := gitIn(t, dir, "remote", "get-url", "origin"); origin != w.remote(task) {
			t.Errorf("the clone's origin is %s, want %s", origin, w.remote(task))
		}
	}
	if loose := slices.Contains(fileNames(t, dir), "notes"); loose != tt.wantLoose {
		t.Errorf("the last task's loose file is there: %t, want %t", loose, tt.wantLoose)
	}
}

// writeFiles writes files into dir, by path.
func writeFiles(t *testing.T, dir string, files map[string]string) {
	t.Helper()
	for path, text := range files {
		if err := os.MkdirAll(filepath.Join(dir, filepath.Dir(path)), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, path), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

// fileNames are the names of the files at the root of dir, in order.
func fileNames(t *testing.T, dir string) []string {
	t.Helper()
	files, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, f := range files {
		names = append(names, f.Name())
	}
	return names
}
