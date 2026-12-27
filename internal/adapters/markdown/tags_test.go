package markdown

import (
	"fmt"
	"math/rand/v2"
	"strings"
	"testing"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// TestAddedLength holds addedLength to what the parser really adds, on pages of random tags, closed or not.
func TestAddedLength(t *testing.T) {
	t.Parallel()
	random := rand.New(rand.NewPCG(1, 2)) // the same pages each run
	for _, names := range []string{
		"a b i p div",
		"a b p div table tr td",
		"a div",
		"b table",
		"b table col",
		"b table td",
		"b p table",
		"b p hr",
		"a p table caption",
		"a code em table thead tbody tr td th caption col li ul p h1 h2 span details summary dl dt dd pre section br hr img sup",
	} {
		t.Run(names, func(t *testing.T) {
			for range 1000 {
				checkAddedLength(t, randomPage(random, strings.Fields(names)))
			}
		})
	}
	// An end tag inside a table closes nothing around it.
	for _, unit := range []string{`<div><b id="%d"><table></b></table></div>`, `<table><b id="%d"><td></b></td></table>`} {
		t.Run(unit, func(t *testing.T) {
			var page strings.Builder
			for i := range 40 {
				fmt.Fprintf(&page, unit, i)
			}
			checkAddedLength(t, page.String()+strings.Repeat("<p>x", 200))
		})
	}
	// An end tag closes its element through a few blocks, and past those leaves it open.
	for blockCount := range 12 {
		t.Run(fmt.Sprintf("%d blocks", blockCount), func(t *testing.T) {
			checkAddedLength(t, `<b id="`+strings.Repeat("x", 1000)+`">`+strings.Repeat("<div>", blockCount)+"x</b>"+
				strings.Repeat("</div>", blockCount)+strings.Repeat("<p>x", 200))
		})
	}
}

// checkAddedLength fails t when the parser adds more to page than addedLength tells.
func checkAddedLength(t *testing.T, page string) {
	t.Helper()
	body := &html.Node{Type: html.ElementNode, Data: "body", DataAtom: atom.Body}
	nodes, err := html.ParseFragment(strings.NewReader(page), body)
	if err != nil {
		return // nested too deep
	}
	length := 0
	for _, n := range nodes {
		length += formattingLength(n)
	}
	if added, most := length-writtenLength(page), addedLength(page, 1<<30); added > most {
		t.Fatalf("addedLength() = %d, and the parser added %d to %s", most, added, page)
	}
}

// randomPage is a page of tags of names, each written once or several times in a row, a stretch of which repeats.
func randomPage(random *rand.Rand, names []string) string {
	endShare, id := random.Float64()/2, 0
	tag := func() string {
		name := names[random.IntN(len(names))]
		switch at := random.Float64(); {
		case at < 0.25:
			return "x"
		case at < 0.25+endShare:
			return "</" + name + ">"
		case formattingAtoms[atom.Lookup([]byte(name))]:
			id++
			return fmt.Sprintf(`<%s id="%0100d">`, name, id)
		}
		return "<" + name + ">"
	}
	stretch := func(tagCount int) string {
		var b strings.Builder
		for range tagCount {
			b.WriteString(strings.Repeat(tag(), max(1, random.IntN(50)-39)))
		}
		return b.String()
	}
	return stretch(random.IntN(20)) + strings.Repeat(stretch(1+random.IntN(12)), 1+random.IntN(12)) + strings.Repeat(stretch(random.IntN(4)), 1+random.IntN(20))
}

// writtenLength is the length of the formatting tags of page, each with an end tag.
func writtenLength(page string) int {
	length := 0
	for z := html.NewTokenizer(strings.NewReader(page)); z.Next() != html.ErrorToken; {
		if t := z.Token(); t.Type == html.StartTagToken && formattingAtoms[t.DataAtom] {
			length += len(t.String()) + len(t.Data) + 3
		}
	}
	return length
}

// formattingLength is the length of the tags of the formatting n holds, itself included.
func formattingLength(n *html.Node) int {
	length := 0
	if n.Type == html.ElementNode && formattingAtoms[n.DataAtom] {
		length = len(serialize(clone(n, false)))
	}
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		length += formattingLength(c)
	}
	return length
}
