package markdown_test

import (
	"errors"
	"strconv"
	"strings"
	"testing"

	"cobranch.dev/internal/adapters/markdown"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/orgs"
)

// diffCases are TestRenderDiff's: two versions of a document, and what the HTML of their change must and mustn't hold.
var diffCases = []struct {
	name      string
	old       string
	new       string
	unchanged bool
	want      []string
	wantNot   []string
}{
	{name: "words that differ are marked inside their paragraph, a phrase as one",
		old: "Install it with a few commands and upgrade it the same way.\n", new: "Install it with one Helm chart and upgrade it the same way.\n",
		want: []string{`<p class="md-changed">Install it with <del class="md-removed">a few commands</del><ins class="md-added">one Helm chart</ins> and upgrade it the same way.</p>`}},
	{name: "a paragraph added and a paragraph removed are marked whole",
		old:  "# Title\n\nCobranch is an early preview.\n\nKept.\n",
		new:  "# Title\n\nKept.\n\nAnyone reads it without signing in.\n",
		want: []string{`<h1 id="user-content-title">Title</h1>`, `<p class="md-removed">Cobranch is an early preview.</p>`, `<p>Kept.</p>`, `<p class="md-added">Anyone reads it without signing in.</p>`}},
	{name: "a heading added keeps its id, a heading removed loses it",
		old:  "## Gone\n\nText.\n",
		new:  "Text.\n\n## Here\n",
		want: []string{`<h2 class="md-removed">Gone</h2>`, `<h2 id="user-content-here" class="md-added">Here</h2>`}},
	{name: "list items are compared one by one",
		old:  "- Identity\n- Git hosting\n- A wiki\n",
		new:  "- Identity\n- Git hosting\n- Agents that work\n",
		want: []string{`<li>Identity</li>`, `<li class="md-removed">A wiki</li>`, `<li class="md-added">Agents that work</li>`}, wantNot: []string{`<ul class=`}},
	{name: "a nested list's item changes inside it",
		old:  "- one\n- two\n  - nested a\n  - nested b\n",
		new:  "- one\n- two\n  - nested a\n  - nested c\n",
		want: []string{`<li class="md-changed">nested <del class="md-removed">b</del><ins class="md-added">c</ins></li>`, `<li>one</li>`}},
	{name: "a table's cell changes in its place, and a row is added whole",
		old:  "| a | b |\n|---|---|\n| 1 | 2 |\n",
		new:  "| a | b |\n|---|---|\n| 1 | 5 |\n| 6 | 7 |\n",
		want: []string{`<td>1</td>`, `<td class="md-changed"><del class="md-removed">2</del><ins class="md-added">5</ins></td>`, `<tr class="md-added">`}},
	{name: "a code block's lines are marked inside it",
		old:  "```go\nfunc a() {}\nfunc b() {}\n```\n",
		new:  "```go\nfunc a() {}\nfunc c() {}\n```\n",
		want: []string{`<pre class="md-changed"><code class="language-go">func a() {}` + "\n" + `<del class="md-removed">func b() {}` + "\n" + `</del><ins class="md-added">func c() {}` + "\n" + `</ins></code></pre>`}},
	{name: "a diagram's source is replaced whole, with no mark inside it",
		old: "```mermaid\ngraph TD; A-->B;\n```\n", new: "```mermaid\ngraph TD; A-->C;\n```\n",
		want: []string{`<pre class="md-removed"><code class="language-mermaid">graph TD; A--&gt;B;` + "\n" + `</code></pre>`,
			`<pre class="md-added"><code class="language-mermaid">graph TD; A--&gt;C;` + "\n" + `</code></pre>`}},
	{name: "an image replaced shows the old one removed and the new one added",
		old: "![logo](https://example.org/a.png)\n", new: "![logo](https://example.org/b.png)\n",
		want: []string{`<del class="md-removed"><img alt="logo" src="https://example.org/a.png"/></del><ins class="md-added"><img alt="logo" src="https://example.org/b.png"/></ins>`}},
	{name: "a link whose target changed is marked, and names the old one",
		old: "See [the docs](https://a.example.org/x).\n", new: "See [the docs](https://b.example.org/y).\n",
		want:    []string{`<a href="https://b.example.org/y" rel="nofollow" class="md-changed" title="Was https://a.example.org/x">the docs</a>`},
		wantNot: []string{"<ins", "<del"}},
	{name: "what changed inside emphasis and a code span stays inside one",
		old: "Some **bold text** and `code one`.\n", new: "Some **bold words** and `code two`.\n",
		want: []string{`<strong>bold <del class="md-removed">text</del><ins class="md-added">words</ins></strong>`,
			`<code>code <del class="md-removed">one</del><ins class="md-added">two</ins></code>`}},
	{name: "formatting alone marks the block changed", old: "## Title\n", new: "### Title\n",
		want: []string{`<h3 id="user-content-title" class="md-changed">Title</h3>`}, wantNot: []string{"<ins", "<del"}},
	{name: "a block that shares too little with its neighbour is removed and added, not compared",
		old: "The quick brown fox.\n", new: "Something else entirely here.\n",
		want: []string{`<p class="md-removed">The quick brown fox.</p>`, `<p class="md-added">Something else entirely here.</p>`}},
	{name: "rewrapped lines show no change", old: "One line that wraps here.\n", new: "One line\nthat wraps\nhere.\n", unchanged: true,
		wantNot: []string{"md-"}},
	{name: "the same document shows no change", old: "# Same\n\nText.\n", new: "# Same\n\nText.\n", unchanged: true, wantNot: []string{"md-"}},
	{name: "a document's own marks and classes are not the change's",
		old:     "<ins class=\"md-added\">fake</ins> and <del class=\"md-removed\">gone</del> <span class=\"md-changed\">x</span>\n\nKept.\n",
		new:     "<ins class=\"md-added\">fake</ins> and <del class=\"md-removed\">gone</del> <span class=\"md-changed\">x</span>\n\nKept!\n",
		want:    []string{`<ins>fake</ins>`, `<del>gone</del>`, `<p class="md-changed">Kept<del class="md-removed">.</del><ins class="md-added">!</ins></p>`},
		wantNot: []string{`<ins class="md-added">fake`, `<del class="md-removed">gone`, `<span class`}},
	{name: "a code block's language can't carry a mark", old: "```md-added\nx\n```\n", new: "```md-added\nx\n```\n\nNew.\n",
		wantNot: []string{`class="md-added"><code`, `<code class="md-added"`}, want: []string{`<p class="md-added">New.</p>`}},
	{name: "a script stays out", old: "Text.\n", new: "Text. <script>alert(1)</script><img src=x onerror=alert(1)>\n", wantNot: []string{"<script", "onerror"}},
}

func TestRenderDiff(t *testing.T) {
	t.Parallel()
	r := markdown.New(mustURL(t, "https://console.example.com"), mustURL(t, "https://api.example.com"))
	before := code.Document{Org: "acme", Repo: "website", Ref: strings.Repeat("b", 40), Commit: strings.Repeat("b", 40), Path: "docs/guide.md"}
	for _, tc := range diffCases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			got, err := r.RenderDiff(t.Context(), []byte(tc.old), []byte(tc.new), before, doc)
			if err != nil {
				t.Fatalf("RenderDiff: %v", err)
			}
			if got.Changed == tc.unchanged {
				t.Errorf("Changed = %v, want %v", got.Changed, !tc.unchanged)
			}
			holds(t, got.HTML, tc.want, true)
			holds(t, got.HTML, tc.wantNot, false)
		})
	}
}

// holds checks that html holds every one of parts, or none of them when it shouldn't.
func holds(t *testing.T, html string, parts []string, should bool) {
	t.Helper()
	for _, part := range parts {
		if strings.Contains(html, part) != should {
			t.Errorf("HTML holding %q = %v, want %v:\n%s", part, !should, should, html)
		}
	}
}

// TestDiffHTML checks the change of a page something else rendered, such as an MDX page's: marked as a Markdown
// file's, inside its components too, with a drawing replaced whole, and with no mark but the change's own.
func TestDiffHTML(t *testing.T) {
	t.Parallel()
	r := markdown.New(nil, nil)
	const arrow = `<marker id="tip"></marker><path marker-end="url(#tip)"></path><use href="#tip"></use>`
	tests := []struct {
		name      string
		old, new  string
		unchanged bool
		want      []string
		wantNot   []string
	}{
		{name: "words inside a component", old: `<div class="banner"><div class="banner-text"><p>Runs one job.</p></div></div>`,
			new:  `<div class="banner"><div class="banner-text"><p>Runs two jobs.</p></div></div>`,
			want: []string{`<p class="md-changed">Runs <del class="md-removed">one job</del><ins class="md-added">two jobs</ins>.</p>`}},
		{name: "a tab that isn't selected", old: `<div role="tabpanel"><p>a</p></div><div role="tabpanel" hidden=""><p>Run it on Linux.</p></div>`,
			new:  `<div role="tabpanel"><p>a</p></div><div role="tabpanel" hidden=""><p>Run it on Linux.</p><p>Or not.</p></div>`,
			want: []string{`<p class="md-added">Or not.</p>`, `<p>a</p>`}, wantNot: []string{`<div role="tabpanel" hidden="" class=`}},
		{name: "a drawing is replaced whole, and the old one keeps its parts under names of their own",
			old: `<figure><svg><text>one</text>` + arrow + `</svg><figcaption>Kept.</figcaption></figure>`,
			new: `<figure><svg><text>two</text>` + arrow + `</svg><figcaption>Kept.</figcaption></figure>`,
			want: []string{`<svg><text>one</text><marker id="removed-tip"></marker><path marker-end="url(#removed-tip)"></path><use href="#removed-tip"></use></svg>`,
				`<svg><text>two</text>` + arrow + `</svg>`, `<figcaption>Kept.</figcaption>`}},
		{name: "a page's own marks are not the change's", old: `<p class="lead md-added">a</p><details class="md-fold"><p>b</p></details>`,
			new: `<p class="lead md-added">a</p><details class="md-fold"><p>b</p></details>`, unchanged: true, want: []string{`class="lead"`}, wantNot: []string{"md-"}},
		{name: "a drawing's own text and style read as written, and HTML's as raw", old: `<p>a</p>`,
			new: `<p>a</p><svg viewBox="0 0 1 1"><title>a &lt;b&gt;</title><style>a&gt;b{}</style><path d="M0"/><foreignObject><p>c<br>d</p></foreignObject></svg><p>e</p>`,
			want: []string{`<title>a &lt;b&gt;</title><style>a&gt;b{}</style><path d="M0"></path><foreignobject><p>c<br/>d</p></foreignobject></svg>`,
				`<p class="md-added">e</p>`}},
		{name: "a page added to nothing", new: "<p>a</p>", want: []string{`<p class="md-added">a</p>`}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got, err := r.DiffHTML(t.Context(), tt.old, tt.new)
			if err != nil {
				t.Fatalf("DiffHTML: %v", err)
			}
			if got.Changed == tt.unchanged {
				t.Errorf("Changed = %v, want %v", got.Changed, !tt.unchanged)
			}
			holds(t, got.HTML, tt.want, true)
			holds(t, got.HTML, tt.wantNot, false)
		})
	}
}

// TestDiffHTMLLimits checks what a comparison does with a page made to cost much: it refuses one nested too deep, and
// shows what is too long to compare as removed and added whole.
func TestDiffHTMLLimits(t *testing.T) {
	t.Parallel()
	r := markdown.New(nil, nil)
	nested := func(depth int, inner string) string {
		return strings.Repeat("<div>", depth) + inner + strings.Repeat("</div>", depth)
	}
	long := strings.Repeat("ab cd ", 22<<10)
	paragraphs := strings.Repeat("<p>ab cd ef</p>", 20<<10)
	tests := []struct {
		name      string
		old, new  string
		wantField string
		want      []string
		wantNot   []string
	}{
		{name: "as deep as a page nests", old: nested(99, "<p>a b c</p>"), new: nested(99, "<p>a b d</p>"), want: []string{`<del class="md-removed">c</del>`}},
		{name: "too deep before the change", old: nested(101, "a"), new: "a", wantField: "oldHTML"},
		{name: "too deep after the change", old: "a", new: nested(101, "a"), wantField: "newHTML"},
		{name: "a long page nested deep", old: nested(99, paragraphs+"<p>x</p>"), new: nested(99, paragraphs+"<p>y</p>"),
			want: []string{`<div class="md-removed">`, `<div class="md-added">`}, wantNot: []string{`<p class="md-removed">`}},
		{name: "a long paragraph", old: "<p>" + long + "x</p>", new: "<p>" + long + "y</p>",
			want: []string{`<p class="md-changed"><del class="md-removed">ab cd`, `<ins class="md-added">ab cd`}},
		{name: "a long paragraph that is new", old: "<p></p>", new: "<p>" + long + "</p>", want: []string{`<p class="md-added">ab cd`}},
		{name: "tags left open make no more of them", old: "a", new: "<p><b id=1><b id=2>" + strings.Repeat("<p>c", 3),
			want: []string{`<p class="md-added"><b id="1"><b id="2"><p>c<p>c<p>c</p></p></p></b></b></p>`}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got, err := r.DiffHTML(t.Context(), tt.old, tt.new)
			var refused *orgs.ValidationError
			if errors.As(err, &refused) && refused.Field == tt.wantField && refused.Code == "html.too_deep" {
				return
			}
			if err != nil || tt.wantField != "" {
				t.Fatalf("DiffHTML: error %v, want one of field %q", err, tt.wantField)
			}
			holds(t, got.HTML, tt.want, true)
			holds(t, got.HTML, tt.wantNot, false)
		})
	}
}

// TestRenderDiffRelative checks that a relative link and a relative image the change left alone, which resolve at each
// side's ref and commit, aren't marked, and that a relative link whose target changed names the old one where it was.
func TestRenderDiffRelative(t *testing.T) {
	t.Parallel()
	r := markdown.New(mustURL(t, "https://console.example.com"), mustURL(t, "https://api.example.com"))
	base := strings.Repeat("b", 40)
	before := code.Document{Org: "acme", Repo: "website", Ref: "v1", Commit: base, Path: "docs/guide.md"}
	const kept = "See [setup](setup.md).\n\n![logo](logo.png)\n"
	tests := []struct {
		name      string
		old, new  string
		unchanged bool
		want      []string
		wantNot   []string
	}{
		{name: "nothing changed", old: kept, new: kept, unchanged: true, wantNot: []string{"md-"}},
		{name: "a paragraph added beside them", old: kept, new: kept + "\nNew.\n", want: []string{`<p class="md-added">New.</p>`},
			wantNot: []string{"md-changed", "md-removed", base, "/v1/docs"}},
		{name: "a link's target changed", old: "See [setup](setup.md).\n", new: "See [setup](install.md).\n",
			want: []string{`class="md-changed"`, `title="Was https://console.example.com/acme/website/blob/v1/docs/setup.md"`}},
		{name: "a link's leading word changed", old: "See [quick start](setup.md).\n", new: "See [slow start](setup.md).\n",
			want: []string{`<del class="md-removed">quick</del><ins class="md-added">slow</ins> start</a>`}, wantNot: []string{"/blob/v1/", "Was "}},
		{name: "a link's leading word removed", old: "See [quick start](setup.md).\n", new: "See [start](setup.md).\n",
			want: []string{`<del class="md-removed">quick </del>start</a>`}, wantNot: []string{"/blob/v1/", "Was "}},
		{name: "a linked image's source changed", old: "[![logo](a.png)](setup.md)\n", new: "[![logo](b.png)](setup.md)\n",
			want: []string{"a.png&amp;ref=" + base, "b.png"}, wantNot: []string{"/blob/v1/", "Was "}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got, err := r.RenderDiff(t.Context(), []byte(tt.old), []byte(tt.new), before, doc)
			if err != nil {
				t.Fatalf("RenderDiff: %v", err)
			}
			if got.Changed == tt.unchanged {
				t.Errorf("Changed = %v, want %v:\n%s", got.Changed, !tt.unchanged, got.HTML)
			}
			holds(t, got.HTML, tt.want, true)
			holds(t, got.HTML, tt.wantNot, false)
		})
	}
}

// TestRenderDiffSides checks that each side of a change resolves its relative links and images where it is: what was
// removed at the old commit and path, what was added at the new.
func TestRenderDiffSides(t *testing.T) {
	t.Parallel()
	r := markdown.New(mustURL(t, "https://console.example.com"), mustURL(t, "https://api.example.com"))
	base := strings.Repeat("b", 40)
	before := code.Document{Org: "acme", Repo: "website", Ref: base, Commit: base, Path: "guide.md"}
	got, err := r.RenderDiff(t.Context(), []byte("![old](a.png)\n\nKept.\n"), []byte("Kept.\n\n![new](b.png)\n"), before, doc)
	if err != nil {
		t.Fatalf("RenderDiff: %v", err)
	}
	for _, want := range []string{`<p class="md-removed"><img alt="old" src="https://api.example.com/v1/orgs/acme/repos/website/raw?path=a.png&amp;ref=` + base + `"/></p>`,
		`<p class="md-added"><img alt="new" src="` + raw + `docs%2Fb.png&amp;ref=` + commit + `"/></p>`} {
		if !strings.Contains(got.HTML, want) {
			t.Errorf("HTML lacks %q:\n%s", want, got.HTML)
		}
	}
}

// TestRenderDiffLarge checks that two long documents that share nothing compare without comparing every block with
// every other: each shows removed and added whole.
func TestRenderDiffLarge(t *testing.T) {
	t.Parallel()
	r := markdown.New(nil, nil)
	var before, after strings.Builder
	for i := range 1500 {
		before.WriteString("Old paragraph " + strings.Repeat("a", i%7+1) + " number " + strings.Repeat("x", i%11+1) + ".\n\n")
		after.WriteString("New text " + strings.Repeat("b", i%5+1) + " entry " + strings.Repeat("y", i%13+1) + ".\n\n")
	}
	got, err := r.RenderDiff(t.Context(), []byte(before.String()), []byte(after.String()), doc, doc)
	if err != nil {
		t.Fatalf("RenderDiff: %v", err)
	}
	if removed, added := strings.Count(got.HTML, `<p class="md-removed">`), strings.Count(got.HTML, `<p class="md-added">`); removed != 1500 || added != 1500 {
		t.Errorf("removed %d and added %d paragraphs, want 1500 of each", removed, added)
	}
}

// TestRenderDiffFolds checks that the blocks a change left alone fold, a block beside each change staying in view, and
// that a stretch of one block, a document nothing marks and a list's own items don't.
func TestRenderDiffFolds(t *testing.T) {
	t.Parallel()
	r := markdown.New(mustURL(t, "https://console.example.com"), mustURL(t, "https://api.example.com"))
	paragraphs := func(names ...string) string { return strings.Join(names, "\n\n") + "\n" }
	fold := func(count int, blocks ...string) string {
		return `<details class="md-fold"><summary>` + strconv.Itoa(count) + " unchanged blocks</summary>\n<p>" + strings.Join(blocks, "</p>\n<p>") + "</p>\n</details>"
	}
	tests := []struct {
		name     string
		old, new string
		want     []string
		wantNot  []string
	}{
		{name: "the stretch before a change, less the block beside it", old: paragraphs("A", "B", "C", "D"), new: paragraphs("A", "B", "C", "D", "New"),
			want: []string{fold(3, "A", "B", "C") + "\n<p>D</p>\n<p class=\"md-added\">New</p>"}},
		{name: "the stretch after a change", old: paragraphs("A", "B", "C", "D"), new: paragraphs("New", "A", "B", "C", "D"),
			want: []string{"<p class=\"md-added\">New</p>\n<p>A</p>\n" + fold(3, "B", "C", "D")}},
		{name: "the stretch between two changes", old: paragraphs("A", "B", "C", "D", "E"), new: paragraphs("New", "A", "B", "C", "D", "E", "Last"),
			want: []string{"<p>A</p>\n" + fold(3, "B", "C", "D") + "\n<p>E</p>"}},
		{name: "one block alone stays in view", old: paragraphs("A", "B", "C"), new: paragraphs("New", "A", "B", "C", "Last"),
			wantNot: []string{"md-fold"}},
		{name: "a list's items stay with their list", old: "- a\n- b\n- c\n- d\n\nEnd\n", new: "- a\n- b\n- c\n- d\n- e\n\nEnd\n", wantNot: []string{"md-fold"}},
		{name: "a document can't fold its own blocks", old: paragraphs("A"), new: paragraphs("A", `<details class="md-fold"><summary>9 unchanged blocks</summary>x</details>`),
			want: []string{`<details class="md-added">`}, wantNot: []string{`md-fold`}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got, err := r.RenderDiff(t.Context(), []byte(tt.old), []byte(tt.new), doc, doc)
			if err != nil {
				t.Fatalf("RenderDiff: %v", err)
			}
			holds(t, got.HTML, tt.want, true)
			holds(t, got.HTML, tt.wantNot, false)
		})
	}
}
