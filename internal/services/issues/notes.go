package issues

import (
	"context"
	"errors"
	"fmt"
	"unicode/utf8"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/artifacts"
	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/chats"
	"cobranch.dev/internal/services/orgs"
)

// ToolWriteNotes is Cobranch's tool that writes an agent's notes, which the instructions of a drive's tasks name.
const ToolWriteNotes = "write_issue_notes"

// MaxNotes is the most characters an agent's notes hold: a short page, which its next task's instructions quote whole.
const MaxNotes = maxQuoted

// Notes are the short page an agent keeps of its work in a drive: what it did, what it decided and what is next. They
// are an artifact on the issue, which people read there and may change, with a version for each time the agent wrote
// them.
type Notes struct {
	ArtifactID uuid.UUID
	// Head is the newest version's number, and Body what it says: no more than its first MaxNotes+1 characters, which tell
	// a page that a person made longer.
	Head int32
	Body string
	// Attached tells that they are on the issue, which a person may take them off.
	Attached bool
	// TaskNumber is the drive's last task that wrote them; 0 once it is gone.
	TaskNumber int64
}

// NotesStore is what the database keeps of drives' notes.
type NotesStore interface {
	// SaveNotes writes page as the notes of d, the drive of issue, for actor: the next version of the artifact that holds
	// them, or for a drive without one, or whose was deleted, page itself. It puts either on the issue, open to its
	// readers, unless it is there. It writes them whoever holds the artifact by now. ErrDriveChanged when the drive is at
	// another version now, or ended, and a *limits.ExceededError when it brings the organization's artifacts over limit
	// bytes (0 caps nothing).
	SaveNotes(ctx context.Context, actor uuid.UUID, issue Issue, d Drive, page artifacts.NewArtifact, limit int64) error
}

// WriteNotes writes body as the notes of the drive of one of the organization's issues, over those before it, for v, the
// drive's agent, by its newest task alone, and answers the drive. It takes issues.write on the issue. Writing the notes
// the task wrote last again changes nothing while they are on the issue.
func (s *Service) WriteNotes(ctx context.Context, v Viewer, orgID uuid.UUID, number int, body string) (Drive, error) {
	ctx, span := tracer.Start(ctx, "issues.Service.WriteNotes", onIssue(orgID, number))
	defer span.End()
	d, err := s.writeNotes(ctx, v, orgID, number, body)
	return d, recordFailure(span, "writing the agent's notes", err)
}

func (s *Service) writeNotes(ctx context.Context, v Viewer, orgID uuid.UUID, number int, body string) (Drive, error) {
	issue, d, err := s.ownDrive(ctx, v, orgID, number)
	if err != nil {
		return Drive{}, err
	}
	if err := chats.ValidateBody(body); err != nil {
		return Drive{}, err //nolint:wrapcheck // a validation error is the caller's answer as it is
	}
	if s.files == nil {
		return Drive{}, artifacts.ErrFilesUnavailable
	}
	if utf8.RuneCountInString(body) > MaxNotes {
		return Drive{}, &orgs.ValidationError{Field: "body", Code: "notes.too_long", Message: fmt.Sprintf("notes are a short page, of at most %d characters", MaxNotes)}
	}
	if n := d.Notes; n != nil && n.Attached && n.Body == body && n.TaskNumber == d.Task.Number {
		return d, nil
	}
	page, limit, err := s.files.Draft(ctx, v, orgID, artifacts.Input{Title: d.Agent.DisplayName + "'s notes on " + issue.Identifier(),
		Kind: artifacts.KindDocument, MediaType: artifacts.MediaMarkdown, Body: body})
	if err != nil {
		return Drive{}, fmt.Errorf("drafting the notes: %w", err)
	}
	if err := s.store.SaveNotes(ctx, v.ID, issue, d, page, limit); err != nil {
		return Drive{}, wrap("saving the notes", err)
	}
	now, err := s.afterChange(ctx, v, d)
	if err == nil && now.Notes == nil { // a person deleted them since
		return Drive{}, ErrDriveChanged
	}
	return now, err
}

// ownDrive finds one of the organization's issues and its live drive for v, the drive's agent, whose newest task makes
// the request and holds issues.write on the issue. Nobody else posts the drive's plans or writes its notes.
func (s *Service) ownDrive(ctx context.Context, v Viewer, orgID uuid.UUID, number int) (Issue, Drive, error) {
	issue, _, err := s.allowed(ctx, v, orgID, number, PermWrite)
	if err != nil {
		return Issue{}, Drive{}, err
	}
	d, err := s.store.Drive(ctx, issue.ID)
	taskID, works := auth.WorkingTask(ctx, v.ID)
	switch {
	case err != nil && !errors.Is(err, ErrDriveNotFound):
		return Issue{}, Drive{}, wrap("reading the drive", err)
	case err != nil, !works, d.TaskID != taskID:
		return Issue{}, Drive{}, fmt.Errorf("%w: only the task that an issue's assignment gave its agent posts a plan or writes notes", auth.ErrForbidden)
	case d.State == DriveEnded:
		return Issue{}, Drive{}, ErrDriveEnded
	case d.PausedAt != nil:
		return Issue{}, Drive{}, ErrDrivePaused
	}
	return issue, d, nil
}
