package codetest

import (
	"context"
	"maps"
	"slices"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/code"
)

// OpenObjects opens a reader of the repository's objects, which reads them as Tree and Blob do (code.ObjectReaders).
// Fail, when set, fails the opening too. Opened counts the readers opened, and Closed those closed.
func (o *Objects) OpenObjects(_ context.Context, repoID uuid.UUID) (code.ObjectReader, error) {
	if o.Fail != nil {
		return nil, o.Fail
	}
	o.Opened++
	return &objectReader{objects: o, repoID: repoID}, nil
}

// objectReader reads one repository's objects through Objects.
type objectReader struct {
	objects *Objects
	repoID  uuid.UUID
}

// Tree reads the directory at path in commit, as Objects.Tree does.
func (r *objectReader) Tree(ctx context.Context, commit, path string) (code.Tree, error) {
	return r.objects.Tree(ctx, r.repoID, commit, path)
}

// Blob reads the file or symlink at path in commit, as Objects.Blob does.
func (r *objectReader) Blob(ctx context.Context, commit, path string, limit int64) (code.Blob, error) {
	return r.objects.Blob(ctx, r.repoID, commit, path, limit)
}

// WrittenFiles lists the files of commit whose path counts takes, but those whose path or first bytes say that they are
// generated, by path.
func (r *objectReader) WrittenFiles(_ context.Context, commit string, counts func(path string) bool) ([]code.Entry, error) {
	_, files, err := r.objects.resolve(commit)
	if err != nil {
		return nil, err
	}
	var written []code.Entry
	for _, path := range slices.Sorted(maps.Keys(files)) {
		if kind(path) == code.KindBlob && counts(path) && !code.Generated(path, code.AttributeUnspecified, []byte(files[path])) {
			written = append(written, code.Entry{Path: path, Kind: code.KindBlob, Size: int64(len(files[path]))})
		}
	}
	return written, nil
}

// History answers what Histories holds for commit.
func (r *objectReader) History(_ context.Context, commit string) (code.History, error) {
	return r.objects.Histories[commit], r.objects.Fail
}

// LatestTag answers Latest.
func (r *objectReader) LatestTag(context.Context) (*code.LatestTag, error) {
	return r.objects.Latest, r.objects.Fail
}

// Contains answers whether earlier is commit, or in the walk of history that Logs holds from it.
func (r *objectReader) Contains(_ context.Context, commit, earlier string) (bool, error) {
	return commit == earlier || slices.ContainsFunc(r.objects.Logs[commit], func(e code.LogEntry) bool { return e.SHA == earlier }), r.objects.Fail
}

// Close counts the reader closed.
func (r *objectReader) Close() {
	r.objects.Closed++
}
