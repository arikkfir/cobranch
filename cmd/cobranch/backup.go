package main

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"time"

	gocloudblob "gocloud.dev/blob"

	"cobranch.dev/internal/adapters/backup"
	"cobranch.dev/internal/adapters/blob"
	"cobranch.dev/internal/adapters/postgres"
	"cobranch.dev/internal/system/buildinfo"
	"cobranch.dev/internal/system/config"
	"cobranch.dev/internal/system/telemetry"
)

// runBackup writes one backup of the whole installation to the store COBRANCH_BACKUP_URL names, the database's dump
// and, when the object store isn't the database, its objects, and exits. The chart runs it as a CronJob
// (backup.schedule).
func runBackup(ctx context.Context, lookup config.Lookup, logs io.Writer) error {
	flush, err := telemetry.Setup(ctx, lookup, logs, "backup", buildinfo.Version())
	if err != nil {
		return fmt.Errorf("setting up telemetry: %w", err)
	}
	defer flushTelemetry(ctx, flush)
	cfg, err := config.LoadBackup(lookup)
	if err != nil {
		return fmt.Errorf("configuring: %w", err)
	}
	target, err := blob.Open(ctx, cfg.BackupURL, nil)
	if err != nil {
		return fmt.Errorf("opening the store backups go to: %w", err)
	}
	defer func() { _ = target.Close() }() // every write closed already
	store, needs, closeStore, err := openBackedUpStore(ctx, cfg)
	if err != nil {
		return err
	}
	defer closeStore()
	run := backup.Backup{Target: target, Store: store, Needs: needs, Version: buildinfo.Version(),
		Dumper: backup.PgDump{Path: cfg.PgDumpPath, DatabaseURL: cfg.DatabaseURL}}
	slog.InfoContext(ctx, "Backing up the installation", "to", cfg.BackupURL, "objects", blob.Name(cfg.BlobURL))
	manifest, folder, err := run.Run(ctx)
	if err != nil {
		return fmt.Errorf("backing up into %s: %w", folder, err)
	}
	attrs := []any{"folder", folder, "databaseBytes", manifest.Database.Size}
	if manifest.Objects != nil {
		attrs = append(attrs, "objectCount", manifest.Objects.Count, "objectBytes", manifest.Objects.SizeBytes)
	}
	slog.InfoContext(ctx, "Backed up the installation", attrs...)
	return nil
}

// openBackedUpStore opens the installation's object store, whose objects a backup copies, and returns it with what the
// database needs of it and a func that closes it; nil, with nothing to close, when the store is the database, whose dump
// holds the objects.
func openBackedUpStore(ctx context.Context, cfg config.Backup) (*gocloudblob.Bucket, blob.Needs, func(), error) {
	if blob.Name(cfg.BlobURL) == blob.Name(blob.InDatabase) && cfg.BlobMoveFromURL == "" {
		return nil, nil, func() {}, nil
	}
	pool, err := postgres.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return nil, nil, nil, fmt.Errorf("connecting to the database: %w", err)
	}
	stores, err := blob.OpenStores(ctx, cfg.BlobURL, cfg.BlobMoveFromURL, pool)
	if err != nil {
		pool.Close()
		return nil, nil, nil, fmt.Errorf("opening the object store: %w", err)
	}
	// A backup takes hours, and logs expire meanwhile: their retention counts back from when it asks.
	needs := func(ctx context.Context, key string, writtenAt time.Time) (blob.Need, error) {
		references := blob.References{Rows: postgres.NewObjectRows(pool), LogsRetention: cfg.LogsRetention, Now: time.Now()}
		return references.Need(ctx, key, writtenAt) //nolint:wrapcheck // names the key already
	}
	return stores.Bucket, needs, func() {
		_ = stores.Close() // only read
		pool.Close()
	}, nil
}
