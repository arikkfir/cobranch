package gitserver

import (
	"context"
	"log/slog"
	"time"
)

// RunRefreshes calls refresh, which works out what a push may have changed of the repositories, their subject, until
// ctx ends: at once, then on each wake, a push's notification, and every sweep, in case a notification was lost or a
// pass left some for the next. Every replica of the Git server runs it, for the repositories' icons
// (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/repository-icons.mdx), for their facts
// (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/repository-home.mdx) and for their overviews
// (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/written-overviews.mdx).
func RunRefreshes(ctx context.Context, subject string, refresh func(context.Context) error, wake <-chan struct{}, sweep time.Duration) {
	ticker := time.NewTicker(sweep)
	defer ticker.Stop()
	for {
		if err := refresh(ctx); err != nil && ctx.Err() == nil {
			slog.ErrorContext(ctx, "Working out what a push changed failed", "subject", subject, "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-wake:
		case <-ticker.C:
		}
	}
}
