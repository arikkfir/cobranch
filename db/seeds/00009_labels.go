package seeds

import (
	"context"
	"database/sql"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"cobranch.dev/db/seeds/queries"
	issuesservice "cobranch.dev/internal/services/issues"
)

// demoIssueLabels are the built-in labels that each demo issue carries, by name, so the Issues page's tags and label
// filter show at once, and the Labels settings of each demo repository how many issues carry each.
var demoIssueLabels = map[uuid.UUID][]string{
	demoIssues[0].id: {"New feature"},
	demoIssues[1].id: {"New feature", "Design"},
	demoIssues[2].id: {"Bug", "Design"},
	demoIssues[3].id: {"Documentation"},
	demoIssues[4].id: {"Documentation", "Security"},
	demoIssues[6].id: {"Maintenance"},
	demoIssues[7].id: {"Maintenance"},
}

// demoDesignLabel is the one label that Acme's website has beside the built-in ones.
var demoDesignLabel = issuesservice.LabelInput{Name: "Design", Color: issuesservice.ColorYellow, Description: "How it looks"}

// labels seeds the built-in labels of each demo repository, as creating one does, and puts them on its issues.
func labels(ctx context.Context, tx *sql.Tx) error {
	q := queries.New(tx)
	for _, r := range demoRepositories {
		repositoryLabels := issuesservice.BuiltInLabels
		if r.id == demoRepositories[0].id {
			repositoryLabels = append([]issuesservice.LabelInput{demoDesignLabel}, repositoryLabels...)
		}
		for _, l := range repositoryLabels {
			id := uuid.NewSHA1(r.id, []byte(l.Name))
			if err := q.InsertSeedLabel(ctx, queries.InsertSeedLabelParams{ID: id, OrgID: r.org.id, RepoID: r.id, Name: l.Name, Color: string(l.Color),
				Description: l.Description}); err != nil {
				return fmt.Errorf("seeding label %q of %s/%s: %w", l.Name, r.org.slug, r.slug, err)
			}
		}
	}
	for _, issue := range demoIssues {
		for _, name := range demoIssueLabels[issue.id] {
			if err := q.InsertSeedIssueLabel(ctx, issue.id, name); err != nil {
				return fmt.Errorf("putting labels %s on issue %s: %w", strings.Join(demoIssueLabels[issue.id], ", "), issue.id, err)
			}
		}
	}
	return nil
}
