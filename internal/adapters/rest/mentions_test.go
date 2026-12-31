package rest

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"cobranch.dev/internal/adapters/rest/chatsapi"
	"cobranch.dev/internal/adapters/rest/orgsapi"
	"cobranch.dev/internal/adapters/stacktest"
)

// TestPrincipalAddresses looks usernames up through the API, over the seeded people (stacktest): Max, a Member of
// Acme and Globex's Owner, finds Olivia, Acme's Owner, with Acme alone, and himself with both; Nia, who belongs to
// neither, finds herself alone; anyone without a credential signs in first.
func TestPrincipalAddresses(t *testing.T) {
	t.Parallel()
	s := newLeakStack(t)
	tests := []struct {
		name       string
		caller     string
		username   string
		wantStatus int
		wantOrgs   []string
		wantCode   string
	}{
		{name: "a member of the same organization", caller: "max", username: "olivia", wantStatus: http.StatusOK, wantOrgs: []string{"acme"}},
		{name: "oneself, in capitals", caller: "max", username: "MAX", wantStatus: http.StatusOK, wantOrgs: []string{"acme", "globex"}},
		{name: "oneself, in no organization", caller: "nia", username: "nia", wantStatus: http.StatusOK, wantOrgs: []string{}},
		{name: "someone who shares no organization", caller: "nia", username: "olivia", wantStatus: http.StatusNotFound, wantCode: "principal.not_found"},
		{name: "a username nobody holds", caller: "max", username: "nobody", wantStatus: http.StatusNotFound, wantCode: "principal.not_found"},
		{name: "without a credential", caller: "anyone", username: "olivia", wantStatus: http.StatusUnauthorized, wantCode: "auth.unauthenticated"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := s.call(tt.caller, http.MethodGet, "/v1/principals/"+tt.username)
			if rec.Code != tt.wantStatus || !strings.Contains(rec.Body.String(), tt.wantCode) {
				t.Fatalf("status = %d: %s, want %d %s", rec.Code, rec.Body, tt.wantStatus, tt.wantCode)
			}
			if tt.wantStatus != http.StatusOK {
				return
			}
			var got orgsapi.Profile
			decodeInto(t, rec, &got)
			var slugs []string
			for _, org := range got.Organizations {
				slugs = append(slugs, org.Slug)
			}
			if got.Kind != orgsapi.ProfileKindUser || got.Username != strings.ToLower(tt.username) || got.DisplayName == "" || !slices.Equal(slugs, tt.wantOrgs) || slices.ContainsFunc(got.Organizations, namesNoRole) {
				t.Errorf("profile %+v, want %s, a person, in %v, with what they hold in each", got, tt.username, tt.wantOrgs)
			}
		})
	}
	t.Run("unchanged since its ETag", func(t *testing.T) {
		tag := s.call("max", http.MethodGet, "/v1/principals/olivia").Header().Get("ETag")
		r := httptest.NewRequest(http.MethodGet, "/v1/principals/olivia", nil)
		r.Header.Set("Authorization", "Bearer "+s.tokens["max"])
		r.Header.Set("If-None-Match", tag)
		rec := httptest.NewRecorder()
		s.handler.ServeHTTP(rec, r)
		if tag == "" || rec.Code != http.StatusNotModified {
			t.Errorf("status = %d with ETag %q, want 304", rec.Code, tag)
		}
	})
}

// namesNoRole is whether a profile says nothing of what its person holds at the organization.
func namesNoRole(org orgsapi.ProfileOrganization) bool {
	return len(org.Roles) == 0 || org.Roles[0].Name == ""
}

// TestMentionsThroughTheAPI checks that a message mentions the people of its organization that it names, for a member
// and a visitor alike, and leaves anyone else's username as written.
func TestMentionsThroughTheAPI(t *testing.T) {
	t.Parallel()
	s := newLeakStack(t)
	thread, message := s.BranchThread(t, stacktest.Website, "feature")
	s.Exec(t, `UPDATE chat_messages SET body = 'Thanks @olivia, and @nia' WHERE id = $1`, message)
	path := websitePath + "/branches/feature/chat/threads/" + thread.String() + "/messages/" + message.String()
	for _, caller := range []string{"max", "anyone"} {
		var m chatsapi.ChatMessage
		decodeInto(t, s.call(caller, http.MethodGet, path), &m)
		if !strings.Contains(m.Html, `<a href="/@olivia" class="mention" data-username="olivia" data-kind="user" data-id="`+stacktest.Olivia.String()+`">Olivia`) ||
			!strings.Contains(m.Html, "and @nia") {
			t.Errorf("%s reads %s, want Olivia mentioned and @nia as written", caller, m.Html)
		}
	}
}

// TestCitationsThroughTheAPI checks that a message links the branches it cites by their numbers, for a member and a
// visitor alike.
func TestCitationsThroughTheAPI(t *testing.T) {
	t.Parallel()
	s := newLeakStack(t)
	thread, message := s.BranchThread(t, stacktest.Website, "feature")
	var number string
	if err := s.Pool.QueryRow(t.Context(), `SELECT number::text FROM branches WHERE repo_id = $1 AND name = 'main'`, stacktest.Website).Scan(&number); err != nil {
		t.Fatalf("reading main's number: %v", err)
	}
	s.Exec(t, `UPDATE chat_messages SET body = 'After #' || $2 || ', not #9999; see acme/website#' || $2 WHERE id = $1`, message, number)
	path := websitePath + "/branches/feature/chat/threads/" + thread.String() + "/messages/" + message.String()
	want := `After <a href="/acme/website/` + number + `" title="main">#` + number + `</a>, not #9999; see <a href="/acme/website/` +
		number + `">acme/website#` + number + `</a>`
	for _, caller := range []string{"max", "anyone"} {
		var m chatsapi.ChatMessage
		decodeInto(t, s.call(caller, http.MethodGet, path), &m)
		if !strings.Contains(m.Html, want) {
			t.Errorf("%s reads %s, want it to hold %s", caller, m.Html, want)
		}
	}
}

// TestMentionedOnToday checks a mention from its message to its opening, for the seeded people (stacktest): Max mentions
// Olivia, who finds it on Today until she opens it, and Nia, who belongs to no organization, and is told nothing.
func TestMentionedOnToday(t *testing.T) {
	t.Parallel()
	s := newLeakStack(t)
	if rec := s.send("max", http.MethodPost, websitePath+"/branches/feature/chat/threads", `{"body":"Hi\n\n@olivia and @nia, look"}`); rec.Code != http.StatusCreated {
		t.Fatalf("Max posts: %d: %s", rec.Code, rec.Body)
	}
	mentions := func(caller string) orgsapi.Mentions {
		var today orgsapi.OrganizationToday
		decodeInto(t, s.call(caller, http.MethodGet, "/v1/orgs/acme/today"), &today)
		return today.Mentions
	}
	got := mentions("olivia")
	if got.Count != 1 || len(got.Mentions) != 1 || got.Mentions[0].Text != "@olivia and @nia, look" || got.Mentions[0].Branch == nil || got.Mentions[0].Branch.Name != "feature" {
		t.Fatalf("Olivia's mentions = %+v, want Max's words on feature", got)
	}
	path := "/v1/orgs/acme/mentions/" + got.Mentions[0].MessageID.String() + "/opened"
	for _, tt := range []struct {
		caller     string
		wantStatus int
		wantCount  int64
	}{
		{"nia", http.StatusNotFound, 1},
		{"anyone", http.StatusUnauthorized, 1},
		{"max", http.StatusNoContent, 1},
		{"olivia", http.StatusNoContent, 0},
		{"olivia", http.StatusNoContent, 0},
	} {
		if rec := s.call(tt.caller, http.MethodPut, path); rec.Code != tt.wantStatus {
			t.Errorf("%s opens it: %d: %s, want %d", tt.caller, rec.Code, rec.Body, tt.wantStatus)
		}
		if got := mentions("olivia").Count; got != tt.wantCount {
			t.Errorf("once %s opens it, Olivia has %d, want %d", tt.caller, got, tt.wantCount)
		}
	}
}
