package rest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	contract "cobranch.dev/api"
	"cobranch.dev/internal/adapters/postgres/postgrestest"
	"cobranch.dev/internal/adapters/rest/chatsapi"
	"cobranch.dev/internal/adapters/stacktest"
	"cobranch.dev/internal/services/auth"
)

// whispered is what every message for some says, and outsiders are the callers no such message names: Acme's Owner,
// someone signed in who belongs to neither organization, and anyone.
const whispered = "Between us: the merger closes on Friday"

var outsiders = []string{"olivia", "nia", "anyone"}

// readersStack is a leakStack whose activities hold a message for everyone each, where Max posts for Gwen, who reads
// website.
type readersStack struct {
	*leakStack
	// activities are the paths of a branch, an archived branch, an issue and a delivery, by what they are, and threads
	// the IDs of the thread for everyone in each one's chat.
	activities, threads map[string]string
	// critic is an agent that reads website.
	critic uuid.UUID
	// forGwen is a message of Max's for Gwen alone, as a request says it.
	forGwen string
}

func newReadersStack(t *testing.T) *readersStack {
	t.Helper()
	s := &readersStack{leakStack: newLeakStack(t), threads: map[string]string{}}
	s.forGwen = fmt.Sprintf(`{"body": %q, "readerIDs": [%q]}`, whispered, stacktest.Gwen)
	s.critic = s.Agent(t, stacktest.Website, "Critic")
	s.Exec(t, "INSERT INTO grants (principal_id, role_id, scope, scope_id, source) VALUES ($1, $2, 'repository', $3, 'grant')", s.critic, auth.RoleDeveloper, stacktest.Website)
	s.tokens["gwen"] = s.Token(t, stacktest.Gwen)
	s.activities = map[string]string{
		"branch":          websitePath + "/branches/feature",
		"archived branch": websitePath + "/archived-branches/" + s.archived.Old.String(),
		"issue":           "/v1/orgs/acme/issues/2",
		"delivery":        fmt.Sprintf("%s/deliveries/%d", websitePath, s.Delivery(t, stacktest.Website, "main", "a")),
	}
	for name, path := range s.activities {
		s.threads[name] = s.start(t, "olivia", path, `{"body": "For everyone"}`).Id.String()
	}
	return s
}

// send answers method at path with body, JSON, for caller, over whichever version is there.
func (s *leakStack) send(caller, method, path, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Authorization", "Bearer "+s.tokens[caller])
	r.Header.Set("Content-Type", "application/json")
	if method == http.MethodPatch {
		r.Header.Set("Content-Type", "application/merge-patch+json")
	}
	r.Header.Set("If-Match", "*")
	rec := httptest.NewRecorder()
	s.handler.ServeHTTP(rec, r)
	return rec
}

// start starts a thread as caller in the chat of the activity at path, and answers it.
func (s *readersStack) start(t *testing.T, caller, path, body string) chatsapi.ChatThread {
	t.Helper()
	return sent[chatsapi.ChatThread](t, s.send(caller, http.MethodPost, path+"/chat/threads", body))
}

// post posts a message as caller to the thread for everyone of the activity name, and answers it.
func (s *readersStack) post(t *testing.T, caller, name, body string) chatsapi.ChatMessage {
	t.Helper()
	return sent[chatsapi.ChatMessage](t, s.send(caller, http.MethodPost, s.activities[name]+"/chat/threads/"+s.threads[name]+"/messages", body))
}

// sent is what rec, which created something, answers.
func sent[T any](t *testing.T, rec *httptest.ResponseRecorder) T {
	t.Helper()
	var v T
	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, want 201: %s", rec.Code, rec.Body)
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &v); err != nil {
		t.Fatal(err)
	}
	return v
}

// change does all one does to a message for some, in each activity: starts a thread for Gwen, answers it, answers the
// thread for everyone for Gwen, edits and deletes such a message, and resolves the thread.
func (s *readersStack) change(t *testing.T) {
	t.Helper()
	for name, path := range s.activities {
		thread := path + "/chat/threads/" + s.start(t, "max", path, s.forGwen).Id.String()
		s.do(t, "max", http.MethodPost, thread+"/messages", fmt.Sprintf(`{"body": %q}`, whispered), http.StatusCreated)
		if name != "delivery" { // whose threads nobody resolves
			s.do(t, "max", http.MethodPatch, thread, `{"resolved": true}`, http.StatusOK)
		}
		kept := s.post(t, "max", name, s.forGwen).Id.String()
		everyones := path + "/chat/threads/" + s.threads[name] + "/messages/"
		s.do(t, "max", http.MethodPatch, everyones+kept, fmt.Sprintf(`{"body": %q}`, whispered+", still"), http.StatusOK)
		s.do(t, "max", http.MethodDelete, everyones+s.post(t, "max", name, s.forGwen).Id.String(), "", http.StatusNoContent)
	}
}

// do sends a request as caller, which answers want.
func (s *leakStack) do(t *testing.T, caller, method, path, body string, want int) {
	t.Helper()
	if rec := s.send(caller, method, path, body); rec.Code != want {
		t.Fatalf("%s %s: status = %d, want %d: %s", method, path, rec.Code, want, rec.Body)
	}
}

// reads are the addresses of every read of the REST API, its parameters filled with what the stack holds, so that a
// read added later is checked too: those of each activity, with the updates since cursors, and one of every other.
func (s *readersStack) reads(t *testing.T, cursors map[string]string) []string {
	t.Helper()
	spec, err := contract.REST()
	if err != nil {
		t.Fatal(err)
	}
	filled := strings.NewReplacer("{org}", "acme", "{repo}", "website", "{branch}", "feature", "{archivedBranchID}", s.archived.Old.String(),
		"{sha}", stacktest.SHA("b"), "{agent}", s.critic.String(), "{environment}", s.Environment(t, stacktest.Website, "main").String(), "{username}", "max")
	var paths []string
	for path, item := range spec.Paths.Map() {
		if item.Get == nil || strings.HasSuffix(path, "-stream") {
			continue
		}
		path = s.inActivity("/v1"+filled.Replace(path), cursors)
		path = strings.ReplaceAll(path, "{number}", "1")
		if strings.HasSuffix(path, "/updates") {
			path += "?updatesCursor=0"
		}
		if !strings.Contains(path, "{") {
			paths = append(paths, path)
		}
	}
	for _, path := range s.activities {
		paths = append(paths, path+"/timeline?type=message", path+"/timeline?author="+stacktest.Max.String(), path+"/timeline?limit=1")
	}
	slices.Sort(paths)
	return paths
}

// inActivity is path with the number of an activity, its thread and the cursor of its updates filled in, for a path under
// one's. Every other number stays to fill.
func (s *readersStack) inActivity(path string, cursors map[string]string) string {
	for name, at := range s.activities {
		template := at[:strings.LastIndex(at, "/")] + "/{number}"
		if strings.HasPrefix(path, template) {
			path = at + strings.TrimPrefix(path, template)
		}
		if strings.HasPrefix(path, at+"/chat/") {
			path = strings.ReplaceAll(path, "{thread}", s.threads[name])
		}
		if path == at+"/timeline/updates" {
			path += "?updatesCursor=" + cursors[name]
		}
	}
	return path
}

// cursors are where the updates of each activity stand now for caller, by the activity's name, once what was changed
// before is settled, so that none of it comes again.
func (s *readersStack) cursors(t *testing.T, caller string) map[string]string {
	t.Helper()
	postgrestest.Settle(t, s.Pool)
	cursors := map[string]string{}
	for name, path := range s.activities {
		var page struct{ UpdatesCursor string }
		decodeInto(t, s.call(caller, http.MethodGet, path+"/timeline"), &page)
		cursors[name] = page.UpdatesCursor
	}
	return cursors
}

// sighting is what a caller sees of a read: its status, its ETag, its link to the next page and its body, without the
// cursor of an activity's updates, which counts every transaction of the installation.
type sighting struct {
	status     int
	etag, link string
	body       any
}

// read answers what caller sees at path.
func (s *leakStack) read(caller, path string) sighting {
	rec := s.call(caller, http.MethodGet, path)
	a := sighting{status: rec.Code, etag: rec.Header().Get("ETag"), link: rec.Header().Get("Link")}
	if err := json.Unmarshal(rec.Body.Bytes(), &a.body); err != nil {
		a.body = rec.Body.String()
	}
	if fields, ok := a.body.(map[string]any); ok && strings.Contains(path, "/timeline") {
		delete(fields, "updatesCursor")
		a.etag = ""
	}
	return a
}

// TestMessagesForSomeLeaveNoTrace checks that a message for some people alone is nowhere for anyone else, an
// organization's Owner included: every read of the REST API answers them, byte for byte, what it answered before one
// was posted, answered, edited, deleted and resolved in each kind of activity, while those it names read it.
func TestMessagesForSomeLeaveNoTrace(t *testing.T) {
	t.Parallel()
	s := newReadersStack(t)
	// A caller's token says when it was last used, once a minute: the clock stands still, for the reads to answer the same
	// however long the test takes.
	now := time.Now()
	s.Sessions.SetClock(func() time.Time { return now })
	paths := s.reads(t, s.cursors(t, "olivia"))
	before := map[string]sighting{}
	for _, path := range paths {
		for _, caller := range outsiders {
			before[caller+path] = s.read(caller, path)
		}
	}
	s.change(t)
	postgrestest.Settle(t, s.Pool)
	seen := 0
	for _, path := range paths {
		for _, caller := range outsiders {
			if got := s.read(caller, path); !reflect.DeepEqual(got, before[caller+path]) {
				t.Errorf("%s reads %s as %+v, want what it was: %+v", caller, path, got, before[caller+path])
			}
		}
		if strings.Contains(fmt.Sprint(s.read("gwen", path).body), whispered) {
			seen++
		}
	}
	// Of each activity: its page and those of a type and an author, its updates, its thread; and the deprecated lists.
	if want := 4*5 + 3*2; seen < want {
		t.Errorf("Gwen reads the messages in %d places, want %d at least", seen, want)
	}
}

// TestMessagesForSomeAreNotThere checks that whoever a message doesn't name is told it isn't there, by its address, and
// so its thread, whatever they may do in the chat; and that nobody, its author included, names other readers later, nor a
// visitor ever.
func TestMessagesForSomeAreNotThere(t *testing.T) {
	t.Parallel()
	s := newReadersStack(t)
	for name, path := range s.activities {
		t.Run(name, func(t *testing.T) {
			// Nia reads what is public as a visitor, to whom no message for some would ever be shown.
			s.do(t, "max", http.MethodPost, path+"/chat/threads", fmt.Sprintf(`{"body": %q, "readerIDs": [%q]}`, whispered, stacktest.Nia), http.StatusBadRequest)
			started := s.start(t, "max", path, s.forGwen)
			thread := path + "/chat/threads/" + started.Id.String()
			narrow := path + "/chat/threads/" + s.threads[name] + "/messages/" + s.post(t, "max", name, s.forGwen).Id.String()
			s.do(t, "max", http.MethodPatch, narrow, fmt.Sprintf(`{"body": "Edited", "readerIDs": [%q]}`, stacktest.Olivia), http.StatusOK)
			for _, tt := range []struct{ method, path, body string }{
				{http.MethodGet, thread, ""}, {http.MethodPatch, thread, `{"resolved": true}`}, {http.MethodPost, thread + "/messages", `{"body": "Hello"}`},
				{http.MethodGet, thread + "/messages/" + (*started.Messages)[0].Id.String(), ""},
				{http.MethodGet, narrow, ""}, {http.MethodPatch, narrow, `{"body": "Mine"}`}, {http.MethodDelete, narrow, ""},
			} {
				if rec := s.send("olivia", tt.method, tt.path, tt.body); rec.Code != http.StatusNotFound {
					t.Errorf("%s %s: status = %d, want 404: %s", tt.method, tt.path, rec.Code, rec.Body)
				}
			}
			s.do(t, "gwen", http.MethodGet, narrow, "", http.StatusOK)
		})
	}
}

// TestMessagesForSomeWakeNobodyElse checks that whoever a message doesn't name, and follows its activity, goes on
// waiting when it is posted, as if nothing had happened, while whoever it names is answered with it.
func TestMessagesForSomeWakeNobodyElse(t *testing.T) {
	t.Parallel()
	s := newReadersStack(t)
	postgrestest.Settle(t, s.Pool)
	path, settled := s.activities["issue"], make(chan struct{})
	type wait struct {
		body string
		took time.Duration
	}
	// follow waits for updates again and again, from where they stand now, until one ends or the message is settled.
	follow := func(caller, updates string) <-chan wait {
		var page struct{ UpdatesCursor string }
		decodeInto(t, s.call(caller, http.MethodGet, path+updates[:strings.LastIndex(updates, "/")]), &page)
		answer := make(chan wait, 1)
		go func() {
			for {
				start := time.Now()
				rec := s.call(caller, http.MethodGet, path+updates+"?waitSeconds=3&updatesCursor="+page.UpdatesCursor)
				last := wait{rec.Body.String(), time.Since(start)}
				select {
				case <-settled:
				default:
					if strings.Contains(last.body, `":[]`) && last.took >= 3*time.Second {
						continue
					}
				}
				answer <- last
				return
			}
		}()
		return answer
	}
	waits := map[string]<-chan wait{}
	for _, updates := range []string{"/timeline/updates", "/chat/updates"} {
		waits["olivia "+updates], waits["gwen "+updates] = follow("olivia", updates), follow("gwen", updates)
	}
	time.Sleep(200 * time.Millisecond)
	s.post(t, "max", "issue", s.forGwen)
	postgrestest.Settle(t, s.Pool)
	time.Sleep(200 * time.Millisecond) // for a wait that ended just before to be followed by another
	close(settled)
	for name, answer := range waits {
		got, isReader := <-answer, strings.HasPrefix(name, "gwen")
		isUndisturbed := strings.Contains(got.body, `":[]`) && got.took >= 3*time.Second
		if strings.Contains(got.body, whispered) != isReader || isUndisturbed == isReader {
			t.Errorf("%s answers %s after %s, want the message: %t", name, got.body, got.took, isReader)
		}
	}
}

// TestEditsForSomeReachTheirReaders checks that whoever follows an activity is told of an edit of a message for them alone,
// in a thread for everyone, and nobody else is.
func TestEditsForSomeReachTheirReaders(t *testing.T) {
	t.Parallel()
	s := newReadersStack(t)
	messages := map[string]string{}
	for name, path := range s.activities {
		posted := s.post(t, "max", name, s.forGwen)
		messages[name] = path + "/chat/threads/" + posted.ThreadID.String() + "/messages/" + posted.Id.String()
	}
	cursors := s.cursors(t, "gwen")
	const edited = "Between us: the merger closes on Monday"
	for _, message := range messages {
		s.do(t, "max", http.MethodPatch, message, fmt.Sprintf(`{"body": %q}`, edited), http.StatusOK)
	}
	postgrestest.Settle(t, s.Pool)
	for name, path := range s.activities {
		for caller, isReader := range map[string]bool{"gwen": true, "olivia": false} {
			rec := s.call(caller, http.MethodGet, path+"/timeline/updates?updatesCursor="+cursors[name])
			if strings.Contains(rec.Body.String(), edited) != isReader {
				t.Errorf("%s: %s is told %s, want the edit: %t", name, caller, rec.Body, isReader)
			}
		}
	}
}

// TestTasksAskedForSomeAreAsPrivate checks that a task asked in a message for some is as private as the message. To
// anyone else it is a task its agent has in its queue, asked in a chat, and one of the organization's in its figures, as
// one of a private conversation is: nothing says what it is about, where, or who asked, no other read of the REST API
// tells of it, and by its number it isn't there, nor its transcript. Those the message names read all of it.
func TestTasksAskedForSomeAreAsPrivate(t *testing.T) {
	t.Parallel()
	s := newReadersStack(t)
	paths := slices.DeleteFunc(s.reads(t, nil), func(path string) bool { return strings.Contains(path, "/timeline/updates") })
	before := map[string]sighting{}
	for _, path := range paths {
		before[path] = s.read("olivia", path)
	}
	asked := s.post(t, "max", "issue", fmt.Sprintf(`{"body": %q, "askedAgentID": %q, "readerIDs": [%q, %q]}`, whispered, s.critic, s.critic, stacktest.Gwen))
	const tasks = "/v1/orgs/acme/tasks"
	var changed []string
	for _, path := range paths {
		got := s.read("olivia", path)
		if !reflect.DeepEqual(got, before[path]) {
			changed = append(changed, path)
		}
		for _, trace := range []string{whispered, asked.ThreadID.String(), asked.Id.String(), stacktest.Max.String()} {
			if text := fmt.Sprint(got.body); strings.Count(text, trace) != strings.Count(fmt.Sprint(before[path].body), trace) {
				t.Errorf("olivia finds %s at %s: %s", trace, path, text)
			}
		}
	}
	if want := []string{"/v1/orgs/acme/overview", "/v1/orgs/acme/spend", tasks}; !slices.Equal(changed, want) {
		t.Errorf("olivia reads %v otherwise once the task is asked, want %v alone", changed, want)
	}
	for _, filter := range []string{"?repositoryID=" + stacktest.Website.String(), "?issueID=" + stacktest.LinkedIssue.String()} {
		if got := fmt.Sprint(s.read("olivia", tasks+filter).body); got != "map[tasks:[]]" {
			t.Errorf("olivia finds the task by %s: %s", filter, got)
		}
	}
	for caller, want := range map[string]int{"olivia": http.StatusNotFound, "gwen": http.StatusOK, "max": http.StatusOK} {
		if task, transcript := s.read(caller, tasks+"/1"), s.read(caller, tasks+"/1/transcript"); task.status != want || transcript.status != want {
			t.Errorf("%s reads the task as %+v and its transcript as %+v, want %d", caller, task, transcript, want)
		}
	}
}
