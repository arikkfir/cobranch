package rest

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"

	"github.com/google/uuid"
	"github.com/oapi-codegen/nullable"

	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/adapters/rest/issuesapi"
	"cobranch.dev/internal/services/artifacts"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/issues"
)

// Issues is what the API needs of the issues' service, its organizations' labels included.
type Issues interface {
	ViewerPermissions(ctx context.Context, v issues.Viewer, orgID uuid.UUID) ([]string, error)
	Access(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) ([]issues.Grant, error)
	FollowAccess(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) (<-chan []issues.Grant, error)
	Share(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, principalID uuid.UUID, role issues.Role) error
	Unshare(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, principalID uuid.UUID) error
	Labels
	IssueViews
	Drives
	List(ctx context.Context, v issues.Viewer, orgID uuid.UUID, req issues.ListRequest) (issues.Page, error)
	FollowList(ctx context.Context, v issues.Viewer, orgID uuid.UUID, req issues.ListRequest) (<-chan issues.Page, error)
	Groups(ctx context.Context, v issues.Viewer, orgID uuid.UUID, req issues.ListRequest) (issues.Groups, error)
	FollowGroups(ctx context.Context, v issues.Viewer, orgID uuid.UUID, req issues.ListRequest) (<-chan issues.Groups, error)
	Create(ctx context.Context, v issues.Viewer, orgID uuid.UUID, in issues.Input) (issues.Issue, error)
	Import(ctx context.Context, v issues.Viewer, orgID uuid.UUID, in issues.ImportedIssue) (issues.Issue, error)
	Preview(ctx context.Context, v issues.Viewer, orgID uuid.UUID, orgSlug, description string) (issues.Preview, error)
	Get(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) (issues.Issue, error)
	FollowIssue(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) (<-chan issues.Issue, error)
	Update(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, p issues.Patch) (issues.Issue, error)
	Delete(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, version int64) error
	Activity(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) ([]issues.Event, error)
	FollowActivity(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) (<-chan []issues.Event, error)
	Branches(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) ([]issues.LinkedBranch, error)
	FollowBranches(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) (<-chan []issues.LinkedBranch, error)
	OfBranch(ctx context.Context, v issues.Viewer, orgID, repoID uuid.UUID, name string) ([]issues.Link, error)
	OfArchivedBranch(ctx context.Context, v issues.Viewer, orgID, repoID, branchID uuid.UUID) ([]issues.Link, error)
	OfBranches(ctx context.Context, v issues.Viewer, orgID uuid.UUID, repoIDs, branchIDs []uuid.UUID) (map[uuid.UUID][]issues.RelatedIssue, error)
	FollowBranchLinks(ctx context.Context, v issues.Viewer, orgID, repoID uuid.UUID, name string) (<-chan []issues.Link, error)
	FollowArchivedBranchLinks(ctx context.Context, v issues.Viewer, orgID, repoID, branchID uuid.UUID) (<-chan []issues.Link, error)
	Link(ctx context.Context, v issues.Viewer, orgID, repoID uuid.UUID, name string, number int, verb issues.Verb) (issues.Link, error)
	Unlink(ctx context.Context, v issues.Viewer, orgID, repoID uuid.UUID, name string, number int) error
	Relations(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) ([]issues.Relation, error)
	FollowRelations(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) (<-chan []issues.Relation, error)
	Relate(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, kind issues.RelationKind, other int) (issues.Relation, error)
	Unrelate(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, kind issues.RelationKind, other int) error
	Place(ctx context.Context, v issues.Viewer, orgID uuid.UUID, epicNumber, number int, place issues.Place) error
	Artifacts(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) ([]issues.AttachedArtifact, error)
	FollowArtifacts(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) (<-chan []issues.AttachedArtifact, error)
	Attach(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, artifactID uuid.UUID, openToReaders *bool) (issues.AttachedArtifact, error)
	AddFile(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, up artifacts.Upload, openToReaders *bool) (issues.AttachedArtifact, error)
	CreateFileUpload(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, fileName string, openToReaders *bool) (auth.FileUpload, string, error)
	UploadFile(ctx context.Context, password string, body io.Reader, size int64) (issues.AttachedArtifact, string, error)
	SetArtifactOpen(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, artifactID uuid.UUID, version int64, openToReaders *bool) (issues.AttachedArtifact, error)
	Detach(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, artifactID uuid.UUID, version int64) error
}

// issueOf is i as the API shows it.
func issueOf(i issues.Issue) commonapi.Issue {
	out := commonapi.Issue{Id: i.ID, Kind: commonapi.IssueKind(i.Kind), Epic: issueEpic(i.Epic), Number: i.Number, Identifier: i.Identifier(), Title: i.Title, Description: i.Description,
		DescriptionFormat: commonapi.IssueDescriptionFormat(i.DescriptionFormat()), Status: commonapi.IssueStatus(i.Status), StatusOrigin: commonapi.IssueStatusOrigin(i.StatusOrigin), Priority: commonapi.IssuePriority(i.Priority.String()), Estimate: commonapi.IssueEstimate(i.Estimate.String()), CreatedAt: i.CreatedAt.UTC(), UpdatedAt: i.UpdatedAt.UTC(),
		Version: i.Version, BlockedBy: append([]string{}, i.BlockedBy...), ViewerPermissions: nonNil(i.ViewerPermissions)}
	if i.DescriptionHTML != "" {
		out.DescriptionHTML = &i.DescriptionHTML
	}
	if i.Assignee != nil {
		out.Assignee = &commonapi.Principal{Id: i.Assignee.ID, DisplayName: i.Assignee.DisplayName, Username: optional(i.Assignee.Username)}
	}
	if t := i.Task; t != nil {
		out.Task = &commonapi.IssueTask{Number: t.Number, State: commonapi.TaskState(t.State)}
	}
	out.Drive = issueDrive(i.Drive)
	if i.CreatedBy != nil {
		out.CreatedBy = &commonapi.Principal{Id: i.CreatedBy.ID, DisplayName: i.CreatedBy.DisplayName, Username: optional(i.CreatedBy.Username)}
	}
	if r := i.Repository; r != nil {
		out.Repository = &commonapi.IssueRepository{Id: r.ID, Slug: r.Slug, Name: r.Name}
	}
	if p := i.Progress; p != nil {
		out.Progress = &commonapi.EpicProgress{IssueCount: p.IssueCount, DeliveredCount: p.DeliveredCount}
	}
	if b := i.LiveBranch(); b != nil {
		out.Branch = &commonapi.IssueLiveBranch{Name: b.Name}
		out.Branch.Repository.Id, out.Branch.Repository.Slug = b.Repository.ID, b.Repository.Slug
	}
	out.Branches = mapAll(i.Branches, issueBranchSummary)
	out.Labels = mapAll(i.Labels, issueLabel)
	if i.ClosedAt != nil {
		at := i.ClosedAt.UTC()
		out.ClosedAt = &at
	}
	if len(i.Group) > 0 {
		out.Group = &i.Group
	}
	return out
}

// issueEpic is an issue's epic, or a group's, as the API shows it; nil for none.
func issueEpic(e *issues.RelatedIssue) *commonapi.IssueEpic {
	if e == nil {
		return nil
	}
	return &commonapi.IssueEpic{Id: e.ID, Number: e.Number, Identifier: e.Identifier(), Title: e.Title, Status: commonapi.IssueStatus(e.Status)}
}

// issueTag is an issue's ETag: its version, then its organization's issue key, then the number and state of the task
// it shows, its agent's drive's version, a digest of the branches it shows with their stops, one of the open issues that
// block it, one of its epic, an epic's progress, whether its repository is hidden and what the viewer may do, unless that is
// everything, quoted. The key is in it because a changed key renames the issue without changing its version, and a
// client holding the old name must read the new; the rest, because it moves on without changing the issue.
func issueTag(i issues.Issue) string {
	tag := strconv.FormatInt(i.Version, 10) + "-" + i.Key
	if i.Task != nil {
		tag += "-" + strconv.FormatInt(i.Task.Number, 10) + "-" + string(i.Task.State)
	}
	if i.Drive != nil {
		tag += "-d" + strconv.FormatInt(i.Drive.Version, 10)
	}
	if len(i.Branches) > 0 {
		h := fnv.New32a()
		_ = json.NewEncoder(h).Encode(mapAll(i.Branches, issueBranchSummary)) // a hash's Write never fails
		tag += "-b" + strconv.FormatUint(uint64(h.Sum32()), 36)
	}
	if len(i.BlockedBy) > 0 {
		h := fnv.New32a()
		_, _ = fmt.Fprintln(h, i.BlockedBy) // a hash's Write never fails
		tag += "-x" + strconv.FormatUint(uint64(h.Sum32()), 36)
	}
	if e := i.Epic; e != nil {
		h := fnv.New32a()
		_, _ = fmt.Fprintln(h, e.ID, e.Title, e.Status) // a hash's Write never fails
		tag += "-e" + strconv.FormatUint(uint64(h.Sum32()), 36)
	}
	if p := i.Progress; p != nil {
		tag += "-p" + strconv.Itoa(p.DeliveredCount) + "." + strconv.Itoa(p.IssueCount)
	}
	if i.Repository == nil { // one its viewer doesn't read
		tag += "-r"
	}
	if !slices.Equal(i.ViewerPermissions, []string{issues.PermRead, issues.PermWrite, issues.PermManage, chats.PermPost, chats.PermModerate}) {
		h := fnv.New32a()
		_, _ = fmt.Fprintln(h, i.ViewerPermissions) // a hash's Write never fails
		tag += "-v" + strconv.FormatUint(uint64(h.Sum32()), 36)
	}
	return `"` + tag + `"`
}

// issueMatch is the version of an issue that If-Match names, by the version its ETag starts with: 428 without one,
// 412 for one that names none. A change made from before a key change still applies: it changes the issue, not its
// name.
func issueMatch(header *string) (int64, error) {
	if header == nil || strings.TrimSpace(*header) == "" {
		return 0, refuse(http.StatusPreconditionRequired, "precondition.required", "Name the issue's ETag in If-Match.")
	}
	tag := strings.TrimSpace(*header)
	if tag == "*" {
		return 0, nil
	}
	number, _, _ := strings.Cut(strings.Trim(tag, `"`), "-")
	version, err := strconv.ParseInt(number, 10, 64)
	if err != nil || version < 1 {
		return 0, refuse(http.StatusPreconditionFailed, "precondition.failed", "If-Match names no version of the issue.")
	}
	return version, nil
}

// failIssue maps the issues domain's answers, then fail's.
func failIssue(err error) error {
	switch {
	case errors.Is(err, issues.ErrNotFound):
		return refuse(http.StatusNotFound, "issue.not_found", "There is no such issue, or you may not see it.")
	case errors.Is(err, issues.ErrChanged):
		return refuse(http.StatusPreconditionFailed, "precondition.failed", "The issue changed since you read it: read it again.")
	case errors.Is(err, issues.ErrNumberTaken):
		return refuse(http.StatusConflict, "issue.number_taken", "Another issue of the organization has this number.")
	case errors.Is(err, issues.ErrGranteeNotFound):
		return refuse(http.StatusNotFound, "grant.not_found", "There is no such principal in the organization, or it holds no role on the issue.")
	case errors.Is(err, issues.ErrBranchNotFound):
		return refuse(http.StatusNotFound, "branch.not_found", "There is no such branch, or you may not see it.")
	case errors.Is(err, issues.ErrArtifactNotFound):
		return refuse(http.StatusNotFound, "artifact.not_found", "There is no such artifact, or you may not see it.")
	case errors.Is(err, issues.ErrArtifactAttached):
		return refuse(http.StatusConflict, "artifact.already_attached", "The artifact is on the issue already.")
	case errors.Is(err, issues.ErrArtifactChanged):
		return refuse(http.StatusPreconditionFailed, "precondition.failed", "The artifact's place on the issue changed since you read it: read it again.")
	}
	if rerr, ok := errors.AsType[*issues.RelationError](err); ok {
		return refuse(http.StatusConflict, rerr.Code, rerr.Message)
	}
	return fail(err, "organization")
}

// CreateIssue creates an issue in the organization.
func (a api) CreateIssue(ctx context.Context, req issuesapi.CreateIssueRequestObject) (issuesapi.CreateIssueResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	in, err := issueInput(*req.Body)
	if err != nil {
		return nil, err
	}
	createdIssue, err := a.issues.Create(ctx, v, org.ID, in)
	if err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.CreateIssue201JSONResponse{Body: issueOf(createdIssue), Headers: issuesapi.CreateIssue201ResponseHeaders{ETag: issueTag(createdIssue),
		Location: issueLocation(org.Slug, createdIssue.Number)}}, nil
}

// issueLocation is the URL of the issue of the organization of this slug.
func issueLocation(orgSlug string, number int) string {
	return BaseURL + "/orgs/" + url.PathEscape(orgSlug) + "/issues/" + strconv.Itoa(number)
}

// issueInput is b as the domain takes it.
func issueInput(b issuesapi.IssueInput) (issues.Input, error) {
	var err error
	in := issues.Input{Title: b.Title}
	if b.Kind != nil {
		in.Kind = issues.Kind(*b.Kind)
	}
	if b.EpicNumber != nil {
		in.EpicNumber = *b.EpicNumber
	}
	if b.Description != nil {
		in.Description = *b.Description
	}
	if b.Status != nil {
		in.Status = issues.Status(*b.Status)
	}
	if b.Priority != nil {
		if in.Priority, err = issues.ParsePriority(string(*b.Priority)); err != nil {
			return in, fail(err, "issue")
		}
	}
	if b.Estimate != nil {
		if in.Estimate, err = issues.ParseEstimate(string(*b.Estimate)); err != nil {
			return in, fail(err, "issue")
		}
	}
	if b.AssigneeID != nil {
		in.AssigneeID = *b.AssigneeID
	}
	in.RepositoryID = b.RepositoryID
	if b.LabelIDs != nil {
		in.LabelIDs = *b.LabelIDs
	}
	return in, nil
}

// ImportIssue brings in an issue from elsewhere, with its number, creator, dates and comments.
func (a api) ImportIssue(ctx context.Context, req issuesapi.ImportIssueRequestObject) (issuesapi.ImportIssueResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	in, err := importedIssue(*req.Body)
	if err != nil {
		return nil, err
	}
	issue, err := a.issues.Import(ctx, v, org.ID, in)
	if err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.ImportIssue201JSONResponse{Body: issueOf(issue), Headers: issuesapi.ImportIssue201ResponseHeaders{ETag: issueTag(issue),
		Location: issueLocation(org.Slug, issue.Number)}}, nil
}

// importedIssue is b as the domain takes it.
func importedIssue(b issuesapi.IssueImport) (issues.ImportedIssue, error) {
	input, err := issueInput(b.Issue)
	if err != nil {
		return issues.ImportedIssue{}, err
	}
	in := issues.ImportedIssue{Input: input, Number: b.Number, CreatorID: b.CreatorID, CreatedAt: b.CreatedAt, ClosedAt: b.ClosedAt}
	if b.UpdatedAt != nil {
		in.UpdatedAt = *b.UpdatedAt
	}
	if b.Comments == nil {
		return in, nil
	}
	for _, c := range *b.Comments {
		comment := issues.ImportedComment{ImportedMessage: issues.ImportedMessage{AuthorID: c.AuthorID, CreatedAt: c.CreatedAt, Body: c.Body}}
		if c.Replies != nil {
			comment.Replies = mapAll(*c.Replies, func(r issuesapi.ImportedReply) issues.ImportedMessage {
				return issues.ImportedMessage{AuthorID: r.AuthorID, CreatedAt: r.CreatedAt, Body: r.Body}
			})
		}
		in.Comments = append(in.Comments, comment)
	}
	return in, nil
}

// PreviewIssueDescription answers a draft of an issue's description as an issue shows it once saved, and keeps
// nothing.
func (a api) PreviewIssueDescription(ctx context.Context, req issuesapi.PreviewIssueDescriptionRequestObject) (issuesapi.PreviewIssueDescriptionResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	preview, err := a.issues.Preview(ctx, v, org.ID, org.Slug, req.Body.Description)
	if err != nil {
		return nil, failIssue(err)
	}
	out := issuesapi.IssueDescriptionPreview{DescriptionFormat: commonapi.IssueDescriptionFormat(preview.Format)}
	if preview.HTML != "" {
		out.DescriptionHTML = &preview.HTML
	}
	return issuesapi.PreviewIssueDescription200JSONResponse(out), nil
}

// GetIssue answers one of the organization's issues, or 304 while the caller holds it, after waiting for it to change
// as wait asks.
func (a api) GetIssue(ctx context.Context, req issuesapi.GetIssueRequestObject) (issuesapi.GetIssueResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) (issues.Issue, error) {
		issue, err := a.issues.Get(ctx, v, org.ID, req.Number)
		return issue, failIssue(err)
	}, func(ctx context.Context) (<-chan issues.Issue, error) {
		issue, err := a.issues.FollowIssue(ctx, v, org.ID, req.Number)
		return issue, failIssue(err)
	}, func(issue issues.Issue) (issuesapi.GetIssueResponseObject, bool, error) {
		tag := issueTag(issue)
		if matches(req.Params.IfNoneMatch, tag) {
			return issuesapi.GetIssue304Response{Headers: issuesapi.GetIssue304ResponseHeaders{ETag: tag}}, true, nil
		}
		return issuesapi.GetIssue200JSONResponse{Body: issueOf(issue), Headers: issuesapi.GetIssue200ResponseHeaders{ETag: tag}}, false, nil
	})
}

// UpdateIssue changes the fields the merge patch names.
func (a api) UpdateIssue(ctx context.Context, req issuesapi.UpdateIssueRequestObject) (issuesapi.UpdateIssueResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	version, err := issueMatch(req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	p, err := issuePatch(*req.Body)
	if err != nil {
		return nil, fail(err, "issue")
	}
	p.Version = version
	updatedIssue, err := a.issues.Update(ctx, v, org.ID, req.Number, p)
	if err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.UpdateIssue200JSONResponse{Body: issueOf(updatedIssue), Headers: issuesapi.UpdateIssue200ResponseHeaders{ETag: issueTag(updatedIssue)}}, nil
}

// issuePatch is the domain's patch of a merge patch: null clears an assignee, a repository or an epic. It refuses statusOrigin,
// which only Cobranch sets.
func issuePatch(b issuesapi.IssuePatch) (issues.Patch, error) {
	p := issues.Patch{Title: b.Title, Description: b.Description}
	if b.StatusOrigin != nil {
		return p, issues.ErrSetStatusOrigin
	}
	if b.Status != nil {
		s := issues.Status(*b.Status)
		p.Status = &s
	}
	if b.Priority != nil {
		priority, err := issues.ParsePriority(string(*b.Priority))
		if err != nil {
			return p, fmt.Errorf("reading the priority: %w", err)
		}
		p.Priority = &priority
	}
	if b.Estimate != nil {
		estimate, err := issues.ParseEstimate(string(*b.Estimate))
		if err != nil {
			return p, fmt.Errorf("reading the estimate: %w", err)
		}
		p.Estimate = &estimate
	}
	p.AssigneeID, p.RepositoryID, p.LabelIDs = idOrClear(b.AssigneeID), idOrClear(b.RepositoryID), b.LabelIDs
	var err error
	p.EpicNumber, err = epicOrClear(b.EpicNumber)
	return p, err
}

// epicOrClear is the number of the epic a merge patch's field names, 0 for null, or nil when it is left out.
func epicOrClear(field nullable.Nullable[int]) (*int, error) {
	number := 0
	switch {
	case !field.IsSpecified():
		return nil, nil
	case field.IsNull():
		return &number, nil
	}
	if number = field.MustGet(); number < 1 {
		return nil, issues.ErrInvalidEpic
	}
	return &number, nil
}

// idOrClear is the ID a merge patch's field names, uuid.Nil for null, or nil when it is left out.
func idOrClear(field nullable.Nullable[uuid.UUID]) *uuid.UUID {
	switch {
	case !field.IsSpecified():
		return nil
	case field.IsNull():
		return &uuid.Nil
	}
	id := field.MustGet()
	return &id
}

// DeleteIssue deletes one of the organization's issues.
func (a api) DeleteIssue(ctx context.Context, req issuesapi.DeleteIssueRequestObject) (issuesapi.DeleteIssueResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	version, err := issueMatch(req.Params.IfMatch)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	if err := a.issues.Delete(ctx, v, org.ID, req.Number, version); err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.DeleteIssue204Response{}, nil
}

// ListIssueActivity lists what happened to one of the organization's issues, or 304 while the caller holds that list,
// after waiting for more to happen as wait asks: deprecated for ListIssueTimeline.
func (a api) ListIssueActivity(ctx context.Context, req issuesapi.ListIssueActivityRequestObject) (issuesapi.ListIssueActivityResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) ([]issues.Event, error) {
		events, err := a.issues.Activity(ctx, v, org.ID, req.Number)
		return events, failIssue(err)
	}, func(ctx context.Context) (<-chan []issues.Event, error) {
		events, err := a.issues.FollowActivity(ctx, v, org.ID, req.Number)
		return events, failIssue(err)
	}, func(events []issues.Event) (issuesapi.ListIssueActivityResponseObject, bool, error) {
		deprecation, sunset := chatListsDeprecation, chatListsSunset
		out := issuesapi.ListIssueActivity200JSONResponse{Headers: issuesapi.ListIssueActivity200ResponseHeaders{Deprecation: &deprecation, Sunset: &sunset}}
		out.Body.Events = mapAll(events, issueEvent)
		return listAnswer("issue activity", out.Body, req.Params.IfNoneMatch,
			func(etag string) issuesapi.ListIssueActivityResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) issuesapi.ListIssueActivityResponseObject {
				return issuesapi.ListIssueActivity304Response{Headers: issuesapi.ListIssueActivity304ResponseHeaders{ETag: etag, Deprecation: &deprecation, Sunset: &sunset}}
			})
	})
}

func issueEvent(e issues.Event) issuesapi.IssueEvent {
	out := issuesapi.IssueEvent{Id: e.ID, Kind: e.Kind, At: e.At.UTC(), Changes: mapAll(e.Changes, issueChange), App: appOf(e.App)}
	if e.Actor != nil {
		out.Actor = &commonapi.Principal{Id: e.Actor.ID, DisplayName: e.Actor.DisplayName, Username: optional(e.Actor.Username)}
	}
	if e.StatusOrigin != "" {
		origin := commonapi.IssueStatusOrigin(e.StatusOrigin)
		out.StatusOrigin = &origin
	}
	if c := e.Cause; c != nil {
		out.Cause = &commonapi.IssueEventCause{Event: commonapi.IssueEventCauseEvent(c.Event)}
		if c.Branch != "" {
			out.Cause.Repository, out.Cause.Branch = &c.RepositorySlug, &c.Branch
		}
		if c.Issue != nil {
			identifier := c.Issue.Identifier()
			out.Cause.Issue = &identifier
		}
	}
	if b := e.Branch; b != nil {
		out.Branch = &commonapi.IssueEventBranch{Origin: commonapi.LinkOrigin(b.Origin), Verb: optionalVerb(b.Verb), PreviousVerb: optionalVerb(b.PreviousVerb)}
		if b.Name != "" {
			out.Branch.Repository, out.Branch.Name = &b.RepositorySlug, &b.Name
		}
	}
	if t := e.Task; t != nil {
		out.Task = &commonapi.IssueEventTask{Number: t.Number}
		if t.Branch != "" {
			out.Task.Branch = &t.Branch
		}
	}
	if d := e.Drive; d != nil {
		out.Drive = &commonapi.IssueEventDrive{AgentName: d.AgentName, Needs: unlessZero(commonapi.DriveNeed(d.Needs)), Plan: unlessZero(d.PlanNumber)}
	}
	if r := e.Relation; r != nil {
		out.Relation = &commonapi.IssueEventRelation{Kind: commonapi.IssueRelationKind(r.Kind), Number: r.Issue.Number, Identifier: r.Issue.Identifier(), Deleted: r.IssueDeleted}
	}
	if e.Artifact != nil {
		out.Artifact = &commonapi.IssueEventArtifact{Id: e.Artifact.ID, Title: optional(e.Artifact.Title)}
	}
	return out
}

func issueChange(c issues.Change) commonapi.IssueChange {
	out := commonapi.IssueChange{Field: commonapi.IssueChangeField(c.Field)}
	if c.From != "" {
		out.From = &c.From
	}
	if c.To != "" {
		out.To = &c.To
	}
	return out
}

// ListIssueBranches lists the branches linked to one of the organization's issues, or 304 while the caller holds that
// list, after waiting for it to change as wait asks.
func (a api) ListIssueBranches(ctx context.Context, req issuesapi.ListIssueBranchesRequestObject) (issuesapi.ListIssueBranchesResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) ([]issues.LinkedBranch, error) {
		branches, err := a.issues.Branches(ctx, v, org.ID, req.Number)
		return branches, failIssue(err)
	}, func(ctx context.Context) (<-chan []issues.LinkedBranch, error) {
		branches, err := a.issues.FollowBranches(ctx, v, org.ID, req.Number)
		return branches, failIssue(err)
	}, func(branches []issues.LinkedBranch) (issuesapi.ListIssueBranchesResponseObject, bool, error) {
		out := issuesapi.ListIssueBranches200JSONResponse{}
		out.Body.Branches = mapAll(branches, issueBranch)
		return listAnswer("issue branches", out.Body, req.Params.IfNoneMatch,
			func(etag string) issuesapi.ListIssueBranchesResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) issuesapi.ListIssueBranchesResponseObject {
				return issuesapi.ListIssueBranches304Response{Headers: issuesapi.ListIssueBranches304ResponseHeaders{ETag: etag}}
			})
	})
}

// issueBranchSummary is a branch of an issue as the issue shows it.
func issueBranchSummary(b issues.BranchSummary) commonapi.IssueBranchSummary {
	out := commonapi.IssueBranchSummary{Number: int32(b.Number), Name: b.Name, Status: optionalStatus(b.Status), Deleted: b.Deleted, Stage: commonapi.BranchStage(b.Stage), Stops: branchStops(b.Stops)}
	out.Repository.Id, out.Repository.Slug = b.Repository.ID, b.Repository.Slug
	return out
}

func issueBranch(b issues.LinkedBranch) issuesapi.IssueBranch {
	return issuesapi.IssueBranch{Number: int32(b.Number), Repository: commonapi.IssueRepository{Id: b.Repository.ID, Slug: b.Repository.Slug, Name: b.Repository.Name}, Name: b.Name,
		Head: b.Head, Status: optionalStatus(b.Status), Deleted: b.Deleted, Stage: commonapi.BranchStage(b.Stage), Stops: branchStops(b.Stops), Verb: commonapi.LinkVerb(b.Verb),
		LinkOrigin: commonapi.LinkOrigin(b.LinkOrigin), VerbOrigin: commonapi.VerbOrigin(b.VerbOrigin), LinkedAt: b.LinkedAt.UTC()}
}

// optionalStatus is a linked branch's status as the API shows it: nil until a push works it out.
func optionalStatus(status string) *commonapi.BranchStatus {
	if status == "" {
		return nil
	}
	return new(commonapi.BranchStatus(status))
}

// optionalVerb is a verb as the API shows it: nil for none.
func optionalVerb(v issues.Verb) *commonapi.LinkVerb {
	if v == "" {
		return nil
	}
	verb := commonapi.LinkVerb(v)
	return &verb
}

// branchIssue is a branch's link as the API shows it.
func branchIssue(l issues.Link) commonapi.BranchIssue {
	return commonapi.BranchIssue{Number: l.Issue.Number, Identifier: l.Issue.Identifier(), Title: l.Issue.Title, Status: commonapi.IssueStatus(l.Issue.Status),
		Priority: commonapi.IssuePriority(l.Issue.Priority.String()), Verb: commonapi.LinkVerb(l.Verb), LinkOrigin: commonapi.LinkOrigin(l.LinkOrigin),
		VerbOrigin: commonapi.VerbOrigin(l.VerbOrigin)}
}

// ListBranchIssues lists the issues one of the repository's live branches works on, or 304 while the caller holds
// that list, after waiting for it to change as wait asks.
func (a api) ListBranchIssues(ctx context.Context, req issuesapi.ListBranchIssuesRequestObject) (issuesapi.ListBranchIssuesResponseObject, error) {
	v, repo, waits, err := a.codeList(ctx, req.Org, req.Repo, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	if _, err := a.code.Branch(ctx, v, repo.ID, req.BranchName); err != nil {
		return nil, fail(err, "branch")
	}
	return readList(ctx, waits, func(ctx context.Context) ([]issues.Link, error) {
		links, err := a.issues.OfBranch(ctx, v, repo.OrgID, repo.ID, req.BranchName)
		return links, failIssue(err)
	}, func(ctx context.Context) (<-chan []issues.Link, error) {
		links, err := a.issues.FollowBranchLinks(ctx, v, repo.OrgID, repo.ID, req.BranchName)
		return links, failIssue(err)
	}, func(links []issues.Link) (issuesapi.ListBranchIssuesResponseObject, bool, error) {
		out := issuesapi.ListBranchIssues200JSONResponse{}
		out.Body.Issues = mapAll(links, branchIssue)
		return listAnswer("branch issues", out.Body, req.Params.IfNoneMatch,
			func(etag string) issuesapi.ListBranchIssuesResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) issuesapi.ListBranchIssuesResponseObject {
				return issuesapi.ListBranchIssues304Response{Headers: issuesapi.ListBranchIssues304ResponseHeaders{ETag: etag}}
			})
	})
}

// LinkBranch links one of the repository's live branches to one of the organization's issues by hand, or sets the
// verb of its link.
func (a api) LinkBranch(ctx context.Context, req issuesapi.LinkBranchRequestObject) (issuesapi.LinkBranchResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	var verb issues.Verb
	if req.Body != nil && req.Body.Verb != nil {
		verb = issues.Verb(*req.Body.Verb)
	}
	repo, err := a.codeRepo(ctx, v, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	link, err := a.issues.Link(ctx, v, repo.OrgID, repo.ID, req.BranchName, req.Number, verb)
	if err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.LinkBranch200JSONResponse(branchIssue(link)), nil
}

// UnlinkBranch unlinks one of the repository's live branches from one of the organization's issues by hand.
func (a api) UnlinkBranch(ctx context.Context, req issuesapi.UnlinkBranchRequestObject) (issuesapi.UnlinkBranchResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	repo, err := a.codeRepo(ctx, v, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	if err := a.issues.Unlink(ctx, v, repo.OrgID, repo.ID, req.BranchName, req.Number); err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.UnlinkBranch204Response{}, nil
}

// ListIssueRelations lists the relations of one of the organization's issues, or 304 while the caller holds that list,
// after waiting for it to change as wait asks.
func (a api) ListIssueRelations(ctx context.Context, req issuesapi.ListIssueRelationsRequestObject) (issuesapi.ListIssueRelationsResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) ([]issues.Relation, error) {
		relations, err := a.issues.Relations(ctx, v, org.ID, req.Number)
		return relations, failIssue(err)
	}, func(ctx context.Context) (<-chan []issues.Relation, error) {
		relations, err := a.issues.FollowRelations(ctx, v, org.ID, req.Number)
		return relations, failIssue(err)
	}, func(relations []issues.Relation) (issuesapi.ListIssueRelationsResponseObject, bool, error) {
		out := issuesapi.ListIssueRelations200JSONResponse{}
		out.Body.Relations = mapAll(relations, issueRelation)
		return listAnswer("issue relations", out.Body, req.Params.IfNoneMatch,
			func(etag string) issuesapi.ListIssueRelationsResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) issuesapi.ListIssueRelationsResponseObject {
				return issuesapi.ListIssueRelations304Response{Headers: issuesapi.ListIssueRelations304ResponseHeaders{ETag: etag}}
			})
	})
}

// relatedIssue is an issue that something else names, as the API shows it.
func relatedIssue(i issues.RelatedIssue) commonapi.RelatedIssue {
	return commonapi.RelatedIssue{Number: i.Number, Identifier: i.Identifier(), Title: i.Title, Status: commonapi.IssueStatus(i.Status)}
}

// issueRelation is one of an issue's relations as the API shows it.
func issueRelation(r issues.Relation) issuesapi.IssueRelation {
	out := issuesapi.IssueRelation{Kind: commonapi.IssueRelationKind(r.Kind), CreatedAt: r.CreatedAt.UTC(), Issue: relatedIssue(r.Issue)}
	if r.CreatedBy != nil {
		out.CreatedBy = &commonapi.Principal{Id: r.CreatedBy.ID, DisplayName: r.CreatedBy.DisplayName, Username: optional(r.CreatedBy.Username)}
	}
	return out
}

// AddIssueRelation relates one of the organization's issues to another.
func (a api) AddIssueRelation(ctx context.Context, req issuesapi.AddIssueRelationRequestObject) (issuesapi.AddIssueRelationResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	rel, err := a.issues.Relate(ctx, v, org.ID, req.Number, issues.RelationKind(req.Kind), req.Other)
	if err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.AddIssueRelation200JSONResponse(issueRelation(rel)), nil
}

// RemoveIssueRelation removes the relation one of the organization's issues has to another.
func (a api) RemoveIssueRelation(ctx context.Context, req issuesapi.RemoveIssueRelationRequestObject) (issuesapi.RemoveIssueRelationResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	if err := a.issues.Unrelate(ctx, v, org.ID, req.Number, issues.RelationKind(req.Kind), req.Other); err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.RemoveIssueRelation204Response{}, nil
}

// PlaceIssueInEpic places an issue in the order of the epic it is in.
func (a api) PlaceIssueInEpic(ctx context.Context, req issuesapi.PlaceIssueInEpicRequestObject) (issuesapi.PlaceIssueInEpicResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	place := issues.Place{BeforeNumber: deref(req.Body.BeforeNumber), AfterNumber: deref(req.Body.AfterNumber)}
	if err := a.issues.Place(ctx, v, org.ID, req.Number, req.Other, place); err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.PlaceIssueInEpic204Response{}, nil
}

// GetIssueAccess answers whom an issue is shared with.
func (a api) GetIssueAccess(ctx context.Context, req issuesapi.GetIssueAccessRequestObject) (issuesapi.GetIssueAccessResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) ([]issues.Grant, error) {
		grants, err := a.issues.Access(ctx, v, org.ID, req.Number)
		return grants, failIssue(err)
	}, func(ctx context.Context) (<-chan []issues.Grant, error) {
		grants, err := a.issues.FollowAccess(ctx, v, org.ID, req.Number)
		return grants, failIssue(err)
	}, func(grants []issues.Grant) (issuesapi.GetIssueAccessResponseObject, bool, error) {
		out := issuesapi.GetIssueAccess200JSONResponse{Body: issuesapi.IssueAccess{Grants: nonNil(mapAll(grants, issueGrant))}}
		return listAnswer("issue access", out.Body, req.Params.IfNoneMatch,
			func(etag string) issuesapi.GetIssueAccessResponseObject { out.Headers.ETag = etag; return out },
			func(etag string) issuesapi.GetIssueAccessResponseObject {
				return issuesapi.GetIssueAccess304Response{Headers: issuesapi.GetIssueAccess304ResponseHeaders{ETag: etag}}
			})
	})
}

// issueGrant is a role on an issue as the API shows it.
func issueGrant(g issues.Grant) issuesapi.IssueGrant {
	return issuesapi.IssueGrant{PrincipalID: g.Principal.ID, Kind: issuesapi.IssueGrantKind(g.Principal.Kind), DisplayName: g.Principal.DisplayName,
		Username: optional(g.Principal.Username), Role: issuesapi.IssueRole(g.Role)}
}

// ShareIssue gives a principal a role on an issue alone.
func (a api) ShareIssue(ctx context.Context, req issuesapi.ShareIssueRequestObject) (issuesapi.ShareIssueResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	if err := a.issues.Share(ctx, v, org.ID, req.Number, req.Body.PrincipalID, issues.Role(req.Body.Role)); err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.ShareIssue204Response{}, nil
}

// UnshareIssue takes the role a principal holds on an issue itself.
func (a api) UnshareIssue(ctx context.Context, req issuesapi.UnshareIssueRequestObject) (issuesapi.UnshareIssueResponseObject, error) {
	v, err := viewer(ctx)
	if err != nil {
		return nil, err
	}
	org, err := a.org(ctx, v, req.Org)
	if err != nil {
		return nil, err
	}
	if err := a.issues.Unshare(ctx, v, org.ID, req.Number, req.PrincipalID); err != nil {
		return nil, failIssue(err)
	}
	return issuesapi.UnshareIssue204Response{}, nil
}
