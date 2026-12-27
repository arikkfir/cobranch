package workspace

import (
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/iotest"
)

// workspace is a Workspace over a directory of a few files, a link out of it, and a .git directory.
func workspace(t *testing.T) *Workspace {
	t.Helper()
	dir := t.TempDir()
	files := map[string]string{
		"README.md":         "# Site\n\nSweep the floor.\n",
		"src/main.go":       "package main\n\nfunc main() {\n\tprintln(\"hi\")\n}\n",
		"src/deep/a/b/c.go": "package b\n",
		".git/HEAD":         "ref: refs/heads/main\n",
		"logo.png":          "\x89PNG\x00\x00",
	}
	for name, content := range files {
		p := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(content), 0o640); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink("/etc", filepath.Join(dir, "etc")); err != nil {
		t.Fatal(err)
	}
	w, err := New(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = w.Close() })
	return w
}

func TestOpen(t *testing.T) {
	w := workspace(t)
	for _, tc := range []struct{ name, path, want, wantErr string }{
		{name: "a file", path: "logo.png", want: "\x89PNG\x00\x00"},
		{name: "an absolute path", path: filepath.Join(w.dir, "src/deep/a/b/c.go"), want: "package b\n"},
		{name: "a directory", path: "src", wantErr: "src is no file"},
		{name: "none", path: "gone.png", wantErr: "reading gone.png"},
		{name: "outside", path: "../escape", wantErr: "../escape is outside the workspace"},
		{name: "through a link out", path: "etc/hostname", wantErr: "reading etc/hostname"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f, size, err := w.Open(tc.path)
			if tc.wantErr != "" {
				if err == nil || !strings.HasPrefix(err.Error(), tc.wantErr) {
					t.Errorf("Open(%s) = %v, want %q", tc.path, err, tc.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = f.Close() }()
			if got, err := io.ReadAll(f); err != nil || string(got) != tc.want || size != int64(len(tc.want)) {
				t.Errorf("Open(%s) = %q of %d bytes, %v", tc.path, got, size, err)
			}
		})
	}
}

func TestSave(t *testing.T) {
	w := workspace(t)
	breaksOff := func() io.Reader {
		return io.MultiReader(strings.NewReader("half"), iotest.ErrReader(io.ErrUnexpectedEOF))
	}
	for _, tc := range []struct {
		name, path string
		body       io.Reader
		wantErr    string
	}{
		{name: "in directories to make", path: "logs/run/crash.log", body: strings.NewReader("it broke")},
		{name: "over a longer file", path: "src/deep/a/b/c.go", body: strings.NewReader("it broke")},
		{name: "one that breaks off", path: "logs/run/half.log", body: breaksOff(), wantErr: "writing logs/run/half.log: unexpected EOF"},
		{name: "one that breaks off over a file", path: "logs/run/crash.log", body: breaksOff(), wantErr: "writing logs/run/crash.log: unexpected EOF"},
		{name: "outside", path: "../escape", body: strings.NewReader("it broke"), wantErr: "../escape is outside the workspace"},
		{name: "through a link out", path: "etc/hostname", body: strings.NewReader("it broke"), wantErr: "making etc: "},
	} {
		t.Run(tc.name, func(t *testing.T) {
			size, err := w.Save(tc.path, tc.body)
			if tc.wantErr != "" {
				if err == nil || !strings.HasPrefix(err.Error(), tc.wantErr) {
					t.Errorf("Save(%s) = %v, want %q", tc.path, err, tc.wantErr)
				}
				return
			}
			if got, readErr := os.ReadFile(filepath.Join(w.dir, tc.path)); err != nil || readErr != nil || size != 8 || string(got) != "it broke" {
				t.Errorf("Save(%s) = %d, %v; the file holds %q, %v", tc.path, size, err, got, readErr)
			}
		})
	}
	saved, err := os.ReadFile(filepath.Join(w.dir, "logs/run/crash.log"))
	if files, dirErr := os.ReadDir(filepath.Join(w.dir, "logs/run")); err != nil || dirErr != nil || len(files) != 1 || string(saved) != "it broke" {
		t.Errorf("after the bodies that broke off, crash.log holds %q, %v, among %v, %v; want it as it was, alone", saved, err, files, dirErr)
	}
}
