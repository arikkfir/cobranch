// Package demo adds the demo data that shows every screen of the Console with something on it: organization Orchard,
// whose people and agents spent three weeks on a small shop. It is no part of the seeds the tests assert (db/seeds): it
// tells a story through the product's own services, in one transaction and dated back from the moment it is told, so what
// it leaves is what the product would have, and no worker ever sees a run, a task or a delivery that hasn't ended
// (https://github.com/arikkfir-org/cobranch/blob/main/docs/cobranch/designs/helm-chart.mdx).
package demo

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	gocloudblob "gocloud.dev/blob"

	"cobranch.dev/internal/adapters/gitinternal"
	"cobranch.dev/internal/adapters/gitserver"
	"cobranch.dev/internal/adapters/postgres"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/publication"
)

// Config is what the demo data is added to, and with.
type Config struct {
	Pool *pgxpool.Pool
	// Bucket is the installation's object store, which keeps the repositories' packs and the logs.
	Bucket *gocloudblob.Bucket
	// Sealer seals the organization's secrets.
	Sealer auth.Sealer
	// GitHook is the command that runs as each push's hook (gitserver.Config.Hook).
	GitHook []string
}

// storyLength is how long before the seeding the story starts.
const storyLength = 21 * 24 * time.Hour

// gitDataSize bounds what the story's Git server caches, and each push it takes: the repositories hold a few files.
const gitDataSize = 64 << 20

// catalogTimeout is how long the seeding waits for the model catalog, which cobranch migrate fills right after the
// schema, and catalogInterval how long it waits between two looks at it.
const (
	catalogTimeout  = time.Minute
	catalogInterval = time.Second
)

// Seed adds the demo data, all of it or none, and answers whether it did: an installation that holds its people has it
// already, as people have changed it since. The database's schema must be current; Seed waits for its model catalog.
func Seed(ctx context.Context, cfg Config) (bool, error) {
	_, err := postgres.NewAuthStore(cfg.Pool).SeededUser(ctx, rosa)
	if err == nil {
		return false, nil
	}
	if !errors.Is(err, auth.ErrNotFound) {
		return false, fmt.Errorf("looking for demo user %s: %w", rosa, err)
	}
	if err := awaitModel(ctx, cfg.Pool); err != nil {
		return false, err
	}
	dir, err := os.MkdirTemp("", "cobranch-demo-")
	if err != nil {
		return false, fmt.Errorf("making the story's directory: %w", err)
	}
	defer func() { _ = os.RemoveAll(dir) }() // a temporary directory; the system cleans what stays
	seededAt := time.Now()
	stores := newStores(cfg)
	err = stores.demo.Transact(ctx, func(ctx context.Context) error {
		s, closeStory, err := open(ctx, cfg, stores, dir, seededAt)
		if err != nil {
			return err
		}
		defer closeStory()
		return s.tell(ctx)
	})
	if err != nil {
		return false, fmt.Errorf("telling the demo data's story: %w", err)
	}
	return true, nil
}

// awaitModel waits until the model catalog lists the model the story's agents run on, for at most catalogTimeout. The
// seed Job runs beside the migrate Job, held back only until the servers have the schema, which cobranch migrate
// commits before the catalog.
func awaitModel(ctx context.Context, pool *pgxpool.Pool) error {
	ctx, cancel := context.WithTimeout(ctx, catalogTimeout)
	defer cancel()
	catalog := postgres.NewModelCatalogStore(pool)
	for {
		listed, err := catalog.Lists(ctx, modelProvider, model)
		if err != nil {
			return fmt.Errorf("waiting for the story's model: %w", err)
		}
		if listed {
			return nil
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("waiting for cobranch migrate to fill the model catalog, which doesn't list model %s of %s: %w", model, modelProvider, context.Cause(ctx))
		case <-time.After(catalogInterval):
		}
	}
}

// open prepares a story in ctx's transaction, whose files are in dir and which ends at seededAt, and answers it with
// what closes it. Its Git server listens on a loopback port and serves the story alone: a repository is there for no
// other connection until the transaction commits.
func open(ctx context.Context, cfg Config, stores stores, dir string, seededAt time.Time) (*story, func(), error) {
	listener, err := (&net.ListenConfig{}).Listen(ctx, "tcp", "127.0.0.1:0")
	if err != nil {
		return nil, nil, fmt.Errorf("listening for the story's Git: %w", err)
	}
	gitURL := &url.URL{Scheme: "http", Host: listener.Addr().String()}
	clock := &clock{at: seededAt.Add(-storyLength)}
	s := &story{stores: stores, services: newServices(cfg, clock, gitinternal.NewClient(gitURL)), bucket: cfg.Bucket, clock: clock, seededAt: seededAt,
		gitURL: gitURL, dir: dir, people: map[string]*actor{}}
	gitServer, err := gitserver.New(ctx, gitserver.Config{DataDir: filepath.Join(dir, "server"), CacheSize: gitDataSize, MaxPushSize: gitDataSize, Hook: cfg.GitHook},
		s.sessions, s.orgs, s.repos, s.pushes, s.pushes, publication.NewGuard(s.secrets), cfg.Bucket)
	if err != nil {
		_ = listener.Close() // it served nobody
		return nil, nil, fmt.Errorf("preparing the story's Git server: %w", err)
	}
	mux, repositories := http.NewServeMux(), gitServer.Handler()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		s.transaction.Lock()
		defer s.transaction.Unlock()
		repositories.ServeHTTP(w, r)
	})
	mux.Handle(gitinternal.ReposPath, gitServer.InternalHandler()) // the services' reads, whose answers the story waits for
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second, BaseContext: func(net.Listener) context.Context { return ctx }}
	go func() { _ = server.Serve(listener) }() // a server that stops early fails the story's next push
	return s, func() {
		_ = server.Close() // the story ended, and with it every request
		_ = gitServer.Close()
	}, nil
}
