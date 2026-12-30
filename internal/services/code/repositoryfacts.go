package code

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"path"
	"regexp"
	"slices"
	"time"

	"github.com/google/licensecheck"
	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

// FactsPerPass is the most repositories whose facts one RefreshFacts works out. The rest wait for the next pass.
const FactsPerPass = 100

// FactsVersion is the version of how a repository's facts are worked out. Raise it with a change to what counts as a
// language or a license, and every repository is due again.
const FactsVersion = 1

const (
	// factsTimeout is how long working out one repository's facts may take.
	factsTimeout = 5 * time.Minute
	// factsLease is how long a claim holds: longer than factsTimeout, so nobody else works on a repository meanwhile.
	factsLease = 2 * factsTimeout
	// factsRetryInterval is how long a repository whose facts failed waits.
	factsRetryInterval = time.Hour
)

// Which files at a repository's root say its license, and how much of them is read.
const (
	maxLicenseFiles = 5
	maxLicenseBytes = 128 << 10
	// licensePercent is how much of a file licenses' texts must cover for it to say what may be done with the code: the
	// share that pkg.go.dev asks for. Less, and what the file adds may change what the license grants.
	licensePercent = 75
)

// licenseName matches the names of files that hold a license: LICENSE, LICENSE-MIT, LICENCE.txt, COPYING.LESSER,
// UNLICENSE.
var licenseName = regexp.MustCompile(`(?i)^(licen[sc]e|unlicen[sc]e|copying)([-._].*)?$`)

// RepositoryFacts is what the code of a repository says of itself at Commit, a commit of main
// (https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/repository-home.mdx).
type RepositoryFacts struct {
	Commit string
	// Languages are those it is written in, the one with the most bytes first.
	Languages []Language
	// Licenses are what the license files at its root hold, by path; none without such a file.
	Licenses []License
	History  History
	// LatestTag is nil in a repository without tags.
	LatestTag *LatestTag
}

// Language is a programming language, with the bytes of the files written in it, without generated ones.
type Language struct {
	Name  string `json:"name"`
	Bytes int64  `json:"bytes"`
}

// License is a license that the file at Path holds, by its SPDX identifier, which is empty for a text that Cobranch
// doesn't recognize.
type License struct {
	Path   string `json:"path"`
	SPDXID string `json:"spdxID,omitempty"`
}

// History is how many commits a commit's history holds, itself included, and when the first was written.
type History struct {
	CommitCount   int64
	FirstCommitAt time.Time
}

// LatestTag is a repository's newest tag, by when it was made: an annotated tag's own date, else its commit's.
type LatestTag struct {
	Name      string
	CreatedAt time.Time
}

// FactsStore keeps the repositories' facts.
type FactsStore interface {
	// ClaimFacts finds a repository whose facts are due, the one pushed to last first, and holds it for lease, so that
	// nobody else works on it: one that was pushed to since its facts were worked out, or whose facts are of another
	// version. It answers false when none is due. It reads across organizations.
	ClaimFacts(ctx context.Context, version int, lease time.Duration) (FactsDue, bool, error)
	// SetFacts records the facts worked out for due, and lets it go.
	SetFacts(ctx context.Context, due FactsDue, version int, facts RepositoryFacts) error
	// DeferFacts holds due for wait, after which it is due again.
	DeferFacts(ctx context.Context, due FactsDue, wait time.Duration) error
}

// FactsDue is a repository whose facts are due, claimed: its organization, main's head, its newest push, and the facts
// it has; nil for none of the version asked for.
type FactsDue struct {
	OrgID  uuid.UUID
	RepoID uuid.UUID
	Head   string
	PushID uuid.UUID
	Facts  *RepositoryFacts
}

// WithFacts has s work out the repositories' facts, reading their objects through readers, and returns s.
func (s *Service) WithFacts(readers ObjectReaders) *Service {
	s.objectReaders = readers
	return s
}

// RefreshFacts works out the facts of the repositories that are due, at most FactsPerPass of them: the Git servers
// call it after pushes and every few minutes. It acts for nobody and checks no permission. It goes on past a
// repository that fails, which waits an hour, and returns the failures joined.
func (s *Service) RefreshFacts(ctx context.Context) error {
	if s.objectReaders == nil {
		return nil
	}
	ctx, span := tracer.Start(ctx, "code.Service.RefreshFacts")
	defer span.End()
	var errs []error
	dueCount := 0
	for ; dueCount < FactsPerPass; dueCount++ {
		due, ok, err := s.store.ClaimFacts(ctx, FactsVersion, factsLease)
		if err != nil {
			errs = append(errs, fmt.Errorf("finding a repository whose facts are due: %w", err))
			break
		}
		if !ok {
			break
		}
		if err := s.refreshFacts(ctx, due); err != nil {
			errs = append(errs, err, s.store.DeferFacts(ctx, due, factsRetryInterval))
		}
	}
	span.SetAttributes(attribute.Int("cobranch.facts.due_count", dueCount))
	return recordFailure(span, "working out the repositories' facts", errors.Join(errs...))
}

// refreshFacts works out the facts of the repository due names and records them. Those that main's head alone decides
// are kept while it stands where they were worked out.
func (s *Service) refreshFacts(ctx context.Context, due FactsDue) error {
	ctx, span := tracer.Start(ctx, "code.Service.refreshFacts", trace.WithAttributes(
		attribute.String("cobranch.repository.id", due.RepoID.String()), attribute.String("cobranch.commit", due.Head)))
	defer span.End()
	workCtx, cancel := context.WithTimeout(ctx, factsTimeout)
	defer cancel()
	facts, err := s.readFacts(workCtx, due)
	if err == nil {
		err = s.store.SetFacts(ctx, due, FactsVersion, facts)
	}
	if err != nil {
		return recordFailure(span, "working out the repository's facts",
			fmt.Errorf("working out the facts of repository %s at %s: %w", due.RepoID, due.Head, err))
	}
	return nil
}

// readFacts reads the facts of the repository due names from its objects.
func (s *Service) readFacts(ctx context.Context, due FactsDue) (RepositoryFacts, error) {
	objects, err := s.objectReaders.OpenObjects(ctx, due.RepoID)
	if err != nil {
		return RepositoryFacts{}, fmt.Errorf("opening the repository's objects: %w", err)
	}
	defer objects.Close()
	facts := RepositoryFacts{Commit: due.Head}
	if due.Facts != nil && due.Facts.Commit == due.Head {
		facts = *due.Facts
	} else {
		if facts.Languages, err = languagesIn(ctx, objects, due.Head); err != nil {
			return RepositoryFacts{}, err
		}
		if facts.Licenses, err = licensesIn(ctx, objects, due.Head); err != nil {
			return RepositoryFacts{}, err
		}
		if facts.History, err = objects.History(ctx, due.Head); err != nil {
			return RepositoryFacts{}, fmt.Errorf("reading the history: %w", err)
		}
	}
	if facts.LatestTag, err = objects.LatestTag(ctx); err != nil {
		return RepositoryFacts{}, fmt.Errorf("reading the latest tag: %w", err)
	}
	return facts, nil
}

// languagesIn sums up the bytes of commit's files by language, the largest first, without generated files.
func languagesIn(ctx context.Context, objects ObjectReader, commit string) ([]Language, error) {
	files, err := objects.WrittenFiles(ctx, commit, func(path string) bool { return languageOf(path) != "" })
	if err != nil {
		return nil, fmt.Errorf("listing the files people wrote: %w", err)
	}
	bytesByName := map[string]int64{}
	for _, f := range files {
		bytesByName[languageOf(f.Path)] += f.Size
	}
	languages := make([]Language, 0, len(bytesByName))
	for name, bytes := range bytesByName {
		if bytes > 0 {
			languages = append(languages, Language{Name: name, Bytes: bytes})
		}
	}
	slices.SortFunc(languages, func(a, b Language) int {
		return cmp.Or(cmp.Compare(b.Bytes, a.Bytes), cmp.Compare(a.Name, b.Name))
	})
	return languages, nil
}

// licensesIn reads what the license files at commit's root hold, by path, of the first maxLicenseFiles.
func licensesIn(ctx context.Context, objects ObjectReader, commit string) ([]License, error) {
	tree, err := objects.Tree(ctx, commit, "")
	if err != nil {
		return nil, fmt.Errorf("reading the root directory: %w", err)
	}
	var licenses []License
	fileCount := 0
	for _, e := range tree.Entries {
		if e.Kind != KindBlob || !holdsLicense(e.Name) || fileCount == maxLicenseFiles {
			continue
		}
		fileCount++
		blob, err := objects.Blob(ctx, commit, e.Path, maxLicenseBytes)
		if err != nil {
			return nil, fmt.Errorf("reading the license %s: %w", e.Path, err)
		}
		licenses = append(licenses, licensesOf(e.Path, blob.Content)...)
	}
	return licenses, nil
}

// holdsLicense reports whether a file of name holds a license, rather than code about licenses, such as license.go.
func holdsLicense(name string) bool {
	return licenseName.MatchString(name) && languageOf(path.Base(name)) == ""
}

// licensesOf are the licenses that the text of the file at path holds, each once; one that isn't recognized when
// licenses' texts don't cover enough of it, or it only links one.
func licensesOf(path string, text []byte) []License {
	var licenses []License
	coverage := licensecheck.Scan(text)
	for _, m := range coverage.Match {
		if l := (License{Path: path, SPDXID: m.ID}); !m.IsURL && !slices.Contains(licenses, l) {
			licenses = append(licenses, l)
		}
	}
	if coverage.Percent < licensePercent || licenses == nil {
		return []License{{Path: path}}
	}
	return licenses
}
