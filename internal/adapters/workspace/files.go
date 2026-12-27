package workspace

import (
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"path"
	"path/filepath"
)

// Open opens one of the workspace's files by its path there, and answers its size (harness.Checkout).
func (w *Workspace) Open(p string) (io.ReadCloser, int64, error) {
	file, err := w.rel(p)
	if err != nil {
		return nil, 0, err
	}
	info, err := w.root.Stat(file) // before it opens, since a pipe waits for its writer
	if err != nil {
		return nil, 0, fmt.Errorf("reading %s: %w", file, err)
	}
	if !info.Mode().IsRegular() {
		return nil, 0, fmt.Errorf("%s is no file", file)
	}
	f, err := w.root.Open(file)
	if err != nil {
		return nil, 0, fmt.Errorf("opening %s: %w", file, err)
	}
	return f, info.Size(), nil
}

// Save writes body to one of the workspace's files, creating it and its directories as needed, or replacing what it
// held, and answers its size (harness.Checkout). A body that breaks off leaves what was there: it goes to a file beside
// it first, which takes its place once whole.
func (w *Workspace) Save(p string, body io.Reader) (int64, error) {
	file, err := w.creatable(p)
	if err != nil {
		return 0, err
	}
	partial := file + "." + rand.Text()
	f, err := w.root.Create(partial)
	if err != nil {
		return 0, fmt.Errorf("creating %s: %w", partial, err)
	}
	size, err := io.Copy(f, body)
	if err = errors.Join(err, f.Close()); err == nil {
		err = w.root.Rename(partial, file)
	}
	if err != nil {
		return 0, fmt.Errorf("writing %s: %w", file, errors.Join(err, w.root.Remove(partial)))
	}
	return size, nil
}

// creatable is p relative to the workspace, once the directories it is in are there.
func (w *Workspace) creatable(p string) (string, error) {
	file, err := w.rel(p)
	if err != nil {
		return "", err
	}
	if dir := path.Dir(filepath.ToSlash(file)); dir != "." {
		if err := w.root.MkdirAll(dir, 0o755); err != nil {
			return "", fmt.Errorf("making %s: %w", dir, err)
		}
	}
	return file, nil
}
