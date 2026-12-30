package graphql

import (
	"context"
	"fmt"
	"strings"

	"github.com/99designs/gqlgen/graphql"
	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/timeline"
)

// Timeline is what the API needs of the service of the issues', the branches' and the deliveries' activity.
type Timeline interface {
	Page(ctx context.Context, v timeline.Viewer, subj chats.Subject, q timeline.Query) (timeline.Page, error)
	Follow(ctx context.Context, v timeline.Viewer, subj chats.Subject, after string) (<-chan timeline.Update, error)
}

// WithTimeline serves the activity of issues, branches and deliveries from service. Without it their fields answer
// NOT_FOUND.
func WithTimeline(service Timeline) Option {
	return func(o *options) { o.timeline = service }
}

// timelineFilters are the filters of a page of an activity, as its fields take them.
type timelineFilters struct {
	types   []models.TimelineEntryType
	authors []string
	open    bool
}

// timelineNamed refuses a repository's activity named in more than one way, or in none.
func timelineNamed(ctx context.Context, branch, archivedBranchID *string, deliveryNumber *int) error {
	namedCount := 0
	for _, isNamed := range []bool{branch != nil, archivedBranchID != nil, deliveryNumber != nil} {
		if isNamed {
			namedCount++
		}
	}
	if namedCount != 1 {
		return refuse(ctx, badUserInput, "subject.invalid", "name the activity by branch, by archivedBranchID or by deliveryNumber")
	}
	return nil
}

// timelineSubject finds what the repository's activity that a field names is of: a branch, or else a delivery.
func (r *Resolver) timelineSubject(ctx context.Context, v chats.Viewer, repoID uuid.UUID, branch, archivedBranchID *string, deliveryNumber *int) (chats.Subject, error) {
	if deliveryNumber == nil {
		return r.branchChat(ctx, v, repoID, branch, archivedBranchID)
	}
	subj, err := r.Chats.Delivery(ctx, v, repoID, *deliveryNumber)
	if err != nil {
		return chats.Subject{}, fmt.Errorf("finding delivery %d: %w", *deliveryNumber, err)
	}
	return subj, nil
}

// timelinePage reads a page of the subject's activity, of at most first entries, from where after says.
func (r *Resolver) timelinePage(ctx context.Context, v chats.Viewer, subj chats.Subject, filters timelineFilters, first int, after *string) (*models.TimelinePage, error) {
	if r.Timeline == nil {
		return nil, activityMissing(ctx)
	}
	q := timeline.Query{OpenOnly: filters.open, Limit: first, Counted: graphql.FieldRequested(ctx, "counts")}
	if after != nil {
		q.Cursor = *after
	}
	for _, t := range filters.types {
		q.Types = append(q.Types, timeline.Type(strings.ToLower(string(t))))
	}
	for _, author := range filters.authors {
		id, err := uuid.Parse(author)
		if err != nil {
			return nil, refuse(ctx, badUserInput, "authors.invalid", "authors names principals by their IDs")
		}
		q.Authors = append(q.Authors, id)
	}
	page, err := r.Timeline.Page(ctx, v, subj, q)
	if err != nil {
		return nil, fail(ctx, err, subjectKind(subj), "reading the activity")
	}
	return &models.TimelinePage{Entries: mapAll(page.Entries, timelineEntry), NextCursor: optional(page.NextCursor), UpdatesCursor: page.UpdatesCursor, Counts: timelineCounts(page.Counts)}, nil
}

// timelineCounts is c as the API shows it, by type in the types' order; nil for none.
func timelineCounts(c *timeline.Counts) *models.TimelineCounts {
	if c == nil {
		return nil
	}
	out := &models.TimelineCounts{Types: []*models.TimelineTypeCount{}, OpenCommentCount: int(c.OpenCommentCount), KeptCount: int(c.KeptCount),
		Authors: mapAll(c.Authors, func(a timeline.AuthorCount) *models.TimelineAuthorCount {
			return &models.TimelineAuthorCount{Author: commitPrincipal(&a.Author), EntryCount: int(a.EntryCount)}
		})}
	for _, t := range timeline.Types {
		if count := c.Types[t]; count > 0 {
			out.Types = append(out.Types, &models.TimelineTypeCount{Type: models.TimelineEntryType(upper(t)), EntryCount: int(count)})
		}
	}
	return out
}

// followTimeline sends the subject's entries that are new or changed after cursor after as they come.
func (r *Resolver) followTimeline(ctx context.Context, v chats.Viewer, subj chats.Subject, after string) (<-chan *models.TimelineUpdate, error) {
	if r.Timeline == nil {
		return nil, activityMissing(ctx)
	}
	updates, err := r.Timeline.Follow(ctx, v, subj, after)
	if err != nil {
		return nil, fail(ctx, err, subjectKind(subj), "following the activity")
	}
	return follow(ctx, updates, func(u timeline.Update) *models.TimelineUpdate {
		return &models.TimelineUpdate{Cursor: u.Cursor, Entry: timelineEntry(u.Entry)}
	}), nil
}

// activityMissing refuses the activity of a handler made without its service.
func activityMissing(ctx context.Context) error {
	return refuse(ctx, notFound, "activity.not_found", "there is no such activity")
}

// timelineEntry is e as the API shows it.
func timelineEntry(e timeline.Entry) *models.TimelineEntry {
	out := &models.TimelineEntry{ID: e.ID.String(), Type: models.TimelineEntryType(upper(e.Type)), At: e.At.UTC(), Actor: commitPrincipal(e.Actor), App: appOf(e.App)}
	if e.Event != nil {
		out.Event = timelineEvent(*e.Event)
	}
	if e.Thread != nil {
		out.Thread = chatThread(*e.Thread)
	}
	if e.Review != nil {
		out.Review = review(*e.Review)
	}
	return out
}

// timelineEvent is what an action or a change was, as the API shows it: the parts its kind has.
func timelineEvent(e timeline.Event) *models.TimelineEvent {
	out := &models.TimelineEvent{Kind: e.Kind, Sha: optional(e.SHA), ArchivedName: optional(e.ArchivedName), BrokenRequirements: e.BrokenRequirements,
		ArchiveCause: unlessZero(models.ArchiveCause(upper(e.ArchiveCause))), RetryAt: unlessZero(e.RetryAt.UTC())}
	if e.Issue != nil {
		i := issueEvent(*e.Issue)
		out.StatusOrigin, out.Cause, out.Branch, out.Task = i.StatusOrigin, i.Cause, i.Branch, i.Task
		out.Relation, out.Artifact, out.Drive = i.Relation, i.Artifact, i.Drive
		if len(i.Changes) > 0 {
			out.Changes = i.Changes
		}
	}
	if l := e.Link; l != nil {
		out.IssueLink = &models.TimelineIssueLink{Issue: relatedIssue(l.Issue), Origin: linkOrigins[l.Origin], Verb: verbs.schemaOf(l.Verb), PreviousVerb: verbs.schemaOf(l.PreviousVerb)}
	}
	if p := e.Push; p != nil {
		out.Push = &models.TimelinePush{PreviousSha: optional(p.PreviousSHA), CommitCount: int(p.CommitCount)}
	}
	if m := e.AutoMerge; m != nil {
		out.AutoMerge = &models.TimelineAutoMerge{Action: models.TimelineAutoMergeAction(upper(m.Action)), Method: unlessZero(models.MergeMethod(upper(m.Method))),
			Reason: unlessZero(models.AutoMergeEndedReason(upper(m.Reason))), Message: optional(m.Message)}
	}
	if r := e.Run; r != nil {
		out.Run = &models.TimelineRun{ID: r.ID.String(), Number: int(r.Number), State: models.RunState(upper(r.State))}
	}
	if c := e.Check; c != nil {
		out.Check = &models.TimelineCheck{ID: c.ID.String(), Name: optional(c.Name), Status: models.AnnotationStatus(upper(c.Status))}
	}
	if d := e.Delivery; d != nil {
		out.Delivery = &models.TimelineDelivery{ID: d.ID.String(), Number: int(d.Number), Kind: models.DeliveryKind(upper(d.Kind)), Trigger: models.DeliveryTrigger(upper(d.Trigger)),
			DryRun: d.DryRun, State: unlessZero(models.DeliveryState(upper(d.State))), EnvironmentID: d.EnvironmentID.String(), Branch: optional(d.Branch)}
	}
	if r := e.Root; r != nil {
		out.Root = &models.TimelineRoot{ID: r.ID.String(), Name: r.Name, State: models.DeliveryRootState(upper(r.State)), StartedAt: unlessZero(r.StartedAt.UTC())}
	}
	return out
}
