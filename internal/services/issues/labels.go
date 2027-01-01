package issues

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/orgs"
)

// Color is a label's colour: one of eight, which the Console draws in the design system's tones, so that a label reads
// in both themes.
type Color string

// The eight colours.
const (
	ColorGray   Color = "gray"
	ColorRed    Color = "red"
	ColorOrange Color = "orange"
	ColorYellow Color = "yellow"
	ColorGreen  Color = "green"
	ColorTeal   Color = "teal"
	ColorBlue   Color = "blue"
	ColorPink   Color = "pink"
)

// Colors lists the colours.
var Colors = []Color{ColorGray, ColorRed, ColorOrange, ColorYellow, ColorGreen, ColorTeal, ColorBlue, ColorPink}

// BuiltInLabels are the labels a repository starts out with, which its people then change and delete as any other. They
// name no repository.
var BuiltInLabels = []LabelInput{
	{Name: "Bug", Color: ColorRed, Description: "Something is wrong, or does not work"},
	{Name: "Documentation", Color: ColorYellow, Description: "Pages, guides and comments"},
	{Name: "Enhancement", Color: ColorBlue, Description: "Something that is there, made better"},
	{Name: "Maintenance", Color: ColorGray, Description: "Upkeep that its users do not see"},
	{Name: "New feature", Color: ColorGreen, Description: "Something that could not be done before"},
	{Name: "Performance", Color: ColorOrange, Description: "Speed, and what it takes to run"},
	{Name: "Security", Color: ColorPink, Description: "A weakness, or a guard against one"},
	{Name: "Testing", Color: ColorTeal, Description: "Tests, and what runs them"},
}

// Label is one of a repository's labels, which its issues carry. Labels of one name in several repositories count as
// one where a list of an organization's issues filters or groups by them.
type Label struct {
	ID          uuid.UUID
	OrgID       uuid.UUID
	RepoID      uuid.UUID
	Name        string
	Color       Color
	Description string
	// IssueCount is how many issues carry it.
	IssueCount int
	CreatedAt  time.Time
	UpdatedAt  time.Time
	// Version counts its changes from 1: it is its ETag.
	Version int64
}

// IssueLabel is a label as an issue shows it.
type IssueLabel struct {
	ID    uuid.UUID
	Name  string
	Color Color
}

// LabelInput is what creates a label. A zero Color is gray.
type LabelInput struct {
	RepositoryID uuid.UUID
	Name         string
	Color        Color
	Description  string
}

// LabelPatch is what changes a label: each field that isn't nil.
type LabelPatch struct {
	Name        *string
	Color       *Color
	Description *string
	// Version is the version of the label the change was made from, which refuses one made meanwhile with
	// ErrLabelChanged; 0 changes whichever is there.
	Version int64
}

// LabelStore is what the database keeps of the labels of an organization's repositories. Each write is one transaction
// that acts for actor.
type LabelStore interface {
	// Labels lists the labels of the organization's repositories by name, or those of repoID's alone unless it is nil.
	// With issueScopeIDs, repositories and single issues, it lists only the labels of those repositories and of those
	// issues', and each counts only the issues of the scopes that carry it; nil is every one.
	Labels(ctx context.Context, orgID uuid.UUID, repoID *uuid.UUID, issueScopeIDs []uuid.UUID) ([]Label, error)
	// Label finds one of the labels that Labels lists, or ErrLabelNotFound.
	Label(ctx context.Context, orgID, labelID uuid.UUID, issueScopeIDs []uuid.UUID) (Label, error)
	// LabelsOf finds those of ids that are the repository's labels, by name.
	LabelsOf(ctx context.Context, orgID, repoID uuid.UUID, ids []uuid.UUID) ([]IssueLabel, error)
	// LabelsNamedAs finds the repository's labels that have the names of the labels ids, which may be another's, by name.
	LabelsNamedAs(ctx context.Context, orgID, repoID uuid.UUID, ids []uuid.UUID) ([]IssueLabel, error)
	// CreateLabel records the label and answers it as kept, or ErrLabelTaken when its repository has one of its name.
	CreateLabel(ctx context.Context, actor uuid.UUID, label Label) (Label, error)
	// UpdateLabel writes label's fields over the one at version, and counts a change on the issues that carry it when
	// its name or colour changes, or ErrLabelChanged, ErrLabelNotFound or ErrLabelTaken. It answers label's own count.
	UpdateLabel(ctx context.Context, actor uuid.UUID, label Label, version int64) (Label, error)
	// DeleteLabel deletes the label at version, which takes it off its issues and counts a change on them, or
	// ErrLabelChanged or ErrLabelNotFound.
	DeleteLabel(ctx context.Context, actor uuid.UUID, label Label, version int64) error
}

// The errors of labels.
var (
	// ErrLabelNotFound is a label that isn't of one of the organization's repositories, or that the viewer may not see.
	ErrLabelNotFound = errors.New("label not found")
	// ErrLabelChanged is a change or deletion that names a version of a label it no longer is.
	ErrLabelChanged = errors.New("the label changed since it was read")
	// ErrLabelTaken is a label named as another of its repository's is, whatever their case.
	ErrLabelTaken = errors.New("the repository has a label of that name")
)

// The longest label name and description, in characters, and the most labels an issue carries.
const (
	MaxLabelName        = 50
	MaxLabelDescription = 200
	MaxIssueLabels      = 20
)

// ValidateLabelName normalizes a label's name, or refuses it: 1 to 50 characters on one line, trimmed, without a comma,
// which separates the names in a request, and never ValueNone, which a filter reads as no label.
func ValidateLabelName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" || !utf8.ValidString(name) || utf8.RuneCountInString(name) > MaxLabelName || strings.ContainsAny(name, "\r\n,") || strings.EqualFold(name, ValueNone) {
		return name, &orgs.ValidationError{Field: "name", Code: "name.invalid",
			Message: "a label's name is 1 to 50 characters on one line, without a comma, and isn't none"}
	}
	return name, nil
}

// ValidateColor refuses a colour that isn't one of the eight.
func ValidateColor(c Color) error {
	if !slices.Contains(Colors, c) {
		return &orgs.ValidationError{Field: "color", Code: "color.invalid", Message: "gray, red, orange, yellow, green, teal, blue or pink"}
	}
	return nil
}

// ValidateLabelDescription refuses a description of more than 200 characters, or on more than one line.
func ValidateLabelDescription(d string) error {
	if !utf8.ValidString(d) || utf8.RuneCountInString(d) > MaxLabelDescription || strings.ContainsAny(d, "\r\n") {
		return &orgs.ValidationError{Field: "description", Code: "description.invalid", Message: "a label's description is at most 200 characters on one line"}
	}
	return nil
}

// Labels lists the labels of the organization's repositories by name, or those of repoID's alone unless it is nil. It
// takes issues.read, at the organization, on one of its repositories or on one of its issues, and lists the labels of the
// repositories where v reads an issue; each counts the issues v reads. A visitor lists none: they see the labels of the
// issues they read.
func (s *Service) Labels(ctx context.Context, v Viewer, orgID uuid.UUID, repoID *uuid.UUID) ([]Label, error) {
	ctx, span := tracer.Start(ctx, "issues.Service.Labels")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.organization.id", orgID.String()))
	if repoID != nil {
		span.SetAttributes(attribute.String("cobranch.repository.id", repoID.String()))
	}
	r, err := s.readsLabels(ctx, v, orgID)
	if err != nil {
		return nil, recordFailure(span, "listing the labels", err)
	}
	labels, err := s.labels.Labels(ctx, orgID, repoID, r.scopeIDs())
	if err != nil {
		return nil, recordFailure(span, "listing the labels", err)
	}
	return labels, nil
}

// Label finds one of the labels that Labels lists; it takes what Labels takes.
func (s *Service) Label(ctx context.Context, v Viewer, orgID, labelID uuid.UUID) (Label, error) {
	ctx, span := tracer.Start(ctx, "issues.Service.Label")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.organization.id", orgID.String()), attribute.String("cobranch.label.id", labelID.String()))
	r, err := s.readsLabels(ctx, v, orgID)
	if err != nil {
		return Label{}, recordFailure(span, "reading the label", err)
	}
	label, err := s.labels.Label(ctx, orgID, labelID, r.scopeIDs())
	if err != nil {
		return Label{}, recordFailure(span, "reading the label", err)
	}
	return label, nil
}

// readsLabels is which of the organization's issues v reads, when v reads the labels of their repositories: whoever
// reads an issue there does, but a visitor.
func (s *Service) readsLabels(ctx context.Context, v Viewer, orgID uuid.UUID) (reach, error) {
	r, err := s.reaches(ctx, v, orgID)
	if err != nil {
		return reach{}, err
	}
	visitor, err := s.visits(ctx, v, orgID)
	if err != nil {
		return reach{}, err
	}
	if visitor {
		return reach{}, fmt.Errorf("%w: a visitor lists no labels", auth.ErrForbidden)
	}
	return r, nil
}

// CreateLabel creates a label in one of the organization's repositories; it takes issues.write there, or at the
// organization, as creating an issue does: whoever labels an issue makes the label it lacks.
func (s *Service) CreateLabel(ctx context.Context, v Viewer, orgID uuid.UUID, in LabelInput) (Label, error) {
	ctx, span := tracer.Start(ctx, "issues.Service.CreateLabel")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.organization.id", orgID.String()), attribute.String("cobranch.repository.id", in.RepositoryID.String()))
	if err := s.placedReach(ctx, v, orgID, PermWrite); err != nil {
		return Label{}, recordFailure(span, "creating the label", err)
	}
	if in.Color == "" {
		in.Color = ColorGray
	}
	name, err := ValidateLabelName(in.Name)
	if err := errors.Join(err, ValidateColor(in.Color), ValidateLabelDescription(in.Description)); err != nil {
		return Label{}, err
	}
	repo, err := s.repository(ctx, v, orgID, in.RepositoryID, PermWrite)
	if err != nil {
		return Label{}, recordFailure(span, "creating the label", err)
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Label{}, fmt.Errorf("making an ID: %w", err)
	}
	now := s.now()
	label := Label{ID: id, OrgID: orgID, RepoID: repo.ID, Name: name, Color: in.Color, Description: in.Description, CreatedAt: now, UpdatedAt: now, Version: 1}
	storedLabel, err := s.labels.CreateLabel(ctx, v.ID, label)
	if err != nil {
		return Label{}, recordFailure(span, "creating the label", err)
	}
	return storedLabel, nil
}

// managedLabel finds the label for a change that takes issues.manage on its repository, or at the organization, counting
// the issues v reads: none for one who reads none there. It answers ErrLabelNotFound for a label v neither sees nor
// manages, and auth.ErrForbidden for one v only sees.
func (s *Service) managedLabel(ctx context.Context, v Viewer, orgID, labelID uuid.UUID) (Label, error) {
	g, err := s.sees(ctx, v, orgID)
	if err != nil {
		return Label{}, err
	}
	if err := lacking(!g.manageable.placed(), PermManage); err != nil {
		return Label{}, err
	}
	label, err := s.labels.Label(ctx, orgID, labelID, g.readable.scopeIDs())
	if errors.Is(err, ErrLabelNotFound) {
		label, err = s.labels.Label(ctx, orgID, labelID, g.manageable.scopeIDs())
		label.IssueCount = 0
	}
	if err != nil {
		return Label{}, wrap("finding the label", err)
	}
	if !g.manageable.coversRepository(label.RepoID) {
		return Label{}, fmt.Errorf("%w: %s on the label's repository", auth.ErrForbidden, PermManage)
	}
	return label, nil
}

// UpdateLabel changes the fields p names of a label; it takes issues.manage on its repository, or at the organization. A change that names a version the label no longer is gets ErrLabelChanged; one that changes nothing
// changes nothing. The label answered counts the issues v reads.
func (s *Service) UpdateLabel(ctx context.Context, v Viewer, orgID, labelID uuid.UUID, p LabelPatch) (Label, error) {
	ctx, span := tracer.Start(ctx, "issues.Service.UpdateLabel")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.organization.id", orgID.String()), attribute.String("cobranch.label.id", labelID.String()))
	cur, err := s.managedLabel(ctx, v, orgID, labelID)
	if err != nil {
		return Label{}, recordFailure(span, "changing the label", err)
	}
	if p.Version < 0 || Stale(p.Version, cur.Version) {
		return Label{}, ErrLabelChanged
	}
	next, err := patchLabel(cur, p)
	if err != nil {
		return Label{}, err
	}
	if next == cur {
		return cur, nil
	}
	label, err := s.labels.UpdateLabel(ctx, v.ID, next, cur.Version)
	if err != nil {
		return Label{}, recordFailure(span, "changing the label", err)
	}
	return label, nil
}

// patchLabel is cur with p's fields, validated.
func patchLabel(cur Label, p LabelPatch) (Label, error) {
	next := cur
	var errs []error
	if p.Name != nil {
		name, err := ValidateLabelName(*p.Name)
		next.Name, errs = name, append(errs, err)
	}
	if p.Color != nil {
		next.Color, errs = *p.Color, append(errs, ValidateColor(*p.Color))
	}
	if p.Description != nil {
		next.Description, errs = *p.Description, append(errs, ValidateLabelDescription(*p.Description))
	}
	if err := errors.Join(errs...); err != nil {
		return Label{}, err
	}
	return next, nil
}

// DeleteLabel deletes a label, which takes it off its issues; it takes what UpdateLabel takes. A deletion that names a
// version the label no longer is gets ErrLabelChanged.
func (s *Service) DeleteLabel(ctx context.Context, v Viewer, orgID, labelID uuid.UUID, version int64) error {
	ctx, span := tracer.Start(ctx, "issues.Service.DeleteLabel")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.organization.id", orgID.String()), attribute.String("cobranch.label.id", labelID.String()))
	label, err := s.managedLabel(ctx, v, orgID, labelID)
	if err != nil {
		return recordFailure(span, "deleting the label", err)
	}
	if version < 0 || Stale(version, label.Version) {
		return ErrLabelChanged
	}
	if err := s.labels.DeleteLabel(ctx, v.ID, label, label.Version); err != nil {
		return recordFailure(span, "deleting the label", err)
	}
	return nil
}

// issueLabels are the repository's labels ids names, by name, for an issue there to carry; a repeated one counts once,
// and one that isn't the repository's, or more than 20, is a *orgs.ValidationError.
func (s *Service) issueLabels(ctx context.Context, orgID, repoID uuid.UUID, ids []uuid.UUID) ([]IssueLabel, error) {
	ids = distinct(ids)
	if len(ids) == 0 {
		return nil, nil
	}
	if len(ids) > MaxIssueLabels {
		return nil, &orgs.ValidationError{Field: "labelIDs", Code: "labels.invalid", Message: "an issue carries at most 20 labels"}
	}
	labels, err := s.labels.LabelsOf(ctx, orgID, repoID, ids)
	if err != nil {
		return nil, fmt.Errorf("finding the labels: %w", err)
	}
	if len(labels) != len(ids) {
		return nil, &orgs.ValidationError{Field: "labelIDs", Code: "labels.invalid", Message: "not labels of the issue's repository"}
	}
	return labels, nil
}

// relabel is next carrying the labels ids names, and its change. For nil, next carries what it did; in another
// repository, those of that repository's labels that have the same names.
func (s *Service) relabel(ctx context.Context, cur, next Issue, changes []Change, ids *[]uuid.UUID) (Issue, []Change, error) {
	var err error
	switch {
	case ids != nil:
		next.Labels, err = s.issueLabels(ctx, cur.OrgID, next.Repository.ID, *ids)
	case next.Repository.ID != cur.Repository.ID && len(cur.Labels) > 0:
		next.Labels, err = s.labels.LabelsNamedAs(ctx, cur.OrgID, next.Repository.ID, labelIDs(cur.Labels))
		err = wrap("finding the labels of the repository it moves to", err)
	}
	if err != nil {
		return Issue{}, nil, err
	}
	return next, changed(changes, "labels", labelNames(cur.Labels), labelNames(next.Labels)), nil
}

// labelIDs are the labels' IDs.
func labelIDs(labels []IssueLabel) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(labels))
	for _, l := range labels {
		ids = append(ids, l.ID)
	}
	return ids
}

// labelNames are the labels' names as a change shows them: by name, comma-separated.
func labelNames(labels []IssueLabel) string {
	names := make([]string, 0, len(labels))
	for _, l := range labels {
		names = append(names, l.Name)
	}
	return strings.Join(names, ", ")
}

// distinct are ids in order, each once.
func distinct(ids []uuid.UUID) []uuid.UUID {
	return slices.Compact(slices.SortedFunc(slices.Values(ids), func(a, b uuid.UUID) int { return strings.Compare(a.String(), b.String()) }))
}
