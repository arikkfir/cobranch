// Package backup writes a whole Cobranch installation to an object store: the database, as pg_dump writes it, large
// objects and so every repository included, and every object of the installation's object store when that is a bucket or
// a directory rather than the database. Each backup is a folder of its own, named for when it started, and a backup is
// complete only once its manifest, written last, is there
// (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/backups.mdx).
package backup

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"strings"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
	"gocloud.dev/blob"
	"gocloud.dev/gcerrors"

	objectstore "cobranch.dev/internal/adapters/blob"
)

var tracer = otel.Tracer("cobranch.dev/internal/adapters/backup")

const (
	// DatabaseKey is the database's dump within a backup's folder: pg_dump's custom format, which pg_restore reads.
	DatabaseKey = "database.dump"
	// ObjectsPrefix is where a backup's folder keeps the object store's objects, each under its own key.
	ObjectsPrefix = "objects/"
	// ManifestKey is the backup's manifest, written last: a folder without one is a backup that didn't finish.
	ManifestKey = "backup.json"
	// folderLayout names a backup's folder for the moment it started, in UTC, so folders list oldest first.
	folderLayout = "2006-01-02T15-04-05Z"
)

// ErrObjectMissing is an object the store lacks though the database still needs it.
var ErrObjectMissing = errors.New("the store lacks an object the database needs")

// Dumper writes the database's dump.
type Dumper interface {
	// Dump writes the whole database to w, in a format its restore reads.
	Dump(ctx context.Context, w io.Writer) error
}

// Manifest describes a complete backup: what wrote it and when, and what it holds.
type Manifest struct {
	// Version is the version of Cobranch that wrote the backup; restore it with the same version or a later one.
	Version string `json:"version"`
	// StartedAt and FinishedAt bound the backup. The database is as it was when its dump started, once the store's
	// objects were copied.
	StartedAt  time.Time `json:"startedAt"`
	FinishedAt time.Time `json:"finishedAt"`
	// Database is the database's dump.
	Database Object `json:"database"`
	// Objects counts the object store's objects the backup copied, when the store isn't the database.
	Objects *Objects `json:"objects,omitempty"`
}

// Object is one object of a backup: its key within the backup's folder and its size in bytes.
type Object struct {
	Key  string `json:"key"`
	Size int64  `json:"size"`
}

// Objects counts the object store's objects a backup holds, under Prefix in its folder, and their bytes.
type Objects struct {
	Prefix    string `json:"prefix"`
	Count     int    `json:"count"`
	SizeBytes int64  `json:"sizeBytes"`
}

// Backup writes backups of an installation into Target.
type Backup struct {
	// Target is the object store backups go to.
	Target *blob.Bucket
	// Dumper dumps the database.
	Dumper Dumper
	// Store is the installation's object store, whose objects each backup copies; nil when the store is the database,
	// whose dump holds them.
	Store *blob.Bucket
	// Needs answers whether the database still needs an object of Store. Run asks it of each object that was deleted
	// before its copy; a backup with a Store takes one.
	Needs objectstore.Needs
	// Version is Cobranch's, recorded in each manifest.
	Version string
	// Now tells the time; nil uses the clock.
	Now func() time.Time
}

// Run writes one backup: the store's objects first, then the database's dump, then the objects written since, then the
// manifest, and returns the manifest and the folder it wrote, such as "2026-12-15T03-00-00Z/". Cobranch deletes objects
// all the while. In this order the dump names none that was deleted during the first copy, and the backup holds those of
// that copy deleted since. A failure leaves the folder without a manifest, as a backup that didn't finish, for the
// store's lifecycle rules to delete with the rest.
func (b Backup) Run(ctx context.Context) (Manifest, string, error) {
	now := b.Now
	if now == nil {
		now = time.Now
	}
	manifest := Manifest{Version: b.Version, StartedAt: now().UTC()}
	folder := manifest.StartedAt.Format(folderLayout) + "/"
	ctx, span := tracer.Start(ctx, "backup.Run", trace.WithAttributes(attribute.String("cobranch.backup.folder", folder)))
	defer span.End()
	manifest, err := b.write(ctx, manifest, folder, now)
	if err != nil {
		span.RecordError(err)
		span.SetStatus(codes.Error, err.Error())
		return Manifest{}, folder, err
	}
	return manifest, folder, nil
}

// write writes the backup's parts into folder in order, the manifest last.
func (b Backup) write(ctx context.Context, manifest Manifest, folder string, now func() time.Time) (Manifest, error) {
	objects := objectCopy{target: b.Target, prefix: folder + ObjectsPrefix, store: b.Store,
		copiedKeys: map[string]bool{}, goneWrittenAt: map[string]time.Time{}}
	if b.Store != nil {
		if err := objects.copyNew(ctx); err != nil {
			return Manifest{}, fmt.Errorf("copying the object store: %w", err)
		}
	}
	size, err := put(ctx, b.Target, folder+DatabaseKey, "application/octet-stream", nil, b.Dumper.Dump)
	if err != nil {
		return Manifest{}, fmt.Errorf("writing the database's dump: %w", err)
	}
	manifest.Database = Object{Key: DatabaseKey, Size: size}
	if b.Store != nil {
		if err := objects.copyNew(ctx); err != nil {
			return Manifest{}, fmt.Errorf("copying the objects written since: %w", err)
		}
		if err := objects.checkGone(ctx, b.Needs); err != nil {
			return Manifest{}, err
		}
		manifest.Objects = &Objects{Prefix: ObjectsPrefix, Count: len(objects.copiedKeys), SizeBytes: objects.sizeBytes}
	}
	manifest.FinishedAt = now().UTC()
	body, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return Manifest{}, fmt.Errorf("encoding the manifest: %w", err)
	}
	write := func(_ context.Context, w io.Writer) error {
		_, err := w.Write(append(body, '\n'))
		return err //nolint:wrapcheck // put wraps it with the key
	}
	if _, err := put(ctx, b.Target, folder+ManifestKey, "application/json", nil, write); err != nil {
		return Manifest{}, fmt.Errorf("writing the manifest: %w", err)
	}
	return manifest, nil
}

// objectCopy copies a store's objects into a backup's folder, in passes.
type objectCopy struct {
	target *blob.Bucket
	prefix string
	store  *blob.Bucket
	// copiedKeys holds the key of each object copied. No pass copies one again: the target may refuse to overwrite it.
	copiedKeys map[string]bool
	sizeBytes  int64
	// goneWrittenAt holds when each object that was deleted between its listing and its copy was written, by its key.
	goneWrittenAt map[string]time.Time
}

// copyNew copies every object of the store that no pass copied yet, each checked by its size and, where the store keeps
// one, its MD5, which the target checks on upload. It passes over an object that is gone, for checkGone to judge, and
// stops at any other failure.
func (c *objectCopy) copyNew(ctx context.Context) error {
	it := c.store.List(nil)
	for {
		obj, err := it.Next(ctx)
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("listing the store: %w", err)
		}
		if c.copiedKeys[obj.Key] {
			continue
		}
		found, err := copyObject(ctx, c.target, c.prefix+obj.Key, c.store, obj)
		if err != nil {
			return fmt.Errorf("copying %s: %w", obj.Key, err)
		}
		if !found {
			c.goneWrittenAt[obj.Key] = obj.ModTime
			continue
		}
		delete(c.goneWrittenAt, obj.Key) // an earlier pass may have missed it
		c.copiedKeys[obj.Key] = true
		c.sizeBytes += obj.Size
	}
}

// checkGone fails with ErrObjectMissing if the database still needs an object that was gone: a backup without it is no
// backup. Cobranch deletes an object before its row, or after it, so the check comes last, once both are gone.
func (c *objectCopy) checkGone(ctx context.Context, needs objectstore.Needs) error {
	for key, writtenAt := range c.goneWrittenAt {
		need, err := needs(ctx, key, writtenAt)
		if err != nil {
			return fmt.Errorf("finding whether the database needs %s, which is gone: %w", key, err)
		}
		if need == objectstore.Needed {
			return fmt.Errorf("%w: %s", ErrObjectMissing, key)
		}
	}
	return nil
}

// copyObject copies obj from store into target at key, and reports whether the store still had it.
func copyObject(ctx context.Context, target *blob.Bucket, key string, store *blob.Bucket, obj *blob.ListObject) (bool, error) {
	r, err := store.NewReader(ctx, obj.Key, nil)
	if gcerrors.Code(err) == gcerrors.NotFound {
		return false, nil
	}
	if err != nil {
		return false, err //nolint:wrapcheck // the store's own error, which the caller wraps with the key
	}
	defer func() { _ = r.Close() }() // only read
	read := func(_ context.Context, w io.Writer) error {
		_, err := io.Copy(w, r)
		return err //nolint:wrapcheck // put wraps it with the key
	}
	size, err := put(ctx, target, key, r.ContentType(), obj.MD5, read)
	if err != nil {
		return false, err
	}
	if size != obj.Size {
		return false, fmt.Errorf("read %d bytes of it, whose size is %d", size, obj.Size)
	}
	return true, nil
}

// put writes the object key in target from what write writes, and returns its size. A write that fails writes
// nothing: put cancels the upload before it closes it.
func put(ctx context.Context, target *blob.Bucket, key, contentType string, md5 []byte,
	write func(context.Context, io.Writer) error) (int64, error) {
	upload, cancel := context.WithCancel(ctx)
	defer cancel()
	w, err := target.NewWriter(upload, key, &blob.WriterOptions{ContentType: contentType, ContentMD5: md5})
	if err != nil {
		return 0, fmt.Errorf("opening %s: %w", key, err)
	}
	counted := &counter{w: w}
	if err := write(ctx, counted); err != nil {
		cancel()      // so that Close writes nothing
		_ = w.Close() // the write failed already
		return 0, fmt.Errorf("writing %s: %w", key, err)
	}
	if err := w.Close(); err != nil {
		return 0, fmt.Errorf("closing %s: %w", key, err)
	}
	return counted.n, nil
}

// counter counts the bytes written through it.
type counter struct {
	w io.Writer
	n int64
}

func (c *counter) Write(p []byte) (int, error) {
	n, err := c.w.Write(p)
	c.n += int64(n)
	return n, err //nolint:wrapcheck // the writer's own error, which put wraps
}

// PgDump dumps the database with pg_dump, in its custom format: the whole database, its large objects included, from
// one snapshot, but for the rows of recent_events, whose transactions' IDs mean nothing to the server a backup is
// restored into: a restored database starts with no recent events, as its clients' cursors are cut short.
type PgDump struct {
	// Path is pg_dump's; empty finds it on the PATH.
	Path string
	// DatabaseURL is the database's connection string, a URL or keywords; empty leaves pg_dump to read libpq's
	// variables (PGHOST, PGPASSWORD and the rest), as the servers do.
	DatabaseURL string
}

// stderrLimit is how much of pg_dump's standard error a failure quotes.
const stderrLimit = 4096

// Dump runs pg_dump into w.
func (d PgDump) Dump(ctx context.Context, w io.Writer) error {
	args := []string{"--format=custom", "--no-password", "--exclude-table-data=recent_events"}
	if d.DatabaseURL != "" {
		args = append(args, "--dbname="+d.DatabaseURL)
	}
	cmd := exec.CommandContext(ctx, cmp.Or(d.Path, "pg_dump"), args...)
	cmd.Stdout = w
	stderr := &limited{max: stderrLimit}
	cmd.Stderr = stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("running pg_dump: %w: %s", err, strings.TrimSpace(stderr.String()))
	}
	return nil
}

// limited keeps the first max bytes written to it.
type limited struct {
	bytes.Buffer
	max int
}

func (l *limited) Write(p []byte) (int, error) {
	if room := l.max - l.Len(); room > 0 {
		l.Buffer.Write(p[:min(room, len(p))])
	}
	return len(p), nil
}
