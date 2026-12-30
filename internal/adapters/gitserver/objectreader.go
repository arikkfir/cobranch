package gitserver

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/code"
)

// maxWrittenFiles is the most files WrittenFiles lists: a larger tree's languages are those of its first files.
const maxWrittenFiles = 100_000

// maxWrittenSize is the most a file holds to be read for the marker of a generated one: nobody writes a larger one by
// hand, so it counts only where .gitattributes says that it isn't generated.
const maxWrittenSize = 1 << 20

// OpenObjects opens the repository's objects as a snapshot read now holds them, for work that acts for nobody, such
// as working out its icon or its facts, or writing its overview (code.ObjectReaders). It checks no permission: only the Git server's own loops
// call it.
func (s *Server) OpenObjects(ctx context.Context, repoID uuid.UUID) (code.ObjectReader, error) {
	dir, remove, err := s.snapshotWorkspace(ctx, repoID, "objects", false)
	if err != nil {
		return nil, fmt.Errorf("opening the objects of repository %s: %w", repoID, err)
	}
	return &objectReader{server: s, dir: dir, remove: remove}, nil
}

// objectReader reads the objects of one repository's throwaway workspace until it is closed (code.ObjectReader).
type objectReader struct {
	server *Server
	dir    string
	remove func()
}

// Tree reads the directory at path in commit, or code.ErrRefNotFound for a commit the repository lacks.
func (r *objectReader) Tree(ctx context.Context, commit, path string) (code.Tree, error) {
	resolved, err := r.server.resolve(ctx, r.dir, commit)
	if err != nil {
		return code.Tree{}, err
	}
	treeSHA, entries, err := r.server.tree(ctx, objects{dir: r.dir, commit: resolved, path: path})
	if err != nil {
		return code.Tree{}, err
	}
	return code.Tree{Commit: resolved, Path: path, SHA: treeSHA, Entries: entries}, nil
}

// Blob reads the file or symlink at path in commit, its content up to limit bytes.
func (r *objectReader) Blob(ctx context.Context, commit, path string, limit int64) (code.Blob, error) {
	resolved, err := r.server.resolve(ctx, r.dir, commit)
	if err != nil {
		return code.Blob{}, err
	}
	o := objects{dir: r.dir, commit: resolved, path: path}
	e, err := r.server.blobEntry(ctx, o)
	if err != nil {
		return code.Blob{}, err
	}
	content, err := r.server.content(ctx, r.dir, e, limit)
	if err != nil {
		return code.Blob{}, err
	}
	return code.Blob{Commit: resolved, Path: path, Kind: e.Kind, Mode: e.Mode, SHA: e.SHA, Size: e.Size, Content: content,
		Truncated: e.Size > limit}, nil
}

// WrittenFiles lists the files of commit's whole tree whose path counts takes and that aren't generated, up to
// maxWrittenFiles of them (code.ObjectReader).
func (r *objectReader) WrittenFiles(ctx context.Context, commit string, counts func(path string) bool) ([]code.Entry, error) {
	var files []code.Entry
	err := r.server.stream(ctx, r.dir, nil, func(out *bufio.Reader) (stopped bool, err error) {
		files, stopped, err = readFiles(&nulTokens{r: out}, counts)
		return stopped, err
	}, "ls-tree", "-r", "-l", "-z", "--full-tree", commit)
	if err != nil {
		return nil, fmt.Errorf("listing the files of %s: %w", commit, err)
	}
	return r.server.writtenOf(ctx, r.dir, commit, files)
}

// readFiles reads the entries that git ls-tree -r -l -z printed, and answers those that are files whose path counts
// takes, up to maxWrittenFiles of them, and whether it stopped there.
func readFiles(printed *nulTokens, counts func(path string) bool) ([]code.Entry, bool, error) {
	var files []code.Entry
	for {
		record, ok, err := printed.next()
		if err != nil || !ok {
			return files, false, err
		}
		entries, err := parseTree([]byte(record), "")
		if err != nil {
			return nil, false, err
		}
		for _, e := range entries {
			if e.Kind != code.KindBlob || !counts(e.Path) {
				continue
			}
			if len(files) == maxWrittenFiles {
				return files, true, nil
			}
			files = append(files, e)
		}
	}
}

// writtenOf leaves out of files, of commit, those that Cobranch recognizes as generated (code.Generated). It reads the
// first lines of each file that .gitattributes and its path say nothing of, and leaves out those past maxWrittenSize.
func (s *Server) writtenOf(ctx context.Context, dir, commit string, files []code.Entry) ([]code.Entry, error) {
	if len(files) == 0 {
		return nil, nil
	}
	paths := make([]string, len(files))
	for i, f := range files {
		paths[i] = f.Path
	}
	attributes, err := s.generatedAttributes(ctx, dir, commit, paths)
	if err != nil {
		return nil, fmt.Errorf("reading the attributes of the files of %s: %w", commit, err)
	}
	var written, undecided []code.Entry
	var objects strings.Builder
	for _, f := range files {
		switch attribute := attributes[f.Path]; {
		case attribute == code.AttributeUnset:
			written = append(written, f)
		case attribute != code.AttributeSet && !code.GeneratedPath(f.Path) && f.Size <= maxWrittenSize:
			undecided = append(undecided, f)
			objects.WriteString(f.SHA + "\n")
		}
	}
	err = s.stream(ctx, dir, strings.NewReader(objects.String()), func(out *bufio.Reader) (bool, error) {
		for _, f := range undecided {
			_, head, err := readHead(out)
			if err != nil {
				return false, err
			}
			if !code.GeneratedHead(f.Path, head) {
				written = append(written, f)
			}
		}
		return false, nil
	}, "cat-file", "--batch")
	if err != nil {
		return nil, fmt.Errorf("reading the first lines of the files of %s: %w", commit, err)
	}
	return written, nil
}

// History counts the commits that commit's history holds, and says when the first was written: the earliest of those
// without a parent (code.ObjectReader).
func (r *objectReader) History(ctx context.Context, commit string) (code.History, error) {
	out, err := r.server.read(ctx, r.dir, nil, "rev-list", "--count", commit)
	if err != nil {
		return code.History{}, err
	}
	commitCount, err := strconv.ParseInt(strings.TrimSpace(string(out)), 10, 64)
	if err != nil {
		return code.History{}, fmt.Errorf("git rev-list printed %q", out)
	}
	if out, err = r.server.read(ctx, r.dir, nil, "log", "--max-parents=0", "--format=%at", commit); err != nil {
		return code.History{}, err
	}
	var firstCommitAt time.Time
	for line := range strings.Lines(string(out)) {
		at, err := unixTime(line)
		if err != nil {
			return code.History{}, fmt.Errorf("git log printed %q", out)
		}
		if firstCommitAt.IsZero() || at.Before(firstCommitAt) {
			firstCommitAt = at
		}
	}
	return code.History{CommitCount: commitCount, FirstCommitAt: firstCommitAt}, nil
}

// LatestTag finds the repository's newest tag, by an annotated tag's own date, else its commit's; nil without one
// (code.ObjectReader).
func (r *objectReader) LatestTag(ctx context.Context) (*code.LatestTag, error) {
	out, err := r.server.read(ctx, r.dir, nil, "for-each-ref", "--sort=-creatordate", "--count=1",
		"--format=%(refname:strip=2)%00%(creatordate:unix)", "refs/tags")
	if err != nil {
		return nil, err
	}
	name, date, _ := strings.Cut(strings.TrimSpace(string(out)), "\x00")
	if date == "" { // no tag, or none that names a commit
		return nil, nil
	}
	at, err := unixTime(date)
	if err != nil {
		return nil, fmt.Errorf("git for-each-ref printed %q", out)
	}
	return &code.LatestTag{Name: name, CreatedAt: at}, nil
}

// Contains reports whether commit's history holds earlier, commit itself included; false for one the repository lacks
// (code.ObjectReader).
func (r *objectReader) Contains(ctx context.Context, commit, earlier string) (bool, error) {
	switch _, err := r.server.resolve(ctx, r.dir, earlier); {
	case errors.Is(err, code.ErrRefNotFound):
		return false, nil
	case err != nil:
		return false, err
	}
	return r.server.isAncestor(ctx, r.dir, earlier, commit)
}

// unixTime reads a time that git printed as seconds since 1970.
func unixTime(printed string) (time.Time, error) {
	seconds, err := strconv.ParseInt(strings.TrimSpace(printed), 10, 64)
	return time.Unix(seconds, 0).UTC(), err
}

// Close removes the workspace.
func (r *objectReader) Close() {
	r.remove()
}
