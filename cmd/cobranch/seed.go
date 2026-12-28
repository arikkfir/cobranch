package main

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"

	"cobranch.dev/db/migrations"
	"cobranch.dev/internal/adapters/blob"
	"cobranch.dev/internal/adapters/demo"
	"cobranch.dev/internal/adapters/postgres"
	"cobranch.dev/internal/system/buildinfo"
	"cobranch.dev/internal/system/config"
	"cobranch.dev/internal/system/telemetry"
)

// runHookCommands are the subcommands that the chart's hooks run, before and after an install or an upgrade.
var runHookCommands = map[string]func(context.Context, config.Lookup, io.Writer) error{"migrate": runMigrate, "seed": runSeed}

// runSeed adds the demo data that fills the Console's screens (package demo) to a demo installation that lacks it, and
// exits. It needs the schema at this build's version, and refuses an installation that doesn't seed. The chart's seed
// Job runs it after an install or an upgrade.
func runSeed(ctx context.Context, lookup config.Lookup, logs io.Writer) error {
	flush, err := telemetry.Setup(ctx, lookup, logs, "seed", buildinfo.Version())
	if err != nil {
		return fmt.Errorf("setting up telemetry: %w", err)
	}
	defer flushTelemetry(ctx, flush)
	cfg, err := config.LoadSeed(lookup)
	if err != nil {
		return fmt.Errorf("configuring: %w", err)
	}
	self, err := os.Executable()
	if err != nil {
		return fmt.Errorf("finding this binary, which the pushes' hook runs: %w", err)
	}
	box, err := sealer(cfg.SecretsKey)
	if err != nil {
		return fmt.Errorf("configuring: %w", err)
	}
	pool, err := postgres.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return fmt.Errorf("connecting to the database: %w", err)
	}
	defer pool.Close()
	stores, err := blob.OpenStores(ctx, cfg.BlobURL, cfg.BlobMoveFromURL, pool)
	if err != nil {
		return fmt.Errorf("opening the object store: %w", err)
	}
	defer func() { _ = stores.Close() }() // every upload closed already
	schema, err := postgres.NewSchema(pool, migrations.FS, migrations.Go...)
	if err != nil {
		return fmt.Errorf("reading the schema's version: %w", err)
	}
	defer func() { _ = schema.Close() }() // it only read the version
	if err := schema.Check(ctx); err != nil {
		return fmt.Errorf("checking the schema: %w", err)
	}
	added, err := demo.Seed(ctx, demo.Config{Pool: pool, Bucket: stores.Bucket, Sealer: box, GitHook: []string{self, "git-hook"}})
	if err != nil {
		return fmt.Errorf("adding the demo data: %w", err)
	}
	slog.InfoContext(ctx, "The installation has the demo data", "added", added)
	return nil
}
