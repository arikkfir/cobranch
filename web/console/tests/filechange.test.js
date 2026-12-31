// Tests of one file's change (lib/filechange.js), as every page that shows a change draws it: what its header says of the
// file and what it offers to do with it, in one line or two; why it shows no lines; all of the file and its changes alone
// again; a document as its lines and as it reads; and the comments that a reviewer drafts on its lines, one of them or
// several. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

document.createTextNode = (text) => text;
globalThis.window = globalThis;
globalThis.location = { href: "https://console.test/acme/web/branches/x?tab=changes", pathname: "/acme/web/branches/x", origin: "https://console.test", search: "?tab=changes", hash: "" };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const stored = new Map(); // what this browser keeps
globalThis.localStorage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, String(value)) };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.ResizeObserver = class { observe() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;
globalThis.HTMLTextAreaElement = class { get value() { return this.typed ?? ""; } set value(text) { this.typed = text; } };
globalThis.setInterval = () => 0; // lib/router.js reports page views every 30 seconds, and the timer would keep this test running
let selection = null; // what the reader selected
globalThis.getSelection = () => selection;

const answers = {}; // what the fake REST API answers, by the end of a path: a value, or an Error's words
globalThis.fetch = async (url) => {
  const { pathname } = new URL(url, "https://console.test"), found = Object.keys(answers).find((path) => pathname.endsWith(path));
  if (!found) return new Promise(() => {});
  const isRefused = answers[found] instanceof Error;
  return { status: isRefused ? 503 : 200, ok: !isRefused, headers: { get: () => null }, json: async () => (isRefused ? { detail: answers[found].message } : answers[found]) };
};
const { fileChanges, layoutSwitch } = await import("../public/assets/lib/filechange.js");
const { secondaryButton } = await import("../public/assets/lib/ui/actions.js");

const settled = async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate); };
const at = { blob: (ref, path) => `/acme/web/blob/${ref}/${path}`, commit: (sha) => "/acme/web/commit/" + sha };

const removed = { kind: "removed", oldLine: 10, text: "a := 1" }, added = { kind: "added", newLine: 10, text: "a := 2" }, context = (n) => ({ kind: "context", oldLine: n, newLine: n, text: "line " + n });
// modified is a file that the change modifies at line 10, its last, so that lines 1 to 9 are outside its hunk.
const modified = { path: "lib/main.go", status: "modified", additions: 1, deletions: 1, object: "b1", hunks: [{ oldStart: 10, oldLines: 1, newStart: 10, newLines: 1, lines: [removed, added] }] };
// whole is a file that the change adds: its hunk holds all of it.
const whole = { path: "new.go", status: "added", additions: 2, deletions: 0, object: "a1", hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 2, lines: [1, 2].map((n) => ({ kind: "added", newLine: n, text: "line " + n })) }] };
const bare = { path: "a.txt", status: "modified", additions: 0, deletions: 0, hunks: [] };

// cardOf is the card of file f's change, drawn with options, and drafting, if its viewer drafts comments.
function cardOf(f, options = {}, drafting = null) {
  const changes = fileChanges({ repo: "/orgs/acme/repos/web", at, d: { base: "b0", head: "h1", files: [f] }, threads: null, drafting });
  const { el, ...rest } = changes.card(0, { layout: "unified", ...options });
  document.body.replaceChildren(el);
  return { el, ...rest, again: (more) => changes.card(0, { layout: "unified", ...options, ...more }).el };
}
const wordsOf = (el) => el.getAttribute("aria-label") || el.textContent;
// controlsOf are the controls that a card's header shows, in order.
const controlsOf = (el) => el.querySelectorAll(".diff-card-header .segmented-control, .diff-card-header > .diff-card-tools > button, .diff-card-actions > button, .diff-card-file > button").filter((one) => !one.hidden).map(wordsOf);
const notesOf = (el) => el.querySelectorAll(".diff-note").filter((one) => !one.closest("[hidden]")).map((one) => one.textContent);
const buttonOf = (el, words) => el.querySelectorAll("button").find((one) => !one.hidden && [one.title, one.textContent, one.getAttribute("aria-label")].includes(words));

test("what a file's header says and offers", async (t) => {
  const more = (path) => "More for " + path, copy = (path) => "Copy path " + path;
  const layoutTools = () => [layoutSwitch(() => {}).el];
  const cases = [
    { name: "a file with lines outside its change offers all of it", f: modified, want: [copy("lib/main.go"), "Whole file of lib/main.go", more("lib/main.go")] },
    { name: "one that the change adds shows whole as it is", f: whole, want: [copy("new.go"), more("new.go")] },
    { name: "one without lines has nothing to lay out", f: { ...bare, path: "logo.png", binary: true }, options: { layoutTools: layoutTools() }, want: [copy("logo.png"), more("logo.png")] },
    { name: "a document has its two views first, then the page's own tool, then all of the file", f: { ...modified, path: "README.md" }, options: { layoutTools: layoutTools() },
      want: [copy("README.md"), "View of README.md", "Layout", "Whole file of README.md", more("README.md")] },
    { name: "a page's actions come last", f: whole, options: { actions: [secondaryButton("Mark read")] }, want: [copy("new.go"), more("new.go"), "Mark read"] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(controlsOf(cardOf(c.f, c.options).el), c.want));
  await t.test("it leads to the file at the commit that holds it", () => {
    const hrefOf = (f) => cardOf(f).el.querySelector(".diff-card-path").getAttribute("href");
    assert.deepEqual([modified, { ...modified, status: "deleted" }].map(hrefOf), ["/acme/web/blob/h1/lib/main.go", "/acme/web/blob/b0/lib/main.go"]);
  });
  await t.test("it says how much changes, but not of bytes or of nothing", () => {
    assert.deepEqual([modified, bare, { ...bare, binary: true }].map((f) => cardOf(f).el.querySelector(".diff-stat")?.textContent ?? null), ["+1−1", null, null]);
  });
  await t.test("it draws an icon for each kind of file", () => {
    const drawn = [{ path: "a.go" }, { path: "a.md" }, { path: "a.mdx" }, { path: "a.txt" }, { path: "a.png", binary: true }, { path: "a.svg" }, { path: "a.sh" }, { path: "a.bin", binary: true }].map((f) => cardOf({ ...bare, ...f }).el.querySelector(".diff-card-file > .icon").innerHTML);
    assert.deepEqual(drawn.filter((svg) => !/^<svg viewBox="0 0 24 24"><\w/.test(svg)), []);
    assert.equal(new Set(drawn).size, 5);
  });
  await t.test("it has two lines where its page asks for them and it has tools", () => {
    assert.deepEqual([[modified, true], [modified, false], [{ ...bare, binary: true }, true]].map(([f, inTwoLines]) => cardOf(f, { inTwoLines }).el.classList.contains("diff-card-tall")), [true, false, false]);
  });
});

test("why a file shows no lines, or what they don't say", async (t) => {
  const cases = [
    { name: "bytes", f: { ...bare, binary: true }, want: ["A binary file: its lines don’t show.View the file"] },
    { name: "too large a change", f: { ...bare, truncated: true, additions: 9000, deletions: 1 }, want: ["Too large to show here: 9001 lines changed.View the file"] },
    { name: "only renamed", f: { ...bare, oldPath: "b.txt", status: "renamed" }, want: ["Renamed from b.txt, without changes."] },
    { name: "renamed and changed", f: { ...modified, oldPath: "old/main.go", status: "renamed" }, want: ["Renamed from old/main.go."] },
    { name: "a script that may now run", f: { ...bare, oldMode: "100644", mode: "100755" }, want: ["Its mode went from 100644 to 100755, so it can run."] },
    { name: "a script that may no longer", f: { ...bare, oldMode: "100755", mode: "100644" }, want: ["Its mode went from 100755 to 100644."] },
    { name: "renamed, with another mode", f: { ...bare, oldPath: "b.txt", oldMode: "100644", mode: "100755" }, want: ["Renamed from b.txt.", "Its mode went from 100644 to 100755, so it can run."] },
    { name: "an empty file added", f: { ...bare, status: "added", mode: "100644" }, want: ["An empty file, added."] },
    { name: "an empty file removed", f: { ...bare, status: "deleted", oldMode: "100644" }, want: ["An empty file, removed."] },
    { name: "a change with lines", f: modified, want: [] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(notesOf(cardOf(c.f).el), c.want));
  await t.test("a long change waits for its reader to ask", () => {
    const lines = Array.from({ length: 501 }, (_, i) => ({ kind: "added", newLine: i + 1, text: "x" })), { el } = cardOf({ ...whole, hunks: [{ ...whole.hunks[0], newLines: 501, lines }] });
    assert.deepEqual([notesOf(el), el.querySelectorAll(".diff-line").length], [["A long change, folded.Show 501 lines"], 0]);
    buttonOf(el, "Show 501 lines").click();
    assert.deepEqual([notesOf(el), el.querySelectorAll(".diff-line").length], [[], 501]);
  });
});

test("all of a file, and its changes alone again", async (t) => {
  const text = [...Array.from({ length: 9 }, (_, i) => "line " + (i + 1)), "a := 2"].join("\n") + "\n";
  await t.test("it shows in place, and goes back", async () => {
    answers["/blob"] = { text };
    const { el, again } = cardOf(modified);
    buttonOf(el, "Whole file").click();
    await settled();
    assert.deepEqual([el.querySelectorAll(".diff-line").length, el.querySelectorAll(".diff-gap").length], [11, 0]);
    assert.equal(again().querySelectorAll(".diff-line").length, 11, "the card drawn again, as in another layout, shows as much");
    buttonOf(el, "Only the changes").click();
    assert.deepEqual([el.querySelectorAll(".diff-line").length, Boolean(buttonOf(el, "Whole file"))], [2, true]);
  });
  await t.test("a file that can't be read says why, and leaves the change as it was", async () => {
    answers["/blob"] = new Error("Git is away.");
    const { el } = cardOf(modified);
    buttonOf(el, "Whole file").click();
    await settled();
    assert.deepEqual([notesOf(el), el.querySelectorAll(".diff-line").length], [["More of the file couldn’t be read: Git is away."], 2]);
  });
  delete answers["/blob"];
});

test("a document as its lines, and as it reads", async (t) => {
  const document = { ...modified, path: "README.md" };
  const folded = { changed: true, html: '<p>Intro</p><details class="md-fold"><summary>3 unchanged blocks</summary><p>Old</p></details>' };
  const shownOf = (el) => (el.querySelector(".diff-preview").hidden ? "lines" : "document");
  const cases = [
    { name: "one with folds offers to open them, in the place of the lines' own", change: folded, want: "Whole file of README.md" },
    { name: "one without has nothing to open", change: { changed: true, html: "<p>Intro</p>" }, want: null },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      stored.clear();
      answers["/markdown-diff"] = c.change;
      const { el, showLines } = cardOf(document), wholes = () => el.querySelectorAll(".diff-card-whole").filter((one) => !one.hidden).map(wordsOf);
      assert.deepEqual([shownOf(el), wholes()], ["lines", ["Whole file of README.md"]]);
      buttonOf(el, "Preview").click();
      await settled();
      assert.deepEqual([shownOf(el), wholes()], ["document", c.want ? [c.want] : []]);
      assert.equal(stored.get("cobranch.diff.markdown"), "preview", "this browser keeps it for every document");
      showLines();
      assert.deepEqual([shownOf(el), wholes(), stored.get("cobranch.diff.markdown")], ["lines", ["Whole file of README.md"], "preview"], "a link to a line shows the lines, and leaves the choice as it was");
    });
  }
  await t.test("one that can't be drawn says why and shows its lines", async () => {
    stored.clear();
    answers["/markdown-diff"] = new Error("Git is away.");
    const { el } = cardOf(document);
    buttonOf(el, "Preview").click();
    await settled();
    assert.deepEqual([shownOf(el), notesOf(el)], ["lines", ["The preview couldn’t be made: Git is away."]]);
  });
  stored.clear();
});

// draftingOf is a review's drafting that holds comments.
const draftingOf = (...comments) => ({ comments, replies: [], changedCount: 0, changed() { this.changedCount++; }, listen() {} });
const onLine = (startLine, more = {}) => ({ sha: "h1", path: "lib/main.go", startLine, endLine: startLine, ...more });
const three = { ...modified, additions: 1, deletions: 1, hunks: [{ oldStart: 9, oldLines: 3, newStart: 9, newLines: 3, lines: [context(9), removed, added, context(11)] }] };

test("the comments that a reviewer drafts on lines", async (t) => {
  await t.test("each line has a button for one, on the side whose line it is", () => {
    const labelsOf = (rows, layout, drafting) => cardOf(three, { layout }, drafting).el.querySelectorAll(rows).map((row) => row.querySelector(".diff-comment")?.getAttribute("aria-label") ?? null);
    const want = [9, 10, 10, 11].map((n) => "Comment on line " + n + " of lib/main.go");
    assert.deepEqual(labelsOf(".diff-line", "unified", draftingOf()), want);
    assert.deepEqual(labelsOf(".diff-half", "split", draftingOf()), [null, want[0], want[1], want[2], null, want[3]]);
    assert.deepEqual(labelsOf(".diff-line", "unified", null), [null, null, null, null], "none for a viewer who can't draft any");
  });
  await t.test("one is written under its line, waits for the review, and is written again or removed", () => {
    const drafting = draftingOf(), { el } = cardOf(three, {}, drafting);
    el.querySelectorAll(".diff-comment")[2].click();
    const text = el.querySelector("textarea");
    assert.equal(document.activeElement, text);
    text.value = "Why 2?";
    text.dispatchEvent({ type: "input", bubbles: true });
    assert.deepEqual([drafting.comments, drafting.changedCount], [[{ anchor: onLine(10), body: "", edited: "Why 2?" }], 1], "what is being written is kept too");
    el.querySelectorAll(".diff-comment")[2].click();
    assert.equal(el.querySelectorAll("form").length, 1, "the same button leads back to it");
    el.querySelector("form").dispatchEvent({ type: "submit" });
    assert.deepEqual(drafting.comments, [{ anchor: onLine(10), body: "Why 2?" }]);
    assert.equal(el.querySelector(".diff-thread-draft-who").textContent, "DraftSent with your review");
    const before = el.querySelectorAll(".diff-line, .diff-thread").map((one) => one.className);
    assert.deepEqual(before, ["diff-line diff-line-context", "diff-line diff-line-removed", "diff-line diff-line-added", "diff-thread", "diff-line diff-line-context"]);
    buttonOf(el, "Edit").click();
    el.querySelector("textarea").value = "Why not 3?";
    buttonOf(el, "Cancel").click();
    assert.equal(el.querySelector(".diff-thread-draft-text").textContent, "Why 2?");
    buttonOf(el, "Remove").click();
    assert.deepEqual([drafting.comments, el.querySelectorAll(".diff-thread").length], [[], 0]);
  });
  await t.test("one never finished goes with Cancel", () => {
    const drafting = draftingOf(), { el } = cardOf(three, {}, drafting);
    el.querySelectorAll(".diff-comment")[0].click();
    buttonOf(el, "Cancel").click();
    assert.deepEqual([drafting.comments, el.querySelectorAll(".diff-thread").length], [[], 0]);
  });
  await t.test("lines that the reader selected are what it is on, all on the side of the line pressed", () => {
    const rows = cardOf(three, {}, draftingOf()).el.querySelectorAll(".diff-line");
    const select = (...held) => { selection = { rangeCount: 1, isCollapsed: false, getRangeAt: () => ({ intersectsNode: (one) => held.includes(one), endOffset: 1, endContainer: null, startContainer: null }) }; };
    const drafting = draftingOf(), drawn = cardOf(three, {}, drafting).el, lines = drawn.querySelectorAll(".diff-line");
    select(...lines);
    drawn.querySelectorAll(".diff-comment")[2].click();
    assert.deepEqual(drafting.comments[0].anchor, { ...onLine(9), endLine: 11 });
    assert.equal(lines[3].nextSibling.className, "diff-thread", "it stands under the last of them");
    select(...rows);
    drawn.querySelectorAll(".diff-comment")[0].click();
    assert.deepEqual(drafting.comments[1].anchor, onLine(9), "a selection elsewhere changes nothing");
    selection = null;
  });
  await t.test("one says where it is on where that isn't one line above it", () => {
    const whereOf = (el) => el.querySelectorAll(".diff-thread-draft-who > span").map((one) => one.textContent);
    const drafting = draftingOf({ anchor: { ...onLine(9), endLine: 10 }, body: "Both?" }, { anchor: onLine(40), body: "And there?" }, { anchor: onLine(10, { sha: "0123456789" }), body: "Before the push." }, { anchor: onLine(1, { path: "b.go" }), body: "Elsewhere." });
    const { el } = cardOf(three, {}, drafting);
    assert.deepEqual(whereOf(el), ["Line 40", "Line 10 at 0123456", "Lines 9–10 · Sent with your review"]);
    assert.equal(el.querySelector(".diff-threads").childElementCount, 2, "those on no line that shows head the card");
  });
});
