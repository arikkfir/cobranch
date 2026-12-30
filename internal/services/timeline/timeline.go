// Package timeline reads the activity of an issue, a branch or a delivery: one list, newest first, of what happened to
// it, its messages and its reviews, which its viewers page, filter and follow live
// (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/activity.mdx). The table of entries says what
// is on it and in which order; the chats', the issues' and the code's services show each entry's thread, issue event
// or review, as they do on their own.
package timeline

import (
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/orgs"
)

// Viewer is the signed-in user an operation runs for.
type Viewer = auth.User

// Type is what an entry is, which a viewer filters by.
type Type string

// The types of entries: something done to the subject, a change of its fields or links, a thread of messages, a thread
// on lines of a file, and a review's result.
const (
	TypeAction        Type = "action"
	TypeChange        Type = "change"
	TypeMessage       Type = "message"
	TypeReviewComment Type = "review_comment"
	TypeReview        Type = "review"
)

// Types are every type of entry.
var Types = []Type{TypeAction, TypeChange, TypeMessage, TypeReviewComment, TypeReview}

// Entry is one entry of a timeline. It carries what its type names: an action and a change their event, a message and
// a review comment their thread with its messages, and a review the review.
type Entry struct {
	ID   uuid.UUID
	Type Type
	// At is when it happened, for a thread when its latest message was posted, which is where it stands.
	At time.Time
	// Actor is who did it, for a thread who started it; nil once they are gone, and for what nobody did.
	Actor *code.Principal
	// App is the app Actor acted through, if any; zero for none.
	App    auth.OAuthClient
	Event  *Event
	Thread *chats.Thread
	Review *code.Review
}

// Event is what an action or a change was. Kind names it, such as branch.pushed, and says which of the rest it has.
type Event struct {
	Kind string
	// Issue is what happened to the issue, on an issue's timeline: its kind, its changes and what they name.
	Issue *issues.Event
	// Link is the issue that a branch was linked to or unlinked from, on the branch's timeline.
	Link *Link
	// SHA is the commit it is about: the one a push brought the branch to, the head a branch was merged, delivered,
	// archived, restored or in conflict at, and the one a run, a check or a delivery was of. Empty for none.
	SHA  string
	Push *Push
	// ArchiveCause is why branch.archived archived the branch, and ArchivedName the name branch.restored restored it from.
	ArchiveCause, ArchivedName string
	// BrokenRequirements are main's requirements that a branch.bypassed push went past, in words.
	BrokenRequirements []string
	AutoMerge          *AutoMerge
	Run                *Run
	Check              *Check
	Delivery           *Delivery
	Root               *Root
	// RetryAt is when a delivery.retry_due tries the delivery again; zero otherwise.
	RetryAt time.Time
}

// Link is an issue a branch was linked to or unlinked from, and how, as issues.EventBranch says it of the branch.
type Link struct {
	Issue              issues.RelatedIssue
	Origin             issues.LinkOrigin
	Verb, PreviousVerb issues.Verb
}

// Push is what a push did to the branch: the commit it was at before, empty for a new branch, and how many commits
// the push was the first to bring to the repository.
type Push struct {
	PreviousSHA string
	CommitCount int64
}

// AutoMerge is a change to the branch's auto-merge: what it did, the merge method, and why it went off, with what
// refused it if anything did.
type AutoMerge struct {
	Action  code.AutoMergeAction
	Method  code.MergeMethod
	Reason  code.AutoMergeReason
	Message string
}

// Run is a job's run that ended. The entry's actor is the job.
type Run struct {
	ID     uuid.UUID
	Number int64
	State  string
}

// Check is a check that ended: its annotation, its name, empty once it is gone, and its status.
type Check struct {
	ID     uuid.UUID
	Name   string
	Status string
}

// Delivery is a delivery that was queued, started or ended. The entry's actor is its target, or who asked for it.
type Delivery struct {
	ID     uuid.UUID
	Number int64
	Kind   code.DeliveryKind
	// Trigger is what asked for it, and State how it ended; empty until then.
	Trigger string
	State   string
	DryRun  bool
	// EnvironmentID and Branch are its environment's and the branch that delivers there.
	EnvironmentID uuid.UUID
	Branch        string
}

// Root is one of a delivery's roots that ended.
type Root struct {
	ID    uuid.UUID
	Name  string
	State string
	// StartedAt is when it started; zero when it ended without starting.
	StartedAt time.Time
}

// Query is what a page of a timeline holds.
type Query struct {
	// Types are those its entries are of; every type when it is empty.
	Types []Type
	// Authors keep the messages, review comments and reviews that one of them wrote, a thread by any of its messages.
	Authors []uuid.UUID
	// OpenOnly leaves out the review comments that are resolved.
	OpenOnly bool
	// Cursor is where it starts, as the page before says; empty for the newest entry.
	Cursor string
	Limit  int
	// Counted has the page count the timeline's entries too (Page.Counts).
	Counted bool
}

// keeps is whether the filters keep an entry that isn't a thread, of type t and done by actor.
func (q Query) keeps(t Type, actor *code.Principal) bool {
	return (len(q.Types) == 0 || slices.Contains(q.Types, t)) &&
		(len(q.Authors) == 0 || (t == TypeReview && actor != nil && slices.Contains(q.Authors, actor.ID)))
}

// Page is a page of a timeline, newest first.
type Page struct {
	// Entries may be fewer than the page's limit before the last page: it leaves out those the viewer may not see.
	Entries []Entry
	// NextCursor is where the next page starts; empty after the last one.
	NextCursor string
	// UpdatesCursor is where the timeline's updates stood when the page was read.
	UpdatesCursor string
	// Counts are how many entries the timeline has; nil unless the query asks for them.
	Counts *Counts
}

// Counts are how many entries a timeline has that its viewer sees, whichever a query's filters keep.
type Counts struct {
	// Types are the counts of each type that it has.
	Types map[Type]int64
	// OpenCommentCount is how many of its review comments are open, and KeptCount how many entries the filters keep.
	OpenCommentCount, KeptCount int64
	// Authors are those who wrote its messages, review comments and reviews, by name.
	Authors []AuthorCount
}

// AuthorCount is how many entries of a timeline are Author's: the threads they have a message in, and their reviews.
type AuthorCount struct {
	Author     code.Principal
	EntryCount int64
}

// Update is an entry that is new or changed, as it is now. Cursor is where the updates after it start.
type Update struct {
	Cursor string
	Entry  Entry
}

// Updates are the updates of a timeline after a cursor, in the order they came, and where the next ones start.
type Updates struct {
	Updates []Update
	Cursor  string
}

// Record is an entry as the store keeps it: its thread, its review and a link's issue by their IDs alone.
type Record struct {
	Entry
	ThreadID, ReviewID uuid.UUID
}

// Change is a record that changed, at Position. It is Settled once nothing can change a record before it any more.
type Change struct {
	Record
	Position Position
	Settled  bool
}

// Place is where an entry stands on its timeline, newest first.
type Place struct {
	At time.Time
	ID uuid.UUID
}

// Newest is the place before every entry's.
var Newest = Place{At: time.Date(9999, 1, 1, 0, 0, 0, 0, time.UTC), ID: uuid.Max}

// Position is where an entry's last change stands among a timeline's: the transaction that made it, then the entry.
type Position struct {
	TransactionID int64
	ID            uuid.UUID
}

func (p Place) cursor() string    { return encodeCursor(p.At.UnixMicro(), p.ID) }
func (p Position) cursor() string { return encodeCursor(p.TransactionID, p.ID) }

// encodeCursor writes a cursor, which clients pass back as it is.
func encodeCursor(n int64, id uuid.UUID) string {
	return base64.RawURLEncoding.EncodeToString(append(binary.BigEndian.AppendUint64(nil, uint64(n)), id[:]...)) //nolint:gosec // read back as it was
}

// decodeCursor reads what encodeCursor wrote, or refuses it.
func decodeCursor(field, cursor string) (int64, uuid.UUID, error) {
	raw, err := base64.RawURLEncoding.DecodeString(cursor)
	if err != nil || len(raw) != 8+len(uuid.Nil) {
		return 0, uuid.Nil, invalidCursor(field)
	}
	n := int64(binary.BigEndian.Uint64(raw)) //nolint:gosec // encodeCursor wrote an int64
	if n < 0 {
		return 0, uuid.Nil, invalidCursor(field)
	}
	return n, uuid.UUID(raw[8:]), nil
}

func invalidCursor(field string) error {
	return &orgs.ValidationError{Field: field, Code: "cursor.invalid", Message: "no part of this activity starts here"}
}

// MaxPage and MaxUpdates are the most entries a page and a read of updates hold, and MaxAuthors the most a page is
// filtered by.
const (
	MaxPage    = 100
	MaxUpdates = 100
	MaxAuthors = 100
)

// place checks q, and answers where its page starts.
func (q Query) place() (Place, error) {
	if q.Limit < 1 || q.Limit > MaxPage {
		return Place{}, &orgs.ValidationError{Field: "limit", Code: "limit.invalid", Message: fmt.Sprintf("a page holds 1 to %d entries", MaxPage)}
	}
	for _, t := range q.Types {
		if !slices.Contains(Types, t) {
			return Place{}, &orgs.ValidationError{Field: "types", Code: "type.invalid", Message: "an entry is an action, a change, a message, a review_comment or a review"}
		}
	}
	if len(q.Authors) > MaxAuthors {
		return Place{}, &orgs.ValidationError{Field: "authors", Code: "authors.invalid", Message: fmt.Sprintf("at most %d authors", MaxAuthors)}
	}
	if q.Cursor == "" {
		return Newest, nil
	}
	micros, id, err := decodeCursor("cursor", q.Cursor)
	return Place{At: time.UnixMicro(micros).UTC(), ID: id}, err
}
