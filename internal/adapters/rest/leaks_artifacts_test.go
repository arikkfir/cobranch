package rest

import (
	"net/http"
	"slices"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/rest/artifactsapi"
	"cobranch.dev/internal/adapters/stacktest"
)

// TestVisitorsReadArtifacts checks what a visitor, and someone signed in who belongs to neither organization, read of
// artifacts through the API: website's that their owner opened to everyone, with their versions, but not website's
// others, nor handbook's, nor who reaches them, nor the task that wrote them; and that they change none.
func TestVisitorsReadArtifacts(t *testing.T) {
	t.Parallel()
	s := newLeakStack(t)
	plan, notes := s.Artifact(t, stacktest.Website, "Plan", true), s.Artifact(t, stacktest.Website, "Notes", false)
	guide := s.Artifact(t, stacktest.Handbook, "Guide", true)
	const acme = "/v1/orgs/acme/artifacts/"
	cases := []leak{read("/v1/orgs/acme/artifacts"), read(websitePath + "/artifacts"), hidden(handbookPath + "/artifacts")}
	for id, readOf := range map[string]func(string) leak{plan.String(): read, notes.String(): hidden, guide.String(): hidden} {
		for _, path := range []string{"", "/versions", "/versions/1", "/versions/0/raw"} {
			cases = append(cases, readOf(acme+id+path))
		}
	}
	cases = append(cases, closed(http.MethodGet, acme+plan.String()+"/access"), closed(http.MethodPost, "/v1/orgs/acme/artifacts"),
		closed(http.MethodPost, websitePath+"/artifacts"), closed(http.MethodPatch, acme+plan.String()), closed(http.MethodDelete, acme+plan.String()),
		closed(http.MethodPost, acme+plan.String()+"/versions"), closed(http.MethodPost, acme+plan.String()+"/access"), closed(http.MethodDelete, acme+plan.String()+"/access/"+stacktest.Nia.String()))
	s.check(t, cases)
	t.Run("a visitor lists the public artifact alone, without its task", func(t *testing.T) {
		for _, path := range []string{"/v1/orgs/acme/artifacts", websitePath + "/artifacts"} {
			var page struct{ Artifacts []artifactsapi.Artifact }
			decodeInto(t, s.call("anyone", http.MethodGet, path), &page)
			if len(page.Artifacts) != 1 || page.Artifacts[0].Id != plan || page.Artifacts[0].TaskNumber != nil {
				t.Errorf("%s: %+v, want the plan alone, without its task", path, page.Artifacts)
			}
		}
	})
	t.Run("a member alone reads the task that wrote it", func(t *testing.T) {
		for caller, written := range map[string]bool{"anyone": false, "nia": false, "max": true} {
			var a artifactsapi.Artifact
			decodeInto(t, s.call(caller, http.MethodGet, acme+plan.String()), &a)
			var versions struct {
				Versions []artifactsapi.ArtifactVersion
			}
			decodeInto(t, s.call(caller, http.MethodGet, acme+plan.String()+"/versions"), &versions)
			if (a.TaskNumber != nil) != written || len(versions.Versions) != 1 || (versions.Versions[0].TaskNumber != nil) != written {
				t.Errorf("%s: %+v, versions %+v; want the task shown: %t", caller, a, versions.Versions, written)
			}
		}
	})
	t.Run("each reads where it belongs as far as they read there", func(t *testing.T) { checkArtifactPlace(t, s, acme, plan) })
}

// checkArtifactPlace puts plan on website's branch feature, on ACME-1, about website, and on ACME-4, about handbook, and checks
// that a visitor and someone of neither organization read the branch's number and ACME-1, and not that ACME-4 has it
// nor how many hold a role on it, which a member reads.
func checkArtifactPlace(t *testing.T, s *leakStack, path string, plan uuid.UUID) {
	s.Exec(t, "UPDATE artifacts SET branch = 'feature' WHERE id = $1", plan)
	for _, number := range []int{4, 1} {
		s.Exec(t, `INSERT INTO issue_artifacts (issue_id, artifact_id, org_id, open_to_readers, attached_by)
			SELECT id, $1, org_id, true, $2 FROM issues WHERE org_id = $3 AND number = $4`, plan, stacktest.Olivia, stacktest.Acme, number)
	}
	for caller, want := range map[string]struct {
		identifiers []string
		isMember    bool
	}{
		"anyone": {identifiers: []string{"ACME-1"}}, "nia": {identifiers: []string{"ACME-1"}}, "max": {identifiers: []string{"ACME-1"}, isMember: true},
		"olivia": {identifiers: []string{"ACME-4", "ACME-1"}, isMember: true},
	} {
		for _, at := range []string{path + plan.String(), websitePath + "/artifacts"} {
			var got struct {
				artifactsapi.Artifact
				Artifacts []artifactsapi.Artifact
			}
			decodeInto(t, s.call(caller, http.MethodGet, at), &got)
			a, isListed := got.Artifact, len(got.Artifacts) > 0
			if isListed {
				a = got.Artifacts[slices.IndexFunc(got.Artifacts, func(a artifactsapi.Artifact) bool { return a.Id == plan })]
			}
			var identifiers []string
			if a.Issues != nil {
				for _, issue := range *a.Issues {
					identifiers = append(identifiers, issue.Identifier)
				}
			}
			if (a.GrantCount != nil) != want.isMember || !isListed && (val(a.BranchNumber) == 0 || !slices.Equal(identifiers, want.identifiers)) {
				t.Errorf("%s read %+v at %s, on %v, want it on %v, with who holds a role on it: %t", caller, a, at, identifiers, want.identifiers, want.isMember)
			}
		}
	}
}
