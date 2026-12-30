package chats_test

import (
	"context"
	"testing"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/repos"
)

// TestDelivery checks who reads, posts in and moderates the chat of a repository's delivery.
func TestDelivery(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name   string
		viewer func(*fixture) chats.Viewer
		// find, post and remove are the refusals of finding the chat, of posting there and of deleting Dev's message.
		find, post, remove error
	}{
		{name: "a maintainer", viewer: func(f *fixture) chats.Viewer { return f.mia }},
		{name: "another writer", viewer: func(f *fixture) chats.Viewer { return f.ci }, remove: auth.ErrForbidden},
		{name: "a reader", viewer: func(f *fixture) chats.Viewer { return f.rae }, post: auth.ErrForbidden, remove: auth.ErrForbidden},
		{name: "an outsider", viewer: func(f *fixture) chats.Viewer { return f.nia }, find: repos.ErrNotFound, post: repos.ErrNotFound, remove: repos.ErrNotFound},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			ctx, f := context.Background(), newFixture(t)
			v := tt.viewer(f)
			delivery := f.store.SetDelivery(chats.Subject{OrgID: f.feature.OrgID, RepoID: f.repo, Number: 3, Branch: "main", OrgSlug: "acme", RepoSlug: "website"})
			th, err := f.service.StartThread(ctx, f.dev, delivery, chats.ThreadInput{Body: "Is it stuck?"})
			if err != nil {
				t.Fatal(err)
			}
			subj, err := f.service.Delivery(ctx, v, f.repo, 3)
			if !is(err, tt.find) || err == nil && (subj != delivery || subj.Kind() != chats.KindDelivery || subj.ID() != delivery.DeliveryID) {
				t.Errorf("Delivery(3) = %+v, %v; want %+v, %v", subj, err, delivery, tt.find)
			}
			if _, err := f.service.Post(ctx, v, delivery, th.ID, chats.MessageInput{Body: "No"}); !is(err, tt.post) {
				t.Errorf("Post() = %v, want %v", err, tt.post)
			}
			if err := f.service.Delete(ctx, v, delivery, th.ID, th.Messages[0].ID, chats.AnyVersion); !is(err, tt.remove) {
				t.Errorf("Delete() = %v, want %v", err, tt.remove)
			}
		})
	}
}

// TestDeliveryRefused checks that a delivery's chat takes no anchor, and that one that isn't there has none.
func TestDeliveryRefused(t *testing.T) {
	t.Parallel()
	ctx, f := context.Background(), newFixture(t)
	delivery := f.store.SetDelivery(chats.Subject{OrgID: f.feature.OrgID, RepoID: f.repo, Number: 3, OrgSlug: "acme", RepoSlug: "website"})
	anchored := chats.ThreadInput{Anchor: &chats.Anchor{SHA: sha(1), Path: "a", StartLine: 1, EndLine: 1}, Body: "Here"}
	if _, err := f.service.StartThread(ctx, f.dev, delivery, anchored); !is(err, invalid("anchor.not_allowed")) {
		t.Errorf("StartThread(anchored) = %v, want anchor.not_allowed", err)
	}
	if _, err := f.service.Delivery(ctx, f.dev, f.repo, 4); !is(err, repos.ErrNotFound) {
		t.Errorf("Delivery(4) = %v, want %v", err, repos.ErrNotFound)
	}
}
