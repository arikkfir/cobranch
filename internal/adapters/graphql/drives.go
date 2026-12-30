package graphql

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"

	"cobranch.dev/internal/adapters/graphql/models"
	"cobranch.dev/internal/services/issues"
)

// Drives is what the API needs of the issues' service to show and direct agents' work on issues. An agent posts its plan
// and writes its notes through the REST API, which its tools call.
type Drives interface {
	Drive(ctx context.Context, v issues.Viewer, orgID uuid.UUID, number int) (issues.Drive, error)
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

func driveState(s issues.DriveState) models.DriveState {
	return models.DriveState(strings.ToUpper(string(s)))
}

// driveNeed is the schema's need for n, which it names in capitals; nil for none.
func driveNeed(n issues.DriveNeed) *models.DriveNeed {
	return unlessZero(models.DriveNeed(strings.ToUpper(string(n))))
}

// unlessNil is id as the schema writes it; nil for uuid.Nil.
func unlessNil(id uuid.UUID) *string {
	if id == uuid.Nil {
		return nil
	}
	return new(id.String())
}

// issueDrive is an issue's live drive as the issue shows it; nil for none.
func issueDrive(d *issues.DriveSummary) *models.IssueDrive {
	if d == nil {
		return nil
	}
	return &models.IssueDrive{State: driveState(d.State), Needs: driveNeed(d.Needs), Paused: d.Paused, WaitingPlan: unlessZero(d.WaitingPlanNumber)}
}

// driveOf is d as the API shows it.
func driveOf(d issues.Drive) *models.Drive {
	out := &models.Drive{ID: d.ID.String(), Agent: issuePrincipal(&d.Agent), AssignedBy: issuePrincipal(d.AssignedBy), State: driveState(d.State), Needs: driveNeed(d.Needs),
		PausedAt: utc(d.PausedAt), PausedBy: issuePrincipal(d.PausedBy), EndedAt: utc(d.EndedAt), EndReason: unlessZero(models.DriveEndReason(strings.ToUpper(string(d.EndReason)))),
		ThreadID: unlessNil(d.ThreadID), Plans: mapAll(d.Plans, drivePlan), SpentUsd: d.Spent.String(), CreatedAt: d.CreatedAt.UTC(), UpdatedAt: d.UpdatedAt.UTC(), Version: int(d.Version)}
	if t := d.Task; t != nil {
		out.Task = &models.IssueTask{Number: int(t.Number), State: models.TaskState(strings.ToUpper(string(t.State)))}
	}
	if n := d.Notes; n != nil {
		out.Notes = &models.DriveNotes{ArtifactID: n.ArtifactID.String(), TaskNumber: unlessZero(int(n.TaskNumber))}
	}
	return out
}

func drivePlan(p issues.Plan) *models.DrivePlan {
	out := &models.DrivePlan{Number: p.Number, State: models.DrivePlanState(strings.ToUpper(string(p.State))), MessageID: p.MessageID.String(), ThreadID: p.ThreadID.String(),
		Body: p.Body, TaskNumber: unlessZero(int(p.TaskNumber)), PostedAt: p.PostedAt.UTC(), AnsweredBy: issuePrincipal(p.AnsweredBy), AnsweredAt: utc(p.AnsweredAt),
		ReplyID: unlessNil(p.ReplyID)}
	if p.State == issues.PlanApproved {
		out.Answers = optional(p.Reply)
	} else {
		out.Request = optional(p.Reply)
	}
	return out
}

// driveFail maps the answers of an issue's drive, then issueFail's.
func driveFail(ctx context.Context, err error, what string) error {
	switch {
	case errors.Is(err, issues.ErrDriveNotFound):
		return refuse(ctx, notFound, "drive.not_found", "no agent was assigned the issue")
	case errors.Is(err, issues.ErrPlanNotFound):
		return refuse(ctx, notFound, "plan.not_found", "the issue's agent posted no plan of this number")
	}
	return issueFail(ctx, err, what)
}

// directDrive has act change a drive of one of the organization's issues for the viewer, and answers it. what says what
// it does, for the errors.
func directDrive(ctx context.Context, organizationID, what string, act func(v issues.Viewer, orgID uuid.UUID) (issues.Drive, error)) (*models.Drive, error) {
	v, orgID, err := issueOrg(ctx, organizationID)
	if err != nil {
		return nil, err
	}
	d, err := act(v, orgID)
	if err != nil {
		return nil, driveFail(ctx, err, what)
	}
	return driveOf(d), nil
}
