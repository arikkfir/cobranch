package rest

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"mime"
	"net/http"
	"path"
	"strings"

	"cobranch.dev/internal/adapters/rest/codeapi"
	"cobranch.dev/internal/adapters/rest/commonapi"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/git"
	"cobranch.dev/internal/services/repos"
)

// shape is the version of the shape of a tree's, a file's and a diff's answers, which their ETags hold beside the commit
// and the path: a change of what the API answers for them bumps it, so no client keeps an answer of the old shape.
const shape = "3"

// rawPolicy is raw bytes' Content Security Policy: they load images of their own origin and data URLs alone, and run
// nothing, so an HTML or SVG file opened on the API's origin, which holds the session cookie, can't act for its
// visitor.
const rawPolicy = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox"

// diffHTMLPattern is diffHTML's route: a POST for the length of what it compares, which an app its person let only read
// reaches as the read it is (admit).
const diffHTMLPattern = http.MethodPost + " " + BaseURL + "/orgs/{org}/repos/{repo}/html-diff"

// codeFail is fail for the code's reads: 404 with the code of what a ref or a path didn't find, and 503 without a Git
// server, or without a Markdown renderer.
func codeFail(err error) error {
	switch {
	case errors.Is(err, code.ErrRefNotFound):
		return refuse(http.StatusNotFound, "ref.not_found", "No branch, tag or commit of the repository has this name.")
	case errors.Is(err, code.ErrPathNotFound):
		return refuse(http.StatusNotFound, "path.not_found", "The commit holds nothing at this path.")
	case errors.Is(err, code.ErrNotTree):
		return refuse(http.StatusNotFound, "path.file", "The path holds a file, not a directory.")
	case errors.Is(err, code.ErrNotBlob):
		return refuse(http.StatusNotFound, "path.directory", "The path holds a directory, not a file.")
	case errors.Is(err, code.ErrSubmodule):
		return refuse(http.StatusNotFound, "path.submodule", "The path holds a submodule, whose files are another repository's.")
	case errors.Is(err, code.ErrUnavailable):
		return refuse(http.StatusServiceUnavailable, "git.unavailable", "This installation runs no Git server to read files with.")
	case errors.Is(err, code.ErrNoMarkdown):
		return refuse(http.StatusServiceUnavailable, "markdown.unavailable", "This installation renders no Markdown.")
	}
	return fail(err, "repository")
}

// etag is the strong entity tag of an answer of kind that the commit, the path, the ref asked and the organization's
// and the repository's slugs fix: a rendered README's links name the ref and the slugs, so the same commit asked
// another way, or after a rename, is another answer.
func etag(kind, commit, path, ref, org, repo string) string {
	sum := sha256.Sum256([]byte(strings.Join([]string{kind, shape, commit, path, ref, org, repo}, "\x00")))
	return `"` + hex.EncodeToString(sum[:16]) + `"`
}

// opaque is an entity tag's opaque part, without its quotes or a weak prefix: If-None-Match compares weakly.
func opaque(tag string) string {
	return strings.Trim(strings.TrimPrefix(strings.TrimSpace(tag), "W/"), `"`)
}

// matches reports whether an If-None-Match header names tag: as one of its list, or as *.
func matches(header *commonapi.IfNoneMatch, tag string) bool {
	if header == nil {
		return false
	}
	for t := range strings.SplitSeq(*header, ",") {
		if t = strings.TrimSpace(t); t == "*" || opaque(t) == opaque(tag) {
			return true
		}
	}
	return false
}

// refOf is the ref a request names, main when it names none.
func refOf(ref *codeapi.Ref) string {
	if ref == nil {
		return git.DefaultBranch
	}
	return *ref
}

// ListTags lists the repository's tags.
func (a api) ListTags(ctx context.Context, req codeapi.ListTagsRequestObject) (codeapi.ListTagsResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	tags, err := a.code.Tags(ctx, v, repo.ID)
	if err != nil {
		return nil, fail(err, "repository")
	}
	return codeapi.ListTags200JSONResponse{Tags: mapAll(tags, func(t code.Tag) codeapi.Tag { return codeapi.Tag{Name: t.Name, Target: t.Target} })}, nil
}

// GetTree answers the directory at a path of the commit a ref names, or 304 while the caller holds it.
func (a api) GetTree(ctx context.Context, req codeapi.GetTreeRequestObject) (codeapi.GetTreeResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	dir := ""
	if req.Params.Path != nil {
		dir = *req.Params.Path
	}
	tree, err := a.code.Tree(ctx, v, repo.ID, refOf(req.Params.Ref), dir)
	if err != nil {
		return nil, codeFail(err)
	}
	tag := etag("tree", tree.Commit, tree.Path, refOf(req.Params.Ref), req.Org, req.Repo)
	if matches(req.Params.IfNoneMatch, tag) {
		return codeapi.GetTree304Response{Headers: codeapi.GetTree304ResponseHeaders{ETag: tag}}, nil
	}
	body := codeapi.Tree{CommitSHA: tree.Commit, Path: tree.Path, Sha: tree.SHA, Entries: mapAll(tree.Entries, entry)}
	if tree.README != nil {
		readme := fileOf(*tree.README)
		body.Readme = &readme
	}
	return codeapi.GetTree200JSONResponse{Body: body, Headers: codeapi.GetTree200ResponseHeaders{ETag: tag}}, nil
}

// GetTreeCommits answers what last changed the directory at a path of the commit a ref names, or 304 while the caller
// holds it.
func (a api) GetTreeCommits(ctx context.Context, req codeapi.GetTreeCommitsRequestObject) (codeapi.GetTreeCommitsResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	dir := ""
	if req.Params.Path != nil {
		dir = *req.Params.Path
	}
	last, err := a.code.TreeCommits(ctx, v, repo.ID, refOf(req.Params.Ref), dir)
	if err != nil {
		return nil, codeFail(err)
	}
	body := codeapi.TreeCommits{CommitSHA: last.Commit, Path: last.Path, Count: last.Count, Entries: last.Entries, Commits: mapAll(last.Commits, commit)}
	if last.Latest != "" {
		body.LatestSHA = &last.Latest
	}
	tag, err := bodyTag("tree-commits", body, nil)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return codeapi.GetTreeCommits304Response{Headers: codeapi.GetTreeCommits304ResponseHeaders{ETag: tag}}, nil
	}
	return codeapi.GetTreeCommits200JSONResponse{Body: body, Headers: codeapi.GetTreeCommits200ResponseHeaders{ETag: tag}}, nil
}

// GetPaths answers the path of every file and symlink in the commit a ref names, or 304 while the caller holds them.
func (a api) GetPaths(ctx context.Context, req codeapi.GetPathsRequestObject) (codeapi.GetPathsResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	paths, err := a.code.Paths(ctx, v, repo.ID, refOf(req.Params.Ref))
	if err != nil {
		return nil, codeFail(err)
	}
	tag := etag("paths", paths.Commit, "", refOf(req.Params.Ref), req.Org, req.Repo)
	if matches(req.Params.IfNoneMatch, tag) {
		return codeapi.GetPaths304Response{Headers: codeapi.GetPaths304ResponseHeaders{ETag: tag}}, nil
	}
	body := codeapi.Paths{CommitSHA: paths.Commit, Paths: paths.Paths, Truncated: paths.Truncated}
	return codeapi.GetPaths200JSONResponse{Body: body, Headers: codeapi.GetPaths200ResponseHeaders{ETag: tag}}, nil
}

// GetBlame answers which commit last changed each line of the file at a path of the commit a ref names, or 304 while
// the caller holds it.
func (a api) GetBlame(ctx context.Context, req codeapi.GetBlameRequestObject) (codeapi.GetBlameResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	blame, err := a.code.Blame(ctx, v, repo.ID, refOf(req.Params.Ref), req.Params.Path)
	if err != nil {
		return nil, codeFail(err)
	}
	commits, err := a.commitsWithIssues(ctx, v, repo, blame.Commits)
	if err != nil {
		return nil, err
	}
	body := codeapi.Blame{CommitSHA: blame.Commit, Path: blame.Path, Commits: commits,
		Ranges: mapAll(blame.Ranges, func(r code.BlameRange) codeapi.BlameRange {
			return codeapi.BlameRange{Sha: r.SHA, Start: r.Start, Lines: r.Lines}
		})}
	tag, err := bodyTag("blame", body, nil)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return codeapi.GetBlame304Response{Headers: codeapi.GetBlame304ResponseHeaders{ETag: tag}}, nil
	}
	return codeapi.GetBlame200JSONResponse{Body: body, Headers: codeapi.GetBlame200ResponseHeaders{ETag: tag}}, nil
}

// GetMarkdownDiff answers the change of the Markdown file at a path between two commits, rendered as one document,
// or 304 while the caller holds it.
func (a api) GetMarkdownDiff(ctx context.Context, req codeapi.GetMarkdownDiffRequestObject) (codeapi.GetMarkdownDiffResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	d, err := a.code.MarkdownDiff(ctx, v, repo.ID, orEmpty(req.Params.Base), req.Params.Head, orEmpty(req.Params.OldPath), req.Params.Path)
	if err != nil {
		return nil, codeFail(err)
	}
	body := codeapi.MarkdownDiff{Path: d.Path, OldPath: d.OldPath, Html: d.HTML, Changed: d.Changed}
	if d.Base != "" {
		body.BaseSHA = &d.Base
	}
	if d.Head != "" {
		body.HeadSHA = &d.Head
	}
	tag, err := bodyTag("markdown-diff", body, nil)
	if err != nil {
		return nil, err
	}
	if matches(req.Params.IfNoneMatch, tag) {
		return codeapi.GetMarkdownDiff304Response{Headers: codeapi.GetMarkdownDiff304ResponseHeaders{ETag: tag}}, nil
	}
	return codeapi.GetMarkdownDiff200JSONResponse{Body: body, Headers: codeapi.GetMarkdownDiff200ResponseHeaders{ETag: tag}}, nil
}

// DiffHTML answers what changed from one HTML document to another, marked on one document, and keeps nothing.
func (a api) DiffHTML(ctx context.Context, req codeapi.DiffHTMLRequestObject) (codeapi.DiffHTMLResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	d, err := a.code.HTMLDiff(ctx, v, repo.ID, req.Body.OldHTML, req.Body.NewHTML)
	if err != nil {
		return nil, codeFail(err)
	}
	return codeapi.DiffHTML200JSONResponse{Html: d.HTML, Changed: d.Changed}, nil
}

func entry(e code.Entry) codeapi.TreeEntry {
	out := codeapi.TreeEntry{Name: e.Name, Path: e.Path, Kind: codeapi.TreeEntryKind(e.Kind), Mode: e.Mode, Sha: e.SHA}
	if e.Kind == code.KindBlob || e.Kind == code.KindSymlink {
		size := e.Size
		out.Size = &size
	}
	return out
}

// GetBlob answers the file or symlink at a path of the commit a ref names, or 304 while the caller holds it.
func (a api) GetBlob(ctx context.Context, req codeapi.GetBlobRequestObject) (codeapi.GetBlobResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	f, err := a.code.File(ctx, v, repo.ID, refOf(req.Params.Ref), req.Params.Path)
	if err != nil {
		return nil, codeFail(err)
	}
	tag := etag("blob", f.Commit, f.Path, refOf(req.Params.Ref), req.Org, req.Repo)
	if matches(req.Params.IfNoneMatch, tag) {
		return codeapi.GetBlob304Response{Headers: codeapi.GetBlob304ResponseHeaders{ETag: tag}}, nil
	}
	return codeapi.GetBlob200JSONResponse{Body: fileOf(f), Headers: codeapi.GetBlob200ResponseHeaders{ETag: tag}}, nil
}

// fileOf is f on the wire: its text unless it is binary, and its HTML when it rendered.
func fileOf(f code.File) codeapi.File {
	out := codeapi.File{CommitSHA: f.Commit, Path: f.Path, Name: f.Name, Kind: codeapi.FileKind(f.Kind), Mode: f.Mode, Sha: f.SHA, Size: f.Size,
		Binary: f.Binary, Truncated: f.Truncated}
	if !f.Binary {
		out.Text = &f.Text
	}
	if f.HTML != "" {
		out.Html = &f.HTML
	}
	return out
}

// GetRaw streams the bytes of the file or symlink at a path of the commit a ref names, as nothing that runs, or
// answers 304 while the caller holds them: their ETag is their blob's object, which their content fixes. Asked at the
// full name of the commit it resolves to, as a Markdown document's images are, they never change, so the browser
// keeps them (rawCache).
func (a api) GetRaw(ctx context.Context, req codeapi.GetRawRequestObject) (codeapi.GetRawResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	raw, err := a.code.Raw(ctx, v, repo.ID, refOf(req.Params.Ref), req.Params.Path)
	if err != nil {
		return nil, codeFail(err)
	}
	tag, cache := `"`+raw.SHA+`"`, rawCache(refOf(req.Params.Ref), raw.Commit)
	if matches(req.Params.IfNoneMatch, tag) {
		_ = raw.Body.Close() // nothing was read, and nothing will be
		return codeapi.GetRaw304Response{Headers: codeapi.GetRaw304ResponseHeaders{ETag: tag, CacheControl: cache}}, nil
	}
	body := bufio.NewReaderSize(raw.Body, 8192)
	probe, _ := body.Peek(code.MediaProbe) // a shorter file peeks whole, and a failed read shows as the body's
	mediaType := code.MediaTypeOf(raw.Path, probe, int64(len(probe)) < raw.Size)
	headers := codeapi.GetRaw200ResponseHeaders{ETag: tag, CacheControl: cache, ContentSecurityPolicy: rawPolicy, XContentTypeOptions: "nosniff",
		CrossOriginResourcePolicy: "same-site"}
	if mediaType == code.MediaBinary || (req.Params.Download != nil && *req.Params.Download) {
		disposition := mime.FormatMediaType("attachment", map[string]string{"filename": path.Base(raw.Path)})
		headers.ContentDisposition = &disposition
	}
	return codeapi.GetRaw200AsteriskResponse{Body: readCloser{Reader: body, Closer: raw.Body}, Headers: headers, ContentType: contentType(mediaType), ContentLength: raw.Size}, nil
}

// rawCache is the Cache-Control of raw bytes asked at ref, which resolved to commit: kept for a year when ref is the
// commit's full name, since a commit's bytes never change; revalidated each time, as every answer, when it is a
// branch or a tag, even one named like a commit.
func rawCache(ref, commit string) string {
	if commit != "" && strings.EqualFold(ref, commit) {
		return "private, max-age=31536000, immutable"
	}
	return "private, no-cache"
}

// readCloser reads from Reader and closes Closer.
type readCloser struct {
	io.Reader
	io.Closer
}

// contentType is the Content-Type of a file of mediaType, which code.MediaTypeOf answered: text's says it is UTF-8.
func contentType(mediaType string) string {
	if mediaType == code.MediaText {
		return mediaType + "; charset=utf-8"
	}
	return mediaType
}

// viewerAndRepo is the request's viewer and the repository whose code the path names, which they read.
func (a api) viewerAndRepo(ctx context.Context, orgSlug, slug string) (repos.Viewer, repos.Repository, error) {
	v, err := viewer(ctx)
	if err != nil {
		return repos.Viewer{}, repos.Repository{}, err
	}
	repo, err := a.codeRepo(ctx, v, orgSlug, slug)
	if err != nil {
		return repos.Viewer{}, repos.Repository{}, err
	}
	return v, repo, nil
}
