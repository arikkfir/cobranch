package graphql

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"cobranch.dev/internal/adapters/stacktest"
)

// whispered is what every message for some says.
const whispered = "Between us: the merger closes on Friday"

// whisperedIn is an activity whose chat holds a message for some beside its messages for everyone: how a change of its
// chat's names it, a change's name with the kind of chat it is of, how a repository's reads name it, "" for an issue's,
// and the subscriptions that follow it.
type whisperedIn struct {
	subject, kind, named string
	updates, timeline    string
}

// whisperedInAll are website's feature, its archived branch old, ACME-2 and a delivery of website's.
func whisperedInAll(t *testing.T, s *leakStack) map[string]whisperedIn {
	t.Helper()
	branch, archived := `branch: "feature"`, `archivedBranchID: "`+s.archived.Old.String()+`"`
	delivery := fmt.Sprintf("%d", s.Delivery(t, stacktest.Website, "main", "a"))
	of, issue := `repositoryID: `+websiteID+`, `, `organizationID: `+acmeID+`, number: 2`
	return map[string]whisperedIn{
		"branch":          {of + branch, "", branch, "chatUpdates", "timelineUpdates"},
		"archived branch": {of + archived, "", archived, "chatUpdates", "timelineUpdates"},
		"issue":           {issue, "Issue", "", "issueChatUpdates", "issueTimelineUpdates"},
		"delivery":        {of + `number: ` + delivery, "Delivery", `deliveryNumber: ` + delivery, "", "timelineUpdates"},
	}
}

// followed is how a's timeline's subscription names it, whose delivery is by deliveryNumber.
func (a whisperedIn) followed() string {
	if a.kind == "Delivery" {
		return `repositoryID: ` + websiteID + `, ` + a.named
	}
	return a.subject
}

// reads are the documents that read a's chat, its activity, each filtered and counted, and what else tells of either.
func (a whisperedIn) reads() []string {
	const thread = `id version resolvedAt messages { id body version author { id } readers { id } }`
	const page = ` { entries { id type at thread { ` + thread + ` } } nextCursor counts { keptCount openCommentCount types { type entryCount } authors { author { id } entryCount } } }`
	in, args, object := website, a.named, `repository(slug: "website")`
	if a.kind == "Issue" {
		in, object = func(selection string) string { return acme(`issue(number: 2) { ` + selection + ` }`) }, `issue(number: 2)`
	}
	var out []string
	for _, filter := range []string{`first: 100`, `first: 1`, `types: [MESSAGE]`, `authors: ["` + stacktest.Max.String() + `"]`} {
		out = append(out, in(`timeline(`+strings.TrimPrefix(args+", "+filter, ", ")+`)`+page))
	}
	if a.kind != "Delivery" {
		chat := `chat`
		if args != "" {
			chat += `(` + args + `)`
		}
		out = append(out, in(chat+` { nextCursor updatesCursor threads { `+thread+` } }`))
	}
	return append(out, acme(object+` { id }  activity { nextCursor activity { id kind } } tasks { tasks { id number title } }`))
}

// change is the mutation of name on a's chat, with args besides those that name the chat, which answers selection.
func (a whisperedIn) change(name, args, selection string) string {
	verb, noun, _ := strings.Cut(name, " ")
	return `mutation { change: ` + verb + a.kind + noun + `(` + a.subject + `, ` + args + `)` + selection + ` }`
}

// changed is the ID of what caller's change, a mutation's document, made; it fails the test where the change is refused.
func (s *leakStack) changed(t *testing.T, caller, document string) string {
	t.Helper()
	got := s.query(t, caller, document)
	if len(got.Errors) > 0 {
		t.Fatalf("%s: %+v", document, got.Errors)
	}
	id, _ := lookup(got.Data, "change", "id").(string)
	return id
}

// readByOthers is what those whom Max's messages for Gwen aren't for read of a, by who reads it and the document.
func (s *leakStack) readByOthers(t *testing.T, a whisperedIn) map[string]answer {
	t.Helper()
	out := map[string]answer{}
	for _, document := range a.reads() {
		for _, caller := range []string{"olivia", "nia", "anyone"} {
			out[caller+": "+document] = s.query(t, caller, document)
		}
		if errs := out["olivia: "+document].Errors; len(errs) > 0 {
			t.Errorf("%s: %+v, want it read", document, errs)
		}
	}
	return out
}

// TestMessagesForSomeLeaveNoTrace checks that a message for some people alone is nowhere in what anyone else reads of
// chats and activities through the API, an organization's Owner included: they read the same before one is posted and
// after, and nothing they change reaches it, while those it names read it.
func TestMessagesForSomeLeaveNoTrace(t *testing.T) {
	t.Parallel()
	s := newLeakStack(t)
	s.tokens["gwen"] = s.Token(t, stacktest.Gwen)
	forGwen := fmt.Sprintf(`input: {body: %q, readerIDs: [%q]}`, whispered, stacktest.Gwen)
	for name, a := range whisperedInAll(t, s) {
		thread := s.changed(t, "olivia", a.change("start ChatThread", `input: {body: "For everyone"}`, ` { id }`))
		before := s.readByOthers(t, a)
		whisper := s.changed(t, "max", a.change("start ChatThread", forGwen, ` { id }`))
		aside := s.changed(t, "max", a.change("post ChatMessage", `threadID: "`+thread+`", `+forGwen, ` { id }`))
		for read, got := range s.readByOthers(t, a) {
			if !reflect.DeepEqual(got, before[read]) {
				t.Errorf("%s: %s: %+v, want what it was: %+v", name, read, got, before[read])
			}
		}
		for _, document := range a.reads() {
			if got := s.query(t, "gwen", document); strings.Contains(document, "messages") && !strings.Contains(fmt.Sprint(got.Data), whispered) {
				t.Errorf("%s: Gwen reads %s as %+v, want the message", name, document, got)
			}
		}
		changes := []string{a.change("post ChatMessage", `threadID: "`+whisper+`", input: {body: "Hello"}`, ` { id }`),
			a.change("edit ChatMessage", `threadID: "`+thread+`", messageID: "`+aside+`", body: "Mine"`, ` { id }`),
			a.change("delete ChatMessage", `threadID: "`+thread+`", messageID: "`+aside+`"`, ``)}
		if a.kind != "Delivery" { // whose threads nobody resolves
			changes = append(changes, a.change("resolve ChatThread", `threadID: "`+whisper+`", resolved: true`, ` { id }`))
		}
		for _, change := range changes {
			if got := s.query(t, "olivia", change); len(got.Errors) != 1 || got.Errors[0].Extensions.Code != notFound {
				t.Errorf("%s: %s: %+v, want %s", name, change, got, notFound)
			}
		}
	}
}

// TestMessagesForSomeReachNoOtherFollower checks that whoever follows a chat or an activity live is sent no message for
// others, nor the thread of one, and those it names are.
func TestMessagesForSomeReachNoOtherFollower(t *testing.T) {
	t.Parallel()
	s := newLeakStack(t)
	s.tokens["gwen"] = s.Token(t, stacktest.Gwen)
	srv := httptest.NewServer(s.handler)
	defer srv.Close()
	for name, a := range whisperedInAll(t, s) {
		thread := s.changed(t, "olivia", a.change("start ChatThread", `input: {body: "For everyone"}`, ` { id }`))
		subscriptions := map[string]string{a.timeline: `(` + a.followed() + `, updatesCursor: %q) { entry { thread { id messages { body } } } }`}
		if a.updates != "" {
			subscriptions[a.updates] = `(` + a.subject + `, updatesCursor: %q) { thread { id } message { body } }`
		}
		for subscription, selection := range subscriptions {
			t.Run(name+" "+subscription, func(t *testing.T) {
				followers := map[string]*wsClient{}
				for _, caller := range []string{"olivia", "nia", "gwen"} {
					followers[caller] = s.follower(t, srv.URL, caller, `subscription { `+subscription+fmt.Sprintf(selection, s.cursor(t, caller, a, subscription))+` }`)
				}
				s.changed(t, "max", a.change("start ChatThread", fmt.Sprintf(`input: {body: %q, readerIDs: [%q]}`, whispered, stacktest.Gwen), ` { id }`))
				last := "Last, to " + name + " by " + subscription
				s.changed(t, "max", a.change("post ChatMessage", `threadID: "`+thread+`", input: {body: "`+last+`"}`, ` { id }`))
				for caller, c := range followers {
					c.checkSent(caller, c.readUntil(last), thread, caller == "gwen")
				}
			})
		}
	}
}

// follower is caller's connection to url, which subscribes with document.
func (s *leakStack) follower(t *testing.T, url, caller, document string) *wsClient {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	t.Cleanup(cancel)
	conn, err := dialWSWith(ctx, "ws"+strings.TrimPrefix(url, "http"), http.Header{"Authorization": {"Bearer " + s.tokens[caller]}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.CloseNow() }) // the check is done with it
	c := &wsClient{t: t, ctx: ctx, conn: conn}
	c.subscribe(document)
	return c
}

// checkSent checks that sent, what caller is sent, holds the message for Gwen only when isReader, and nothing but updates of
// thread otherwise. What changed just before the cursor may come again, so what comes is told by what it is about.
func (c *wsClient) checkSent(caller string, sent []string, thread string, isReader bool) {
	c.t.Helper()
	if strings.Contains(strings.Join(sent, "\n"), whispered) != isReader {
		c.t.Errorf("%s is sent %s, want the message for Gwen: %t", caller, sent, isReader)
	}
	if isOther := func(payload string) bool { return !strings.Contains(payload, thread) }; !isReader && slices.ContainsFunc(sent, isOther) {
		c.t.Errorf("%s is sent %s, want updates of thread %s alone", caller, sent, thread)
	}
}

// readUntil reads what the subscription sends until one that says last, or its end.
func (c *wsClient) readUntil(last string) []string {
	c.t.Helper()
	var sent []string
	for m := c.read(); ; m = c.read() {
		sent = append(sent, string(m.Payload))
		if m.Type != "next" || strings.Contains(string(m.Payload), last) {
			return sent
		}
	}
}

// cursor is where the updates that subscription sends of a stand now for caller.
func (s *leakStack) cursor(t *testing.T, caller string, a whisperedIn, subscription string) string {
	t.Helper()
	field := "chat"
	if subscription == a.timeline {
		field = "timeline"
	}
	document, object := field+`(first: 1) { updatesCursor }`, "issue"
	if a.kind == "Issue" {
		document = acme(`issue(number: 2) { ` + document + ` }`)
	} else {
		document, object = website(field+`(`+a.named+`) { updatesCursor }`), "repository"
	}
	got := s.query(t, caller, document)
	cursor, ok := lookup(got.Data, "organization", object, field, "updatesCursor").(string)
	if !ok {
		t.Fatalf("%s: %+v, want a cursor", document, got)
	}
	return cursor
}
