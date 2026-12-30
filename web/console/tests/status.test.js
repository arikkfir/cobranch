// Tests of what a thing is and how it stands (lib/ui/status.js): the markup of a Pill, a Status word, a Status icon, a
// Status disc, a Code chip and a Key in every tone, size and state, and the name each gives to assistive technology. Run
// with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { codeChip, key, pill, statusDisc, statusIcon, statusWord } from "../public/assets/lib/ui/status.js";

const glyph = (name, word) => icon(name, word).outerHTML;
const tones = ["neutral", "info", "success", "warning", "danger", "ai"];

for (const { name, drawn, markup } of [
  { name: "a Pill, neutral unless told otherwise", drawn: pill("Private"), markup: `<span class="pill pill-neutral">Private</span>` },
  ...[...tones, "quiet", "merged"].map((tone) => ({ name: "a Pill, " + tone, drawn: pill("Passed", { tone, glyph: "check" }), markup: `<span class="pill pill-${tone}">${glyph("check")}Passed</span>` })),
  { name: "a Pill that says more, which its page lays out", drawn: pill("Archived", { title: "Archived yesterday", class: "issue-mark" }),
    markup: `<span class="pill pill-neutral issue-mark" title="Archived yesterday">Archived</span>` },
  { name: "a Pill whose words are elements", drawn: pill(["at ", h("code", {}, "1f3c")]), markup: `<span class="pill pill-neutral">at <code>1f3c</code></span>` },
  { name: "a Pill that leads somewhere is a link", drawn: pill("Billing", { glyph: "boxes", href: "/acme/issues/ACME-7", "data-nav": "" }),
    markup: `<a class="pill pill-neutral" href="/acme/issues/ACME-7" data-nav="">${glyph("boxes")}Billing</a>` },
  { name: "a Pill that is pressed is a button", drawn: pill("Security", { tone: "danger", onclick() {} }), markup: `<button class="pill pill-danger" type="button">Security</button>` },
  ...[...tones, "merged"].map((tone) => ({ name: "a Status word, " + tone, drawn: statusWord(tone, "circle-check", "Live"),
    markup: `<span class="status-word status-word-m status-word-${tone}">${glyph("circle-check")}Live</span>` })),
  { name: "a Status word among captions", drawn: statusWord("danger", "octagon-alert", "2 blocked", { size: "s" }),
    markup: `<span class="status-word status-word-s status-word-danger">${glyph("octagon-alert")}2 blocked</span>` },
  { name: "a Status word beside the disc that has its icon", drawn: statusWord("info", null, "Running"), markup: `<span class="status-word status-word-alone status-word-info">Running</span>` },
  { name: "a Status word that says more", drawn: statusWord("warning", "triangle-alert", "Can't start", { title: "Queued: no runner", class: "run-state" }),
    markup: `<span class="status-word status-word-m status-word-warning run-state" title="Queued: no runner">${glyph("triangle-alert")}Can't start</span>` },
  { name: "a Status word that has no more to say", drawn: statusWord("danger", "circle-x", "Failed", { title: null }), markup: `<span class="status-word status-word-m status-word-danger">${glyph("circle-x")}Failed</span>` },
  { name: "a Status word that holds a link", drawn: statusWord("neutral", "git-branch", ["at ", h("a", { href: "/c/1" }, "1f3c")]),
    markup: `<span class="status-word status-word-m status-word-neutral">${glyph("git-branch")}at <a href="/c/1">1f3c</a></span>` },
  { name: "a Status word that leads somewhere is a link", drawn: statusWord("info", "loader-circle", "#7", { href: "/7" }),
    markup: `<a class="status-word status-word-m status-word-info" href="/7">${glyph("loader-circle")}#7</a>` },
  { name: "a Status word that is pressed is a button", drawn: statusWord("danger", "circle-x", "2 failed", { onclick() {} }),
    markup: `<button class="status-word status-word-m status-word-danger" type="button">${glyph("circle-x")}2 failed</button>` },
  ...[...tones, "merged"].filter((tone) => tone !== "warning").map((tone) => ({ name: "a Status icon, " + tone, drawn: statusIcon(tone, "circle", "Todo"),
    markup: `<span class="status-icon status-icon-16 status-icon-${tone}">${glyph("circle", "Todo")}</span>` })),
  { name: "a Status icon in amber, whose word stands beside it", drawn: statusIcon("warning", "eye", "In review", { size: 14 }),
    markup: `<span class="status-icon status-icon-14 status-icon-warning">${glyph("eye")}<span class="status-icon-word">In review</span></span>` },
  { name: "a Status icon before words that say its status", drawn: statusIcon("warning", "eye"), markup: `<span class="status-icon status-icon-16 status-icon-warning">${glyph("eye")}</span>` },
  { name: "the room of a Status icon whose status isn't known yet", drawn: statusIcon("neutral", null, null, { size: 14 }), markup: `<span class="status-icon status-icon-14 status-icon-neutral"></span>` },
  { name: "a Status icon that says more, which its page lays out", drawn: statusIcon("success", "circle-check", null, { title: "test: Passed", class: "row-lead" }),
    markup: `<span class="status-icon status-icon-16 status-icon-success row-lead" title="test: Passed">${glyph("circle-check")}</span>` },
  ...tones.map((tone) => ({ name: "a Status disc, " + tone, drawn: statusDisc(tone, "check"), markup: `<span class="status-disc status-disc-32 status-disc-${tone}">${glyph("check")}</span>` })),
  ...[24, 28, 32, 40].map((size) => ({ name: "a Status disc of " + size, drawn: statusDisc("info", "check", { size }), markup: `<span class="status-disc status-disc-${size} status-disc-info">${glyph("check")}</span>` })),
  { name: "a Code chip", drawn: codeChip("main", { title: "The default branch", class: "branch-name" }), markup: `<code class="code-chip branch-name" title="The default branch">main</code>` },
  { name: "a Key", drawn: key("⌘K", { class: "menu-key" }), markup: `<kbd class="key menu-key">⌘K</kbd>` },
]) {
  test(name, () => assert.equal(drawn.outerHTML, markup));
}

// saidOf is what el says to assistive technology: its text and its icons' names, without what is hidden from it.
const saidOf = (el) => (typeof el === "string" ? el : el.getAttribute("aria-hidden") ? "" : el.getAttribute("aria-label") ?? el.childNodes.map(saidOf).join(""));

for (const { name, drawn, said } of [
  { name: "a Pill's name is its word", drawn: pill("Passed", { tone: "success", glyph: "check" }), said: "Passed" },
  { name: "a Status word's name is its word", drawn: statusWord("success", "check", "Passed"), said: "Passed" },
  { name: "a Status icon's name is its word", drawn: statusIcon("success", "check", "Passed"), said: "Passed" },
  { name: "a Status icon in amber says its word once", drawn: statusIcon("warning", "eye", "In review"), said: "In review" },
  { name: "a Status icon before its word adds nothing to it", drawn: statusIcon("success", "check"), said: "" },
  { name: "a Status disc leaves what it means to its row's words", drawn: statusDisc("success", "check"), said: "" },
]) {
  test(name, () => assert.equal(saidOf(drawn), said));
}

test("a Pill and a Status word that are pressed run what they were given", () => {
  for (const build of [(attrs) => pill("Security", attrs), (attrs) => statusWord("danger", "circle-x", "2 failed", attrs)]) {
    let pressCount = 0;
    build({ onclick: () => { pressCount++; } }).dispatchEvent(new Event("click"));
    assert.equal(pressCount, 1);
  }
});
