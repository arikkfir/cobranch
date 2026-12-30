package rest

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"cobranch.dev/internal/adapters/rest/chatsapi"
	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/timeline"
)

// Timeline is what the API needs of the service of the issues', the branches' and the deliveries' activity.
type Timeline interface {
	Page(ctx context.Context, v timeline.Viewer, subj chats.Subject, q timeline.Query) (timeline.Page, error)
	Updates(ctx context.Context, v timeline.Viewer, subj chats.Subject, after string, wait time.Duration) (timeline.Updates, error)
}

// WithTimeline serves the activity of issues, branches and deliveries from service. Without it the handler answers
// their routes 404.
func WithTimeline(service Timeline) Option {
	return func(o *options) { o.timeline = service }
}

// defaultTimelinePage is how many entries a page of an activity holds unless the request names a limit.
const defaultTimelinePage = 30

// timelinePage and timelineUpdates are the bodies of a page of an activity and of a read of its updates, which each
// subject's operations share.
type (
	timelinePage struct {
		entries       []chatsapi.TimelineEntry
		updatesCursor string
		counts        *chatsapi.TimelineCounts
		link          *string
	}
	timelineUpdates struct {
		entries       []chatsapi.TimelineEntry
		updatesCursor string
	}
)

// timelinePage reads the page of the subject's activity that params ask for, and links the next, relative to this one.
func (a api) timelinePage(ctx context.Context, v chats.Viewer, subj chats.Subject, params chatsapi.ListIssueTimelineParams) (timelinePage, error) {
	if a.timeline == nil {
		return timelinePage{}, notFound("activity")
	}
	q, next := timeline.Query{Limit: defaultTimelinePage, Counted: params.Counts != nil && *params.Counts}, url.Values{}
	if params.Types != nil {
		for _, t := range *params.Types {
			q.Types = append(q.Types, timeline.Type(t))
			next.Add("types", string(t))
		}
	}
	if params.Authors != nil {
		q.Authors = *params.Authors
		for _, id := range q.Authors {
			next.Add("authors", id.String())
		}
	}
	if params.Open != nil && *params.Open {
		q.OpenOnly = true
		next.Set("open", "true")
	}
	if params.Cursor != nil {
		q.Cursor = *params.Cursor
	}
	if params.Limit != nil {
		q.Limit = *params.Limit
		next.Set("limit", strconv.Itoa(q.Limit))
	}
	page, err := a.timeline.Page(ctx, v, subj, q)
	if err != nil {
		return timelinePage{}, fail(err, subjectKind(subj))
	}
	out := timelinePage{entries: mapAll(page.Entries, timelineEntry), updatesCursor: page.UpdatesCursor, counts: timelineCounts(page.Counts)}
	if page.NextCursor != "" {
		next.Set("cursor", page.NextCursor)
		header := `<?` + next.Encode() + `>; rel="next"`
		out.link = &header
	}
	return out, nil
}

// timelineCounts is c as the API shows it, by type in the types' order; nil for none.
func timelineCounts(c *timeline.Counts) *chatsapi.TimelineCounts {
	if c == nil {
		return nil
	}
	out := &chatsapi.TimelineCounts{Types: []chatsapi.TimelineTypeCount{}, OpenCommentCount: c.OpenCommentCount, KeptCount: c.KeptCount,
		Authors: mapAll(c.Authors, func(a timeline.AuthorCount) chatsapi.TimelineAuthorCount {
			return chatsapi.TimelineAuthorCount{Author: *principal(&a.Author), EntryCount: a.EntryCount}
		})}
	for _, t := range timeline.Types {
		if count := c.Types[t]; count > 0 {
			out.Types = append(out.Types, chatsapi.TimelineTypeCount{Type: chatsapi.TimelineEntryType(t), EntryCount: count})
		}
	}
	return out
}

// timelineUpdates reads the subject's entries that are new or changed since params' cursor, waiting for one as params
// ask.
func (a api) timelineUpdates(ctx context.Context, v chats.Viewer, subj chats.Subject, params chatsapi.ListIssueTimelineUpdatesParams) (timelineUpdates, error) {
	if a.timeline == nil {
		return timelineUpdates{}, notFound("activity")
	}
	wait, err := updatesWait(params.WaitSeconds)
	if err != nil {
		return timelineUpdates{}, err
	}
	updates, err := a.timeline.Updates(ctx, v, subj, params.UpdatesCursor, wait)
	if err != nil {
		return timelineUpdates{}, fail(err, subjectKind(subj))
	}
	return timelineUpdates{entries: mapAll(updates.Updates, func(u timeline.Update) chatsapi.TimelineEntry { return timelineEntry(u.Entry) }),
		updatesCursor: updates.Cursor}, nil
}

// updatesWait is how long a read of updates waits for one, of the seconds a request names; none waits for nothing.
func updatesWait(seconds *int) (time.Duration, error) {
	if seconds == nil {
		return 0, nil
	}
	if *seconds < 0 || time.Duration(*seconds)*time.Second > maxWait {
		return 0, refuse(http.StatusBadRequest, "wait.invalid", "A read waits 0 to 15 seconds for an update.")
	}
	return time.Duration(*seconds) * time.Second, nil
}

// timelineEntry is e as the API shows it.
func timelineEntry(e timeline.Entry) chatsapi.TimelineEntry {
	out := chatsapi.TimelineEntry{Id: e.ID, Type: chatsapi.TimelineEntryType(e.Type), At: e.At.UTC(), Actor: principal(e.Actor), App: appOf(e.App)}
	if e.Event != nil {
		event := timelineEvent(*e.Event)
		out.Event = &event
	}
	if e.Thread != nil {
		thread := chatThread(*e.Thread)
		out.Thread = &thread
	}
	if e.Review != nil {
		r := review(*e.Review)
		out.Review = &r
	}
	return out
}

// timelineEvent is what an action or a change was, as the API shows it: the parts its kind has.
func timelineEvent(e timeline.Event) chatsapi.TimelineEvent {
	out := chatsapi.TimelineEvent{Kind: e.Kind, Sha: optional(e.SHA), ArchiveCause: unlessZero(commonapi.ArchiveCause(e.ArchiveCause)),
		ArchivedName: optional(e.ArchivedName), RetryAt: unlessZero(e.RetryAt.UTC())}
	if e.Issue != nil {
		i := issueEvent(*e.Issue)
		out.StatusOrigin, out.Cause, out.Branch, out.Task = i.StatusOrigin, i.Cause, i.Branch, i.Task
		out.Relation, out.Artifact, out.Drive = i.Relation, i.Artifact, i.Drive
		if len(i.Changes) > 0 {
			out.Changes = &i.Changes
		}
	}
	if l := e.Link; l != nil {
		out.IssueLink = &chatsapi.TimelineIssueLink{Issue: relatedIssue(l.Issue), Origin: commonapi.LinkOrigin(l.Origin),
			Verb: optionalVerb(l.Verb), PreviousVerb: optionalVerb(l.PreviousVerb)}
	}
	if p := e.Push; p != nil {
		out.Push = &chatsapi.TimelinePush{PreviousSHA: optional(p.PreviousSHA), CommitCount: p.CommitCount}
	}
	if len(e.BrokenRequirements) > 0 {
		out.BrokenRequirements = &e.BrokenRequirements
	}
	if m := e.AutoMerge; m != nil {
		out.AutoMerge = &chatsapi.TimelineAutoMerge{Action: chatsapi.TimelineAutoMergeAction(m.Action), Method: unlessZero(commonapi.MergeMethod(m.Method)),
			Reason: optional(string(m.Reason)), Message: optional(m.Message)}
	}
	if r := e.Run; r != nil {
		out.Run = &chatsapi.TimelineRun{Id: r.ID, Number: r.Number, State: commonapi.RunState(r.State)}
	}
	if c := e.Check; c != nil {
		out.Check = &chatsapi.TimelineCheck{Id: c.ID, Name: optional(c.Name), Status: commonapi.AnnotationStatus(c.Status)}
	}
	if d := e.Delivery; d != nil {
		out.Delivery = &chatsapi.TimelineDelivery{Id: d.ID, Number: d.Number, Kind: commonapi.DeliveryKind(d.Kind), Trigger: d.Trigger, DryRun: d.DryRun,
			State: unlessZero(commonapi.DeliveryState(d.State)), EnvironmentID: d.EnvironmentID, Branch: optional(d.Branch)}
	}
	if r := e.Root; r != nil {
		out.Root = &chatsapi.TimelineRoot{Id: r.ID, Name: r.Name, State: r.State, StartedAt: unlessZero(r.StartedAt.UTC())}
	}
	return out
}

// ListIssueTimeline lists a page of an issue's activity, and links the next.
func (a api) ListIssueTimeline(ctx context.Context, req chatsapi.ListIssueTimelineRequestObject) (chatsapi.ListIssueTimelineResponseObject, error) {
	v, subj, err := a.issueChat(ctx, req.Org, req.Number)
	if err != nil {
		return nil, err
	}
	page, err := a.timelinePage(ctx, v, subj, req.Params)
	if err != nil {
		return nil, err
	}
	out := chatsapi.ListIssueTimeline200JSONResponse{Headers: chatsapi.ListIssueTimeline200ResponseHeaders{Link: page.link}}
	out.Body.Entries, out.Body.UpdatesCursor, out.Body.Counts = page.entries, page.updatesCursor, page.counts
	return out, nil
}

// ListIssueTimelineUpdates lists the entries of an issue's activity that changed since a cursor, waiting for one when
// there is none yet.
func (a api) ListIssueTimelineUpdates(ctx context.Context, req chatsapi.ListIssueTimelineUpdatesRequestObject) (chatsapi.ListIssueTimelineUpdatesResponseObject, error) {
	v, subj, err := a.issueChat(ctx, req.Org, req.Number)
	if err != nil {
		return nil, err
	}
	updates, err := a.timelineUpdates(ctx, v, subj, req.Params)
	if err != nil {
		return nil, err
	}
	return chatsapi.ListIssueTimelineUpdates200JSONResponse{Entries: updates.entries, UpdatesCursor: updates.updatesCursor}, nil
}

// ListBranchTimeline lists a page of a branch's activity, and links the next.
func (a api) ListBranchTimeline(ctx context.Context, req chatsapi.ListBranchTimelineRequestObject) (chatsapi.ListBranchTimelineResponseObject, error) {
	v, subj, err := a.chat(ctx, req.Org, req.Repo, req.BranchName)
	if err != nil {
		return nil, err
	}
	page, err := a.timelinePage(ctx, v, subj, chatsapi.ListIssueTimelineParams(req.Params))
	if err != nil {
		return nil, err
	}
	out := chatsapi.ListBranchTimeline200JSONResponse{Headers: chatsapi.ListBranchTimeline200ResponseHeaders{Link: page.link}}
	out.Body.Entries, out.Body.UpdatesCursor, out.Body.Counts = page.entries, page.updatesCursor, page.counts
	return out, nil
}

// ListBranchTimelineUpdates lists the entries of a branch's activity that changed since a cursor, waiting for one when
// there is none yet.
func (a api) ListBranchTimelineUpdates(ctx context.Context, req chatsapi.ListBranchTimelineUpdatesRequestObject) (chatsapi.ListBranchTimelineUpdatesResponseObject, error) {
	v, subj, err := a.chat(ctx, req.Org, req.Repo, req.BranchName)
	if err != nil {
		return nil, err
	}
	updates, err := a.timelineUpdates(ctx, v, subj, chatsapi.ListIssueTimelineUpdatesParams(req.Params))
	if err != nil {
		return nil, err
	}
	return chatsapi.ListBranchTimelineUpdates200JSONResponse{Entries: updates.entries, UpdatesCursor: updates.updatesCursor}, nil
}

// ListArchivedBranchTimeline lists a page of an archived branch's activity, and links the next.
func (a api) ListArchivedBranchTimeline(ctx context.Context, req chatsapi.ListArchivedBranchTimelineRequestObject) (chatsapi.ListArchivedBranchTimelineResponseObject, error) {
	v, subj, err := a.archivedChat(ctx, req.Org, req.Repo, req.ArchivedBranchID)
	if err != nil {
		return nil, err
	}
	page, err := a.timelinePage(ctx, v, subj, chatsapi.ListIssueTimelineParams(req.Params))
	if err != nil {
		return nil, err
	}
	out := chatsapi.ListArchivedBranchTimeline200JSONResponse{Headers: chatsapi.ListArchivedBranchTimeline200ResponseHeaders{Link: page.link}}
	out.Body.Entries, out.Body.UpdatesCursor, out.Body.Counts = page.entries, page.updatesCursor, page.counts
	return out, nil
}

// ListArchivedBranchTimelineUpdates lists the entries of an archived branch's activity that changed since a cursor, waiting for one when
// there is none yet.
func (a api) ListArchivedBranchTimelineUpdates(ctx context.Context, req chatsapi.ListArchivedBranchTimelineUpdatesRequestObject) (chatsapi.ListArchivedBranchTimelineUpdatesResponseObject, error) {
	v, subj, err := a.archivedChat(ctx, req.Org, req.Repo, req.ArchivedBranchID)
	if err != nil {
		return nil, err
	}
	updates, err := a.timelineUpdates(ctx, v, subj, chatsapi.ListIssueTimelineUpdatesParams(req.Params))
	if err != nil {
		return nil, err
	}
	return chatsapi.ListArchivedBranchTimelineUpdates200JSONResponse{Entries: updates.entries, UpdatesCursor: updates.updatesCursor}, nil
}

// ListDeliveryTimeline lists a page of a delivery's activity, and links the next.
func (a api) ListDeliveryTimeline(ctx context.Context, req chatsapi.ListDeliveryTimelineRequestObject) (chatsapi.ListDeliveryTimelineResponseObject, error) {
	v, subj, err := a.deliveryChat(ctx, req.Org, req.Repo, req.Number)
	if err != nil {
		return nil, err
	}
	page, err := a.timelinePage(ctx, v, subj, chatsapi.ListIssueTimelineParams(req.Params))
	if err != nil {
		return nil, err
	}
	out := chatsapi.ListDeliveryTimeline200JSONResponse{Headers: chatsapi.ListDeliveryTimeline200ResponseHeaders{Link: page.link}}
	out.Body.Entries, out.Body.UpdatesCursor, out.Body.Counts = page.entries, page.updatesCursor, page.counts
	return out, nil
}

// ListDeliveryTimelineUpdates lists the entries of a delivery's activity that changed since a cursor, waiting for one when
// there is none yet.
func (a api) ListDeliveryTimelineUpdates(ctx context.Context, req chatsapi.ListDeliveryTimelineUpdatesRequestObject) (chatsapi.ListDeliveryTimelineUpdatesResponseObject, error) {
	v, subj, err := a.deliveryChat(ctx, req.Org, req.Repo, req.Number)
	if err != nil {
		return nil, err
	}
	updates, err := a.timelineUpdates(ctx, v, subj, chatsapi.ListIssueTimelineUpdatesParams(req.Params))
	if err != nil {
		return nil, err
	}
	return chatsapi.ListDeliveryTimelineUpdates200JSONResponse{Entries: updates.entries, UpdatesCursor: updates.updatesCursor}, nil
}
