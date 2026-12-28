// Tests of the builders of files, changes, logs and terminals (lib/ui/code.js): the markup of each in each of its states,
// what assistive technology hears of it, and what its buttons and keys do. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { blameCell, codeLines, fileCard, fileDocument, fileLink, filePicture, fileText, tree, treeRow } from "../public/assets/lib/ui/code.js";

const glyph = (name) => icon(name).outerHTML;
const face = () => h("span", { class: "avatar" }, "NL");
const branch = () => h("a", { href: "/b" }, "rotate-keys");
const button = (label = "Raw") => h("button", { class: "btn", type: "button" }, label);
const age = (opacity) => `<span class="blame-age" style="opacity: ${opacity}"></span>`;
const change = { message: { href: "/c1", words: "Say where pages live" }, when: { words: "2 weeks ago", exactly: "Dec 14, 09:20" } };
const changed = `<a class="tree-row-message" href="/c1" data-nav="" title="Say where pages live">Say where pages live</a><span class="tree-row-when" title="Dec 14, 09:20">2 weeks ago</span>`;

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
    markup: `<div class="file-card-link">${glyph("arrow-right")}<a href="/notes" data-nav="">notes.md</a>In the same commit</div>` },
  { name: "lines without a way to pick them", drawn: codeLines(["a", ""]).el,
    markup: `<div class="code-lines"><div class="code-lines-rows"><div class="code-line"><span class="code-line-number">1</span><span class="code-line-text">a</span></div>` +
      `<div class="code-line"><span class="code-line-number">2</span><span class="code-line-text"></span></div></div></div>` },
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
    markup: `<li class="tree-row">${glyph("arrow-left")}<a class="tree-row-name" href="/up" data-nav="" aria-label="Up a directory">..</a><span class="tree-row-message"></span><span class="tree-row-when"></span></li>` },
  { name: "a folder", drawn: treeRow("folder", { href: "/d", name: "docs/", ...change }),
    markup: `<li class="tree-row tree-row-folder">${glyph("folder")}<a class="tree-row-name" href="/d" data-nav="">docs/</a>${changed}</li>` },
  { name: "a file", drawn: treeRow("file", { href: "/f", name: "README.md", ...change }), markup: `<li class="tree-row">${glyph("file")}<a class="tree-row-name" href="/f" data-nav="">README.md</a>${changed}</li>` },
  { name: "a submodule, which leads nowhere", drawn: treeRow("submodule", { name: "theme @ 9f3c2e1", title: "A submodule at 9f3c2e1d", ...change }),
    markup: `<li class="tree-row">${glyph("folder-git-2")}<span class="tree-row-name" title="A submodule at 9f3c2e1d">theme @ 9f3c2e1</span>${changed}</li>` },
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
]) {
  test("lines marked with " + c.name, () => {
    const lines = codeLines(["a", "b", "c"], { pick() {}, copy() {} });
    c.ranges.forEach(lines.mark);
    assert.deepEqual(state(lines), c.want);
    assert.deepEqual(lines.rows.map((row) => row.className), c.classes);
    assert.equal(lines.rows.findIndex((row) => row.querySelector(".code-line-link")), c.linkAt);
  });
}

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
