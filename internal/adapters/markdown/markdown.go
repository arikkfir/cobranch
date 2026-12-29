// Package markdown renders a repository's Markdown as GitHub-flavoured Markdown, into HTML that runs nothing and loads
// nothing from outside the installation but images from other hosts, which the viewer's browser loads: code.Renderer,
// which the code service renders Markdown files and READMEs with
// (https://github.com/arikkfir-org/cobranch/blob/main/docs/cobranch/designs/code-browsing.mdx, "Markdown").
package markdown

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"path"
	"regexp"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/microcosm-cc/bluemonday"
	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/parser"
	gmhtml "github.com/yuin/goldmark/renderer/html"
	"github.com/yuin/goldmark/text"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"

	"cobranch.dev/internal/services/code"
)

var tracer = otel.Tracer("cobranch.dev/internal/adapters/markdown")

// idPrefix starts every id and name a document's HTML holds, so that no document clobbers its page's own, as GitHub's.
const idPrefix = "user-content-"

// dataImage matches the data URLs of the images a document may hold inline: PNG, JPEG, GIF and WebP.
var dataImage = regexp.MustCompile(`^data:image/(png|jpeg|gif|webp);base64,`)

// Renderer renders Markdown with goldmark and GitHub's extensions, keeps its raw HTML, points its relative links at
// the Console's pages and its relative images at the REST API's raw bytes, keeps images from elsewhere at their URLs,
// then sanitizes what is left with an allow-list in the spirit of GitHub's. With references, a text someone wrote in
// Cobranch then links the people and agents of its organization that its @usernames name, and the branches it cites by
// their numbers.
type Renderer struct {
	console    string
	rest       string
	md         goldmark.Markdown
	policy     *bluemonday.Policy
	references code.References
}

// New returns a Renderer whose links reach the Console at console and whose images reach the REST API at rest, each
// without a trailing slash; a nil URL is the root of the page's own host.
func New(console, rest *url.URL) *Renderer {
	md := goldmark.New(
		goldmark.WithExtensions(tables{},
			extension.Strikethrough, extension.Linkify, extension.TaskList, extension.Footnote),
		goldmark.WithParserOptions(parser.WithAutoHeadingID()),
		goldmark.WithRendererOptions(gmhtml.WithUnsafe()),
	)
	return &Renderer{console: base(console), rest: base(rest), md: md, policy: policy()}
}

// base is u without a trailing slash, or "" for none.
func base(u *url.URL) string {
	if u == nil {
		return ""
	}
	return strings.TrimSuffix(u.String(), "/")
}

// policy is the allow-list a document's HTML keeps: bluemonday's for content people write, with code blocks'
// languages, alignments, details, a task list's checkboxes, images' sizes and inline images, and ids that start with
// idPrefix.
func policy() *bluemonday.Policy {
	p := bluemonday.UGCPolicy()
	p.AllowAttrs("id").Matching(regexp.MustCompile(`^` + idPrefix + `\S+$`)).Globally()
	p.AllowAttrs("name").Matching(regexp.MustCompile(`^` + idPrefix + `\S+$`)).OnElements("a")
	p.AllowAttrs("class").Matching(regexp.MustCompile(`^language-[\w+#.-]+$`)).OnElements("code")
	p.AllowAttrs("align").Matching(regexp.MustCompile(`^(?i)(left|right|center|justify)$`)).
		OnElements("p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "img", "table", "th", "td", "tr")
	p.AllowElements("details", "summary", "kbd", "sup", "sub", "ins", "del", "s", "mark", "picture")
	p.AllowAttrs("open").OnElements("details")
	p.AllowAttrs("type").Matching(regexp.MustCompile(`^checkbox$`)).OnElements("input")
	p.AllowAttrs("checked", "disabled").OnElements("input")
	p.AllowAttrs("width", "height").Matching(regexp.MustCompile(`^\d+%?$`)).OnElements("img")
	p.AllowURLSchemes("http", "https", "mailto")
	p.AllowDataURIImages()
	return p
}

// Render renders src, the Markdown of the file doc names, as HTML (code.Renderer).
func (r *Renderer) Render(ctx context.Context, src []byte, doc code.Document) (string, error) {
	ctx, span := tracer.Start(ctx, "markdown.Renderer.Render")
	defer span.End()
	span.SetAttributes(attribute.String("cobranch.path", doc.Path), attribute.String("cobranch.commit", doc.Commit),
		attribute.Int("cobranch.markdown.size", len(src)))
	body, err := r.render(ctx, src, doc)
	if err != nil {
		span.SetStatus(codes.Error, err.Error())
		span.RecordError(err)
		return "", err
	}
	return serialize(children(body)...), nil
}

// render renders src, the Markdown of doc, as the children of a body. A document whose HTML would be far longer than
// it, or nests deeper than the HTML parser reads, shows as its source instead.
func (r *Renderer) render(ctx context.Context, src []byte, doc code.Document) (*html.Node, error) {
	sourceShown := func(reason string) (*html.Node, error) {
		trace.SpanFromContext(ctx).AddEvent("markdown.source_shown", trace.WithAttributes(attribute.String("cobranch.path", doc.Path),
			attribute.String("cobranch.commit", doc.Commit), attribute.String("reason", reason)))
		return sourceBody(src), nil
	}
	parsed, maxLength := r.md.Parser().Parse(text.NewReader(src)), maxAdded(len(src))
	if linksLength(parsed) > maxLength {
		return sourceShown("its links are too long")
	}
	var out bytes.Buffer
	if err := r.md.Renderer().Render(&out, src, parsed); err != nil {
		return nil, fmt.Errorf("rendering the Markdown of %s: %w", doc.Path, err)
	}
	if out.Len() > maxLength {
		return sourceShown("its HTML is too long")
	}
	rewritten, err := r.rewrite(out.Bytes(), doc)
	if err != nil {
		return nil, err
	}
	body, err := parseSanitized(r.policy.Sanitize(rewritten))
	if err != nil { // the HTML comes from memory, so only what it holds fails
		return sourceShown(err.Error())
	}
	if err := r.refer(ctx, body, doc); err != nil {
		return nil, err
	}
	return body, nil
}

// linksLength is how much HTML the addresses and titles of the links and images of parsed, a document's Markdown,
// write: each link that names a reference writes the reference's own again.
func linksLength(parsed ast.Node) int {
	length := 0
	_ = ast.Walk(parsed, func(n ast.Node, entering bool) (ast.WalkStatus, error) { // the function returns no error
		if entering {
			switch n := n.(type) {
			case *ast.Link:
				length += len(n.Destination) + len(n.Title)
			case *ast.Image:
				length += len(n.Destination) + len(n.Title)
			}
		}
		return ast.WalkContinue, nil
	})
	return length
}

// sourceBody is a body that shows src, a document's Markdown, as it is written, in a code block.
func sourceBody(src []byte) *html.Node {
	body := &html.Node{Type: html.ElementNode, Data: "body", DataAtom: atom.Body}
	pre := &html.Node{Type: html.ElementNode, Data: "pre", DataAtom: atom.Pre}
	block := &html.Node{Type: html.ElementNode, Data: "code", DataAtom: atom.Code}
	block.AppendChild(&html.Node{Type: html.TextNode, Data: string(src)})
	pre.AppendChild(block)
	body.AppendChild(pre)
	return body
}

// RenderText renders text, written in organization orgID, whose slug is org, on its Console page at path, as HTML
// whose relative links resolve beside that page, whose @usernames mention the organization's people and agents, and
// whose citations link its branches (agents.Markdown).
func (r *Renderer) RenderText(ctx context.Context, text, org string, orgID uuid.UUID, path string) (string, error) {
	return r.Render(ctx, []byte(text), code.Document{Org: org, Path: path, MentionOrgID: orgID})
}

// rewrite points the links and images of rendered, the HTML of doc's Markdown, where the Console reads them, prefixes
// its ids and names, and keeps only disabled checkboxes of its inputs. It takes the tags one by one, as they are
// written, closed or not.
func (r *Renderer) rewrite(rendered []byte, doc code.Document) (string, error) {
	var out strings.Builder
	z := html.NewTokenizer(bytes.NewReader(rendered))
	for {
		switch z.Next() {
		case html.ErrorToken:
			if err := z.Err(); !errors.Is(err, io.EOF) {
				return "", fmt.Errorf("reading the HTML of %s: %w", doc.Path, err)
			}
			return out.String(), nil
		case html.StartTagToken, html.SelfClosingTagToken:
			if t := z.Token(); r.tag(&t, doc) {
				out.WriteString(t.String())
			}
		default:
			out.Write(z.Raw())
		}
	}
}

// tag rewrites t, a start tag of doc's HTML, and reports whether it stays.
func (r *Renderer) tag(t *html.Token, doc code.Document) bool {
	for i, a := range t.Attr {
		if (a.Key == "id" || a.Key == "name") && a.Val != "" && !strings.HasPrefix(a.Val, idPrefix) {
			t.Attr[i].Val = idPrefix + a.Val
		}
	}
	removeAttr(&t.Attr, "srcset")
	switch t.DataAtom {
	case atom.A:
		if href, ok := attr(t.Attr, "href"); ok {
			setOrRemove(&t.Attr, "href", r.link(href, doc))
		}
	case atom.Img, atom.Image: // a browser reads image as img
		t.DataAtom, t.Data = atom.Img, atom.Img.String()
		return r.image(t, doc)
	case atom.Input:
		if kind, _ := attr(t.Attr, "type"); !strings.EqualFold(kind, "checkbox") {
			return false
		}
		removeAttr(&t.Attr, "disabled")
		t.Attr = append(t.Attr, html.Attribute{Key: "disabled"})
	}
	return true
}

// image points img, an image's tag, at the REST API's raw bytes when it is in the repository, and keeps it when it is an
// inline image or from elsewhere. It reports whether img stays.
func (r *Renderer) image(img *html.Token, doc code.Document) bool {
	src, _ := attr(img.Attr, "src")
	u, err := url.Parse(strings.TrimSpace(src))
	switch {
	case err != nil || src == "":
		return false
	case strings.EqualFold(u.Scheme, "data"):
		return dataImage.MatchString(src)
	case u.Scheme != "" || u.Host != "":
		return r.outside(img, u)
	}
	p, ok := resolve(doc.Path, u.Path)
	if !ok || p == "" || doc.Repo == "" { // an organization's document has no files to show
		return false
	}
	setOrRemove(&img.Attr, "src", r.rest+"/v1/orgs/"+url.PathEscape(doc.Org)+"/repos/"+url.PathEscape(doc.Repo)+"/raw?"+
		url.Values{"ref": {doc.Commit}, "path": {p}}.Encode())
	return true
}

// outside points img, the tag of an image from elsewhere, at its host, which says how long it may be kept, for the
// viewer's browser to load: at https when its URL names a host alone. Only an http or https URL stays.
func (r *Renderer) outside(img *html.Token, u *url.URL) bool {
	if u.Scheme == "" {
		u.Scheme = "https"
	}
	if scheme := strings.ToLower(u.Scheme); scheme != "http" && scheme != "https" {
		return false
	}
	setOrRemove(&img.Attr, "src", u.String())
	return true
}

// link is where href, a link of doc, points: a URL of http, https or mailto as it is, at https when it names a host
// alone; an anchor of the document with idPrefix; a path in the repository, relative to doc or from the root, at the
// Console's page of it at doc's ref, its tree's when it ends in a slash, with the rest of href; "" for anything else.
func (r *Renderer) link(href string, doc code.Document) string {
	u, err := url.Parse(strings.TrimSpace(href))
	switch {
	case err != nil:
		return ""
	case u.Scheme != "" || u.Host != "":
		if u.Scheme == "" {
			u.Scheme = "https"
		}
		if scheme := strings.ToLower(u.Scheme); scheme == "http" || scheme == "https" || scheme == "mailto" {
			return u.String()
		}
		return ""
	case u.Path == "":
		if u.Fragment == "" {
			return ""
		}
		return "#" + anchor(u.Fragment)
	}
	if doc.Repo == "" {
		return r.organizationLink(u, doc)
	}
	p, ok := resolve(doc.Path, u.Path)
	if !ok {
		return ""
	}
	kind := "blob"
	if p == "" || strings.HasSuffix(u.Path, "/") {
		kind = "tree"
	}
	out := r.console + "/" + url.PathEscape(doc.Org) + "/" + url.PathEscape(doc.Repo) + "/" + kind + "/" + escape(doc.Ref)
	if p != "" {
		out += "/" + escape(p)
	}
	return out + rest(u)
}

// organizationLink is where u, a path link of doc, a document of an organization's rather than of a repository's, such
// as an issue's description, points: the Console's page at that path, from the Console's root when it starts with a
// slash, or else from the organization's pages beside doc, as a browser resolves a link on doc's own page; "" when it
// climbs above them.
func (r *Renderer) organizationLink(u *url.URL, doc code.Document) string {
	out := r.console + u.EscapedPath()
	if !strings.HasPrefix(u.Path, "/") {
		p, ok := resolve(doc.Path, u.Path)
		if !ok {
			return ""
		}
		out = r.console + "/" + url.PathEscape(doc.Org) + "/" + escape(p)
	}
	return out + rest(u)
}

// rest is what follows u's path, its query and its fragment, as they are written: the page there reads them, which may
// name a file's lines or a message as well as a heading.
func rest(u *url.URL) string {
	out := ""
	if u.RawQuery != "" {
		out += "?" + u.RawQuery
	}
	if u.Fragment != "" {
		out += "#" + u.EscapedFragment()
	}
	return out
}

// anchor is the id a fragment of a link within a document names in its HTML: with idPrefix.
func anchor(fragment string) string {
	if strings.HasPrefix(fragment, idPrefix) {
		return url.PathEscape(fragment)
	}
	return url.PathEscape(idPrefix + fragment)
}

// resolve is the repository path that ref, a link of the file at doc, names: from the repository's root when it
// starts with a slash, else from doc's directory; false when it climbs above the root.
func resolve(doc, ref string) (string, bool) {
	var parts []string
	if dir := path.Dir(doc); dir != "." && !strings.HasPrefix(ref, "/") {
		parts = strings.Split(dir, "/")
	}
	for _, part := range strings.Split(ref, "/") {
		switch part {
		case "", ".":
		case "..":
			if len(parts) == 0 {
				return "", false
			}
			parts = parts[:len(parts)-1]
		default:
			parts = append(parts, part)
		}
	}
	return strings.Join(parts, "/"), true
}

// escape escapes each of p's segments for a URL's path.
func escape(p string) string {
	parts := strings.Split(p, "/")
	for i, part := range parts {
		parts[i] = url.PathEscape(part)
	}
	return strings.Join(parts, "/")
}

// attr is the value of attribute key among attrs, and whether they hold it.
func attr(attrs []html.Attribute, key string) (string, bool) {
	for _, a := range attrs {
		if a.Key == key {
			return a.Val, true
		}
	}
	return "", false
}

// setOrRemove sets attribute key of attrs to val, or removes it when val is "".
func setOrRemove(attrs *[]html.Attribute, key, val string) {
	removeAttr(attrs, key)
	if val != "" {
		*attrs = append(*attrs, html.Attribute{Key: key, Val: val})
	}
}

// removeAttr removes attribute key from attrs.
func removeAttr(attrs *[]html.Attribute, key string) {
	*attrs = slices.DeleteFunc(*attrs, func(a html.Attribute) bool { return a.Key == key })
}
