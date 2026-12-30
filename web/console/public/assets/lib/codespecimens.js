// The family Code on /help/components (pages/help.js): each builder of lib/ui/code.js and lib/ui/document.js in each
// state that the section Code of Figma's Components page draws, under Figma's names and with its words, so that the two
// are held side by side. A state that a page needs and Figma lacks is drawn there first, then here.

import { mark } from "./brand.js";
import { threadBoard } from "./chat.js";
import { colouredLines } from "./codecolours.js";
import { looseLabel } from "./diffthreads.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { renderedFrame } from "./markdown.js";
import { section, states } from "./specimens.js";
import { ghostButton, iconButton, link, primaryButton, secondaryButton, segmentedControl } from "./ui/actions.js";
import { blameCell, broughtCommit, broughtCommits, broughtNote, changedFile, changedFiles, changedFilesHeading, codeLines, commitDay, commitDays, commitGraph, commitRow, commitRows, commitStop, commitStops, deed, deedsOf,
  diffCard, diffDraft, diffGap, diffGapButton, diffLine, diffLines, diffNote, diffSides, diffSplitLine, diffStat, diffThread, diffThreads, fileCard, fileDocument, fileEditor, fileLink, filePicture, fileText, findLine,
  foldDiffCard, logBlock, logCard, logFind, logFold, logLine, logNote, logText, markInside, mergeStop, mergeStops, openMergeStop, pickCommitStop, roomForLanes, terminal, terminalAnswer, terminalCall, terminalChange,
  terminalCommand, terminalLine, terminalMore, terminalNote, terminalSaid, terminalSubagent, terminalThought, terminalWords, threadCount, threadDraft, threadDrafts, threadForm, tree, treeRow, wholeFileButton } from "./ui/code.js";
import { card, cardBody, emptyState, well } from "./ui/containers.js";
import { textArea } from "./ui/forms.js";
import { agentAvatar, personAvatar, principal } from "./ui/people.js";
import { pill, statusIcon, statusWord } from "./ui/status.js";

// ground is the raised surface that a part of a card stands on.
const ground = (...parts) => card({}, parts);
// ghost is a Ghost button as high as the pages have one in a file's header or a thread.
const ghost = (words, glyph) => ghostButton(words, { size: "xs", glyph });

const linesOfCode = ["func (k *Key) matches(secret string, now time.Time) bool {", "\tif subtle.ConstantTimeCompare(hash(secret), k.hash) == 1 {", "\t\treturn true", "\t}"];
// pickedLines are lines of code whose numbers pick them, as on a file's page, with the third picked.
function pickedLines() {
  const lines = codeLines(linesOfCode, { pick: (n) => lines.mark([n, n]), copy: () => navigator.clipboard.writeText(location.href) });
  lines.mark([3, 3]);
  return lines;
}

// broughtLines are lines of code in their language's colours, of which the commit picked beside them brought two.
function broughtLines() {
  const { el, brought } = codeLines(colouredLines("rotate.go", ["// matches reports whether secret is the key's own.", ...linesOfCode, "\treturn errors.New(\"expired\") == nil", "}"].join("\n")));
  brought([3, 4]);
  return el;
}

// agentDeeds are the latest things an agent did: one that opens, open and not, one that failed, and the one it is on.
const agentDeeds = () => deedsOf([deed({ glyph: "file-text", verb: "Read", what: "internal/services/auth/rotate.go", isCode: true, went: "212 lines" }, { content: "", open: false, toggle() {} }),
  deed({ glyph: "brain", verb: "Thought", what: "The grace is compared on the instance\u2019s own clock, not the database\u2019s." }),
  deed({ glyph: "square-terminal", verb: "Ran", what: "go test ./internal/services/auth", isCode: true, went: "failed", failed: true }, { content: well("--- FAIL: TestGraceEndsOnTheDatabasesClock (0.42s)", { code: true }), open: true, toggle() {} }),
  deed({ glyph: "pencil", verb: "Editing", what: "internal/services/auth/rotate.go", isCode: true, went: "running", running: true })]);

// fileCommits are the commits that changed a file, the first of which is picked, and on this page a press moves that.
function fileCommits() {
  const stops = commitStops("The commits that changed it", [["c1", "Noa Levi", "Compare hashes in constant time", "2 hours ago", ["In ", h("a", { href: "#" }, "kf-61-api-key-rotation")]],
    ["c2", "Maya Peretz", "Keep the old key alive until its grace ends", "3 days ago", "Its lines were replaced since"], ["c3", "Noa Levi", "Add API keys", "last month", "Where the file began"]]
    .map(([value, name, title, when, note], i) => commitStop({ face: personAvatar(name, { size: 28 }), title, by: [name, " · ", when, " · ", h("code", {}, "9f3c2e" + i)], note, value, isPicked: !i, pick: () => pickCommitStop(stops, value) })));
  return stops;
}

// checkIcons are how the checks of a commit stand, each passed or not, and copySHA the button that copies its SHA.
const checkIcons = (...outcomes) => h("span", { class: "icons" }, outcomes.map((passed) => (passed ? statusIcon("success", "circle-check", "Passed") : statusIcon("danger", "circle-x", "Failed"))));
const copySHA = () => iconButton("copy", "Copy the commit’s SHA");
const shaLink = (sha) => h("a", { href: "#" }, sha);

// landed are the stops of main's line, each open, as its content says, or not, which a press changes.
function landed() {
  const came = () => broughtCommits([["docs(apikeys): design the key rotation", "0c2d7e1"], ["feat(apikeys): rotate a key with a grace period", "3f09c12", checkIcons(false)]]
    .map(([title, sha, marks]) => broughtCommit({ title, href: "#", marks, by: principal(agentAvatar("Builder", { size: 20 }), "Builder"), sha: shaLink(sha) })));
  const contents = [null, came(), [came(), broughtNote("The last 2 of its 212 commits.", link("See them all", "#"))], broughtNote(statusWord("neutral", "loader-circle", "Reading its commits")),
    broughtNote("Its commits couldn’t be read.", secondaryButton("Try again", { size: "s" }), "triangle-alert")];
  const branch = (words) => h("a", { href: "#" }, words), chip = (words, tone) => pill(words, { tone, glyph: "rocket" });
  const drawn = [{ title: "agent/kf-68-quieter-logs", isCode: true, branch: branch("#424"), by: "Builder · 1 commit · merged today 17:02", marks: checkIcons(true), chip: chip("Not live yet"), sha: "7d10c3b" },
    { title: "Rotate API keys without a sign-out", branch: branch("#419 agent/kf-61-rotate-api-keys"), by: "Builder, approved by Reviewer and Arik Kfir · 5 commits · merged today 16:44", marks: checkIcons(true, true), chip: chip("Live since 16:52", "success"), sha: "b82f0e6" },
    { title: "Move the Console to its new look", branch: branch("#420 agent/kf-60-new-look"), by: "Builder, approved by Reviewer · 212 commits · merged today 14:20", chip: chip("Went live with #419"), sha: "0b6fa71" },
    { title: "CLI login", branch: branch("#415 agent/kf-55-cli-login"), by: "Builder, approved by Noa Levi · 3 commits · merged today 12:20", chip: chip("Was live 14:28 to 16:52"), sha: "e41b6a2" },
    { title: "Show a run’s steps while it runs", branch: branch("#409 noa/run-steps"), by: "Noa Levi, approved by Reviewer · 8 commits · merged yesterday 18:03", chip: chip("Was live"), sha: "4d2a9f0" },
    { title: "Turn the canary off", isMerge: false, href: "#", by: "Arik Kfir pushed it to main yesterday 16:58", marks: checkIcons(false), sha: "c51e8f9" }];
  const stops = drawn.map((stop, i) => {
    let isOpen = Boolean(contents[i]);
    const el = mergeStop({ ...stop, key: stop.sha, sha: shaLink(stop.sha), copy: copySHA(), toggle: stop.href ? undefined : () => { isOpen = !isOpen; openMergeStop(el, isOpen ? contents[i] ?? came() : null); } });
    if (isOpen) openMergeStop(el, contents[i]);
    return el;
  });
  stops[0].setAttribute("data-held", "hover");
  const line = mergeStops({ "aria-label": "What landed on main" });
  line.append(...stops);
  return line;
}

// committed are the commits of two days, isGraphed beside the lines they are on, four of them, one of each colour.
function committed(isGraphed) {
  const el = commitDays(), graph = (lanes) => (isGraphed ? commitGraph(lanes) : null), came = (number) => [h("a", { class: "row-branch", href: "#" }, icon("git-branch"), number), iconButton("copy", "Copy branch name")];
  const row = (title, by, sha, lanes, { name = "Builder", ...rest } = {}) => commitRow({ graph: graph(lanes), face: name === "Builder" ? agentAvatar(name) : personAvatar(name), title, href: "#", by: name + " " + by, sha: shaLink(sha), copy: copySHA(), ...rest });
  const days = [["Today", {}, [row("Rotate API keys without a sign-out", "merged #419 today 16:44", "b82f0e6", { at: 0, leaves: [0, 1] }, { branch: came("#419"), marks: checkIcons(true, true) }),
    row("Compare hashes in constant time", "committed 2 hours ago", "a7c41d0", { at: 1, through: [0], comes: [1], leaves: [1] }, { branch: came("#419"), marks: checkIcons(true) }),
    row("agent/kf-68-quieter-logs", "merged #424 today 14:20", "e41b6a2", { at: 0, through: [1], comes: [0], leaves: [0, 2, 3] }, { isCode: true })]],
  ["Yesterday", { through: [0, 1, 2, 3] }, [row("Show a run’s steps while it runs", "committed yesterday 18:03", "4d2a9f0", { at: 0, comes: [0, 1, 2, 3], leaves: [0] }, { name: "Noa Levi", marks: checkIcons(false) })]]];
  el.append(...days.map(([name, lanes, rows]) => { const list = commitRows(); list.append(...rows); return commitDay(name, list, graph(lanes)); }));
  el.querySelectorAll("li")[1].setAttribute("data-held", "hover");
  if (isGraphed) roomForLanes(el, 4);
  return el;
}

function blamedLines() {
  const { el, rows } = codeLines(linesOfCode);
  const branch = h("a", { class: "row-branch", href: "#" }, icon("git-merge"), "kf-61-api-key-rotation");
  const cells = [blameCell(1, { face: personAvatar("Noa Levi"), title: { href: "#", words: "Compare hashes in constant time" }, when: { words: "2 hours ago" } }),
    blameCell(1, { branch }), blameCell(1), blameCell(0.15, { title: { href: "#", words: "41d0b6e" } })];
  rows.forEach((row, i) => row.prepend(cells[i]));
  return el;
}

const treeRows = () => tree([treeRow("up", { href: "#", name: ".." }),
  treeRow("folder", { href: "#", name: "console", message: { href: "#", words: "Keep a page's scroll when it draws again" }, when: { words: "yesterday" } }),
  treeRow("file", { href: "#", name: "README.md", message: { href: "#", words: "Say where the pages live" }, when: { words: "2 weeks ago" } }),
  treeRow("submodule", { name: "theme @ 41d0b6e", message: { href: "#", words: "Pin the docs' theme" }, when: { words: "3 weeks ago" } })]);

// foundLines are lines of a log that hold what its reader looks for, the first the one they are at.
function foundLines() {
  const lines = ["=== RUN   TestPushStream", "--- FAIL: TestPushStream (0.41s)"].map((text, i) => logLine(34 + i, [{ text }]));
  lines.forEach((line, i) => findLine(line, true, i === 0));
  return logBlock(...lines);
}

// A line of a change, by its kind, with the words of it that changed, and what a comment button calls on this page.
const context = (n, text, noNewline) => ({ kind: "context", oldLine: n, newLine: n, text, noNewline });
const removed = (n, text) => ({ kind: "removed", oldLine: n, text });
const added = (n, text) => ({ kind: "added", newLine: n, text });
const words = (line, changed) => [[line.text.indexOf(changed), line.text.indexOf(changed) + changed.length]];
const comment = { label: "Comment on this line", press() {} };
const lineBefore = removed(33, "\tif hash(secret) == k.hash {"), lineAfter = added(33, "\tif subtle.ConstantTimeCompare(hash(secret), k.hash) == 1 {");
const returnedBefore = removed(36, "\treturn false"), returnedAfter = added(36, "\treturn now.Before(k.graceEnd)");
const grownLine = added(41, "// matches reports whether secret is the key's own, or its predecessor's before graceEnd.");

// gapRow is the row of a gap whose buttons show what each of shown says, which wait while the lines are read.
function gapRow(text, shown, { split = false, reading = false } = {}) {
  const gap = diffGap(text, split), buttons = shown.map((shows) => diffGapButton(shows, "Show more lines", "rotate.go", () => {}));
  buttons.forEach((button) => { button.disabled = reading; });
  gap.buttons.append(...buttons);
  return gap.el;
}

const counted = (open, resolved) => {
  const threads = threadCount();
  threads.count(open, resolved);
  return threads.el;
};

const changedFileOf = (name, rest) => changedFile({ href: "#", number: 5, name, additions: 74, deletions: 12, ...rest });
function changedFileRows() {
  const [chosen, read, drafted] = ["rotate.go", "api-key-rotation.mdx", "rotate.go"].map((name) => changedFileOf(name));
  chosen.choose(true);
  read.read(true);
  drafted.draft(1);
  return changedFiles([changedFilesHeading("internal/services/apikeys"), changedFileOf("rotate.go").el, chosen.el, changedFileOf("openapi.yaml", { threads: counted(1, 2) }).el, changedFileOf("openapi.yaml", { threads: counted(0, 3) }).el, drafted.el, read.el,
    changedFileOf("after.webp", { binary: true }).el, changedFilesHeading("Rotate a key with a grace period", agentAvatar("Builder", { size: 20 })), changedFileOf("rotate.go", { under: "internal/services/apikeys" }).el]);
}

// unmarked is a Diff line whose reader doesn't have the changes inside a line marked.
function unmarked() {
  const lines = diffLines([diffLine(lineBefore, words(lineBefore, "hash(secret) == k.hash")), diffLine(lineAfter, words(lineAfter, "subtle.ConstantTimeCompare(hash(secret), k.hash) == 1"))]), el = h("div", {}, lines);
  markInside(el, false);
  return el;
}

const changeRows = () => [gapRow("@@ -31,8 +31,8 @@ func (k *Key) matches", ["below", "above"]), diffLine(context(32, linesOfCode[0])), diffLine(lineBefore, words(lineBefore, "hash(secret) == k.hash")),
  diffLine(lineAfter, words(lineAfter, "subtle.ConstantTimeCompare(hash(secret), k.hash) == 1"))];
// changeCard is a file's Diff card, folded, or as the page that reviews it has it, in two lines, and wholeFile the button in
// it that shows all of the file.
const wholeFile = () => wholeFileButton("rotate.go", () => {});
function changeCard(name, { folded = false, reviewed = false } = {}, ...body) {
  const code = !name.endsWith(".webp"), more = iconButton("ellipsis", "More");
  const { el } = diffCard({ id: "specimen-" + name + (reviewed ? "-reviewed" : ""), path: "internal/services/apikeys/" + name, glyph: code ? "file-code" : "image", href: "#", copy: iconButton("copy", "Copy path", { size: 24 }),
    lead: folded ? iconButton("chevron-right", "Expand") : null, threads: name === "rotate.go" ? counted(1, 2) : null, stat: code ? diffStat(74, 12) : null, tools: code ? [reviewed ? segmentedControl("Layout", [{ value: "unified", words: "Unified" }, { value: "split", words: "Split" }], "unified", () => {}, { size: "s" }) : null, wholeFile().el] : [],
    actions: [more, reviewed ? secondaryButton("Mark read", { size: "xs", glyph: "check", "aria-pressed": "false" }) : null], inTwoLines: reviewed });
  foldDiffCard(el, folded);
  el.append(...body);
  return el;
}

// thread is a thread on a line as a branch's conversation draws it, which nothing on this page sends: resolved, away
// from its lines, or with a reply that waits for its writer's review.
function thread({ resolved = false, away = false, reply = "" } = {}) {
  const reviewer = { id: "reviewer", kind: "agent", displayName: "Reviewer", slug: "reviewer" }, builder = { id: "builder", kind: "agent", displayName: "Builder", slug: "builder" };
  const said = (id, author, body, createdAt) => ({ id, author, agent: true, body, createdAt, version: 1 });
  const at = new Date(Date.now() - 3600e3).toISOString(), page = { commit: () => "#" };
  let view;
  threadBoard({ chat: "", at: page }, { post: true, moderate: true, inline: true, signal: new AbortController().signal, fail() {}, attach: (v) => { view = v; },
    folded: (t) => away ? looseLabel(page, t) : null, actions: () => ghost("Open in conversation") })
    .place({ id: "specimen-" + (resolved ? "resolved" : away ? "away" : reply ? "drafted" : "open"), version: 1, createdAt: at, ...(resolved ? { resolvedAt: at, resolvedBy: reviewer } : {}),
      ...(away ? { anchor: { sha: "41d0b6e2c9a75f3e8b1d64a0c7f95e23d81b06fa", path: "rotate.go", startLine: 33, endLine: 33 } } : {}),
      messages: [said("m1", reviewer, "A plain == on the hashes leaks how many bytes match, through timing. Compare them in constant time.", at), said("m2", builder, "On it, with a test that fails without it.", at)] });
  if (reply) {
    const drafts = threadDrafts();
    drafts.append(draft(reply));
    view.status.after(drafts);
  }
  return diffThread(view.t.id, view.el);
}

const you = () => personAvatar("You", { size: 24 });
const draft = (text) => threadDraft(you(), "Sent with your review", text, [ghost("Edit"), ghost("Remove")]);

function awayThreads() {
  const threads = diffThreads();
  threads.append(thread({ away: true }));
  return threads;
}

function writtenThread() {
  const field = textArea({ value: "Say why an hour, where the grace is set.", rows: 1, "aria-label": "Draft" });
  return diffDraft(threadForm(you(), field, [ghost("Cancel"), primaryButton("Add to review", { size: "xs", type: "submit" })], (e) => e.preventDefault()));
}

// printed is a command and what it printed, after how long its task had run.
function printed(at, command, ...lines) {
  const step = terminalCommand(at, command, !lines.length);
  step.append(...lines.map(terminalLine));
  return step;
}

function thought(at, text, after) {
  const { el, show } = terminalThought(at);
  show(text, after);
  return el;
}

// agentSteps are an agent's work on its task, each Terminal step in the order Figma lists them.
function agentSteps() {
  const at = (words, inner) => ({ words, inner }), more = (words) => terminalMore(words, () => {});
  const tool = { glyph: "file-text", name: "get_branch_thread", asked: "number: 419", went: "12 lines" }, answer = { content: terminalAnswer('{\n  "resolved": false,\n  "messages": 2\n}'), toggle() {} };
  const changed = [{ kind: "place", text: "Update File: internal/services/apikeys/hash.go" }, { kind: "context", text: "func same(a, b []byte) bool {" }, { kind: "removed", text: "\treturn bytes.Equal(a, b)" }, { kind: "added", text: "\treturn subtle.ConstantTimeCompare(a, b) == 1" }, { kind: "context", text: "}" }];
  const notes = [[h("strong", {}, "Did."), " The hashes compare in constant time."], [h("strong", {}, "Next."), " Wait for the review."]];
  const list = terminal();
  list.append(printed(at("0:14"), "go test ./internal/services/apikeys", more("Show 86 earlier lines"), logText([{ text: "ok   cobranch.dev/internal/services/apikeys  1.204s" }])),
    printed(at("0:31"), "go vet ./..."), printed(at("0:40"), "golangci-lint run", terminalNote("Exit code 1", true)), printed(at("0:52"), "go build ./cmd/cobranch", terminalNote("No answer")),
    thought(at("0:55"), "No table is shared, so annotations get their own: one row for each commit and context.", more("Show 164 more words")),
    terminalSaid(at("1:02"), { glyph: "sparkles", tone: "ai", label: "Builder" }, null, "The hashes now compare in constant time, and a test fails without it."),
    terminalSaid(at("1:08"), { glyph: "message-square", tone: "neutral" }, { name: "Its thread", note: "answered" }, "Then rotate the old keys too."),
    terminalSaid(at("1:30"), { glyph: "circle-check", tone: "success" }, null, "Finished: the hashes compare in constant time."),
    terminalCall(at("1:10"), tool, answer), terminalCall(at("1:12"), tool, { ...answer, open: true }), terminalCall(at("1:15"), { ...tool, asked: "number: 420", went: "failed", failed: true }),
    terminalCall(at("1:16"), { glyph: "pencil", name: "edit", asked: "internal/services/apikeys/hash.go", went: "+1 \u22121" }, { content: terminalChange(changed), open: true, toggle() {} }),
    terminalCall(at("1:18"), { glyph: "pencil", name: "write_issue_notes", asked: "number: 65", went: "2 lines" }, { content: terminalWords(notes), open: true, toggle() {} }),
    terminalSubagent(at("1:20"), "Find who writes a status"), printed(at("1:21", true), "grep -rn RecordStatus internal", terminalNote("No answer")));
  return list;
}

// writtenDocument has every block a document may hold, as the API renders it.
const writtenDocument = `<h1>API key rotation</h1>
<p>Stopping the old secret takes <strong>one click</strong>, and keeps <a href="#">the key's ID</a>. Pass <code>--grace</code> for another, or press <kbd>⌘K</kbd>.</p>
<h2>Decisions</h2>
<ul><li>The successor keeps the key's roles</li><li>Both secrets are stored as hashes<ul><li>with a salt of their own</li></ul></li></ul>
<h3>The grace</h3>
<ol><li>Rotate the key</li><li>Give every caller its successor</li></ol>
<h4>How long it lasts</h4>
<ul><li><input type="checkbox" checked disabled> Compare the hashes in constant time</li><li><input type="checkbox" disabled> Say why an hour</li></ul>
<h2>Pass <code>--grace</code></h2>
<pre><code>helm install cobranch oci://registry.example/charts/cobranch \\
  --set urls.console=https://cobranch.example
</code></pre>
<table><thead><tr><th>Path</th><th>What it holds</th></tr></thead><tbody><tr><td><code>cmd/cobranch</code></td><td>The one binary, with a subcommand for each workload</td></tr>
<tr><td><code>web/console</code></td><td>The Console, with no build step</td></tr></tbody></table>
<blockquote><p>Nothing that names the key has to change.</p></blockquote>
<hr>
<p>The blocks stand 14 pixels apart, and a heading 16 further.</p>`;
const plainText = "Cobranch\n\nDevelopment for people and agents, on your own cluster.\n";
const codeOnCanvas = "<pre><code>helm install cobranch oci://registry.example/charts/cobranch</code></pre>";

// changedDocument is a document with each mark that the API gives a change (internal/adapters/markdown/diff.go).
const changedDocument = `<p class="md-added">Both secrets are stored as hashes.</p>
<p class="md-removed">The old secret stops at once.</p>
<p class="md-changed">The grace is <del class="md-removed">a day</del><ins class="md-added">an hour</ins> unless <a class="md-changed" href="#">the owner</a> picks another.</p>
<ul><li>The successor keeps the key's roles</li><li class="md-added">Rotating twice ends the first grace</li></ul>
<pre class="md-changed"><code><del class="md-removed">grace: 24h
</del><ins class="md-added">grace: 1h
</ins></code></pre>
<pre class="md-added"><code>cobranch keys rotate --grace 1h</code></pre>
<table><thead><tr><th>Key</th><th>Value</th></tr></thead><tbody><tr><td class="md-changed">Grace, <ins class="md-added">at most</ins></td><td>An hour</td></tr><tr class="md-added"><td>Owner</td><td>Who created it</td></tr></tbody></table>
<details class="md-fold"><summary>4 unchanged blocks</summary><p>Nothing that names the key has to change.</p></details>
<details class="md-fold" open><summary>1 unchanged block</summary><p>Nothing that names the key has to change.</p></details>`;

// sideOf is the old or the new side of a document that a change left on both sides, or of one it added.
const sideOf = (side, html = `<p>Rotating a key gives it a successor.</p>
<p class="md-changed">The grace is <del class="md-removed">a day</del><ins class="md-added">an hour</ins> for <a class="md-changed" href="#">the owner</a></p>
<p class="md-removed">The old secret stops at once.</p><p class="md-added">Rotating twice ends the first grace.</p>`) => renderedFrame(html, { change: true, side });
const addedDocument = '<p class="md-added">Rotating a key gives it a successor.</p>\n<p class="md-added">Both work for an hour.</p>';

// diagramOf is a document of one diagram, drawn from source.
const diagramOf = (source) => {
  const code = h("code", { class: "language-mermaid" }, source);
  return renderedFrame(h("pre", {}, code).outerHTML);
};
const wideDiagram = "flowchart LR\n" + ["Key secret A", "Rotate", "Successor secret B", "Both work for an hour", "A stops", "B alone works", "The next rotation", "Its successor"]
  .map((name, i) => "  N" + i + "[" + name + "]" + (i ? "\n  N" + (i - 1) + " --> N" + i : "")).join("\n");

// codeSpecimens are the family's sections on the page.
export const codeSpecimens = () => [
  section("Files", "A file on a page of its own, its lines, who last changed them, the commits that did, and a directory's rows. A press of a commit marks the lines it brought.",
    [["File card", "fileCard() fileEditor() fileDocument() fileText() filePicture() fileLink()"], ["Code line", "codeLines()"], ["Blame", "blameCell()"], ["Commit stop", "commitStops() commitStop() pickCommitStop()"], ["Tree row", "tree() treeRow()"]],
    () => states(["Its lines", fileCard("file-code", "rotate.go", "4 lines · 156 B · Go", [ghost("Raw"), ghost("Blame"), ghost("History", "history"), iconButton("copy", "Copy")], pickedLines().el)],
      ["Its lines that a comment is on", fileCard("file-code", "rotate.go", "lines 142 to 143", null, codeLines(linesOfCode, null, { firstNumber: 141, commented: [142, 143] }).el)],
      ["The document its page is about", fileCard("book-open", h("a", { href: "#" }, "README.md"), [fileEditor(null, "Noa Levi edited it 3 weeks ago · "), "Its first 1 MiB"], link("Open the file", "#"), fileDocument(renderedFrame(writtenDocument), { leading: true }))],
      ["Its text", fileCard("file-text", h("a", { href: "#" }, "README"), "", null, fileText(plainText))],
      ["Its picture", fileCard("file-code", "logo.png", "32 × 32 · 1.2 KB · PNG", [ghost("Download"), ghost("History", "history")], filePicture(mark("logo.png")))],
      ["A link", fileCard("link", "LATEST", "symlink · 14 bytes", [ghost("History", "history"), iconButton("copy", "Copy")], fileLink("#", "docs/v3/notes.md", "Links to this file in the same commit"))],
      ["Not shown", fileCard("file-code", "backup.tar", "2.4 MB · binary", [ghost("Download"), ghost("History", "history")],
        emptyState("file", "Not shown", "Files over 1 MiB, and binary files of any size, aren't shown. Download it, or clone the repository.", primaryButton("Download 2.4 MB", { size: "m" })))],
      ["Coloured, and Brought", ground(broughtLines())], ["Blame", ground(blamedLines())],
      ["Commit stop", card({ title: "Commits" }, cardBody(fileCommits()))], ["Commit stop, that leads to its commit", card({ title: "Commits" }, cardBody(commitStops("The commits that changed it", [commitStop({ face: personAvatar("Noa Levi", { size: 28 }), title: "Draw the logo again", href: "#", by: "Noa Levi · yesterday" })])))],
      ["Tree row", ground(treeRows())])),
  section("Commits", "What landed on main, a stop for each, which opens to the commits it brought, and every commit of a history by its day, beside the lines that they are on.",
    [["Merge stop", "mergeStops() mergeStop() openMergeStop() broughtCommits() broughtCommit() broughtNote()"], ["Commit row", "commitDays() commitDay() commitRows() commitRow() commitGraph() roomForLanes()"]],
    () => [["Merge stop", landed()], ["Commit row, beside its lines", committed(true)], ["Commit row", committed(false)]].flatMap(([name, drawn]) => [h("span", { class: "specimens-head" }, name), h("div", { class: "specimens-scrolled" }, h("div", { class: "specimens-page" }, drawn))])),
  section("Changes", "What a change does to each of its files, in one column or two, with what its reviewers say under its lines. A reviewer's comment button shows on the line under the pointer, and on the focused one.",
    [["Diff line", "diffLine() markInside()"], ["Diff split line", "diffSplitLine()"], ["Diff gap", "diffGap() diffGapButton()"], ["Diff stat", "diffStat()"], ["Changed file", "changedFiles() changedFilesHeading() changedFile() threadCount()"], ["Diff card", "diffCard() foldDiffCard() wholeFileButton() diffNote()"],
      ["Diff sides", "diffSides()"], ["Diff thread", "diffThread() diffThreads() diffDraft() threadForm() threadDraft() threadDrafts()"]],
    () => states(["Diff line", ground(diffLines([context(32, linesOfCode[0]), [lineBefore, "hash(secret) == k.hash"], [lineAfter, "subtle.ConstantTimeCompare(hash(secret), k.hash) == 1"], added(34, linesOfCode[2]), context(38, "}", true)]
      .map((line) => Array.isArray(line) ? diffLine(line[0], words(...line), comment) : diffLine(line, [], comment))))],
      ["With no change inside it marked", ground(unmarked())],
      ["Diff split line", ground(diffLines([diffSplitLine({ line: context(34, linesOfCode[2]), comment }, { line: context(34, linesOfCode[2]), comment }),
        diffSplitLine({ line: returnedBefore, changes: words(returnedBefore, "false") }, { line: returnedAfter, changes: words(returnedAfter, "now.Before(k.graceEnd)") }),
        diffSplitLine(null, { line: added(37, "\t\t&& k.live") }), diffSplitLine({ line: removed(37, "\t\t// never") }, null),
        diffSplitLine({ line: removed(41, "// matches reports whether secret is the key's own.") }, { line: grownLine, changes: words(grownLine, ", or its predecessor's before graceEnd") })], true))],
      ["Diff gap", ground(diffLines([gapRow("@@ -31,8 +31,8 @@ func (k *Key) matches", ["below", "above"]), gapRow("@@ -58,3 +58,4 @@ func (s *Service) Rotate", ["all"]), gapRow("", ["below"])]))],
      ["Reading them", ground(diffLines([gapRow("@@ -31,8 +31,8 @@ func (k *Key) matches", ["below", "above"], { reading: true })]))],
      ["In two columns", ground(diffLines([gapRow("@@ -31,8 +31,8 @@ func (k *Key) matches", ["below", "above"], { split: true })], true))],
      ["Diff stat", diffStat(74, 12)], ["Changed file", ground(changedFileRows())],
      ["Diff card", changeCard("rotate.go", {}, diffLines(changeRows()))], ["Folded", changeCard("rotate_test.go", { folded: true }, diffLines(changeRows()))],
      ["Under review", changeCard("rotate.go", { reviewed: true }, diffLines(changeRows()))], ["Without lines", changeCard("after.webp", {}, diffNote("A binary file: its lines don’t show."))],
      ["Diff sides", ground(diffSides([sideOf("old"), sideOf("new")]))], ["After only", ground(diffSides([null, sideOf("new", addedDocument)]))],
      ["Diff thread", h("div", { class: "diff-parts" }, ground(diffLines([thread()])))], ["Resolved", h("div", { class: "diff-parts" }, ground(diffLines([thread({ resolved: true })])))],
      ["Away", h("div", { class: "diff-parts" }, ground(awayThreads()))], ["Reply drafted", h("div", { class: "diff-parts" }, ground(diffLines([thread({ reply: "The test holds it for a hash of another length too." })])))],
      ["At rest", ground(diffLines([writtenThread()]))], ["Draft", ground(diffLines([diffDraft(draft("Say why an hour, where the grace is set."))]))])),
  section("Logs and terminals", "A log's line starts with how long its step had run, or with its number, and keeps the colours of its own codes: red for danger, green for success, yellow for warning, and blue, cyan and magenta for info, since violet means an agent. What an agent did in its task shows as in a terminal: its commands with what they printed, and anything else between them.",
    [["Log line", "logBlock() logLine() logNote() findLine()"], ["Log fold", "logFold()"], ["Log card", "logCard() logFind()"], ["Terminal step", "terminal() terminalCommand() terminalThought() terminalSaid() terminalCall() terminalAnswer() terminalChange() terminalWords() terminalSubagent()"], ["Deed", "deedsOf() deed()"]],
    () => states(["Log line", ground(logBlock(logLine("0:14", [{ text: "go test -race ./..." }]),
      logLine("0:27", [{ text: "ok", style: { tone: "success" } }, { text: "   cobranch.dev/internal/services/auth  1.204s" }, { text: "   (cached)", style: { tone: "muted" } }]),
      logLine("0:29", [{ text: "warn", style: { tone: "warning" } }, { text: "   no answer yet, trying again", style: { italic: true } }, { text: "   " }, { text: "https://status.example", style: { tone: "info", underline: true } }]),
      logLine("1:32", [{ text: "--- FAIL: TestAcknowledgeAfterStatus (0.42s)", style: { tone: "danger", bold: true } }]),
      logLine("1:32", [{ text: "    worker_test.go:88: the push was acknowledged 214 ms before its status was recorded, want after: the client saw a branch that had not moved yet" }])))],
      ["Numbered", ground(logBlock(logLine(128, [{ text: "google_cloud_run_v2_service.web: Modifying... [id=projects/acme/web]" }])))],
      ["Found", ground(foundLines())], ["Log fold", ground(logBlock(logFold("Show the 1,168 lines before these", () => {}), logLine(1169, [{ text: "FAIL" }])))],
      ["Log card", logCard("test", "Failed after 1 min 05 s \u00b7 exited 1", [logFind("1 of 2", [iconButton("chevron-up", "The line found before"), iconButton("chevron-down", "The next line found")], () => {}, { value: "PushStream" }), ghostButton("Times", { size: "s", "aria-pressed": "false" }),
        ghostButton("Whole log", { size: "s", glyph: "external-link", href: "#" })], foundLines())],
      ["No log", ground(logBlock(logNote("This installation keeps no logs: it has no object store for them.")))],
      ["Terminal step", ground(agentSteps())], ["Deed", ground(agentDeeds())])),
  section("Documents", "A written document, in a frame of its own that runs nothing: a README, a page, an artifact, the description of an issue or a branch. Among a panel's words it is compact, as large as they are. A change marks what it did on the document itself, and a mermaid block shows as its diagram, which opens at full size when its document shrinks it.",
    [["Document", "documentFrame() documentFrame(html, { compact: true })"], ["Document mark", "documentFrame(html, { change: true })"], ["Diagram", "diagram() diagramError() diagramDialog()"]],
    () => states(["Document", ground(fileDocument(renderedFrame(writtenDocument)))], ["On the canvas", renderedFrame(codeOnCanvas, { onCanvas: true })], ["Compact", renderedFrame(codeOnCanvas, { onCanvas: true, compact: true })],
      ["Document mark", ground(renderedFrame(changedDocument, { change: true }))],
      ["Diagram", ground(fileDocument(diagramOf("flowchart LR\n  A[Key secret A] --> R[Rotate] --> B[Successor secret B]")))],
      ["With a note", ground(fileDocument(diagramOf("sequenceDiagram\n  participant C as Caller\n  participant K as Keys\n  C->>K: Rotate\n  Note over C,K: A works for an hour\n  K-->>C: Secret B")))],
      ["Shrunk", ground(fileDocument(diagramOf(wideDiagram)))], ["Can't be drawn", ground(fileDocument(diagramOf("flowchart LR\n  A[Key secret A] --> B{Rotate")))])),
];
