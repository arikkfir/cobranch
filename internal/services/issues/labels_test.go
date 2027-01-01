package issues_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/auth"
	"cobranch.dev/internal/services/issues"
	"cobranch.dev/internal/services/orgs"
)

func ptr[T any](v T) *T { return &v }

// label creates a label of website's as Olivia, Acme's Owner.
func (f *fixture) label(t *testing.T, name string, color issues.Color) issues.Label {
	t.Helper()
	return f.labelIn(t, f.website.ID, name, color)
}

// labelIn creates a label of the repository's as Olivia, Acme's Owner.
func (f *fixture) labelIn(t *testing.T, repoID uuid.UUID, name string, color issues.Color) issues.Label {
	t.Helper()
	l, err := f.service.CreateLabel(context.Background(), f.olivia, f.acme.ID, issues.LabelInput{RepositoryID: repoID, Name: name, Color: color})
	if err != nil {
		t.Fatal(err)
	}
	return l
}

func TestCreateLabel(t *testing.T) {
	ctx := context.Background()
	f := newFixture(t)
	f.label(t, "Bug", issues.ColorRed)
	f.labelIn(t, f.secret.ID, "Docs", issues.ColorRed)
	for _, tt := range []struct {
		name   string
		viewer func(f *fixture) issues.Viewer
		in     issues.LabelInput
		want   error
	}{
		{name: "no repository", viewer: func(f *fixture) issues.Viewer { return f.olivia }, in: issues.LabelInput{Name: "UI", RepositoryID: uuid.Nil}, want: &orgs.ValidationError{}},
		{name: "a repository whose issues they don't write", viewer: func(f *fixture) issues.Viewer { return f.max }, in: issues.LabelInput{Name: "UI", RepositoryID: f.secret.ID},
			want: &orgs.ValidationError{}},
		{name: "a Developer's, gray by default", viewer: func(f *fixture) issues.Viewer { return f.max }, in: issues.LabelInput{Name: "  Docs ", Description: "Guides"}},
		{name: "a Guest's", viewer: func(f *fixture) issues.Viewer { return f.gwen }, in: issues.LabelInput{Name: "UI"}, want: auth.ErrForbidden},
		{name: "an outsider's", viewer: func(f *fixture) issues.Viewer { return f.nia }, in: issues.LabelInput{Name: "UI"}, want: orgs.ErrNotFound},
		{name: "a name another has, in another case", viewer: func(f *fixture) issues.Viewer { return f.olivia }, in: issues.LabelInput{Name: "bug"}, want: issues.ErrLabelTaken},
		{name: "no name", viewer: func(f *fixture) issues.Viewer { return f.olivia }, in: issues.LabelInput{Name: " "}, want: &orgs.ValidationError{}},
		{name: "a name with a comma", viewer: func(f *fixture) issues.Viewer { return f.olivia }, in: issues.LabelInput{Name: "UI, UX"}, want: &orgs.ValidationError{}},
		{name: "a filter's word for no label", viewer: func(f *fixture) issues.Viewer { return f.olivia }, in: issues.LabelInput{Name: "None"}, want: &orgs.ValidationError{}},
		{name: "a long name", viewer: func(f *fixture) issues.Viewer { return f.olivia }, in: issues.LabelInput{Name: string(make([]byte, 51))}, want: &orgs.ValidationError{}},
		{name: "another colour", viewer: func(f *fixture) issues.Viewer { return f.olivia }, in: issues.LabelInput{Name: "UI", Color: "purple"}, want: &orgs.ValidationError{}},
		{name: "a description on two lines", viewer: func(f *fixture) issues.Viewer { return f.olivia }, in: issues.LabelInput{Name: "UI", Description: "a\nb"}, want: &orgs.ValidationError{}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if tt.in.RepositoryID == uuid.Nil && tt.name != "no repository" {
				tt.in.RepositoryID = f.website.ID
			}
			got, err := f.service.CreateLabel(ctx, tt.viewer(f), f.acme.ID, tt.in)
			if failed(t, "CreateLabel()", err, tt.want) {
				return
			}
			if got.Name != "Docs" || got.Color != issues.ColorGray || got.Description != "Guides" || got.Version != 1 || got.OrgID != f.acme.ID || got.RepoID != f.website.ID {
				t.Errorf("CreateLabel() = %+v", got)
			}
		})
	}
	labels, err := f.service.Labels(ctx, f.gwen, f.acme.ID, nil)
	if !errors.Is(err, auth.ErrForbidden) {
		t.Errorf("a Guest's Labels() = %v, %v; want %v", labels, err, auth.ErrForbidden)
	}
	if labels, err = f.service.Labels(ctx, f.max, f.acme.ID, nil); err != nil || len(labels) != 2 || labels[0].Name != "Bug" || labels[1].Name != "Docs" {
		t.Errorf("a Member's Labels() = %+v, %v; want Bug and Docs", labels, err)
	}
}

// TestBuiltInLabels checks that the labels a repository starts out with are ones that anyone could create: each of a
// name and a colour of its own.
func TestBuiltInLabels(t *testing.T) {
	names, colors := map[string]bool{}, map[issues.Color]bool{}
	for _, l := range issues.BuiltInLabels {
		if name, err := issues.ValidateLabelName(l.Name); err != nil || name != l.Name || names[strings.ToLower(name)] {
			t.Errorf("ValidateLabelName(%q) = %q, %v; want it as it is, once", l.Name, name, err)
		}
		if err := errors.Join(issues.ValidateColor(l.Color), issues.ValidateLabelDescription(l.Description)); err != nil || colors[l.Color] || l.Description == "" {
			t.Errorf("label %s in %s, %q: %v; want a colour of its own and a description", l.Name, l.Color, l.Description, err)
		}
		names[strings.ToLower(l.Name)], colors[l.Color] = true, true
	}
}

func TestIssueLabels(t *testing.T) {
	ctx := context.Background()
	f := newFixture(t)
	bug, ui := f.label(t, "Bug", issues.ColorRed), f.label(t, "ui", issues.ColorBlue)
	issue := f.create(t, f.max, issues.Input{Title: "Fix the footer", LabelIDs: []uuid.UUID{ui.ID, bug.ID, ui.ID}})
	if len(issue.Labels) != 2 || issue.Labels[0].Name != "Bug" || issue.Labels[1].Name != "ui" || issue.Labels[0].Color != issues.ColorRed {
		t.Fatalf("Create() labels = %+v, want Bug and ui", issue.Labels)
	}
	other := f.create(t, f.max, issues.Input{Title: "Docs"})
	for _, tt := range []struct {
		name   string
		labels []uuid.UUID
		want   error
	}{
		{name: "one that isn't there", labels: []uuid.UUID{uuid.New()}, want: &orgs.ValidationError{}},
		{name: "another repository's", labels: []uuid.UUID{f.labelIn(t, f.secret.ID, "Bug", issues.ColorRed).ID}, want: &orgs.ValidationError{}},
		{name: "too many", labels: func() []uuid.UUID {
			var ids []uuid.UUID
			for range 21 {
				ids = append(ids, uuid.New())
			}
			return ids
		}(), want: &orgs.ValidationError{}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			_, err := f.service.Update(ctx, f.max, f.acme.ID, other.Number, issues.Patch{LabelIDs: &tt.labels})
			failed(t, "Update()", err, tt.want)
		})
	}
	updated, err := f.service.Update(ctx, f.max, f.acme.ID, issue.Number, issues.Patch{LabelIDs: &[]uuid.UUID{ui.ID}, Version: issue.Version})
	if err != nil || len(updated.Labels) != 1 || updated.Labels[0].ID != ui.ID {
		t.Fatalf("Update() = %+v, %v; want ui alone", updated.Labels, err)
	}
	// The same labels again change nothing.
	if again, err := f.service.Update(ctx, f.max, f.acme.ID, issue.Number, issues.Patch{LabelIDs: &[]uuid.UUID{ui.ID}}); err != nil || again.Version != updated.Version {
		t.Errorf("Update() with the same labels = version %d, %v; want %d", again.Version, err, updated.Version)
	}
	events, err := f.service.Activity(ctx, f.max, f.acme.ID, issue.Number)
	if err != nil {
		t.Fatal(err)
	}
	last := events[len(events)-1]
	if len(last.Changes) != 1 || last.Changes[0] != (issues.Change{Field: "labels", From: "Bug, ui", To: "ui"}) {
		t.Errorf("the last event's changes = %+v, want labels from Bug, ui to ui", last.Changes)
	}
	page, err := f.service.List(ctx, f.max, f.acme.ID, withFilter(issues.Condition{Property: issues.PropertyLabels, Operator: issues.OperatorIs, Values: []string{ui.ID.String()}}))
	if err != nil || len(page.Issues) != 1 || page.Issues[0].Number != issue.Number {
		t.Errorf("List(ui) = %+v, %v; want %s alone", page.Issues, err, issue.Identifier())
	}
	if page, err = f.service.List(ctx, f.max, f.acme.ID, withFilter(issues.Condition{Property: issues.PropertyLabels, Operator: issues.OperatorIs, Values: []string{ui.ID.String()}},
		issues.Condition{Property: issues.PropertyLabels, Operator: issues.OperatorIs, Values: []string{bug.ID.String()}})); err != nil || len(page.Issues) != 0 {
		t.Errorf("List(ui, Bug) = %+v, %v; want none", page.Issues, err)
	}
}

func TestUpdateLabel(t *testing.T) {
	ctx := context.Background()
	f := newFixture(t)
	bug, ui := f.label(t, "Bug", issues.ColorRed), f.label(t, "UI", issues.ColorBlue)
	secrets := f.labelIn(t, f.secret.ID, "Secrets", issues.ColorGray)
	dana := f.member("Dana", auth.RoleReader)
	f.repository(dana, "docs", auth.RoleMaintainer)
	issue := f.create(t, f.max, issues.Input{Title: "Fix the footer", LabelIDs: []uuid.UUID{bug.ID}})
	for _, tt := range []struct {
		name   string
		viewer func(f *fixture) issues.Viewer
		id     uuid.UUID
		p      issues.LabelPatch
		want   error
	}{
		{name: "a Developer's", viewer: func(f *fixture) issues.Viewer { return f.max }, id: bug.ID, p: issues.LabelPatch{Name: ptr("Defect")}, want: auth.ErrForbidden},
		{name: "one in a repository they manage no issues of", viewer: func(*fixture) issues.Viewer { return dana }, id: bug.ID, p: issues.LabelPatch{Name: ptr("Defect")}, want: auth.ErrForbidden},
		{name: "one in a repository they don't read", viewer: func(*fixture) issues.Viewer { return dana }, id: secrets.ID, p: issues.LabelPatch{Name: ptr("Defect")}, want: issues.ErrLabelNotFound},
		{name: "a stale one", viewer: func(f *fixture) issues.Viewer { return f.olivia }, id: bug.ID, p: issues.LabelPatch{Name: ptr("Defect"), Version: 2}, want: issues.ErrLabelChanged},
		{name: "another's name", viewer: func(f *fixture) issues.Viewer { return f.olivia }, id: bug.ID, p: issues.LabelPatch{Name: ptr("ui")}, want: issues.ErrLabelTaken},
		{name: "another colour", viewer: func(f *fixture) issues.Viewer { return f.olivia }, id: bug.ID, p: issues.LabelPatch{Color: ptr(issues.Color("purple"))}, want: &orgs.ValidationError{}},
		{name: "a missing one", viewer: func(f *fixture) issues.Viewer { return f.olivia }, id: uuid.New(), p: issues.LabelPatch{Name: ptr("Defect")}, want: issues.ErrLabelNotFound},
		{name: "a Maintainer's", viewer: func(f *fixture) issues.Viewer { return f.member("Mae", auth.RoleMaintainer) }, id: bug.ID, p: issues.LabelPatch{Name: ptr("Defect"), Color: ptr(issues.ColorYellow), Version: 1}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			got, err := f.service.UpdateLabel(ctx, tt.viewer(f), f.acme.ID, tt.id, tt.p)
			if failed(t, "UpdateLabel()", err, tt.want) {
				return
			}
			if got.Name != "Defect" || got.Color != issues.ColorYellow || got.Version != 2 || got.IssueCount != 1 {
				t.Errorf("UpdateLabel() = %+v", got)
			}
		})
	}
	// The issue shows the label as it now is, at another version, so a client that cached it reads it again.
	got, err := f.service.Get(ctx, f.max, f.acme.ID, issue.Number)
	if err != nil || len(got.Labels) != 1 || got.Labels[0].Name != "Defect" || got.Version == issue.Version {
		t.Errorf("Get() = %+v at version %d, %v; want Defect at a version after %d", got.Labels, got.Version, err, issue.Version)
	}
	// A change of its description alone leaves its issues as they are.
	if _, err := f.service.UpdateLabel(ctx, f.olivia, f.acme.ID, ui.ID, issues.LabelPatch{Description: ptr("How it looks")}); err != nil {
		t.Fatal(err)
	}
}

// TestMovedLabels moves an issue labelled Bug and ui to docs, which has a label bug of its own and no ui.
func TestMovedLabels(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name string
		// labels are those the move itself names: bug of docs, or ui of website.
		labels func(ui, docsBug uuid.UUID) *[]uuid.UUID
		want   []string
		err    error
	}{
		{name: "keeps the labels whose names the other repository has", labels: func(uuid.UUID, uuid.UUID) *[]uuid.UUID { return nil }, want: []string{"bug"}},
		{name: "takes those of the other repository that it names", labels: func(_, docsBug uuid.UUID) *[]uuid.UUID { return &[]uuid.UUID{docsBug} }, want: []string{"bug"}},
		{name: "takes none", labels: func(uuid.UUID, uuid.UUID) *[]uuid.UUID { return &[]uuid.UUID{} }},
		{name: "refuses those of the repository it leaves", labels: func(ui, _ uuid.UUID) *[]uuid.UUID { return &[]uuid.UUID{ui} }, err: &orgs.ValidationError{}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			f := newFixture(t)
			docs := f.repository(f.max, "docs", auth.RoleDeveloper)
			bug, ui, docsBug := f.label(t, "Bug", issues.ColorRed), f.label(t, "ui", issues.ColorBlue), f.labelIn(t, docs.ID, "bug", issues.ColorPink)
			issue := f.create(t, f.max, issues.Input{Title: "Fix the footer", LabelIDs: []uuid.UUID{bug.ID, ui.ID}})
			got, err := f.service.Update(context.Background(), f.max, f.acme.ID, issue.Number, issues.Patch{RepositoryID: &docs.ID, LabelIDs: tt.labels(ui.ID, docsBug.ID)})
			if failed(t, "Update()", err, tt.err) {
				return
			}
			var names []string
			for _, l := range got.Labels {
				names = append(names, l.Name)
			}
			if !slices.Equal(names, tt.want) || (len(got.Labels) > 0 && got.Labels[0].ID != docsBug.ID) {
				t.Errorf("Update() labels = %+v, want %v of docs", got.Labels, tt.want)
			}
		})
	}
}

func TestDeleteLabel(t *testing.T) {
	ctx := context.Background()
	f := newFixture(t)
	bug := f.label(t, "Bug", issues.ColorRed)
	issue := f.create(t, f.max, issues.Input{Title: "Fix the footer", LabelIDs: []uuid.UUID{bug.ID}})
	if err := f.service.DeleteLabel(ctx, f.max, f.acme.ID, bug.ID, 0); !errors.Is(err, auth.ErrForbidden) {
		t.Errorf("a Developer's DeleteLabel() = %v, want %v", err, auth.ErrForbidden)
	}
	if err := f.service.DeleteLabel(ctx, f.olivia, f.acme.ID, bug.ID, 3); !errors.Is(err, issues.ErrLabelChanged) {
		t.Errorf("a stale DeleteLabel() = %v, want %v", err, issues.ErrLabelChanged)
	}
	if err := f.service.DeleteLabel(ctx, f.olivia, f.acme.ID, bug.ID, 1); err != nil {
		t.Fatal(err)
	}
	if got, err := f.service.Get(ctx, f.max, f.acme.ID, issue.Number); err != nil || len(got.Labels) != 0 || got.Version == issue.Version {
		t.Errorf("Get() = %+v at version %d, %v; want no labels, at a version after %d", got.Labels, got.Version, err, issue.Version)
	}
	if _, err := f.service.Label(ctx, f.max, f.acme.ID, bug.ID); !errors.Is(err, issues.ErrLabelNotFound) {
		t.Errorf("Label() after DeleteLabel() = %v, want %v", err, issues.ErrLabelNotFound)
	}
}
