package markdown

import (
	"bytes"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/renderer"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

// maxFilledCells is how many cells the rows of a document's tables may leave out. GitHub's tables fill a short row with
// empty cells, so a few wide rows over many short ones would make a table far longer than its text.
const maxFilledCells = 10_000

// filledCellsKey is where a document's parsing keeps how many cells its tables have filled so far.
var filledCellsKey = parser.NewContextKey()

// tables is goldmark's table extension, aligning cells by attribute, for a document's tables up to the one that takes
// it over maxFilledCells. That one, and any after it that has short rows, stays a paragraph.
type tables struct{}

// Extend adds tables to m (goldmark.Extender).
func (tables) Extend(m goldmark.Markdown) {
	m.Parser().AddOptions(
		parser.WithParagraphTransformers(util.Prioritized(boundedTables{extension.NewTableParagraphTransformer()}, 200)),
		parser.WithASTTransformers(util.Prioritized(extension.NewTableASTTransformer(), 0)))
	m.Renderer().AddOptions(renderer.WithNodeRenderers(util.Prioritized(
		extension.NewTableHTMLRenderer(extension.WithTableCellAlignMethod(extension.TableCellAlignAttribute)), 500)))
}

// boundedTables is a transformer of paragraphs into tables, for tables.
type boundedTables struct {
	parser.ParagraphTransformer
}

// Transform turns p into the table it holds, if any (parser.ParagraphTransformer).
func (t boundedTables) Transform(p *ast.Paragraph, reader text.Reader, pc parser.Context) {
	filled, _ := pc.Get(filledCellsKey).(int)
	if filled += filledCells(p, reader.Source()); filled > maxFilledCells {
		return
	}
	pc.Set(filledCellsKey, filled)
	t.ParagraphTransformer.Transform(p, reader, pc)
}

// filledCells is how many cells the rows of the table that p holds leave out; 0 when it holds none.
func filledCells(p *ast.Paragraph, source []byte) int {
	columnCount, filled := 0, 0
	for i := range p.Lines().Len() {
		line := p.Lines().At(i)
		row := bytes.TrimSpace(line.Value(source))
		cellCount := bytes.Count(bytes.TrimSuffix(bytes.TrimPrefix(row, []byte{'|'}), []byte{'|'}), []byte{'|'}) + 1
		if columnCount == 0 && i > 0 && len(bytes.Trim(row, "|:- \t")) == 0 { // the line under the head
			columnCount = cellCount
		}
		filled += max(0, columnCount-cellCount)
	}
	return filled
}
