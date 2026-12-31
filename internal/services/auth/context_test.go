package auth_test

import (
	"context"
	"slices"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
)

// TestPreviewing checks that a preview's request reads as a visitor and names what it previews, and that no other
// request previews anything.
func TestPreviewing(t *testing.T) {
	org, repo := uuid.New(), uuid.New()
	tests := []struct {
		name         string
		ctx          context.Context
		wantVisiting bool
		wantPreview  auth.Preview
		wantOK       bool
	}{
		{"a member's request", context.Background(), false, auth.Preview{}, false},
		{"a visitor's request", auth.AsVisitor(context.Background()), true, auth.Preview{}, false},
		{"an organization's preview", auth.Previewing(context.Background(), auth.Preview{OrgID: org}), true, auth.Preview{OrgID: org}, true},
		{"a repository's preview", auth.Previewing(context.Background(), auth.Preview{OrgID: org, RepoID: repo}), true,
			auth.Preview{OrgID: org, RepoID: repo}, true},
		{"a preview of nothing", auth.Previewing(context.Background(), auth.Preview{}), true, auth.Preview{}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := auth.Visiting(tt.ctx); got != tt.wantVisiting {
				t.Errorf("Visiting() = %t, want %t", got, tt.wantVisiting)
			}
			if got, ok := auth.PreviewOf(tt.ctx); got != tt.wantPreview || ok != tt.wantOK {
				t.Errorf("PreviewOf() = %v, %t, want %v, %t", got, ok, tt.wantPreview, tt.wantOK)
			}
		})
	}
}

// TestReaderIDs checks for whom a request reads the messages for some: its viewer alone, or all who see the task whose
// token it carries, and nobody where others than its viewer see what it reads.
func TestReaderIDs(t *testing.T) {
	t.Parallel()
	mel, scout := uuid.New(), uuid.New()
	as := func(id uuid.UUID, c auth.Credential) context.Context {
		return auth.WithViewer(context.Background(), auth.Authentication{User: auth.User{Principal: auth.Principal{ID: id}}, Credential: c})
	}
	task := func(readerIDs ...uuid.UUID) auth.Credential {
		return auth.Credential{Kind: auth.CredentialTaskToken, PrincipalID: scout, Task: auth.TaskGrant{ID: uuid.New(), ReaderIDs: readerIDs}}
	}
	tests := []struct {
		name string
		ctx  context.Context
		want []uuid.UUID
	}{
		{"Cobranch's own work", context.Background(), nil},
		{"nobody signed in", as(auth.AnonymousID, auth.Credential{}), nil},
		{"a viewer who can't be named", as(uuid.Nil, auth.Credential{}), nil},
		{"a session", as(mel, auth.Credential{}), []uuid.UUID{mel}},
		{"a personal token", as(mel, auth.Credential{Kind: auth.CredentialPersonalToken}), []uuid.UUID{mel}},
		{"an agent's API key", as(scout, auth.Credential{Kind: auth.CredentialAPIKey}), []uuid.UUID{scout}},
		{"a preview", auth.Previewing(as(mel, auth.Credential{}), auth.Preview{OrgID: uuid.New()}), nil},
		{"a run's token", as(mel, auth.Credential{Kind: auth.CredentialRunToken}), nil},
		{"a delivery's token", as(mel, auth.Credential{Kind: auth.CredentialDeliveryToken}), nil},
		{"the token of a task everyone sees", as(scout, task()), nil},
		{"the token of a task for some", as(scout, task(mel, scout)), []uuid.UUID{mel, scout}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := auth.ReaderIDs(tt.ctx); !slices.Equal(got, tt.want) {
				t.Errorf("ReaderIDs() = %v, want %v", got, tt.want)
			}
		})
	}
}
