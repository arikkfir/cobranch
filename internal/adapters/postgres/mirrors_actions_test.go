package postgres

import (
	"context"
	"testing"
	"time"

	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/mirrors"
)

// TestMirrorStoreActions turns a GitHub mirror's Actions on: the sync in flight, which may still leave them off, ends before
// another starts, and the mirror is then due one that inspects its remote, for a change even once a push wants it too. A mirror that is paused
// keeps what was set, due nothing, and one on another host can't have them on.
func TestMirrorStoreActions(t *testing.T) {
	t.Parallel()
	f := newMirrorFixture(t)
	ctx := context.Background()
	site := f.createOnGitHub(ctx, t, f.olivia, onGitHub(f.acme.ID, f.website.ID, "acme/site", 1001))
	if site.ActionsEnabled {
		t.Fatal("a mirror added without a word of Actions has them on")
	}
	inFlight := f.claim(t, site.ID)
	site.ActionsEnabled = true
	got, err := f.store.Change(ctx, f.olivia, mirrors.AnyVersion, site, mirrors.GrantKept)
	if err != nil || !got.ActionsEnabled {
		t.Fatalf("Change() = %+v, %v, want its Actions on", got, err)
	}
	if claimed, found, err := f.store.Claim(ctx, time.Minute); err != nil || found {
		t.Fatalf("Claim() beside the sync in flight = %+v, %v, %v, want nothing due", claimed, found, err)
	}
	outcome := mirrors.Outcome{Synced: true, Checked: true, DueAt: time.Now().Add(time.Hour)}
	if held, err := f.store.Finish(ctx, inFlight, outcome); err != nil || !held {
		t.Errorf("Finish() of the sync in flight = %v, %v, want it held", held, err)
	}
	push := pushOf(f.website.ID, f.olivia, "pack-1", []git.RefUpdate{{Name: "refs/heads/main", Old: git.ZeroSHA, New: shaA}},
		commit(shaA, person("Olivia", "olivia@example.com")))
	if err := f.g.Record(ctx, push); err != nil {
		t.Fatal(err)
	}
	claimed, found, err := f.store.Claim(ctx, time.Minute)
	if err != nil || !found || claimed.ID != site.ID || claimed.Trigger != mirrors.TriggerChange || !claimed.ActionsEnabled {
		t.Errorf("Claim() = %+v, %v, %v, want the mirror due for its change, its Actions on", claimed, found, err)
	}
	if _, err := f.store.Finish(ctx, claimed, outcome); err != nil {
		t.Fatal(err)
	}
	if q := f.queue(t, site.ID); q.due == nil || time.Until(*q.due) < 30*time.Minute {
		t.Errorf("once the change is made, the mirror is due at %v, want its next check", q.due)
	}

	got.State = mirrors.StatePaused
	if got, err = f.store.Change(ctx, f.olivia, mirrors.AnyVersion, got, mirrors.GrantKept); err != nil {
		t.Fatal(err)
	}
	got.ActionsEnabled = false
	if got, err = f.store.Change(ctx, f.olivia, mirrors.AnyVersion, got, mirrors.GrantKept); err != nil || got.ActionsEnabled {
		t.Fatalf("Change() of a paused mirror = %+v, %v, want its Actions off", got, err)
	}
	if q := f.queue(t, site.ID); q.due != nil {
		t.Errorf("a paused mirror whose Actions were turned off is due at %v, want it due nothing", q.due)
	}

	plain := f.add(t, "https://git.example.com/acme/website.git", true)
	plain.ActionsEnabled = true
	if _, err := f.store.Change(ctx, f.olivia, mirrors.AnyVersion, plain, mirrors.GrantKept); err == nil {
		t.Error("Change() turned on the Actions of a mirror that isn't on GitHub")
	}
}
