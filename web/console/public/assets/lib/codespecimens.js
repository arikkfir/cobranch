// The family Code on /help/components (pages/help.js): each builder of lib/ui/code.js in each state that the section Code
// of Figma's Components page draws, under Figma's names and with its words, so that the two are held side by side.

import { mark } from "./brand.js";
import { threadBoard } from "./chat.js";
import { h } from "./dom.js";
import { textarea } from "./forms.js";
import { avatar, icon } from "./icons.js";
import { blameCell, changedFile, changedFiles, codeLines, diffCard, diffDraft, diffGap, diffGapButton, diffLine, diffLines, diffNote, diffSplitLine, diffStat, diffThread,
  fileCard, fileLink, filePicture, logBlock, logLine, logNote, logText, terminal, terminalCall, terminalCommand, terminalLine, terminalMore, terminalNote, terminalSaid, terminalSubagent,
  terminalThought, threadCount, threadDraft, threadForm, tree, treeRow } from "./ui/code.js";
import { emptyState } from "./ui/containers.js";

// states are a component's states: each a name, then what the component's builder draws in it.
const states = (...drawn) => h("div", { class: "specimens-states" }, drawn.map(([name, ...specimen]) => [h("span", { class: "specimens-head" }, name), h("div", {}, specimen)]));
// ground is the raised surface that a part of a card stands on.
const ground = (...parts) => h("section", { class: "card" }, parts);
const ghost = (label, glyph) => h("button", { class: "btn btn-ghost btn-sm", type: "button" }, glyph ? icon(glyph) : null, label);

const linesOfCode = ["func (k *Key) matches(secret string, now time.Time) bool {", "\tif subtle.ConstantTimeCompare(hash(secret), k.hash) == 1 {", "\t\treturn true", "\t}"];
// pickedLines are lines of code whose numbers pick them, as on a file's page, with the third picked.
function pickedLines() {
  const lines = codeLines(linesOfCode, { pick: (n) => lines.mark([n, n]), copy: () => navigator.clipboard.writeText(location.href) });
  lines.mark([3, 3]);
  return lines;
}

function blamedLines() {
  const { el, rows } = codeLines(linesOfCode);
  const branch = h("a", { class: "row-branch", href: "#" }, icon("git-merge"), "kf-61-api-key-rotation");
  const cells = [blameCell(1, { face: avatar("Noa Levi", false, 20), title: { href: "#", words: "Compare hashes in constant time" }, when: { words: "2 hours ago" } }),
    blameCell(1, { branch }), blameCell(1), blameCell(0.15, { title: { href: "#", words: "41d0b6e" } })];
  rows.forEach((row, i) => row.prepend(cells[i]));
  return el;
}

const treeRows = () => tree([treeRow("up", { href: "#", name: ".." }),
  treeRow("folder", { href: "#", name: "console/", message: { href: "#", words: "Keep a page's scroll when it draws again" }, when: { words: "yesterday" } }),
  treeRow("file", { href: "#", name: "README.md", message: { href: "#", words: "Say where the pages live" }, when: { words: "2 weeks ago" } }),
  treeRow("submodule", { name: "theme @ 41d0b6e", message: { href: "#", words: "Pin the docs' theme" }, when: { words: "3 weeks ago" } })]);

// A line of a change, by its kind, with the words of it that changed, and what a comment button calls on this page.
const context = (n, text, noNewline) => ({ kind: "context", oldLine: n, newLine: n, text, noNewline });
const removed = (n, text) => ({ kind: "removed", oldLine: n, text });
const added = (n, text) => ({ kind: "added", newLine: n, text });
const words = (line, changed) => [[line.text.indexOf(changed), line.text.indexOf(changed) + changed.length]];
const comment = { label: "Comment on this line", press() {} };
const lineBefore = removed(33, "\tif hash(secret) == k.hash {"), lineAfter = added(33, "\tif subtle.ConstantTimeCompare(hash(secret), k.hash) == 1 {");
const returnedBefore = removed(36, "\treturn false"), returnedAfter = added(36, "\treturn now.Before(k.graceEnd)");

// gapRow is the row of a gap whose buttons show what each of shown says.
function gapRow(text, shown, split) {
  const gap = diffGap(text, split);
  gap.buttons.append(...shown.map((shows) => diffGapButton(shows, "Show more lines", "rotate.go", () => {})));
  return gap.el;
}

const counted = (open, resolved) => {
  const threads = threadCount();
  threads.count(open, resolved);
  return threads.el;
};

function changedFileRows() {
  const row = (path, rest) => changedFile({ href: "#", path, additions: 74, deletions: 12, ...rest });
  const viewed = row("docs/cobranch/designs/api-key-rotation.mdx");
  viewed.view(true);
  return changedFiles([row("internal/services/apikeys/rotate.go").el, row("api/openapi.yaml", { threads: counted(1, 2) }).el, viewed.el,
    row("docs/cobranch/designs/api-key-rotation/after.webp", { binary: true }).el]);
}

const changeRows = () => [gapRow("@@ -31,8 +31,8 @@ func (k *Key) matches", ["below", "above"]), diffLine(context(32, linesOfCode[0])), diffLine(lineBefore, words(lineBefore, "hash(secret) == k.hash")),
  diffLine(lineAfter, words(lineAfter, "subtle.ConstantTimeCompare(hash(secret), k.hash) == 1"))];
function changeCard(name, state, ...body) {
  const card = diffCard("specimen-" + name, name, name, name.endsWith(".go") ? diffStat(74, 12) : null, name === "rotate.go" ? counted(1, 2) : null);
  card.header.prepend(h("button", { class: "icon-btn icon-btn-ghost icon-btn-sm", type: "button", "aria-label": state ? "Unfold" : "Fold" }, icon(state ? "chevron-right" : "chevron-down")));
  if (state) card.el.classList.add(state);
  card.el.append(...body);
  return card.el;
}

// thread is a thread on a line as a branch's conversation draws it, resolved or not, which nothing on this page sends.
function thread(resolved) {
  const reviewer = { id: "reviewer", kind: "agent", displayName: "Reviewer", slug: "reviewer" }, builder = { id: "builder", kind: "agent", displayName: "Builder", slug: "builder" };
  const said = (id, author, body, createdAt) => ({ id, author, agent: true, body, createdAt, version: 1 });
  const at = new Date(Date.now() - 3600e3).toISOString();
  let el;
  threadBoard({ chat: "", at: {} }, { post: true, moderate: true, inline: true, signal: new AbortController().signal, fail() {}, attach: (view) => { el = diffThread(view.t.id, view.el); },
    actions: () => ghost("Open in conversation") })
    .place({ id: resolved ? "specimen-resolved" : "specimen-open", version: 1, createdAt: at, ...(resolved ? { resolvedAt: at, resolvedBy: reviewer } : {}),
      messages: [said("m1", reviewer, "A plain == on the hashes leaks how many bytes match, through timing. Compare them in constant time.", at), said("m2", builder, "On it, with a test that fails without it.", at)] });
  return el;
}

function writtenThread() {
  const field = textarea({ "aria-label": "Draft", rows: 1 });
  field.value = "Say why an hour, where the grace is set.";
  return diffDraft(threadForm(field, [ghost("Cancel"), h("button", { class: "btn btn-sm btn-primary", type: "submit" }, "Add comment")], (e) => e.preventDefault()));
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
  const tool = { name: "get_branch_thread", asked: "number: 419", went: "12 lines" }, answer = { texts: ['{\n  "resolved": false,\n  "messages": 2\n}'], toggle() {} };
  const list = terminal();
  list.append(printed(at("0:14"), "go test ./internal/services/apikeys", more("Show 86 earlier lines"), logText([{ text: "ok   cobranch.dev/internal/services/apikeys  1.204s" }])),
    printed(at("0:31"), "go vet ./..."), printed(at("0:40"), "golangci-lint run", terminalNote("Exit code 1", true)), printed(at("0:52"), "go build ./cmd/cobranch", terminalNote("No answer")),
    thought(at("0:55"), "No table is shared, so annotations get their own: one row for each commit and context.", more("Show 164 more words")),
    terminalSaid(at("1:02"), { glyph: "sparkles", tone: "ai", label: "Builder" }, null, "The hashes now compare in constant time, and a test fails without it."),
    terminalSaid(at("1:08"), { glyph: "message-square", tone: "neutral" }, { name: "Its thread", note: "answered" }, "Then rotate the old keys too."),
    terminalCall(at("1:10"), tool, answer), terminalCall(at("1:12"), tool, { ...answer, open: true }), terminalCall(at("1:15"), { ...tool, asked: "number: 420", went: "failed", failed: true }),
    terminalSubagent(at("1:20"), "Find who writes a status"), printed(at("1:21", true), "grep -rn RecordStatus internal", terminalNote("No answer")));
  return list;
}

// codeSpecimens are the family's sections on the page, each as section(title, says, names, ...specimens) lays one out.
export const codeSpecimens = (section) => [
  section("Files", "A file on a page of its own, its lines, who last changed them, and a directory's rows.",
    [["File card", "fileCard()"], ["Code line", "codeLines()"], ["Blame", "blameCell()"], ["Tree row", "treeRow()"]],
    states(["Its lines", fileCard("file-code", "rotate.go", "4 lines · 156 B · Go", [ghost("Raw"), ghost("Blame"), ghost("History", "clock")], pickedLines().el)],
      ["Its picture", fileCard("file-code", "logo.png", "32 × 32 · 1.2 KB · PNG", [ghost("Download")], filePicture(mark("logo.png")))],
      ["A link", fileCard("link", "LATEST", "symlink · 14 bytes", [ghost("History", "clock")], fileLink("#", "docs/v3/notes.md", "Links to this file in the same commit"))],
      ["Not shown", fileCard("file-code", "after.webp", "2.4 MB · binary", [ghost("Download")], emptyState("file", "Not shown", "Download it, or clone the repository."))],
      ["Blame", ground(blamedLines())], ["Tree row", ground(treeRows())])),
  section("Changes", "What a change does to each of its files, in one column or two, with what its reviewers say under its lines. A reviewer's comment button shows on the line under the pointer, and on the focused one.",
    [["Diff line", "diffLine()"], ["Diff split line", "diffSplitLine()"], ["Diff gap", "diffGap() diffGapButton()"], ["Diff stat", "diffStat()"], ["Changed file", "changedFile() threadCount()"], ["Diff card", "diffCard() diffNote()"],
      ["Diff thread", "diffThread() threadForm() threadDraft()"]],
    states(["Diff line", ground(diffLines([context(32, linesOfCode[0]), [lineBefore, "hash(secret) == k.hash"], [lineAfter, "subtle.ConstantTimeCompare(hash(secret), k.hash) == 1"], added(34, linesOfCode[2]), context(38, "}", true)]
      .map((line) => Array.isArray(line) ? diffLine(line[0], words(...line), comment) : diffLine(line, [], comment))))],
      ["Diff split line", ground(diffLines([diffSplitLine({ line: context(34, linesOfCode[2]), comment }, { line: context(34, linesOfCode[2]), comment }),
        diffSplitLine({ line: returnedBefore, changes: words(returnedBefore, "false") }, { line: returnedAfter, changes: words(returnedAfter, "now.Before(k.graceEnd)") }),
        diffSplitLine(null, { line: added(37, "\t\t&& k.live") }), diffSplitLine({ line: removed(37, "\t\t// never") }, null),
        diffSplitLine({ line: removed(41, "// matches reports whether secret is the key's own.") }, { line: added(41, "// matches reports whether secret is the key's own, or its predecessor's before graceEnd.") })], true))],
      ["Diff gap", ground(diffLines([gapRow("@@ -31,8 +31,8 @@ func (k *Key) matches", ["below", "above"]), gapRow("@@ -58,3 +58,4 @@ func (s *Service) Rotate", ["all"]), gapRow("", ["below"])]))],
      ["Diff gap, split", ground(diffLines([gapRow("@@ -31,8 +31,8 @@ func (k *Key) matches", ["below", "above"], true)], true))],
      ["Diff stat", diffStat(74, 12)], ["Changed file", ground(changedFileRows())], ["Its threads", counted(1, 2), " ", counted(0, 3)],
      ["Diff card", changeCard("rotate.go", "", diffLines(changeRows()))], ["Folded", changeCard("rotate_test.go", "diff-card-folded", diffLines(changeRows()))], ["Without lines", changeCard("after.webp", "", diffNote("A binary file: its lines don’t show."))],
      ["Diff thread", ground(diffLines([thread(false)]))], ["Resolved", ground(diffLines([thread(true)]))], ["Being written", ground(diffLines([writtenThread()]))],
      ["Draft", ground(diffLines([diffDraft(threadDraft(avatar("You", false, 24), "Say why an hour, where the grace is set.", [ghost("Edit"), ghost("Remove")]))]))])),
  section("Logs and terminals", "A log's line starts with how long its step had run, or with its number, and keeps the colours of its own codes: red for danger, green for success, yellow for warning, and blue, cyan and magenta for info, since violet means an agent. What an agent did in its task shows as in a terminal: its commands with what they printed, and anything else between them.",
    [["Log line", "logBlock() logLine() logNote()"], ["Terminal step", "terminal() terminalCommand() terminalThought() terminalSaid() terminalCall() terminalSubagent()"]],
    states(["Log line", ground(logBlock(logLine("0:14", [{ text: "go test -race ./..." }]),
      logLine("0:27", [{ text: "ok", style: { tone: "success" } }, { text: "   cobranch.dev/internal/services/auth  1.204s" }, { text: "   (cached)", style: { tone: "muted" } }]),
      logLine("1:32", [{ text: "--- FAIL: TestAcknowledgeAfterStatus (0.42s)", style: { tone: "danger", bold: true } }]),
      logLine("1:32", [{ text: "    worker_test.go:88: the push was acknowledged 214 ms before its status was recorded, want after: the client saw a branch that had not moved yet" }])))],
      ["Numbered", ground(logBlock(logLine(128, [{ text: "google_cloud_run_v2_service.web: Modifying... [id=projects/acme/web]" }])))],
      ["No log", ground(logBlock(logNote("This installation keeps no logs: it has no object store for them.")))],
      ["Terminal step", ground(agentSteps())])),
];
