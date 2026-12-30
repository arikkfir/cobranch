// Tests of the builders of files, changes, logs and terminals (lib/ui/code.js): the markup of each in each of its states,
// what assistive technology hears of it, and what its buttons and keys do. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { blameCell, broughtCommit, broughtCommits, broughtNote, changedFile, changedFiles, changedFilesHeading, codeLines, commitDay, commitDays, commitGraph, commitRow, commitRows, commitStop, commitStops,
  diffCard, diffDraft, diffGap, diffGapButton, diffLine, diffLines, diffNote, diffSides, diffSplitLine, diffStat, diffThread, diffThreads, fileCard, fileDocument, fileLink, filePicture, fileText, findLine,
  foldDiffCard, logBlock, logCard, logFind, logFold, logLine, logNote, mergeStop, mergeStops, openMergeStop, openStopKeys, pickCommitStop, relabelLine, roomForLanes, terminal, terminalAnswer, terminalCall,
  terminalChange, terminalCommand, terminalLine, terminalMore, terminalNote, terminalSaid, terminalSubagent, terminalThought, terminalWords, threadCount, threadDraft, threadDrafts, threadForm, tree, treeRow,
  wholeFileButton } from "../public/assets/lib/ui/code.js";
import { searchField } from "../public/assets/lib/ui/forms.js";

const glyph = (name, label) => icon(name, label).outerHTML;
const found = (line, isCurrent) => { findLine(line, true, isCurrent); return line; };
const face = () => h("span", { class: "avatar" }, "NL");
const branch = () => h("a", { href: "/b" }, "rotate-keys");
const button = (label = "Raw") => h("button", { type: "button" }, label);
const age = (opacity) => `<span class="blame-age" style="opacity: ${opacity}"></span>`;
const change = { message: { href: "/c1", words: "Say where pages live" }, when: { words: "2 weeks ago", exactly: "Dec 14, 09:20" } };
const changed = `<a class="tree-row-message" href="/c1" data-nav="" title="Say where pages live">Say where pages live</a><span class="tree-row-when" title="Dec 14, 09:20">2 weeks ago</span>`;
const stat = `<span class="diff-stat" role="img" aria-label="74 lines added, 12 removed"><span class="diff-stat-added">+74</span><span class="diff-stat-removed">−12</span></span>`;
const removedStat = `<span class="diff-stat" role="img" aria-label="0 lines added, 9 removed"><span class="diff-stat-removed">−9</span></span>`;
// file is a changed file after act, which shows it another way.
const file = (more = {}, act = () => {}) => { const row = changedFile({ href: "#b", number: 7, name: "b.go", title: "a/b.go", additions: 74, deletions: 12, ...more }); act(row); return row.el; };
const drafts = `<span class="changed-file-drafts" role="img" hidden></span>`;
const fileRow = ({ classes = "changed-file", mark = "7", folder = "", drafted = drafts, end = stat, title = "a/b.go", current = "" } = {}) => `<li><a class="${classes}" href="#b" title="${title}"${current}><span class="changed-file-mark">${mark}</span>` +
  `<span class="changed-file-words"><span class="changed-file-name">b.go</span>${folder}</span>${drafted}${end}</a></li>`;
const cardOf = (more) => diffCard({ id: "file-1", path: "b.go", ...more }).el, spacer = `<span class="spacer"></span>`;
const cardHeader = (file, tools = "", actions = "") => `<div class="diff-card-header"><div class="diff-card-file">${file}</div><div class="diff-card-tools">${tools}<div class="diff-card-actions">${actions}</div></div></div>`;
const plainPath = `<span class="diff-card-path" title="b.go"><span>b.go</span></span>`;
const wholeFile = (...turns) => { const button = wholeFileButton("a/b.go", () => {}); turns.forEach(button.show); return button.el; };
const counted = (...counts) => { const threads = threadCount(); threads.count(...counts); return threads.el; };
const number = (n) => `<span class="diff-number">${n}</span>`;
const sign = (kind) => `<span class="diff-sign">${kind}</span>`;
const words = (text) => `<span class="diff-text">${text}</span>`;
const comment = { label: "Comment on line 4 of a.go", press() {} };
const commentButton = `<button class="diff-comment" type="button" title="Comment on this line" aria-label="Comment on line 4 of a.go">${glyph("plus")}</button>`;
const context = { kind: "context", text: "a := 1", oldLine: 3, newLine: 3 };
const removed = { kind: "removed", text: "b := 2", oldLine: 4 };
const added = { kind: "added", text: "b := 3", newLine: 4 };
const marked = (digit) => words(`b := <span class="diff-change">${digit}</span>`);
const gapWords = `<span class="diff-gap-text">@@ -31,8 +31,8 @@</span>`;
const at = { words: "0:14", exactly: "Dec 28, 2026" };
const row = (parts, came = ` title="Dec 28, 2026"`, when = "0:14") => `<div class="terminal-row"><span class="terminal-time"${came}>${when}</span>${parts}</div>`;
const step = (kind, parts) => `<li class="terminal-step terminal-${kind}">${row(parts)}</li>`;
const boxed = (kind, parts) => `<li class="terminal-step terminal-${kind}"><div class="terminal-box">${row(parts)}</div></li>`;
const stepIcon = (name, tone, label) => `<span class="terminal-icon${tone === "neutral" ? "" : " tone-" + tone}">${icon(name, label).outerHTML}</span>`;
const thoughts = (inner, ...shown) => { const thought = terminalThought({ ...at, inner }); thought.show(...shown); return thought.el; };
const tool = { glyph: "file-text", name: "get_branch_thread", asked: "number: 419", went: "12 lines" };
const callLine = (went = `<span class="terminal-call-went">12 lines</span>`) => `<span class="terminal-time" title="Dec 28, 2026">0:14</span>${stepIcon("file-text", "neutral")}<span class="terminal-call-name">get_branch_thread</span><span class="terminal-call-asked">number: 419</span>${went}`;
// lanePaths are the lines of a commit graph, as wide as it is, each its colour's number and its path.
const lanePaths = (width, ...lines) => `<svg width="${width}" height="100%" viewBox="0 0 ${width} 100" preserveAspectRatio="none">${lines.map(([lane, d]) => `<path class="commit-lane-${lane}" d="${d}"></path>`).join("")}</svg>`;
const sha = () => h("a", { href: "/c1" }, "a7c41d0"), marks = () => h("span", { class: "icons" }, "✓");
// opened is a stop of main's line after each of turns, which show content under it, or close it.
const opened = (...turns) => {
  const el = mergeStop({ key: "c1", title: "Rotate keys", by: "Builder", toggle() {} });
  for (const content of turns) openMergeStop(el, content);
  return el;
};
const openedHead = (isOpen) => `<div class="merge-stop-head"><span class="merge-stop-disc">${glyph("git-merge")}</span><div class="merge-stop-words"><div class="merge-stop-line"><h3 class="merge-stop-title">` +
  `<button class="merge-stop-name" type="button" aria-expanded="${isOpen}">Rotate keys</button></h3></div><p class="merge-stop-by">Builder</p></div><div class="merge-stop-end"><code class="merge-stop-sha"></code></div>${glyph("chevron-right")}</div>`;
// folded is a changed file's card after each of turns, which fold it or unfold it.
const folded = (...turns) => {
  const el = cardOf();
  for (const on of turns) foldDiffCard(el, on);
  return el;
};

for (const { name, drawn, markup } of [
  { name: "a file's card", drawn: fileCard("file-code", "rotate.go", "2 lines · Go", [button()], h("p", {}, "body")),
    markup: `<section class="file-card"><div class="file-card-header">${glyph("file-code")}<h2 class="file-card-name">rotate.go</h2><span class="file-card-facts">2 lines · Go</span>` +
      `<div class="file-card-actions">${button().outerHTML}</div></div><p>body</p></section>` },
  { name: "a file's card with nothing to do", drawn: fileCard("file-text", h("a", { href: "/f" }, "README.md"), "", null),
    markup: `<section class="file-card"><div class="file-card-header">${glyph("file-text")}<h2 class="file-card-name"><a href="/f">README.md</a></h2><span class="file-card-facts"></span></div></section>` },
  { name: "a file's rendered document", drawn: fileDocument(h("p", {}, "A")), markup: `<div class="file-card-document"><p>A</p></div>` },
  { name: "a file's text", drawn: fileText("a <b>"), markup: `<pre class="file-card-text">a &lt;b></pre>` },
  { name: "a file's picture", drawn: filePicture(h("img", { alt: "logo.png" })), markup: `<div class="file-card-picture"><img alt="logo.png"></img></div>` },
  { name: "the file a link leads to", drawn: fileLink("/notes", "notes.md", "In the same commit"),
    markup: `<div class="file-card-link">${glyph("arrow-right")}<a class="link" href="/notes" data-nav="">notes.md</a>In the same commit</div>` },
  { name: "a line's parts, each in the colour of what it is", drawn: codeLines([["return ", { text: '"a"', kind: "string" }]]).rows[0], markup: `<div class="code-line"><span class="code-line-number">1</span><span class="code-line-text">return <span class="code-string">&quot;a&quot;</span></span></div>` },
  { name: "a commit on a file's line, which leads to its page", drawn: commitStop({ face: face(), title: "Rotate keys", href: "/c1", by: "Noa Levi · today" }),
    markup: `<li class="commit-stop">${face().outerHTML}<div class="commit-stop-words"><a class="commit-stop-title" href="/c1" data-nav="">Rotate keys</a><p class="commit-stop-by">Noa Levi · today</p></div></li>` },
  { name: "a commit whose lines show, and how it came in", drawn: commitStops("The commits", commitStop({ face: face(), title: "Rotate keys", by: "Noa Levi", note: ["In ", branch()], value: "c1", isPicked: true, pick() {} })),
    markup: `<ol class="commit-stops" aria-label="The commits"><li class="commit-stop">${face().outerHTML}<div class="commit-stop-words"><button class="commit-stop-title" type="button" value="c1" aria-pressed="true">Rotate keys</button>` +
      `<p class="commit-stop-by">Noa Levi</p><p class="commit-stop-by">In ${branch().outerHTML}</p></div></li></ol>` },
  { name: "a commit on its lane, that merged another", drawn: commitGraph({ at: 0, comes: [0], leaves: [0, 1] }),
    markup: `<span class="commit-graph" aria-hidden="true">${lanePaths(44, [0, "M12 0V50"], [0, "M12 50V100"], [1, "M12 50L28 78V100"])}<span class="commit-dot commit-lane-0" style="left:12px"></span></span>` },
  { name: "a commit that two lanes lead to, beside one that passes", drawn: commitGraph({ at: 1, through: [0], comes: [1, 4], leaves: [1] }),
    markup: `<span class="commit-graph" aria-hidden="true">${lanePaths(92, [0, "M12 0V100"], [1, "M28 0V50"], [1, "M76 0V22L28 50"], [1, "M28 50V100"])}<span class="commit-dot commit-lane-1" style="left:28px"></span></span>` },
  { name: "the lanes between two days", drawn: commitGraph({ through: [0, 3] }), markup: `<span class="commit-graph" aria-hidden="true">${lanePaths(76, [0, "M12 0V100"], [3, "M60 0V100"])}</span>` },
  { name: "a day's commits", drawn: (() => { const days = commitDays(); days.append(commitDay("Today", commitRows(), h("i", {}))); return days; })(),
    markup: `<div class="commit-days"><section class="commit-day"><h3 class="commit-day-title"><i></i>Today</h3><ol class="commit-rows"></ol></section></div>` },
  { name: "a commit of a history", drawn: commitRow({ graph: h("i", {}), face: face(), title: "Rotate keys", whole: "feat: rotate keys", href: "/c1", by: "Noa Levi · today", branch: branch(), marks: marks(), sha: sha(), copy: button("Copy") }),
    markup: `<li class="commit-row"><i></i>${face().outerHTML}<div class="commit-row-words"><a class="commit-row-title" href="/c1" data-nav="" title="feat: rotate keys">Rotate keys</a><p class="commit-row-by">Noa Levi · today</p></div>` +
      `<span class="commit-row-branch">${branch().outerHTML}</span><div class="commit-row-marks">${marks().outerHTML}</div><code class="commit-row-sha">${sha().outerHTML}</code>${button("Copy").outerHTML}</li>` },
  { name: "one named after its branch, without lines, checks or a branch to name", drawn: commitRow({ face: face(), title: "rotate-keys", isCode: true, href: "/c1", by: "Noa Levi", sha: sha() }),
    markup: `<li class="commit-row">${face().outerHTML}<div class="commit-row-words"><a class="commit-row-title commit-row-code" href="/c1" data-nav="">rotate-keys</a><p class="commit-row-by">Noa Levi</p></div><code class="commit-row-sha">${sha().outerHTML}</code></li>` },
  { name: "a stop of main's line, closed", drawn: opened(), markup: `<li class="merge-stop" data-key="c1">${openedHead(false)}</li>` },
  { name: "one that is open", drawn: opened("Reading", h("p", {}, "Its commits")), markup: `<li class="merge-stop merge-stop-open" data-key="c1">${openedHead(true)}<div class="merge-stop-brought"><p>Its commits</p></div></li>` },
  { name: "one closed again", drawn: opened("Reading", null), markup: `<li class="merge-stop" data-key="c1">${openedHead(false)}</li>` },
  { name: "a commit pushed straight to main", drawn: mergeStop({ isMerge: false, key: "c1", title: "turn-it-off", isCode: true, href: "/c1", branch: branch(), by: "Noa Levi", marks: marks(), chip: h("b", {}, "Live"), sha: sha(), copy: button("Copy") }),
    markup: `<li class="merge-stop" data-key="c1"><div class="merge-stop-head"><span class="merge-stop-disc">${glyph("git-commit-horizontal")}</span><div class="merge-stop-words"><div class="merge-stop-line"><h3 class="merge-stop-title">` +
      `<a class="merge-stop-name merge-stop-code" href="/c1" data-nav="">turn-it-off</a></h3><span class="merge-stop-branch">${branch().outerHTML}</span></div><p class="merge-stop-by">Noa Levi</p></div>` +
      `<div class="merge-stop-end"><div class="merge-stop-marks">${marks().outerHTML}</div><b>Live</b><code class="merge-stop-sha">${sha().outerHTML}</code>${button("Copy").outerHTML}</div></div></li>` },
  { name: "the commits that a stop brought", drawn: broughtCommits(broughtCommit({ title: "feat: rotate keys", href: "/c1", marks: marks(), by: "Noa Levi", sha: sha() })),
    markup: `<ol class="brought-commits"><li class="brought-commit">${glyph("git-commit-horizontal")}<a class="brought-commit-title" href="/c1" data-nav="" title="feat: rotate keys">feat: rotate keys</a>${marks().outerHTML}` +
      `<span class="brought-commit-by">Noa Levi</span><code class="brought-commit-sha">${sha().outerHTML}</code></li></ol>` },
  { name: "how many more a stop brought", drawn: broughtNote("The last 30 of its 212 commits.", button("See them all")), markup: `<p class="brought-note"><span>The last 30 of its 212 commits.</span>${button("See them all").outerHTML}</p>` },
  { name: "that they couldn't be read", drawn: broughtNote("Its commits couldn’t be read.", null, "triangle-alert"), markup: `<p class="brought-note brought-note-failed">${glyph("triangle-alert")}<span>Its commits couldn’t be read.</span></p>` },
  { name: "lines without a way to pick them", drawn: codeLines(["a", ""]).el,
    markup: `<div class="code-lines"><div class="code-lines-rows"><div class="code-line"><span class="code-line-number">1</span><span class="code-line-text">a</span></div>` +
      `<div class="code-line"><span class="code-line-number">2</span><span class="code-line-text"></span></div></div></div>` },
  { name: "lines further on in their file, one of which a comment is on", drawn: codeLines(["a", "b"], null, { firstNumber: 141, commented: [142, 142] }).el,
    markup: `<div class="code-lines"><div class="code-lines-rows"><div class="code-line"><span class="code-line-number">141</span><span class="code-line-text">a</span></div>` +
      `<div class="code-line code-line-commented"><span class="code-line-number">142</span><span class="code-line-text">b</span></div></div></div>` },
  { name: "the blame of a run's first line", drawn: blameCell(0.5, { face: face(), title: { href: "/c1", words: "Compare hashes" }, when: { words: "2 hours ago", exactly: "Dec 28, 07:10" } }),
    markup: `<span class="blame blame-first">${age("0.50")}${face().outerHTML}<a class="blame-title" href="/c1" data-nav="" title="Compare hashes">Compare hashes</a><span class="blame-when" title="Dec 28, 07:10">2 hours ago</span></span>` },
  { name: "the blame of a run of one line, with its branch", drawn: blameCell(1, { face: face(), title: { href: "/c1", words: "Compare hashes" }, branch: branch(), when: { words: "now" } }),
    markup: `<span class="blame blame-first">${age("1.00")}${face().outerHTML}<a class="blame-title" href="/c1" data-nav="" title="Compare hashes">Compare hashes</a>${branch().outerHTML}<span class="blame-when">now</span></span>` },
  { name: "the blame of a run's second line", drawn: blameCell(1, { branch: branch() }), markup: `<span class="blame">${age("1.00")}<span class="blame-branch">${branch().outerHTML}</span></span>` },
  { name: "the blame of the rest of a run", drawn: blameCell(1), markup: `<span class="blame">${age("1.00")}</span>` },
  { name: "the blame of a commit known by its name alone", drawn: blameCell(0.15, { title: { href: "/c1", words: "9f3c2e1" } }),
    markup: `<span class="blame blame-first">${age("0.15")}<a class="blame-title blame-title-sha" href="/c1" data-nav="" title="9f3c2e1">9f3c2e1</a></span>` },
  { name: "a directory's list", drawn: tree([h("li", {}, "a")]), markup: `<ul class="tree"><li>a</li></ul>` },
  { name: "the way up", drawn: treeRow("up", { href: "/up", name: ".." }),
    markup: `<li class="tree-row">${glyph("arrow-left")}<a class="tree-row-name" href="/up" data-nav="" title="Up a directory" aria-label="Up a directory">..</a><span class="tree-row-message"></span><span class="tree-row-when"></span></li>` },
  { name: "a folder", drawn: treeRow("folder", { href: "/d", name: "docs", ...change }),
    markup: `<li class="tree-row tree-row-folder">${glyph("folder", "Folder")}<a class="tree-row-name" href="/d" data-nav="" title="docs">docs</a>${changed}</li>` },
  { name: "a file", drawn: treeRow("file", { href: "/f", name: "README.md", ...change }), markup: `<li class="tree-row">${glyph("file")}<a class="tree-row-name" href="/f" data-nav="" title="README.md">README.md</a>${changed}</li>` },
  { name: "a submodule, which leads nowhere", drawn: treeRow("submodule", { name: "theme @ 9f3c2e1", title: "theme, a submodule at 9f3c2e1d", ...change }),
    markup: `<li class="tree-row">${glyph("folder-git-2", "Submodule")}<span class="tree-row-name" title="theme, a submodule at 9f3c2e1d">theme @ 9f3c2e1</span>${changed}</li>` },
  { name: "how much a change adds and removes", drawn: diffStat(74, 12), markup: stat },
  { name: "how much a change that only removes does", drawn: diffStat(0, 9), markup: removedStat },
  { name: "how much a change without lines does", drawn: diffStat(0, 0), markup: `<span class="diff-stat" role="img" aria-label="0 lines added, 0 removed"><span class="diff-stat-added">+0</span></span>` },
  { name: "a file without threads", drawn: counted(0, 0), markup: `<span class="thread-count" role="img" aria-label="0 open threads, 0 resolved threads" title="0 open threads, 0 resolved threads" hidden>${glyph("circle-check")}0</span>` },
  { name: "a file with an open thread", drawn: counted(1, 2), markup: `<span class="thread-count thread-count-open" role="img" aria-label="1 open thread, 2 resolved threads" title="1 open thread, 2 resolved threads">${glyph("message-square")}1</span>` },
  { name: "a file whose threads are resolved", drawn: counted(0, 1), markup: `<span class="thread-count" role="img" aria-label="0 open threads, 1 resolved thread" title="0 open threads, 1 resolved thread">${glyph("circle-check")}1</span>` },
  { name: "the list of a change's files", drawn: changedFiles([h("li", {}, "a")], { id: "files" }), markup: `<ul class="changed-files" id="files"><li>a</li></ul>` },
  { name: "the folder that files share", drawn: changedFilesHeading("lib/ui"), markup: `<li class="changed-files-heading" title="lib/ui"><span>lib/ui</span></li>` },
  { name: "the commit that files came with", drawn: changedFilesHeading("Rotate keys", face()), markup: `<li class="changed-files-heading changed-files-commit" title="Rotate keys">${face().outerHTML}<span>Rotate keys</span></li>` },
  { name: "a changed file", drawn: file(), markup: fileRow() },
  { name: "a changed file its reader read", drawn: file({}, (row) => row.read(true)), markup: fileRow({ classes: "changed-file changed-file-read", mark: glyph("check", "Read") }) },
  { name: "a changed file its reader hasn't read any more", drawn: file({}, (row) => { row.read(true); row.read(false); }), markup: fileRow() },
  { name: "the changed file that shows", drawn: file({}, (row) => row.choose(true)), markup: fileRow({ current: ` aria-current="true"` }) },
  { name: "a changed file with drafts", drawn: file({}, (row) => row.draft(2)), markup: fileRow({ drafted: `<span class="changed-file-drafts" role="img" aria-label="2 drafts">${glyph("pencil")}2</span>` }) },
  { name: "a changed file under its folder, with threads", drawn: file({ under: "a", threads: h("i", {}, "1") }), markup: fileRow({ folder: `<span class="changed-file-folder">a</span>`, end: "<i>1</i>" + stat }) },
  { name: "a changed file of bytes, named by its path", drawn: file({ title: undefined, binary: true }), markup: fileRow({ title: "b.go", end: `<span class="changed-file-binary">binary</span>` }) },
  { name: "a changed file's card", drawn: cardOf({ copy: button("Copy path"), stat: diffStat(74, 12) }),
    markup: `<section class="diff-card" id="file-1" aria-label="b.go">${cardHeader(glyph("file-code") + plainPath + button("Copy path").outerHTML + spacer + stat)}</section>` },
  { name: "a changed file's card in two lines, which leads to the file", drawn: cardOf({ path: "a/b.md", glyph: "file-text", href: "/f", lead: h("b"), threads: h("i", {}, "1"), tools: [button("Split")], actions: [button("Mark read")], inTwoLines: true }),
    markup: `<section class="diff-card diff-card-tall" id="file-1" aria-label="a/b.md">${cardHeader(`<b></b>${glyph("file-text")}<a class="diff-card-path" title="a/b.md" href="/f" data-nav=""><span class="diff-card-folder">a/</span><span>b.md</span></a>${spacer}<i>1</i>`,
      button("Split").outerHTML, button("Mark read").outerHTML)}</section>` },
  { name: "a changed file's card, folded", drawn: folded(true), markup: `<section class="diff-card diff-card-folded" id="file-1" aria-label="b.go">${cardHeader(glyph("file-code") + plainPath + spacer)}</section>` },
  { name: "a changed file's card, unfolded again", drawn: folded(true, false), markup: `<section class="diff-card" id="file-1" aria-label="b.go">${cardHeader(glyph("file-code") + plainPath + spacer)}</section>` },
  { name: "the way to all of a file", drawn: wholeFile(), markup: `<button class="button button-ghost button-xs diff-card-whole" type="button" aria-label="Whole file of a/b.go" title="Whole file">${glyph("unfold-vertical")}<span>Whole file</span></button>` },
  { name: "the way back to a file's changes", drawn: wholeFile(true), markup: `<button class="button button-ghost button-xs diff-card-whole" type="button" aria-label="Only the changes of a/b.go" title="Only the changes">${glyph("fold-vertical")}<span>Only the changes</span></button>` },
  { name: "a card's note", drawn: diffNote("A binary file."), markup: `<p class="diff-note">A binary file.</p>` },
  { name: "a card's note with an action", drawn: diffNote("A long change, folded.", button("Show")), markup: `<p class="diff-note"><span>A long change, folded.</span>${button("Show").outerHTML}</p>` },
  { name: "a card's note without words yet", drawn: diffNote(), markup: `<p class="diff-note" hidden></p>` },
  { name: "a document before a change beside it after", drawn: diffSides([h("i", {}, "a"), h("i", {}, "b")]), markup: `<div class="diff-sides"><i>a</i><i>b</i></div>` },
  { name: "a document the change added", drawn: diffSides([null, h("i", {}, "b")]), markup: `<div class="diff-sides"><div class="diff-sides-empty"></div><i>b</i></div>` },
  { name: "lines in one column", drawn: diffLines([h("i", {}, "a")]), markup: `<div class="diff-lines"><div class="diff-lines-rows"><i>a</i></div></div>` },
  { name: "lines in two columns", drawn: diffLines([h("i", {}, "a")], true), markup: `<div class="diff-lines diff-lines-split"><i>a</i></div>` },
  { name: "an unchanged line", drawn: diffLine(context), markup: `<div class="diff-line diff-line-context">${number(3)}${number(3)}${sign(" ")}${words("a := 1")}</div>` },
  { name: "a removed line, which takes a comment", drawn: diffLine(removed, [], comment),
    markup: `<div class="diff-line diff-line-removed">${commentButton}${number(4)}${number("")}${sign("−")}${words("b := 2")}</div>` },
  { name: "an added line with a word that changed", drawn: diffLine(added, [[5, 6]]), markup: `<div class="diff-line diff-line-added">${number("")}${number(4)}${sign("+")}${marked(3)}</div>` },
  { name: "a last line without a newline", drawn: diffLine({ ...context, noNewline: true }),
    markup: `<div class="diff-line diff-line-context">${number(3)}${number(3)}${sign(" ")}${words(`a := 1<span class="diff-no-newline">No newline at end of file</span>`)}</div>` },
  { name: "an unchanged line in two columns", drawn: diffSplitLine({ line: context }, { line: context }),
    markup: `<div class="diff-split-line">${`<div class="diff-half diff-half-context">${number(3)}${sign(" ")}${words("a := 1")}</div>`.repeat(2)}</div>` },
  { name: "a replaced line, before beside after", drawn: diffSplitLine({ line: removed, changes: [[5, 6]], comment }, { line: added, changes: [[5, 6]] }),
    markup: `<div class="diff-split-line diff-split-line-replaced"><div class="diff-half diff-half-removed">${commentButton}${number(4)}${sign("−")}${marked(2)}</div><div class="diff-half diff-half-added">${number(4)}${sign("+")}${marked(3)}</div></div>` },
  { name: "a replaced line hardly like the one before it", drawn: diffSplitLine({ line: removed }, { line: added }),
    markup: `<div class="diff-split-line diff-split-line-replaced"><div class="diff-half diff-half-removed">${number(4)}${sign("−")}${words("b := 2")}</div><div class="diff-half diff-half-added">${number(4)}${sign("+")}${words("b := 3")}</div></div>` },
  { name: "a line removed alone", drawn: diffSplitLine({ line: removed }, null),
    markup: `<div class="diff-split-line"><div class="diff-half diff-half-removed">${number(4)}${sign("−")}${words("b := 2")}</div><div class="diff-half diff-half-empty"></div></div>` },
  { name: "a line added alone", drawn: diffSplitLine(null, { line: added }),
    markup: `<div class="diff-split-line"><div class="diff-half diff-half-empty"></div><div class="diff-half diff-half-added">${number(4)}${sign("+")}${words("b := 3")}</div></div>` },
  { name: "a gap in one column", drawn: diffGap("@@ -31,8 +31,8 @@").el, markup: `<div class="diff-gap"><span class="diff-gap-buttons"></span>${gapWords}</div>` },
  { name: "a gap in two columns", drawn: diffGap("@@ -31,8 +31,8 @@", true).el,
    markup: `<div class="diff-gap-split">${`<div class="diff-gap-half"><span class="diff-gap-buttons"></span>${gapWords}</div>`.repeat(2)}</div>` },
  ...[["above", "chevron-up"], ["below", "chevron-down"], ["all", "unfold-vertical"]].map(([shows, name]) => ({ name: "a gap's button that shows " + shows, drawn: diffGapButton(shows, "Show more", "a.go", () => {}),
    markup: `<button class="diff-gap-button" type="button" title="Show more" aria-label="Show more in a.go">${glyph(name)}</button>` })),
  { name: "the threads at a file's top", drawn: diffThreads(), markup: `<div class="diff-threads"></div>` },
  { name: "a thread under its line", drawn: diffThread("t1", h("i", {}, "a"), h("p", {}, "why")), markup: `<div class="diff-thread" data-thread="t1"><div class="diff-thread-box"><i>a</i></div><p>why</p></div>` },
  { name: "what a reviewer writes under a line", drawn: diffDraft(threadForm(face(), h("textarea"), [button("Cancel")], () => {})),
    markup: `<div class="diff-thread"><form class="diff-thread-box diff-thread-writing"><div class="diff-thread-field">${face().outerHTML}<textarea></textarea></div><div class="diff-thread-actions">${button("Cancel").outerHTML}</div></form></div>` },
  { name: "a draft that waits for its review", drawn: threadDraft(face(), "Sent with your review", "Say why.", [button("Edit")]),
    markup: `<div class="diff-thread-box diff-thread-draft"><div class="diff-thread-draft-message">${face().outerHTML}<div class="diff-thread-draft-words"><div class="diff-thread-draft-who"><strong>Draft</strong><span>Sent with your review</span></div><p class="diff-thread-draft-text">Say why.</p></div></div>` +
      `<div class="diff-thread-actions">${button("Edit").outerHTML}</div></div>` },
  { name: "a log's lines, timed", drawn: logBlock(logLine("0:27", [{ text: "ok", style: { tone: "success" } }, { text: "  auth " }, { text: "(cached)", style: { tone: "muted", italic: true } }], "Dec 28, 2026")),
    markup: `<div class="log"><div class="log-line"><span class="log-label" title="Dec 28, 2026">0:27</span><span class="log-text"><span class="tone-success">ok</span>  auth <span class="log-muted log-italic">(cached)</span></span></div></div>` },
  { name: "a log's line, numbered", drawn: logLine(128, [{ text: "FAIL", style: { tone: "danger", bold: true, underline: true } }]),
    markup: `<div class="log-line"><span class="log-label">128</span><span class="log-text"><span class="tone-danger log-bold log-underline">FAIL</span></span></div>` },
  { name: "a log without its first lines, whose last holds what its reader looks for", drawn: logBlock(logFold("Show the 88 lines before these", () => {}), found(logLine(89, [{ text: "ok" }]), false), found(logLine(90, [{ text: "FAIL" }]), true)),
    markup: `<div class="log"><button class="log-fold" type="button">${glyph("chevron-right")}Show the 88 lines before these</button><div class="log-line log-line-found"><span class="log-label">89</span><span class="log-text">ok</span></div>` +
      `<div class="log-line log-line-found" aria-current="true"><span class="log-label">90</span><span class="log-text">FAIL</span></div></div>` },
  { name: "the card of a step's log", drawn: logCard("test", "Exited 1", [button("Times")], logBlock(logNote("It logged nothing."))),
    markup: `<section class="log-card"><header class="log-card-header"><h2 class="log-card-name">test</h2><span class="log-card-words">Exited 1</span><div class="log-card-tools">${button("Times").outerHTML}</div></header><div class="log"><p class="log-note">It logged nothing.</p></div></section>` },
  { name: "what finds words in a log", drawn: logFind("1 of 2", [button("Next")], () => {}, { value: "FAIL" }),
    markup: `<div class="log-find"><span class="log-find-count" role="status">1 of 2</span>${button("Next").outerHTML}${searchField("Find in the log", () => {}, { class: "log-find-field", value: "FAIL" }).outerHTML}</div>` },
  { name: "a step without a log", drawn: logBlock(logNote("It logged nothing.")), markup: `<div class="log"><p class="log-note">It logged nothing.</p></div>` },
  { name: "a terminal", drawn: terminal(), markup: `<ol class="terminal"></ol>` },
  { name: "a command", drawn: terminalCommand(at, "go vet ./..."), markup: step("command", `<span class="terminal-prompt"><span class="terminal-sign">$ </span>go vet ./...</span>`) },
  { name: "a command that is running", drawn: terminalCommand(at, "go vet ./...", true),
    markup: step("command", `<span class="terminal-prompt"><span class="terminal-sign">$ </span>go vet ./...<span class="terminal-cursor" role="img" aria-label="Running"></span></span>`) },
  { name: "a line under a command", drawn: terminalLine(terminalNote("No answer")), markup: row(`<span class="terminal-note">No answer</span>`, "", "") },
  { name: "why a command failed", drawn: terminalNote("Exit code 1", true), markup: `<span class="terminal-note terminal-note-failed">Exit code 1</span>` },
  { name: "what shows more", drawn: terminalMore("Show 86 earlier lines", () => {}), markup: `<button class="terminal-more" type="button">Show 86 earlier lines</button>` },
  { name: "a thought", drawn: thoughts(false, "Small."), markup: step("thought", `${stepIcon("brain", "ai", "Thought")}<div class="terminal-thoughts"><div class="terminal-thoughts-text">Small.</div></div>`) },
  { name: "a subagent's thought that goes on", drawn: thoughts(true, "Small.", terminalNote("Cut.")),
    markup: step("thought", `${stepIcon("brain", "ai", "Thought")}<div class="terminal-thoughts"><div class="terminal-thoughts-text">Small.</div><span class="terminal-note">Cut.</span></div>`).replace("terminal-thought\"", "terminal-thought terminal-inner\"") },
  { name: "a subagent's name", drawn: terminalSubagent(at, "Look around"), markup: step("subagent", `${stepIcon("bot", "ai")}<span class="terminal-subagent-name">Look around<span>subagent</span></span>`) },
  { name: "what the agent says", drawn: terminalSaid(at, { glyph: "sparkles", tone: "ai", label: "Builder" }, null, "Done."),
    markup: boxed("said", `${stepIcon("sparkles", "ai", "Builder")}<div class="terminal-said-text">Done.</div>`) },
  { name: "what someone else says", drawn: terminalSaid(at, { glyph: "user", tone: "neutral" }, { name: "Ines", note: "assigned" }, "Fix it."),
    markup: boxed("said", `${stepIcon("user", "neutral")}<div class="terminal-said-text"><div class="terminal-said-who"><strong>Ines</strong>assigned</div>Fix it.</div>`) },
  { name: "a call without an answer", drawn: terminalCall(at, tool), markup: `<li class="terminal-step terminal-call"><div class="terminal-box"><div class="terminal-row terminal-call-line">${callLine()}</div></div></li>` },
  { name: "a call that answered", drawn: terminalCall(at, tool, { content: terminalAnswer("{}"), toggle() {} }),
    markup: `<li class="terminal-step terminal-call"><details class="terminal-box"><summary class="terminal-row terminal-call-line">${callLine()}${glyph("chevron-right")}</summary><div class="terminal-came"><pre class="terminal-answer">{}</pre></div></details></li>` },
  { name: "a call that failed, opened", drawn: terminalCall(at, { ...tool, went: "failed", failed: true }, { open: true, content: [terminalAnswer("number: 419"), terminalAnswer("none")], note: "Cut.", toggle() {} }),
    markup: `<li class="terminal-step terminal-call"><details class="terminal-box" open="true"><summary class="terminal-row terminal-call-line">${callLine(`<span class="terminal-call-went terminal-call-failed">failed</span>`)}${glyph("chevron-right")}</summary>` +
      `<div class="terminal-came"><pre class="terminal-answer">number: 419</pre><pre class="terminal-answer">none</pre><span class="terminal-note">Cut.</span></div></details></li>` },
  { name: "the words a call writes", drawn: terminalWords([[h("strong", {}, "Did."), " The cost."], "Next."]), markup: `<div class="terminal-answer terminal-words"><p><strong>Did.</strong> The cost.</p><p>Next.</p></div>` },
  { name: "what a call changes in a file", drawn: terminalChange([["place", "Update File: a.go"], ["context", "a"], ["removed", "b"], ["removed", "c"], ["added", "d"], ["context", ""]].map(([kind, text]) => ({ kind, text }))),
    markup: `<div class="terminal-answer terminal-change"><div class="terminal-change-place">Update File: a.go</div><div class="terminal-change-context">  a</div><div class="terminal-change-removed">− b\n− c</div><div class="terminal-change-added">+ d</div><div class="terminal-change-context">  </div></div>` },
  { name: "a thread's drafted replies", drawn: threadDrafts(), markup: `<div class="diff-thread-drafts"></div>` },
]) {
  test(name, () => assert.equal(drawn.outerHTML, markup));
}

// numberOf is the button of a row's number, and state what it says: whether the line is picked, and whether the Tab key
// stops at it.
const numberOf = (row) => row.children[0];
const state = ({ rows }) => rows.map((row) => (numberOf(row).getAttribute("aria-pressed") === "true" ? "picked" : "") + (numberOf(row).getAttribute("tabindex") === "0" ? " stop" : "")).map((s) => s.trim());

test("a line's number is a button that says its line", () => {
  const { rows } = codeLines(["a"], { pick() {}, copy() {} });
  assert.equal(rows[0].outerHTML, `<div class="code-line"><button class="code-line-number" type="button" tabindex="0" aria-label="Line 1" aria-pressed="false">1</button><span class="code-line-text">a</span></div>`);
});

for (const c of [
  { name: "no range", ranges: [null], want: ["stop", "", ""], classes: ["code-line", "code-line", "code-line"], linkAt: -1 },
  { name: "a range", ranges: [[2, 3]], want: ["", "picked stop", "picked"], classes: ["code-line", "code-line code-line-picked", "code-line code-line-picked"], linkAt: 1 },
  { name: "another range after it", ranges: [[2, 3], [1, 1]], want: ["picked stop", "", ""], classes: ["code-line code-line-picked", "code-line", "code-line"], linkAt: 0 },
  { name: "a range past the file's end", ranges: [[3, 9]], want: ["", "", "picked stop"], classes: ["code-line", "code-line", "code-line code-line-picked"], linkAt: 2 },
  { name: "a range the file doesn't have", ranges: [[2, 2], [7, 9]], want: ["", "stop", ""], classes: ["code-line", "code-line", "code-line"], linkAt: -1 },
  { name: "a range from before the file's first line, then one it has", ranges: [[0, 2], [2, 2]], want: ["", "picked stop", ""], classes: ["code-line", "code-line code-line-picked", "code-line"], linkAt: 1 },
]) {
  test("lines marked with " + c.name, () => {
    const lines = codeLines(["a", "b", "c"], { pick() {}, copy() {} });
    c.ranges.forEach(lines.mark);
    assert.deepEqual(state(lines), c.want);
    assert.deepEqual(lines.rows.map((row) => row.className), c.classes);
    assert.equal(lines.rows.findIndex((row) => row.querySelector(".code-line-link")), c.linkAt);
  });
}

test("the lines that a commit brought, and then those of another, whether or not lines can be picked", () => {
  for (const picking of [undefined, { pick() {}, copy() {} }]) {
    const lines = codeLines(["a", "b", "c"], picking), marked = () => lines.rows.map((row) => row.className.includes("code-line-brought"));
    lines.brought([1, 3]);
    assert.deepEqual(marked(), [true, false, true]);
    lines.brought([2]);
    assert.deepEqual(marked(), [false, true, false]);
  }
});

test("pickCommitStop shows one commit as picked, or none", () => {
  const stops = commitStops("The commits", ["c1", "c2"].map((value) => commitStop({ face: face(), title: value, value, pick() {} })));
  const picked = () => stops.querySelectorAll(".commit-stop-title").map((title) => title.getAttribute("aria-pressed"));
  assert.deepEqual(["c2", "c1", null].map((value) => { pickCommitStop(stops, value); return picked(); }), [["false", "true"], ["true", "false"], ["false", "false"]]);
});

test("every day of a history makes room for as many lanes", () => {
  const days = commitDays(), widths = [1, 3].map((laneCount) => { roomForLanes(days, laneCount); return days.style.getPropertyValue("--commit-lanes-width"); });
  assert.deepEqual(widths, ["28px", "60px"]);
});

test("openStopKeys are those of the stops that show what they brought", () => {
  const line = mergeStops({ "aria-label": "What landed" });
  line.append(...["c1", "c2", "c3"].map((key) => { const el = mergeStop({ key, title: key, by: "Builder", toggle() {} }); openMergeStop(el, key === "c2" ? null : "Its commits"); return el; }));
  assert.deepEqual(openStopKeys(line), ["c1", "c3"]);
});

test("a press on a number picks its line, and Shift the lines to it", () => {
  const picks = [];
  const lines = codeLines(["a", "b"], { pick: (...pick) => picks.push(pick), copy() {} });
  const list = lines.el.children[0];
  for (const [target, shiftKey] of [[numberOf(lines.rows[1]), false], [lines.rows[1].children[1], false], [numberOf(lines.rows[0]), true]]) list.dispatchEvent({ type: "click", target, shiftKey });
  assert.deepEqual(picks, [[2, false], [1, true]]);
});

for (const c of [
  { key: "ArrowDown", from: 1, to: 2 }, { key: "ArrowUp", from: 1, to: 0 }, { key: "Home", from: 2, to: 0 }, { key: "End", from: 0, to: 2 },
  { key: "ArrowUp", from: 0, to: null }, { key: "ArrowDown", from: 2, to: null }, { key: "a", from: 1, to: null },
]) {
  test(`${c.key} on number ${c.from + 1} moves to ${c.to === null ? "no other" : "number " + (c.to + 1)}`, () => {
    const lines = codeLines(["a", "b", "c"], { pick() {}, copy() {} });
    let prevented = false;
    document.activeElement = null;
    lines.el.children[0].dispatchEvent({ type: "keydown", key: c.key, target: numberOf(lines.rows[c.from]), preventDefault() { prevented = true; } });
    assert.equal(prevented, c.to !== null);
    assert.equal(document.activeElement, c.to === null ? null : numberOf(lines.rows[c.to]));
    if (c.to !== null) assert.deepEqual(state(lines).indexOf("stop"), c.to);
  });
}

test("the button at the first line picked copies a link, and says so with a check", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let copied = 0;
  const lines = codeLines(["a"], { pick() {}, copy: async () => { copied++; } });
  lines.mark([1, 1]);
  const link = lines.rows[0].querySelector(".code-line-link");
  assert.equal(link.getAttribute("aria-label"), "Copy a link to these lines");
  link.dispatchEvent({ type: "click" });
  await Promise.resolve();
  assert.equal(copied, 1);
  assert.equal(link.innerHTML, glyph("check"));
  t.mock.timers.tick(2000);
  assert.equal(link.innerHTML, glyph("link"));
});

test("a line's comment button hands over the row its box goes under", () => {
  const pressed = [];
  const press = (row) => pressed.push(row);
  const unified = diffLine(added, [], { ...comment, press }), split = diffSplitLine({ line: removed, comment: { ...comment, press } }, { line: added });
  for (const row of [unified, split]) row.querySelector(".diff-comment").dispatchEvent({ type: "click" });
  assert.deepEqual(pressed, [unified, split]);
});

test("a log's line that no longer holds what its reader looks for shows as any other", () => {
  const line = logLine(1, [{ text: "ok" }]), before = line.outerHTML;
  findLine(found(line, true), false);
  assert.equal(line.outerHTML.replace(' class="log-line "', ' class="log-line"'), before);
});

test("what a log leaves out shows on a press, and what finds in it hears what is typed", () => {
  const heard = [];
  logFold("Show the 3 lines before these", () => heard.push("shown")).dispatchEvent({ type: "click" });
  const input = logFind("", [], (words) => heard.push(words), {}).querySelector("input");
  input.value = "FAIL";
  input.dispatchEvent({ type: "input" });
  assert.deepEqual(heard, ["shown", "FAIL"]);
});

test("a log's lines take new labels, and a call says when it opens", () => {
  const log = logBlock(logLine("59:59", [{ text: "a" }]), logLine("60:00", [{ text: "b" }]));
  log.querySelectorAll(".log-line").forEach((line, i) => relabelLine(line, ["0:59:59", "1:00:00"][i]));
  assert.deepEqual(log.querySelectorAll(".log-label").map((label) => label.textContent), ["0:59:59", "1:00:00"]);
  const heard = [];
  const details = terminalCall(at, tool, { content: terminalAnswer("{}"), toggle: (open) => heard.push(open) }).querySelector("details");
  for (const open of [true, false]) {
    details.open = open;
    details.dispatchEvent({ type: "toggle" });
  }
  assert.deepEqual(heard, [true, false]);
});
