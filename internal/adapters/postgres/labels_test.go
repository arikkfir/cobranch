package postgres

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/issues"
)

// newLabel is a label of website's.
func (f *issueFixture) newLabel(t *testing.T, name string, color issues.Color) issues.Label {
	t.Helper()
	return f.newLabelIn(t, f.website.ID, name, color)
}

// newLabelIn is a label of one of Acme's repositories.
func (f *issueFixture) newLabelIn(t *testing.T, repoID uuid.UUID, name string, color issues.Color) issues.Label {
	t.Helper()
	l, err := f.is.CreateLabel(context.Background(), f.olivia, issues.Label{ID: uuid.Must(uuid.NewV7()), OrgID: f.acme.ID, RepoID: repoID, Name: name, Color: color,
		CreatedAt: now, UpdatedAt: now, Version: 1})
	if err != nil {
		t.Fatal(err)
	}
	return l
}

func TestLabelStore(t *testing.T) {
	t.Parallel()
	f := newIssueFixture(t)
	ctx := context.Background()
	bug, ui := f.newLabel(t, "Crash", issues.ColorRed), f.newLabel(t, "ui", issues.ColorBlue)
	if _, err := f.is.CreateLabel(ctx, f.olivia, issues.Label{ID: uuid.New(), OrgID: f.acme.ID, RepoID: f.website.ID, Name: "CRASH", Color: issues.ColorGray}); !errors.Is(err, issues.ErrLabelTaken) {
		t.Errorf("CreateLabel(CRASH) = %v, want %v", err, issues.ErrLabelTaken)
	}
	issue := f.newIssue("Fix the footer")
	issue.Labels = []issues.IssueLabel{{ID: ui.ID}, {ID: bug.ID}}
	created := f.create(t, issue)
	if len(created.Labels) != 2 || created.Labels[0].Name != "Crash" || created.Labels[0].Color != issues.ColorRed || created.Labels[1].Name != "ui" {
		t.Fatalf("Create() labels = %+v, want Crash and ui", created.Labels)
	}
	f.create(t, f.newIssue("Write docs"))
	// A new repository has the built-in labels, among which the new ones come by name.
	labels, err := f.is.Labels(ctx, f.acme.ID, &f.website.ID, nil)
	if err != nil || len(labels) != len(issues.BuiltInLabels)+2 || labels[1].ID != bug.ID || labels[1].IssueCount != 1 || labels[len(labels)-1].ID != ui.ID {
		t.Fatalf("Labels() = %+v, %v; want the built-in ones with Crash and ui, on one issue each", labels, err)
	}
	secretUI := f.newLabelIn(t, f.secret.ID, "UI", issues.ColorTeal)
	of, err := f.is.LabelsOf(ctx, f.acme.ID, f.website.ID, []uuid.UUID{ui.ID, secretUI.ID, uuid.New()})
	if err != nil || len(of) != 1 || of[0].ID != ui.ID {
		t.Errorf("LabelsOf() = %+v, %v; want ui alone", of, err)
	}
	if of, err = f.is.LabelsNamedAs(ctx, f.acme.ID, f.secret.ID, []uuid.UUID{ui.ID, bug.ID}); err != nil || len(of) != 1 || of[0].ID != secretUI.ID {
		t.Errorf("LabelsNamedAs() = %+v, %v; want secret's UI alone", of, err)
	}
	// Taking Crash off keeps ui, and lists only the issue that carries it.
	next := created
	next.Labels = []issues.IssueLabel{{ID: ui.ID, Name: "ui", Color: issues.ColorBlue}}
	if _, err := f.is.Update(ctx, f.max, next, created.Version, []issues.Change{{Field: "labels", From: "Crash, ui", To: "ui"}}); err != nil {
		t.Fatal(err)
	}
	list := func(ids ...uuid.UUID) []issues.Issue {
		t.Helper()
		q := issues.Query{Limit: 10}
		for _, id := range ids {
			q.Filter.Conditions = append(q.Filter.Conditions, issues.Condition{Property: issues.PropertyLabels, Operator: issues.OperatorAnyOf,
				Values: []string{id.String()}})
		}
		page, _, err := f.is.List(ctx, f.acme.ID, q)
		if err != nil {
			t.Fatal(err)
		}
		return page
	}
	if got := list(ui.ID); len(got) != 1 || got[0].Number != created.Number || len(got[0].Labels) != 1 {
		t.Errorf("List(ui) = %+v, want %s carrying ui", got, created.Identifier())
	}
	if got := list(bug.ID); len(got) != 0 {
		t.Errorf("List(Crash) = %+v, want none", got)
	}
	if got := list(); len(got) != 2 {
		t.Errorf("List() = %d issues, want 2", len(got))
	}
	if n := count(t, f.pool, "SELECT count(*) FROM audit_log WHERE table_name = 'issue_labels' AND principal_id = $1", f.max); n != 1 {
		t.Errorf("%d audit rows of issue_labels by Max, want 1", n)
	}
}

// TestBuiltInLabels checks that a new repository has the built-in labels as the domain gives them, none of which is an
// event of its own.
func TestBuiltInLabels(t *testing.T) {
	t.Parallel()
	f := newIssueFixture(t)
	labels, err := f.is.Labels(context.Background(), f.acme.ID, &f.secret.ID, nil)
	if err != nil {
		t.Fatal(err)
	}
	got := make([]issues.LabelInput, 0, len(labels))
	for _, l := range labels {
		got = append(got, issues.LabelInput{Name: l.Name, Color: l.Color, Description: l.Description})
	}
	if !slices.Equal(got, issues.BuiltInLabels) {
		t.Errorf("Labels() = %+v, want %+v", got, issues.BuiltInLabels)
	}
	if n := count(t, f.pool, "SELECT count(*) FROM events WHERE kind LIKE 'label.%'"); n != 0 {
		t.Errorf("%d label events, want none", n)
	}
}

// TestLabelScopes checks which labels a reader of some repositories or issues alone finds, and which issues they count.
func TestLabelScopes(t *testing.T) {
	t.Parallel()
	f := newIssueFixture(t)
	ctx := context.Background()
	crash := f.newLabel(t, "Crash", issues.ColorRed)
	f.newLabelIn(t, f.secret.ID, "Crash", issues.ColorPink)
	var created []issues.Issue
	for range 2 {
		issue := f.newIssue("Fix the footer")
		issue.Labels = []issues.IssueLabel{{ID: crash.ID}}
		created = append(created, f.create(t, issue))
	}
	for _, tc := range []struct {
		name          string
		issueScopeIDs []uuid.UUID
		// labelCount is how many labels named Crash are found, and issueCount how many issues website's counts.
		labelCount, issueCount int
		err                    error
	}{
		{"every issue", nil, 2, 2, nil},
		{"website's", []uuid.UUID{f.website.ID}, 1, 2, nil},
		{"one issue of website's", []uuid.UUID{created[0].ID}, 1, 1, nil},
		{"secret's", []uuid.UUID{f.secret.ID}, 1, 0, issues.ErrLabelNotFound},
		{"none", []uuid.UUID{}, 0, 0, issues.ErrLabelNotFound},
	} {
		t.Run(tc.name, func(t *testing.T) {
			labels, err := f.is.Labels(ctx, f.acme.ID, nil, tc.issueScopeIDs)
			if err != nil {
				t.Fatal(err)
			}
			if labels = slices.DeleteFunc(labels, func(l issues.Label) bool { return l.Name != "Crash" }); len(labels) != tc.labelCount {
				t.Errorf("Labels() = %+v, want %d named Crash", labels, tc.labelCount)
			}
			if label, err := f.is.Label(ctx, f.acme.ID, crash.ID, tc.issueScopeIDs); !errors.Is(err, tc.err) || label.IssueCount != tc.issueCount {
				t.Errorf("Label() = %+v, %v; want it on %d issues, %v", label, err, tc.issueCount, tc.err)
			}
		})
	}
}

// TestMovedIssueLabels checks that an issue that moves takes the labels it is written with, though no change names them,
// since their names are those it had.
func TestMovedIssueLabels(t *testing.T) {
	t.Parallel()
	f := newIssueFixture(t)
	ctx := context.Background()
	crash, secretCrash := f.newLabel(t, "Crash", issues.ColorRed), f.newLabelIn(t, f.secret.ID, "Crash", issues.ColorPink)
	issue := f.newIssue("Fix the footer")
	issue.Labels = []issues.IssueLabel{{ID: crash.ID}}
	next := f.create(t, issue)
	next.Repository, next.Labels = &issues.Repository{ID: f.secret.ID, Slug: "secret"}, []issues.IssueLabel{{ID: secretCrash.ID}}
	got, err := f.is.Update(ctx, f.olivia, next, next.Version, []issues.Change{{Field: "repository", FromID: f.website.ID, ToID: f.secret.ID}})
	if err != nil {
		t.Fatal(err)
	}
	if got, err = f.is.Get(ctx, f.acme.ID, got.Number); err != nil || len(got.Labels) != 1 || got.Labels[0].ID != secretCrash.ID {
		t.Errorf("Get() = %+v, %v; want secret's Crash alone", got.Labels, err)
	}
}

func TestLabelStoreChanges(t *testing.T) {
	t.Parallel()
	f := newIssueFixture(t)
	ctx := context.Background()
	bug, ui := f.newLabel(t, "Crash", issues.ColorRed), f.newLabel(t, "ui", issues.ColorBlue)
	issue := f.newIssue("Fix the footer")
	issue.Labels = []issues.IssueLabel{{ID: bug.ID}}
	created := f.create(t, issue)
	version := func() int64 {
		t.Helper()
		got, err := f.is.Get(ctx, f.acme.ID, created.Number)
		if err != nil {
			t.Fatal(err)
		}
		return got.Version
	}
	// A description's change leaves the issue as it is; a name's counts a change on it.
	bug.Description = "Something works wrongly"
	if bug, err := f.is.UpdateLabel(ctx, f.olivia, bug, 1); err != nil || bug.Version != 2 || version() != created.Version {
		t.Fatalf("UpdateLabel(description) = %+v, %v, the issue at %d; want version 2, the issue at %d", bug, err, version(), created.Version)
	}
	bug.Name = "Defect"
	if _, err := f.is.UpdateLabel(ctx, f.olivia, bug, 1); !errors.Is(err, issues.ErrLabelChanged) {
		t.Errorf("a stale UpdateLabel() = %v, want %v", err, issues.ErrLabelChanged)
	}
	renamed, err := f.is.UpdateLabel(ctx, f.olivia, bug, 2)
	if err != nil || renamed.Version != 3 || version() != created.Version+1 {
		t.Fatalf("UpdateLabel(name) = %+v, %v, the issue at %d; want version 3, the issue at %d", renamed, err, version(), created.Version+1)
	}
	ui.Name = "DEFECT"
	if _, err := f.is.UpdateLabel(ctx, f.olivia, ui, 1); !errors.Is(err, issues.ErrLabelTaken) {
		t.Errorf("UpdateLabel(DEFECT) = %v, want %v", err, issues.ErrLabelTaken)
	}
	if err := f.is.DeleteLabel(ctx, f.olivia, renamed, 2); !errors.Is(err, issues.ErrLabelChanged) {
		t.Errorf("a stale DeleteLabel() = %v, want %v", err, issues.ErrLabelChanged)
	}
	if err := f.is.DeleteLabel(ctx, f.olivia, renamed, 3); err != nil {
		t.Fatal(err)
	}
	got, err := f.is.Get(ctx, f.acme.ID, created.Number)
	if err != nil || len(got.Labels) != 0 || got.Version != created.Version+2 {
		t.Errorf("Get() after DeleteLabel() = %+v at %d, %v; want no labels at %d", got.Labels, got.Version, err, created.Version+2)
	}
	if err := f.is.DeleteLabel(ctx, f.olivia, renamed, 3); !errors.Is(err, issues.ErrLabelNotFound) {
		t.Errorf("DeleteLabel() again = %v, want %v", err, issues.ErrLabelNotFound)
	}
	if _, err := f.is.Label(ctx, f.acme.ID, renamed.ID, nil); !errors.Is(err, issues.ErrLabelNotFound) {
		t.Errorf("Label() after DeleteLabel() = %v, want %v", err, issues.ErrLabelNotFound)
	}
	if n := count(t, f.pool, "SELECT count(*) FROM events WHERE kind LIKE 'label.%' AND org_id = $1 AND actor_id = $2", f.acme.ID, f.olivia); n != 5 {
		t.Errorf("%d label events, want 5: two created, two changed, one deleted", n)
	}
}
