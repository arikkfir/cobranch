package postgres

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"cobranch.dev/internal/adapters/postgres/queries"
	"cobranch.dev/internal/services/deliverer"
)

// DemoStore has the domain's stores tell the demo installation's story (package demo): in one transaction, so that no
// worker sees any of it before it ended, and in the past, though each of them records what happens as happening now.
type DemoStore struct {
	db *DB
}

// NewDemoStore returns the demo installation's store over pool.
func NewDemoStore(pool *pgxpool.Pool) *DemoStore {
	return &DemoStore{db: newDB(pool)}
}

// Transact runs fn with a context whose transaction every store called with it joins, committed when fn returns nil and
// rolled back otherwise.
func (s *DemoStore) Transact(ctx context.Context, fn func(ctx context.Context) error) error {
	return s.db.Everywhere(demoInstallation).Transact(ctx, "adding the demo installation's data", uuid.Nil, func(ctx context.Context, _ *queries.Queries) error {
		return fn(ctx)
	})
}

// Backdate moves what ctx's transaction recorded as happening now, since the last Backdate, to at.
func (s *DemoStore) Backdate(ctx context.Context, at time.Time) error {
	return s.db.Everywhere(demoInstallation).Transact(ctx, "moving the demo data into the past", uuid.Nil, func(ctx context.Context, q *queries.Queries) error {
		if err := q.SetDemoTime(ctx, at.Format(time.RFC3339Nano)); err != nil {
			return fmt.Errorf("setting the time %s: %w", at, err)
		}
		return wrapIf(q.Backdate(ctx), "moving what happened to "+at.String())
	})
}

// BackdatePushes moves what the last push of a repository, and what followed it, recorded by the clock to at: Backdate
// moves only what they recorded as happening now, as the transaction has it.
func (s *DemoStore) BackdatePushes(ctx context.Context, repoID uuid.UUID, at time.Time) error {
	return wrapIf(s.db.Of(Repositories, repoID).BackdatePushes(ctx, at, repoID), "moving the push of repository "+repoID.String()+" to "+at.String())
}

// RecountPerformance counts again how an organization's jobs and targets did each day, by the times that Backdate gave
// their runs and deliveries: the triggers counted each as it ended, which was at the transaction's now().
func (s *DemoStore) RecountPerformance(ctx context.Context, orgID uuid.UUID) error {
	return s.db.In(orgID).Transact(ctx, "recounting how the jobs and targets did", uuid.Nil, func(ctx context.Context, q *queries.Queries) error {
		if err := q.ForgetPerformance(ctx, orgID); err != nil {
			return fmt.Errorf("forgetting the days of organization %s: %w", orgID, err)
		}
		return wrapIf(q.CountPerformance(ctx, orgID), "counting the days of organization "+orgID.String())
	})
}

// Pushes returns Git hosting's store whose Process claims the pushes of repository repoID alone: the installation's
// other pushes wait for its push worker, which processes each as it happened.
func (s *DemoStore) Pushes(repoID uuid.UUID) *GitStore {
	return &GitStore{db: s.db, pushedRepoID: repoID}
}

// PlanRoots plans the roots of queued delivery d of a commit, as the controller's claim of it does, and lists them: the
// claim itself takes whichever delivery of the installation waited longest.
func (s *DemoStore) PlanRoots(ctx context.Context, d deliverer.Delivery) ([]deliverer.Root, error) {
	var planned []deliverer.Root
	err := s.db.Everywhere(demoInstallation).Transact(ctx, "planning the delivery's roots", uuid.Nil, func(ctx context.Context, q *queries.Queries) error {
		roots, err := planCommit(ctx, q, &d)
		if err != nil {
			return err
		}
		if d.Problem != "" {
			return fmt.Errorf("delivery %s can't be planned: %s", d.ID, d.Problem)
		}
		if err := keepRoots(ctx, q, d, roots); err != nil {
			return err
		}
		planned, err = rootsOf(ctx, q, d.ID)
		return err
	})
	return planned, err
}
