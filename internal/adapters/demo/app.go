package demo

import (
	"context"
	"crypto/rand"
	"fmt"
	"net/url"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
)

// plannerID is the ID of the app Rosa lets read Orchard as her: the address its client document would be at.
const plannerID = "https://planner.example.com/client.json"

// plannerDocument is the planner's client document, which nobody publishes.
type plannerDocument struct{}

// Fetch answers the planner's client document.
func (plannerDocument) Fetch(context.Context, string) ([]byte, error) {
	return []byte(`{"client_id": "` + plannerID + `", "client_name": "Harvest planner", "redirect_uris": ["https://planner.example.com/callback"]}`), nil
}

// connectPlanner has Rosa sign in to the planner through Cobranch, and let it read Orchard.
func (s *story) connectPlanner(ctx context.Context) error {
	verifier := rand.Text()
	request, err := s.sessions.Authorize(ctx, auth.AuthorizeRequest{ClientID: plannerID, ResponseType: "code", CodeChallenge: auth.PKCEChallenge(verifier), CodeChallengeMethod: "S256"})
	if err != nil {
		return fmt.Errorf("having the planner ask: %w", err)
	}
	answer, err := s.sessions.AnswerOAuth(ctx, s.people[rosa].auth, request, auth.OAuthAnswer{Allow: true, Access: auth.OAuthRead, OrgIDs: []uuid.UUID{s.org.ID}})
	if err != nil {
		return fmt.Errorf("letting the planner read: %w", err)
	}
	callback, err := url.Parse(answer)
	if err != nil {
		return fmt.Errorf("reading where the planner's callback is: %w", err)
	}
	_, err = s.sessions.Exchange(ctx, auth.TokenRequest{GrantType: "authorization_code", ClientID: plannerID, Code: callback.Query().Get("code"), CodeVerifier: verifier})
	return wrap("giving the planner its tokens", err)
}
