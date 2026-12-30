package code

import (
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"path"
	"regexp"
	"slices"
	"strings"

	"github.com/google/uuid"

	"cobranch.dev/internal/services/publication"
	"cobranch.dev/internal/services/secrets"
)

// How much of a repository the model reads to write its overview.
const (
	// MaxOverviewDigest is the most bytes of a digest: what one overview costs at most follows from it.
	MaxOverviewDigest = 64 << 10
	// maxDigestPaths is the most bytes of the paths it lists, and maxDigestExcerpt the most of one file's text.
	maxDigestPaths   = 12 << 10
	maxDigestExcerpt = 4 << 10
	// maxDigestReads is the most files read for it.
	maxDigestReads = 60
	// maxScannedFile is the largest file read for it: a file is searched for secrets whole, before it is cut.
	maxScannedFile = 256 << 10
)

// SecretValues opens every secret of an organization, to search for them: secrets.Service.
type SecretValues interface {
	// Values opens the value of every secret of the organization, its repositories' included; a
	// *secrets.TooManyError when they are more than maxCount, or hold more than maxSize bytes. It checks no permission.
	Values(ctx context.Context, orgID uuid.UUID, maxCount int, maxSize int64) ([]secrets.Received, error)
}

// secretName matches the names of files that hold secrets by habit: they are never read for a digest, nor listed in it.
var secretName = regexp.MustCompile(`(?i)^(\.env(\..*)?|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.htpasswd|id_(rsa|dsa|ecdsa|ed25519)|.*\.(pem|key|p12|pfx|jks|keystore|kdbx|tfvars|tfstate)|(credentials|secrets?)(\.(env|ini|json|toml|txt|ya?ml))?)$`)

// What a file says of what its repository is, the most telling first.
const (
	rankManifest = iota
	rankEntryPoint
	rankSource
	rankOther
)

// manifestNames are the files that name what a repository is, how it is built and how one works on it, in lower case.
var manifestNames = map[string]bool{
	"agents.md": true, "cargo.toml": true, "chart.yaml": true, "claude.md": true, "cmakelists.txt": true,
	"cobranch.yaml": true, "composer.json": true, "contributing.md": true, "docker-compose.yaml": true,
	"docker-compose.yml": true, "dockerfile": true, "gemfile": true, "go.mod": true, "justfile": true, "makefile": true,
	"mix.exs": true, "package.json": true, "package.swift": true, "pom.xml": true, "build.gradle": true,
	"build.gradle.kts": true, "pubspec.yaml": true, "pyproject.toml": true, "requirements.txt": true, "setup.py": true,
}

// entryPointNames are the names, without their extensions, of the source files that programs and libraries start from.
var entryPointNames = map[string]bool{
	"__init__": true, "__main__": true, "app": true, "cli": true, "index": true, "lib": true, "main": true, "mod": true,
	"program": true, "server": true,
}

// digestRank is how much the file at p says of what its repository is.
func digestRank(p string) int {
	name := strings.ToLower(path.Base(p))
	switch isSource := languageOf(p) != ""; {
	case manifestNames[name], strings.HasPrefix(name, "readme"):
		return rankManifest
	case isSource && entryPointNames[strings.TrimSuffix(name, path.Ext(name))]:
		return rankEntryPoint
	case isSource:
		return rankSource
	}
	return rankOther
}

// overviewDigest is what a model reads of a repository to write its overview: text, which lists paths and holds the
// text of the files that say most of it.
type overviewDigest struct {
	text string
	// paths are the files it was made from, those that didn't fit in too.
	paths []string
	// scanner found no secret in text, and searches what the model answers too.
	scanner *publication.Scanner
}

// hash names what model reads in the digest under the instructions of OverviewVersion: the same hash is the same
// overview.
func (d overviewDigest) hash(model string) string {
	sum := sha256.Sum256(fmt.Appendf(nil, "%d\n%s\n%s", OverviewVersion, model, d.text))
	return hex.EncodeToString(sum[:])
}

// pathOf is p as a link of an overview writes it: one of the digest's files as it is, a directory that holds one with a
// slash after it, "" for any other path.
func (d overviewDigest) pathOf(p string) string {
	for _, file := range d.paths {
		switch {
		case file == p:
			return p
		case strings.HasPrefix(file, p+"/"):
			return p + "/"
		}
	}
	return ""
}

// readDigest boils the code of commit down to a digest: the paths of its files, those nearest to the root first, then
// the text of those that say most of what the repository is (digestRank), each cut at maxDigestExcerpt, until
// MaxOverviewDigest is reached. Generated files, those that hold secrets by their name, and those in whose path scanner
// finds one are left out of both. A file in whose text it finds one is listed alone.
func readDigest(ctx context.Context, objects ObjectReader, commit string, scanner *publication.Scanner) (overviewDigest, error) {
	files, err := objects.WrittenFiles(ctx, commit, func(p string) bool { return !secretName.MatchString(path.Base(p)) })
	if err != nil {
		return overviewDigest{}, fmt.Errorf("listing the files: %w", err)
	}
	files = slices.DeleteFunc(files, func(f Entry) bool { return len(scanner.Scan([]byte(f.Path))) > 0 })
	depth := func(f Entry) int { return strings.Count(f.Path, "/") }
	slices.SortFunc(files, func(a, b Entry) int { return cmp.Or(cmp.Compare(depth(a), depth(b)), cmp.Compare(a.Path, b.Path)) })
	var out strings.Builder
	digest := overviewDigest{paths: make([]string, len(files)), scanner: scanner}
	unlisted := 0
	out.WriteString("Files:\n")
	for i, f := range files {
		digest.paths[i] = f.Path
		if unlisted > 0 || out.Len()+len(f.Path) > maxDigestPaths {
			unlisted++
			continue
		}
		out.WriteString(f.Path + "\n")
	}
	if unlisted > 0 {
		fmt.Fprintf(&out, "and %d more\n", unlisted)
	}
	slices.SortStableFunc(files, func(a, b Entry) int {
		return cmp.Or(cmp.Compare(digestRank(a.Path), digestRank(b.Path)), cmp.Compare(depth(a), depth(b)), cmp.Compare(b.Size, a.Size))
	})
	for _, f := range files[:min(len(files), maxDigestReads)] {
		excerpt, err := readExcerpt(ctx, objects, commit, f, scanner)
		if err != nil {
			return overviewDigest{}, err
		}
		if section := "\n=== " + f.Path + "\n" + excerpt + "\n"; excerpt != "" && out.Len()+len(section) <= MaxOverviewDigest {
			out.WriteString(section)
		}
	}
	digest.text = out.String()
	return digest, nil
}

// readExcerpt reads the start of the text of f, a file of commit, up to maxDigestExcerpt bytes; "" for a file that is
// binary, too large to search, or in which scanner finds a secret, wherever in it that is.
func readExcerpt(ctx context.Context, objects ObjectReader, commit string, f Entry, scanner *publication.Scanner) (string, error) {
	if f.Size > maxScannedFile {
		return "", nil
	}
	blob, err := objects.Blob(ctx, commit, f.Path, maxScannedFile)
	if err != nil {
		return "", fmt.Errorf("reading %s: %w", f.Path, err)
	}
	if Binary(blob.Content, blob.Truncated) || len(scanner.Scan(blob.Content)) > 0 {
		return "", nil
	}
	excerpt := blob.Content
	if len(excerpt) > maxDigestExcerpt {
		excerpt = excerpt[:maxDigestExcerpt]
	}
	// One that was cut may end inside a character, which goes.
	return strings.TrimSpace(strings.ToValidUTF8(string(excerpt), "")), nil
}
