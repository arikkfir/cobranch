package markdown

import (
	"fmt"
	"slices"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// formattingAtoms are the elements the sanitizer keeps that a browser opens again in the block after the one they were
// left open in.
var formattingAtoms = map[atom.Atom]bool{
	atom.A: true, atom.B: true, atom.Code: true, atom.Em: true, atom.I: true, atom.S: true, atom.Small: true, atom.Strike: true,
	atom.Strong: true, atom.Tt: true, atom.U: true,
}

// parseSanitized parses page, a document's sanitized HTML, as the children of a body, as a browser does. It fails for
// one nested deeper than the parser reads, and for one that grows by more than maxAdded as it is read.
func parseSanitized(page string) (*html.Node, error) {
	if maxLength := maxAdded(len(page)); addedLength(page, maxLength) > maxLength {
		return nil, fmt.Errorf("the HTML's open tags add over %d bytes to its %d", maxLength, len(page))
	}
	body := &html.Node{Type: html.ElementNode, Data: "body", DataAtom: atom.Body}
	nodes, err := html.ParseFragment(strings.NewReader(page), body)
	if err != nil {
		return nil, fmt.Errorf("parsing the HTML: %w", err)
	}
	for _, n := range nodes {
		body.AppendChild(n)
	}
	return body, nil
}

// maxAdded is how much HTML a document of length bytes may gain, beyond what its own text writes.
func maxAdded(length int) int {
	return 64<<10 + 16*length
}

// addedLength is the most that a browser adds to page, a document's sanitized HTML, as it opens again in each block
// the formatting that the ones before it left open. It reckons that at every tag and text, where a browser does it once
// a block: that is too much, but takes no rule for when. It stops reading once that is over maxLength.
func addedLength(page string, maxLength int) int {
	var open openTags
	added := 0
	z := html.NewTokenizer(strings.NewReader(page))
	for added <= maxLength {
		kind := z.Next()
		if kind == html.ErrorToken {
			break
		}
		length := len(z.Raw())
		name, _ := z.TagName() // empty for anything but a tag
		switch a := atom.Lookup(name); {
		case a == atom.Hr || a == atom.Col:
			open.reopen()
		case len(name) == 0 || voidAtoms[a]:
		case kind == html.EndTagToken:
			open.end(a)
		default:
			open.start(a, length)
		}
		added += open.reopenedLength
	}
	return added
}

// openTags are the tags of a page that may be open where addedLength reads it, or, for formatting, that a browser may
// open again there. A tag leaves them once it is surely closed: what a browser holds is always among them.
type openTags struct {
	tags []openTag // outermost first
	// reopenedLength is what a browser adds when it opens again all the formatting that a block may have closed.
	reopenedLength int
}

// openTag is a start tag of openTags.
type openTag struct {
	atom atom.Atom
	// length is what opening the element again adds.
	length int
	// reopened is whether length is in reopenedLength, as it is for all the tags before one that is.
	reopened bool
}

// maxClosedBlocks is how many blocks an end tag of formatting closes it through at most, as HTML's rules have it.
const maxClosedBlocks = 7

// start opens the element named a, whose start tag is length bytes long. A link closes the one before it.
func (o *openTags) start(a atom.Atom, length int) {
	if a == atom.A {
		o.closeFormatting(a)
	}
	if formattingAtoms[a] {
		o.tags = append(o.tags, openTag{atom: a, length: length + 16}) // with its end tag, and some for holding it
		return
	}
	o.tags = append(o.tags, openTag{atom: a})
	o.reopen()
}

// end reads an end tag of a. One of a block closes the innermost block, when that is what it names; what any other
// does depends on what is truly open, so it surely closes nothing.
func (o *openTags) end(a atom.Atom) {
	if formattingAtoms[a] {
		o.closeFormatting(a)
		return
	}
	o.reopen()
	for i := len(o.tags) - 1; i >= 0; i-- {
		if !formattingAtoms[o.tags[i].atom] {
			if o.tags[i].atom == a {
				o.tags = slices.Delete(o.tags, i, i+1)
			}
			return
		}
	}
}

// closeFormatting closes the innermost a, an element of formatting, unless it is outside a table that may be open or
// too many blocks away. Whatever was opened inside it closes too, and opens again.
func (o *openTags) closeFormatting(a atom.Atom) {
	blockCount := 0
	for i := len(o.tags) - 1; i >= 0; i-- {
		t := o.tags[i]
		if t.atom == a {
			if i < len(o.tags)-1 {
				o.reopen()
			}
			if o.tags[i].reopened {
				o.reopenedLength -= t.length
			}
			o.tags = slices.Delete(o.tags, i, i+1)
			return
		}
		if !formattingAtoms[t.atom] {
			blockCount++
		}
		if t.atom == atom.Table || t.atom == atom.Td || t.atom == atom.Th || t.atom == atom.Caption || blockCount > maxClosedBlocks {
			break
		}
	}
	o.reopen()
}

// reopen takes all formatting as closed by a block, which a browser opens again.
func (o *openTags) reopen() {
	for i := len(o.tags) - 1; i >= 0 && !o.tags[i].reopened; i-- {
		o.tags[i].reopened = true
		o.reopenedLength += o.tags[i].length
	}
}
