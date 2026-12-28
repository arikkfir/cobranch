package demo

import (
	"context"
	"math"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/jobs"
)

// performanceDay is a day of a job's runs, or of a target's deliveries: its principal's, and its date in UTC.
type performanceDay struct {
	principalID uuid.UUID
	date        string
}

// performance is how what ended in a day did: how many succeeded and failed, and how many seconds those that succeeded
// waited and ran, in all.
type performance struct {
	successCount, failureCount int
	waitSeconds, runSeconds    float64
}

// near reports whether p is other, within the microseconds that adding seconds up may lose.
func (p performance) near(other performance) bool {
	return p.successCount == other.successCount && p.failureCount == other.failureCount &&
		math.Abs(p.waitSeconds-other.waitSeconds) < 0.001 && math.Abs(p.runSeconds-other.runSeconds) < 0.001
}

// testPerformance fails the test for each day of performance_days that differs from what the pages of the storefront's
// runs and deliveries say ended in it, and how long that took.
func testPerformance(t *testing.T, cfg Config) {
	ctx, r := newReader(t, cfg)
	want, got := r.performance(ctx, t), performanceDays(t, cfg.Pool, r.orgID)
	for day, p := range want {
		if !got[day].near(p) {
			t.Errorf("on %s, principal %s did %+v, want %+v", day.date, day.principalID, got[day], p)
		}
	}
	for day, p := range got {
		if _, ended := want[day]; !ended {
			t.Errorf("on %s, principal %s did %+v, want nothing", day.date, day.principalID, p)
		}
	}
}

// performance adds the storefront's runs and deliveries up by the day they ended in.
func (r reader) performance(ctx context.Context, t *testing.T) map[performanceDay]performance {
	t.Helper()
	days := map[performanceDay]performance{}
	add := func(principalID uuid.UUID, succeeded bool, queuedAt time.Time, beganAt, endedAt *time.Time) {
		day := performanceDay{principalID: principalID, date: endedAt.UTC().Format(time.DateOnly)}
		p := days[day]
		if succeeded {
			p.successCount++
			p.waitSeconds += beganAt.Sub(queuedAt).Seconds()
			p.runSeconds += endedAt.Sub(*beganAt).Seconds()
		} else {
			p.failureCount++
		}
		days[day] = p
	}
	runs, err := r.code.Runs(ctx, r.viewer, r.storefrontID, code.RunsQuery{Limit: code.MaxRunsPage})
	if err != nil {
		t.Fatal(err)
	}
	for _, run := range runs.Runs {
		add(run.Job.ID, run.State == jobs.StateSucceeded, run.QueuedAt, run.StepsStartedAt, run.EndedAt)
	}
	environments, err := r.code.Environments(ctx, r.viewer, r.storefrontID, "")
	if err != nil {
		t.Fatal(err)
	}
	for _, env := range environments {
		deliveries, err := r.code.Deliveries(ctx, r.viewer, r.storefrontID, env.ID, nil, 0, 100)
		if err != nil {
			t.Fatal(err)
		}
		for _, d := range deliveries.Deliveries {
			add(env.Target.ID, d.State == code.DeliverySucceeded, d.QueuedAt, d.StartedAt, d.EndedAt)
		}
	}
	return days
}

// performanceDays reads what the organization's rows of performance_days say.
func performanceDays(t *testing.T, pool *pgxpool.Pool, orgID uuid.UUID) map[performanceDay]performance {
	t.Helper()
	rows, err := pool.Query(t.Context(), `SELECT principal_id, day::text, success_count, failure_count, wait_seconds, run_seconds
		FROM performance_days WHERE org_id = $1`, orgID)
	if err != nil {
		t.Fatal(err)
	}
	days := map[performanceDay]performance{}
	var day performanceDay
	var p performance
	columns := []any{&day.principalID, &day.date, &p.successCount, &p.failureCount, &p.waitSeconds, &p.runSeconds}
	if _, err := pgx.ForEachRow(rows, columns, func() error {
		days[day] = p
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return days
}
