package rest

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/orgs"
)

// Drives is what the API needs of the issues' service to show and direct agents' work on issues.
type Drives interface {
	Drive(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) (issues.Drive, error)
	FollowDrive(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) (<-chan issues.Drive, error)
	PostPlan(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, body string) (issues.Drive, bool, error)
	WriteNotes(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int, body string) (issues.Drive, error)
	ApprovePlan(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number, planNumber int, body string) (issues.Drive, error)
	RequestPlanChanges(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number, planNumber int, body string) (issues.Drive, error)
	PauseDrive(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) (issues.Drive, error)
	ResumeDrive(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) (issues.Drive, error)
}

// unlessZero is v, or nil for a type's zero value.
func unlessZero[T comparable](v T) *T {
	var zero T
	if v == zero {
		return nil
	}
	return &v
}

// issuePrincipal is p as the API shows it; nil for nobody.
func issuePrincipal(p *issues.Principal) *Principal {
	if p == nil {
		return nil
	}
	return &Principal{Id: p.ID, DisplayName: p.DisplayName, Username: optional(p.Username)}
}

// issueDrive is an issue's live drive as the issue shows it; nil for none.
func issueDrive(d *issues.DriveSummary) *IssueDrive {
	if d == nil {
		return nil
	}
	return &IssueDrive{State: DriveState(d.State), Needs: unlessZero(DriveNeed(d.Needs)), Paused: d.Paused, WaitingPlan: unlessZero(d.WaitingPlanNumber)}
}

// driveOf is d as the API shows it.
func driveOf(d issues.Drive) Drive {
	out := Drive{Id: d.ID, Agent: *issuePrincipal(&d.Agent), AssignedBy: issuePrincipal(d.AssignedBy), State: DriveState(d.State), Needs: unlessZero(DriveNeed(d.Needs)),
		PausedAt: utc(d.PausedAt), PausedBy: issuePrincipal(d.PausedBy), EndedAt: utc(d.EndedAt), EndReason: unlessZero(DriveEndReason(d.EndReason)),
		ThreadID: optionalID(d.ThreadID), Plans: nonNil(mapAll(d.Plans, drivePlan)), SpentUSD: usd(d.Spent), CreatedAt: d.CreatedAt.UTC(), UpdatedAt: d.UpdatedAt.UTC(), Version: d.Version}
	if t := d.Task; t != nil {
		out.Task = &IssueTask{Number: t.Number, State: TaskState(t.State)}
	}
	if n := d.Notes; n != nil {
		out.Notes = &DriveNotes{ArtifactID: n.ArtifactID, TaskNumber: unlessZero(n.TaskNumber)}
	}
	return out
}

func drivePlan(p issues.Plan) DrivePlan {
	out := DrivePlan{Number: p.Number, State: DrivePlanState(p.State), MessageID: p.MessageID, ThreadID: p.ThreadID, Body: p.Body, TaskNumber: unlessZero(p.TaskNumber),
		PostedAt: p.PostedAt.UTC(), AnsweredBy: issuePrincipal(p.AnsweredBy), AnsweredAt: utc(p.AnsweredAt), ReplyID: optionalID(p.ReplyID)}
	if p.State == issues.PlanApproved {
		out.Answers = optional(p.Reply)
	} else {
		out.Request = optional(p.Reply)
	}
	return out
}

// taggedDrive is d as the API shows it, with its ETag, which digests how it reads: its task's state and its agent's name
// change without its version.
func taggedDrive(d issues.Drive) (Drive, string, error) {
	body := driveOf(d)
	tag, err := versionTag(d.Version, body)
	return body, tag, err
}

// failDrive maps the answers of an issue's drive, then failIssue's.
func failDrive(err error) error {
	switch {
	case errors.Is(err, issues.ErrDriveNotFound):
		return refuse(http.StatusNotFound, "drive.not_found", "No agent was assigned the issue.")
	case errors.Is(err, issues.ErrPlanNotFound):
		return refuse(http.StatusNotFound, "plan.not_found", "The issue's agent posted no plan of this number.")
	}
	return failIssue(err)
}

// GetIssueDrive answers the newest drive of one of the organization's issues, or 304 while the caller holds it, after
// waiting for it to change as wait asks.
func (a api) GetIssueDrive(ctx context.Context, req GetIssueDriveRequestObject) (GetIssueDriveResponseObject, error) {
	v, org, waits, err := a.orgList(ctx, req.Org, req.Params.WaitSeconds, req.Params.IfNoneMatch)
	if err != nil {
		return nil, err
	}
	return readList(ctx, waits, func(ctx context.Context) (issues.Drive, error) {
		d, err := a.issues.Drive(ctx, v, org.ID, req.Number)
		return d, failDrive(err)
	}, func(ctx context.Context) (<-chan issues.Drive, error) {
		d, err := a.issues.FollowDrive(ctx, v, org.ID, req.Number)
		return d, failDrive(err)
	}, func(d issues.Drive) (GetIssueDriveResponseObject, bool, error) {
		body, tag, err := taggedDrive(d)
		if err == nil && matches(req.Params.IfNoneMatch, tag) {
			return GetIssueDrive304Response{Headers: GetIssueDrive304ResponseHeaders{ETag: tag}}, true, nil
		}
		return GetIssueDrive200JSONResponse{Body: body, Headers: GetIssueDrive200ResponseHeaders{ETag: tag}}, false, err
	})
}

// directDrive has act change a drive of one of the organization at slug's issues for the viewer, and answers it with its
// ETag and the organization.
func (a api) directDrive(ctx context.Context, slug string, act func(v orgs.Viewer, orgID uuid.UUID) (issues.Drive, error)) (Drive, string, error) {
	v, err := viewer(ctx)
	if err != nil {
		return Drive{}, "", err
	}
	org, err := a.org(ctx, v, slug)
	if err != nil {
		return Drive{}, "", err
	}
	d, err := act(v, org.ID)
	if err != nil {
		return Drive{}, "", failDrive(err)
	}
	return taggedDrive(d)
}

// PostIssuePlan posts the plan of an issue's agent, for the task that plans.
func (a api) PostIssuePlan(ctx context.Context, req PostIssuePlanRequestObject) (PostIssuePlanResponseObject, error) {
	body, tag, err := a.directDrive(ctx, req.Org, func(v orgs.Viewer, orgID uuid.UUID) (issues.Drive, error) {
		d, _, err := a.issues.PostPlan(ctx, v, orgID, req.Number, req.Body.Body)
		if err != nil {
			return issues.Drive{}, fmt.Errorf("posting the plan: %w", err)
		}
		return d, nil
	})
	if err != nil {
		return nil, err
	}
	plan := body.Plans[len(body.Plans)-1]
	location := issueLocation(req.Org, req.Number) + "/chat/threads/" + plan.ThreadID.String() + "/messages/" + plan.MessageID.String()
	return PostIssuePlan201JSONResponse{Body: body, Headers: PostIssuePlan201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// WriteIssueNotes writes the notes of an issue's agent, for the task that works.
func (a api) WriteIssueNotes(ctx context.Context, req WriteIssueNotesRequestObject) (WriteIssueNotesResponseObject, error) {
	var location string
	body, tag, err := a.directDrive(ctx, req.Org, func(v orgs.Viewer, orgID uuid.UUID) (issues.Drive, error) {
		d, err := a.issues.WriteNotes(ctx, v, orgID, req.Number, req.Body.Body)
		if err != nil {
			return issues.Drive{}, fmt.Errorf("writing the notes: %w", err)
		}
		location = versionLocation(req.Org, d.Notes.ArtifactID, d.Notes.Head)
		return d, nil
	})
	if err != nil {
		return nil, err
	}
	return WriteIssueNotes201JSONResponse{Body: body, Headers: WriteIssueNotes201ResponseHeaders{ETag: tag, Location: location}}, nil
}

// ApproveIssuePlan approves the plan an issue's agent waits on.
func (a api) ApproveIssuePlan(ctx context.Context, req ApproveIssuePlanRequestObject) (ApproveIssuePlanResponseObject, error) {
	body, tag, err := a.directDrive(ctx, req.Org, func(v orgs.Viewer, orgID uuid.UUID) (issues.Drive, error) {
		var answers string
		if req.Body != nil && req.Body.Body != nil {
			answers = *req.Body.Body
		}
		return a.issues.ApprovePlan(ctx, v, orgID, req.Number, req.Plan, answers)
	})
	if err != nil {
		return nil, err
	}
	return ApproveIssuePlan200JSONResponse{Body: body, Headers: ApproveIssuePlan200ResponseHeaders{ETag: tag}}, nil
}

// RequestIssuePlanChanges asks for changes to the plan an issue's agent waits on.
func (a api) RequestIssuePlanChanges(ctx context.Context, req RequestIssuePlanChangesRequestObject) (RequestIssuePlanChangesResponseObject, error) {
	body, tag, err := a.directDrive(ctx, req.Org, func(v orgs.Viewer, orgID uuid.UUID) (issues.Drive, error) {
		return a.issues.RequestPlanChanges(ctx, v, orgID, req.Number, req.Plan, req.Body.Body)
	})
	if err != nil {
		return nil, err
	}
	return RequestIssuePlanChanges200JSONResponse{Body: body, Headers: RequestIssuePlanChanges200ResponseHeaders{ETag: tag}}, nil
}

// PauseIssueDrive pauses an issue's drive.
func (a api) PauseIssueDrive(ctx context.Context, req PauseIssueDriveRequestObject) (PauseIssueDriveResponseObject, error) {
	body, tag, err := a.directDrive(ctx, req.Org, func(v orgs.Viewer, orgID uuid.UUID) (issues.Drive, error) {
		return a.issues.PauseDrive(ctx, v, orgID, req.Number)
	})
	if err != nil {
		return nil, err
	}
	return PauseIssueDrive200JSONResponse{Body: body, Headers: PauseIssueDrive200ResponseHeaders{ETag: tag}}, nil
}

// ResumeIssueDrive resumes an issue's drive that is paused or stopped.
func (a api) ResumeIssueDrive(ctx context.Context, req ResumeIssueDriveRequestObject) (ResumeIssueDriveResponseObject, error) {
	body, tag, err := a.directDrive(ctx, req.Org, func(v orgs.Viewer, orgID uuid.UUID) (issues.Drive, error) {
		return a.issues.ResumeDrive(ctx, v, orgID, req.Number)
	})
	if err != nil {
		return nil, err
	}
	return ResumeIssueDrive200JSONResponse{Body: body, Headers: ResumeIssueDrive200ResponseHeaders{ETag: tag}}, nil
}
