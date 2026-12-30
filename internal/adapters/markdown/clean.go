package markdown

import (
	"errors"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/yuin/goldmark/ast"
	extast "github.com/yuin/goldmark/extension/ast"
	"github.com/yuin/goldmark/text"
)

// errUnclean is what Clean answers for a text that still leads elsewhere once it was cleaned.
var errUnclean = errors.New("the text still holds a picture, HTML or a link to elsewhere once cleaned")

// backticks matches the runs of backticks in a code block or a code span, which its fence must be longer than.
var backticks = regexp.MustCompile("`+")

// Clean answers src, Markdown that a model wrote, without what would send its reader, or their address, elsewhere
// (code.OverviewCleaner): its pictures, its raw HTML, and its links, whose words stay, but those to a path of the
// repository, which pathOf answers as a link writes it, or "" for a path the repository lacks. An address written out
// becomes code. Tables and footnotes go too, which a model isn't asked for. It writes src again from what the Renderer's
// own parser reads in it, and refuses an answer in which that parser still finds one of them: what is left out may join
// what stood on its two sides into another.
func (r *Renderer) Clean(src string, pathOf func(path string) string) (string, error) {
	c := cleaner{src: []byte(src), pathOf: pathOf}
	cleaned := c.blocks(r.md.Parser().Parse(text.NewReader(c.src)), "\n\n")
	clean := true
	left := cleaner{src: []byte(cleaned), pathOf: pathOf}
	err := ast.Walk(r.md.Parser().Parse(text.NewReader(left.src)), func(n ast.Node, _ bool) (ast.WalkStatus, error) {
		switch n := n.(type) {
		case *ast.Image, *ast.RawHTML, *ast.HTMLBlock, *ast.AutoLink:
			clean = false
		case *ast.Link:
			clean = clean && left.target(n) != ""
		}
		return ast.WalkContinue, nil
	})
	if err != nil || !clean {
		return "", errors.Join(errUnclean, err)
	}
	return cleaned, nil
}

// cleaner writes the nodes of a parsed document, src, as Markdown again, without what Clean takes out.
type cleaner struct {
	src    []byte
	pathOf func(path string) string
}

// blocks writes the blocks that parent holds, with between between them.
func (c cleaner) blocks(parent ast.Node, between string) string {
	var out []string
	for n := parent.FirstChild(); n != nil; n = n.NextSibling() {
		if written := c.block(n); written != "" {
			out = append(out, written)
		}
	}
	return strings.Join(out, between)
}

// block writes one block; "" for one that goes.
func (c cleaner) block(n ast.Node) string {
	switch n := n.(type) {
	case *ast.Heading:
		words := strings.Join(strings.Fields(c.inlines(n)), " ")
		if words == "" {
			return ""
		}
		return strings.Repeat("#", n.Level) + " " + words
	case *ast.Paragraph, *ast.TextBlock:
		return strings.TrimSpace(c.inlines(n))
	case *ast.List:
		return c.list(n)
	case *ast.Blockquote:
		return indented(c.blocks(n, "\n\n"), "> ", "> ")
	case *ast.FencedCodeBlock:
		return fenced(string(n.Language(c.src)), string(n.Lines().Value(c.src)))
	case *ast.CodeBlock:
		return fenced("", string(n.Lines().Value(c.src)))
	}
	return ""
}

// list writes a list, numbered from where it starts when it is one that numbers.
func (c cleaner) list(l *ast.List) string {
	between := "\n\n"
	if l.IsTight {
		between = "\n"
	}
	var out []string
	number := l.Start
	for item := l.FirstChild(); item != nil; item = item.NextSibling() {
		marker := "- "
		if l.IsOrdered() {
			marker = strconv.Itoa(number) + ". "
			number++
		}
		if written := c.blocks(item, between); written != "" {
			out = append(out, indented(written, marker, strings.Repeat(" ", len(marker))))
		}
	}
	return strings.Join(out, between)
}

// inlines writes what a block, or something in its text, holds.
func (c cleaner) inlines(parent ast.Node) string {
	var out strings.Builder
	for n := parent.FirstChild(); n != nil; n = n.NextSibling() {
		out.WriteString(c.inline(n))
	}
	return out.String()
}

// inline writes one part of a block's text; "" for one that goes.
func (c cleaner) inline(n ast.Node) string {
	switch n := n.(type) {
	case *ast.Text:
		written := string(n.Segment.Value(c.src))
		if n.SoftLineBreak() || n.HardLineBreak() {
			written += "\n"
		}
		return written
	case *ast.CodeSpan:
		return codeSpan(c.inlines(n))
	case *ast.AutoLink:
		return codeSpan(string(n.Label(c.src)))
	case *ast.Emphasis:
		if inner := c.inlines(n); strings.TrimSpace(inner) != "" {
			return strings.Repeat("*", n.Level) + inner + strings.Repeat("*", n.Level)
		}
		return ""
	case *extast.Strikethrough:
		return "~~" + c.inlines(n) + "~~"
	case *ast.Link:
		words, target := c.inlines(n), c.target(n)
		if target == "" || strings.TrimSpace(words) == "" {
			return words
		}
		return "[" + words + "](" + target + ")"
	}
	return ""
}

// target is where l leads, when that is a path of the repository, as c.pathOf writes it; "" for a link to anywhere else.
func (c cleaner) target(l *ast.Link) string {
	u, err := url.Parse(string(l.Destination))
	if err != nil || u.Scheme != "" || u.Host != "" || u.Path == "" {
		return ""
	}
	p, ok := resolve("", u.Path)
	if !ok {
		return ""
	}
	if p = c.pathOf(p); p == "" {
		return ""
	}
	// A path that starts like an address's scheme would read as an address: ./ says that it is none.
	return "./" + strings.NewReplacer("(", "%28", ")", "%29").Replace(escape(p))
}

// indented is written with first before its first line and rest before each other that isn't empty.
func indented(written, first, rest string) string {
	lines := strings.Split(written, "\n")
	for i, line := range lines {
		switch {
		case i == 0:
			lines[i] = first + line
		case line != "" || strings.TrimSpace(rest) != "":
			lines[i] = strings.TrimRight(rest+line, " ")
		}
	}
	return strings.Join(lines, "\n")
}

// fenced is a code block of code, in language.
func fenced(language, code string) string {
	fence := strings.Repeat("`", max(3, longestRun(code)+1))
	return fence + strings.ReplaceAll(language, "`", "") + "\n" + strings.TrimRight(code, "\n") + "\n" + fence
}

// codeSpan is code within a text.
func codeSpan(code string) string {
	fence := strings.Repeat("`", longestRun(code)+1)
	if strings.HasPrefix(code, "`") || strings.HasSuffix(code, "`") {
		code = " " + code + " "
	}
	return fence + code + fence
}

// longestRun is how many backticks stand in a row in code, at most.
func longestRun(code string) int {
	longest := 0
	for _, run := range backticks.FindAllString(code, -1) {
		longest = max(longest, len(run))
	}
	return longest
}
