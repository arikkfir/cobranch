package markdown

import (
	"errors"
	"fmt"
	"io"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"

	"cobranch.dev/internal/services/orgs"
)

// maxPageDepth is how many elements deep a page nests at most: what a comparison does for a page's text it does at
// each level around it.
const maxPageDepth = 100

// voidAtoms are the elements that hold nothing, and have no end tag.
var voidAtoms = map[atom.Atom]bool{
	atom.Area: true, atom.Base: true, atom.Br: true, atom.Col: true, atom.Embed: true, atom.Hr: true, atom.Img: true, atom.Input: true,
	atom.Keygen: true, atom.Link: true, atom.Meta: true, atom.Param: true, atom.Source: true, atom.Track: true, atom.Wbr: true,
}

// parsePage parses page, an HTML document as a browser writes one (innerHTML), as the children of a body, without its
// comments. field names the page in the ValidationError that refuses one nested over maxPageDepth. It takes the tags as
// they are written, without the elements a browser adds as it reads them, which the one that wrote the page did
// already: each tag makes one node at most, so the page's length bounds what it takes.
func parsePage(page, field string) (*html.Node, error) {
	body := &html.Node{Type: html.ElementNode, Data: "body", DataAtom: atom.Body}
	open := []*html.Node{body}
	z := html.NewTokenizer(strings.NewReader(page))
	for {
		kind := z.Next()
		if kind == html.ErrorToken {
			if err := z.Err(); !errors.Is(err, io.EOF) {
				return nil, fmt.Errorf("reading the page's tags: %w", err)
			}
			return body, nil
		}
		t, parent := z.Token(), open[len(open)-1]
		switch kind {
		case html.TextToken:
			parent.AppendChild(&html.Node{Type: html.TextNode, Data: t.Data})
		case html.StartTagToken, html.SelfClosingTagToken:
			n := &html.Node{Type: html.ElementNode, Data: t.Data, DataAtom: t.DataAtom, Attr: t.Attr, Namespace: namespaceIn(parent, t.DataAtom)}
			parent.AppendChild(n)
			if n.Namespace != "" {
				z.NextIsNotRawText()
			}
			if voidAtoms[n.DataAtom] || (kind == html.SelfClosingTagToken && n.Namespace != "") {
				continue
			}
			if len(open) > maxPageDepth {
				return nil, &orgs.ValidationError{Field: field, Code: "html.too_deep", Message: fmt.Sprintf("a page nests at most %d elements", maxPageDepth)}
			}
			open = append(open, n)
		case html.EndTagToken:
			open = closed(open, t.Data)
		}
	}
}

// closed is open, the elements a page's tags have opened, outermost first, without the innermost one named name and
// those inside it, which its end tag closes. A tag that closes none changes nothing, and the first element, the page's
// body, stays open.
func closed(open []*html.Node, name string) []*html.Node {
	for i := len(open) - 1; i > 0; i-- {
		if open[i].Data == name {
			return open[:i]
		}
	}
	return open
}

// namespaceIn is the namespace of an element named a inside parent, as html.Node names it: a drawing's and a formula's
// have their own, down to the HTML a drawing holds.
func namespaceIn(parent *html.Node, a atom.Atom) string {
	switch {
	case a == atom.Svg:
		return "svg"
	case a == atom.Math:
		return "math"
	case parent.Data == "foreignobject":
		return ""
	}
	return parent.Namespace
}
