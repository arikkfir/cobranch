// Tests of what a person presses (lib/ui/actions.js): the markup of a Button of each type, an Icon button, a Title
// menu, a Setting button, a Link, a Segmented control, a Facet, Facets, a Tile, Settings tiles, Link cards, a Filter chip and a Change note in each state, their names and roles, what pressing them does,
// and how a button shows that it is busy. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { aiButton, changeNote, chooseFacet, chooseSegment, chooseTile, copyingButton, dangerButton, destructiveButton, facet, facets, filterChip, ghostButton, iconButton, inverseButton, link, linkCards,
  primaryButton, secondaryButton, segmentedControl, segmentedLinks, setIcon, settingButton, settingsTiles, showBusy, showFacetCount, showReady, showSetting, softButton, tile, tiles, titleMenu, valueButton } from "../public/assets/lib/ui/actions.js";
import { rulesOf, sourceOf } from "./support/stylesheet.js";

const glyph = (name) => icon(name).outerHTML;
const removeButton = `<button class="icon-button icon-button-ghost icon-button-24" type="button" aria-label="Remove this filter" title="Remove this filter">${glyph("x")}</button>`;

for (const { name, drawn, markup } of [
  { name: "a Primary button, S unless told otherwise", drawn: primaryButton("Save"), markup: `<button class="button button-primary button-s" type="button">Save</button>` },
  { name: "an AI button", drawn: aiButton("Give work", { glyph: "sparkles" }), markup: `<button class="button button-ai button-s" type="button">${glyph("sparkles")}Give work</button>` },
  { name: "an Inverse button", drawn: inverseButton("Save"), markup: `<button class="button button-inverse button-s" type="button">Save</button>` },
  { name: "a Secondary button", drawn: secondaryButton("Save"), markup: `<button class="button button-secondary button-s" type="button">Save</button>` },
  { name: "a Soft button", drawn: softButton("Save"), markup: `<button class="button button-soft button-s" type="button">Save</button>` },
  { name: "a Ghost button", drawn: ghostButton("Save"), markup: `<button class="button button-ghost button-s" type="button">Save</button>` },
  { name: "a Value button", drawn: valueButton("Todo"), markup: `<button class="button button-value button-s" type="button">Todo</button>` },
  { name: "a Danger button", drawn: dangerButton("Delete"), markup: `<button class="button button-danger button-s" type="button">Delete</button>` },
  { name: "a Destructive button", drawn: destructiveButton("Delete"), markup: `<button class="button button-destructive button-s" type="button">Delete</button>` },
  ...["l", "m", "s", "xs"].map((size) => ({ name: "a button of size " + size, drawn: primaryButton("Save", { size }), markup: `<button class="button button-primary button-${size}" type="button">Save</button>` })),
  { name: "a button that submits its form", drawn: primaryButton("Save", { type: "submit", form: "f" }), markup: `<button class="button button-primary button-s" type="submit" form="f">Save</button>` },
  { name: "a disabled button, which says why", drawn: primaryButton("Save", { disabled: true, title: "Name it first" }),
    markup: `<button class="button button-primary button-s" type="button" title="Name it first" disabled>Save</button>` },
  { name: "a button that opens a menu", drawn: secondaryButton("Sort", { glyph: "arrow-up-down", menu: true }),
    markup: `<button class="button button-secondary button-s" type="button" aria-haspopup="menu">${glyph("arrow-up-down")}Sort${glyph("chevron-down")}</button>` },
  { name: "a button that opens a dialog", drawn: secondaryButton("Clone", { menu: true, "aria-haspopup": "dialog" }),
    markup: `<button class="button button-secondary button-s" type="button" aria-haspopup="dialog">Clone${glyph("chevron-down")}</button>` },
  { name: "a button that stays on", drawn: ghostButton("Blame", { "aria-pressed": "true" }), markup: `<button class="button button-ghost button-s" type="button" aria-pressed="true">Blame</button>` },
  { name: "a button that its page lays out", drawn: ghostButton("Older", { class: "issue-assign", hidden: true }), markup: `<button class="button button-ghost button-s issue-assign" type="button" hidden>Older</button>` },
  { name: "a button that goes to a page is a link", drawn: primaryButton("New issue", { glyph: "plus", href: "/acme/issues/new", "data-nav": "" }),
    markup: `<a class="button button-primary button-s" href="/acme/issues/new" data-nav="">${glyph("plus")}New issue</a>` },
  { name: "a button whose content holds elements", drawn: ghostButton(["noa", icon("pencil")], { size: "xs" }), markup: `<button class="button button-ghost button-xs" type="button">noa${glyph("pencil")}</button>` },
  { name: "an Icon button, Ghost at 28 unless told otherwise", drawn: iconButton("x", "Close"),
    markup: `<button class="icon-button icon-button-ghost icon-button-28" type="button" aria-label="Close" title="Close">${glyph("x")}</button>` },
  ...["ghost", "soft", "outlined", "inverse", "primary"].map((type) => ({ name: "an Icon button of type " + type, drawn: iconButton("plus", "Add", { type }),
    markup: `<button class="icon-button icon-button-${type} icon-button-28" type="button" aria-label="Add" title="Add">${glyph("plus")}</button>` })),
  ...[40, 36, 32, 28, 24].map((size) => ({ name: "an Icon button of " + size, drawn: iconButton("plus", "Add", { size }),
    markup: `<button class="icon-button icon-button-ghost icon-button-${size}" type="button" aria-label="Add" title="Add">${glyph("plus")}</button>` })),
  { name: "an Icon button whose tooltip says less than its name", drawn: iconButton("trash-2", "Delete the key laptop", { title: "Delete", disabled: true }),
    markup: `<button class="icon-button icon-button-ghost icon-button-28" type="button" aria-label="Delete the key laptop" title="Delete" disabled>${glyph("trash-2")}</button>` },
  { name: "an Icon button that goes to a page is a link", drawn: iconButton("settings", "Settings", { href: "/settings" }),
    markup: `<a class="icon-button icon-button-ghost icon-button-28" aria-label="Settings" title="Settings" href="/settings">${glyph("settings")}</a>` },
  { name: "a Title menu", drawn: titleMenu("All issues"), markup: `<button class="title-menu title-menu-l" type="button" aria-haspopup="menu"><span class="title-menu-words">All issues</span>${glyph("chevron-down")}</button>` },
  { name: "a Title menu of a part of a page", drawn: titleMenu("Board", { size: "m" }), markup: `<button class="title-menu title-menu-m" type="button" aria-haspopup="menu"><span class="title-menu-words">Board</span>${glyph("chevron-down")}</button>` },
  { name: "a Setting button", drawn: settingButton("Sort", "Newest first", { glyph: "arrow-up-down" }),
    markup: `<button class="button button-ghost button-s" type="button">${glyph("arrow-up-down")}<span class="setting-name">Sort <span class="setting-value">Newest first</span></span></button>` },
  { name: "a Change note", drawn: changeNote("Changed", ghostButton("Reset", { size: "xs" })),
    markup: `<div class="change-note" role="group" aria-label="Changed"><span class="change-note-words">Changed</span><button class="button button-ghost button-xs" type="button">Reset</button></div>` },
  { name: "a Link", drawn: link("See all", "/acme/repos"), markup: `<a class="link" href="/acme/repos">See all</a>` },
  { name: "a Link in a sentence", drawn: link(h("code", {}, "main"), "/acme/web", { inSentence: true, "data-nav": "" }), markup: `<a class="link link-in-sentence" href="/acme/web" data-nav=""><code>main</code></a>` },
  { name: "a Link that its page lays out", drawn: link("#7", "/7", { class: "issue-task" }), markup: `<a class="link issue-task" href="/7">#7</a>` },
  { name: "a Segmented control, the choice at its value chosen", drawn: segmentedControl("Layout", [{ value: "table", words: "Table" }, { value: "board", words: "Board", glyph: "table" }], "board", () => {}),
    markup: `<div class="segmented-control" role="group" aria-label="Layout"><button class="segment segment-m" type="button" value="table" aria-pressed="false">Table</button>` +
      `<button class="segment segment-m" type="button" value="board" aria-pressed="true">${glyph("table")}Board</button></div>` },
  { name: "a small Segmented control with counts, one not known yet, and a choice that can't be taken",
    drawn: segmentedControl("State", [{ value: "active", words: "Active", count: 1200 }, { value: "archived", words: "Archived", count: null, disabled: true }], "active", () => {}, { size: "s", class: "file-views" }),
    markup: `<div class="segmented-control file-views" role="group" aria-label="State"><button class="segment segment-s" type="button" value="active" aria-pressed="true">Active<span class="segment-count">1,200</span></button>` +
      `<button class="segment segment-s" type="button" value="archived" aria-pressed="false" disabled>Archived</button></div>` },
  { name: "a Facet", drawn: facet("Ready"), markup: `<button class="facet" type="button" aria-pressed="false">Ready</button>` },
  { name: "a Segmented control of links to pages", drawn: segmentedLinks("Whose conversation", [{ words: "Repository", note: "storefront", glyph: "folder-git-2", href: "/acme/storefront/conversation", isShown: true }, { words: "Agent", note: "Builder", glyph: "bot", href: "/a" }]),
    markup: `<nav class="segmented-control" aria-label="Whose conversation"><a class="segment segment-m" href="/acme/storefront/conversation" data-nav="" aria-current="page">${glyph("folder-git-2")}<span>Repository</span>` +
      `<span class="segment-count">storefront</span></a><a class="segment segment-m" href="/a" data-nav="">${glyph("bot")}<span>Agent</span><span class="segment-count">Builder</span></a></nav>` },
  { name: "a chosen Facet with its icon and its count, though it is none", drawn: facet("Ready", { chosen: true, count: 0, glyph: "check" }),
    markup: `<button class="facet" type="button" aria-pressed="true">${glyph("check")}Ready<span class="facet-count">0</span></button>` },
  { name: "a Facet that goes to an address is a link", drawn: facet("Ready", { href: "?state=ready", count: null }), markup: `<a class="facet" href="?state=ready">Ready</a>` },
  { name: "a chosen Facet that is a link", drawn: facet("Ready", { href: "?state=ready", chosen: true }), markup: `<a class="facet" aria-current="true" href="?state=ready">Ready</a>` },
  { name: "Facets, the section shown current", drawn: facets("Settings", [{ words: "General", href: "/settings", current: true }, { words: "Members", href: "/settings/members", count: 1200, "data-tab": "members" }]),
    markup: `<nav class="facets" aria-label="Settings"><a class="facet" aria-current="page" data-nav="" href="/settings">General</a>` +
      `<a class="facet" data-nav="" href="/settings/members" data-tab="members">Members<span class="facet-count">1,200</span></a></nav>` },
  { name: "a Tile", drawn: tile("Changes", "6 files", { href: "/changes" }), markup: `<a class="tile" href="/changes"><span>Changes</span><span class="tile-note">6 files</span></a>` },
  { name: "a Tile with a count, for a phone", drawn: tile("Issues", "6 open", { href: "/issues", count: 6 }),
    markup: `<a class="tile" href="/issues"><span>Issues</span><span class="tile-note">6 open</span><span class="tile-count">6</span></a>` },
  { name: "a chosen Tile", drawn: tile("Changes", "6 files", { href: "/changes", chosen: true }),
    markup: `<a class="tile" aria-current="page" href="/changes"><span>Changes</span><span class="tile-note">6 files</span></a>` },
  { name: "a chosen Tile that is a button", drawn: tile("Changes", "6 files", { chosen: true }),
    markup: `<button class="tile" type="button" aria-pressed="true"><span>Changes</span><span class="tile-note">6 files</span></button>` },
  { name: "Tiles that all lead somewhere, a navigation", drawn: tiles("The repository", [{ words: "Code", note: "main at c0", href: "/code" }]),
    markup: `<nav class="tiles" aria-label="The repository"><a class="tile" href="/code"><span>Code</span><span class="tile-note">main at c0</span></a></nav>` },
  { name: "Settings tiles: the part that shows, one where something waits, and one that isn't known to stand anyhow",
    drawn: settingsTiles("Settings", [{ words: "Members", glyph: "users", note: "6 people", href: "/m", current: true }, { words: "Webhooks", glyph: "webhook", note: "1 failing", waits: true, href: "/w" }, { words: "Usage", glyph: "gauge", href: "/u" }]),
    markup: `<nav class="settings-tiles" aria-label="Settings">` +
      `<a class="settings-tile" data-nav="" aria-current="page" href="/m">${glyph("users")}<span class="settings-tile-text"><span class="settings-tile-words">Members</span><span class="settings-tile-note">6 people</span></span>${glyph("chevron-right")}</a>` +
      `<a class="settings-tile settings-tile-waits" data-nav="" href="/w">${glyph("webhook")}<span class="settings-tile-text"><span class="settings-tile-words">Webhooks<span class="settings-tile-dot" role="img" aria-label="Needs a look"></span></span><span class="settings-tile-note">1 failing</span></span>${glyph("chevron-right")}</a>` +
      `<a class="settings-tile" data-nav="" href="/u">${glyph("gauge")}<span class="settings-tile-text"><span class="settings-tile-words">Usage</span></span>${glyph("chevron-right")}</a></nav>` },
  { name: "Link cards, the first of which most take", drawn: linkCards("Join an organization", [{ glyph: "plus", title: "Start one", text: "For your own", href: "/new" }, { glyph: "users", title: "Join one", text: "Its owners say", href: "/new" }]),
    markup: `<nav class="link-cards" aria-label="Join an organization">` +
      `<a class="link-card link-card-first" data-nav="" href="/new"><span class="link-card-tile">${glyph("plus")}</span><span class="link-card-text"><span class="link-card-title">Start one</span><span>For your own</span></span>${glyph("arrow-right")}</a>` +
      `<a class="link-card" data-nav="" href="/new"><span class="link-card-tile">${glyph("users")}</span><span class="link-card-text"><span class="link-card-title">Join one</span><span>Its owners say</span></span>${glyph("arrow-right")}</a></nav>` },
  { name: "Tiles, each a Tile with what its element takes", drawn: tiles("The file", [{ words: "File", note: "3 lines", chosen: true }, { words: "Commits", note: "Each change", href: "/c", "data-nav": "" }]),
    markup: `<div class="tiles" role="group" aria-label="The file"><button class="tile" type="button" aria-pressed="true"><span>File</span><span class="tile-note">3 lines</span></button>` +
      `<a class="tile" href="/c" data-nav=""><span>Commits</span><span class="tile-note">Each change</span></a></div>` },
  { name: "a button that copies", drawn: copyingButton("Copy link", async () => {}, { glyph: "link" }), markup: `<button class="button button-ghost button-s" type="button">${glyph("link")}<span>Copy link</span></button>` },
  { name: "a Filter chip that opens its editor", drawn: filterChip(["Status", "is not", "Canceled"], { open() {}, remove() {} }),
    markup: `<span class="filter-chip" role="group" aria-label="Status is not Canceled"><button class="filter-chip-words" type="button" aria-haspopup="dialog" aria-expanded="false"><span>Status</span> <span>is not</span> ` +
      `<span class="filter-chip-value">Canceled</span></button>${removeButton}</span>` },
  { name: "a Filter chip in warning whose condition has no value and no editor", drawn: filterChip(["Branches", "is not set"], { tone: "warning", remove() {} }),
    markup: `<span class="filter-chip filter-chip-warning" role="group" aria-label="Branches is not set"><span class="filter-chip-words"><span>Branches</span> <span>is not set</span></span>${removeButton}</span>` },
]) {
  test(name, () => assert.equal(drawn.outerHTML, markup));
}

const pressed = (control) => control.children.map((segment) => segment.getAttribute("aria-pressed"));

test("pressing a Segment chooses it and tells its value: once, or at each press when repeatable", () => {
  for (const [name, options, want] of [["once", {}, [""]], ["repeatable", { repeatable: true }, ["", ""]]]) {
    const picked = [];
    const control = segmentedControl("Order", [{ value: "-", words: "Descending" }, { value: "", words: "Ascending" }], "-", (value) => picked.push(value), options);
    control.children[1].click();
    control.children[1].click();
    assert.deepEqual([picked, pressed(control)], [want, ["false", "true"]], name);
  }
});

test("chooseSegment shows a choice made elsewhere, and tells nobody", () => {
  const control = segmentedControl("View", [{ value: "source", words: "Source" }, { value: "preview", words: "Preview" }], null, assert.fail);
  assert.deepEqual(pressed(control), ["false", "false"]);
  chooseSegment(control, "preview");
  assert.deepEqual(pressed(control), ["false", "true"]);
});

test("chooseFacet shows one of a filter's Facets chosen", () => {
  const facets = ["All", "Mine", "Agents"].map((words, i) => facet(words, { chosen: i === 0 }));
  chooseFacet(facets, facets[2]);
  assert.deepEqual(facets.map((el) => el.getAttribute("aria-pressed")), ["false", "false", "true"]);
});

test("chooseTile shows one of a row's Tiles chosen, and leaves those that lead elsewhere", () => {
  const row = tiles("The file", [{ words: "File", chosen: true }, { words: "Blame", chosen: false }, { words: "Commits", href: "/c" }]);
  chooseTile(row.children[1]);
  assert.deepEqual(row.children.map((el) => el.getAttribute("aria-pressed")), ["false", "true", null]);
});

test("a button that copies says so with a check for two seconds, once it has", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const { name, copy, want } of [{ name: "copied", copy: async () => {}, want: "check" }, { name: "refused", copy: async () => { throw new Error("no clipboard"); }, want: "copy" }]) {
    const el = copyingButton("Copy", copy);
    el.click();
    await new Promise(setImmediate);
    assert.equal(el.firstChild.outerHTML, glyph(want), name);
    t.mock.timers.tick(2000);
    assert.equal(el.firstChild.outerHTML, glyph("copy"), name + ", after");
  }
});

test("showFacetCount shows a count after a Facet's words, in place of the one before it, and none for one not known", () => {
  const el = facet("Branches", { href: "/web" });
  const texts = [7, 0, null].map((count) => { showFacetCount(el, count); return el.innerHTML; });
  assert.deepEqual(texts, [`Branches<span class="facet-count">7</span>`, `Branches<span class="facet-count">0</span>`, "Branches"]);
});

for (const { name, from, key, held = {}, want, taken = true } of [
  { name: "ArrowRight goes to the next", from: 0, key: "ArrowRight", want: 1 }, { name: "ArrowLeft goes to the one before", from: 2, key: "ArrowLeft", want: 1 },
  { name: "ArrowRight stays on the last", from: 2, key: "ArrowRight", want: 2 }, { name: "ArrowLeft stays on the first", from: 0, key: "ArrowLeft", want: 0 },
  { name: "Home goes to the first", from: 2, key: "Home", want: 0 }, { name: "End goes to the last", from: 0, key: "End", want: 2 },
  { name: "Enter is the link's", from: 1, key: "Enter", want: 1, taken: false }, { name: "Alt and an arrow are the browser's, to go back", from: 1, key: "ArrowLeft", held: { altKey: true }, want: 1, taken: false }]) {
  test("along Facets, " + name, () => {
    const row = facets("Settings", ["General", "Members", "Roles"].map((words) => ({ words, href: "#" + words })));
    document.body.replaceChildren(row);
    row.children[from].focus();
    const event = { type: "keydown", bubbles: true, key, ...held };
    row.children[from].dispatchEvent(event);
    assert.deepEqual([row.children.indexOf(document.activeElement), Boolean(event.defaultPrevented)], [want, taken]);
  });
}

test("setIcon gives an Icon button another icon, name and tooltip", () => {
  const button = iconButton("chevron-down", "Collapse a.go", { title: "Collapse" });
  setIcon(button, "chevron-right", "Expand a.go", "Expand");
  assert.equal(button.outerHTML, `<button class="icon-button icon-button-ghost icon-button-28" type="button" aria-label="Expand a.go" title="Expand">${glyph("chevron-right")}</button>`);
  setIcon(button, "chevron-down", "Collapse");
  assert.equal(button.getAttribute("title"), "Collapse");
});

test("a Filter chip's words open its editor, and its x or Delete takes it away", () => {
  const calls = [];
  const chip = filterChip(["Status", "is", "Ready"], { open: (button) => calls.push(["open", button.className]), remove: () => calls.push(["remove"]) });
  const [words, x] = chip.children;
  words.click();
  x.click();
  for (const key of ["Delete", "Backspace", "Enter"]) chip.dispatchEvent({ type: "keydown", key });
  assert.deepEqual(calls, [["open", "filter-chip-words"], ["remove"], ["remove"], ["remove"]]);
});

const cases = [
  { name: "a button's loader takes its icon's place", draw: () => primaryButton("Save", { glyph: "check" }), busy: `${glyph("loader-circle")}Save` },
  { name: "a button without an icon holds a loader to lie over its words", draw: () => primaryButton("Save"), busy: `${glyph("loader-circle").replace("icon icon-spin", "icon icon-spin button-loader")}Save` },
  { name: "an Icon button is its loader alone", draw: () => iconButton("trash-2", "Delete"), busy: glyph("loader-circle") },
];
for (const { name, draw, busy } of cases) {
  test("while busy, " + name, () => {
    const button = draw();
    const ready = button.outerHTML;
    showReady(button);
    assert.equal(button.outerHTML, ready, "a button that isn't busy stays as it is");
    showBusy(button);
    showBusy(button);
    assert.deepEqual([button.innerHTML, button.disabled, button.getAttribute("aria-busy")], [busy, true, "true"]);
    showReady(button);
    assert.equal(button.outerHTML, ready);
  });
}

test("words that a button is given while busy stay", () => {
  const button = destructiveButton("Archive");
  showBusy(button);
  button.textContent = "Confirm and archive";
  showReady(button);
  assert.equal(button.outerHTML, `<button class="button button-destructive button-s" type="button">Confirm and archive</button>`);
});

// weightOf is what a selector of classes, attributes and pseudo-classes weighs against another: how many it names, where
// :is() and :not() weigh as much as the heaviest they hold, and :where() nothing.
function weightOf(selector) {
  let rest = selector;
  for (let list; (list = /:(is|not|where)\(([^()]*)\)/.exec(rest)); ) rest = rest.replace(list[0], ".x".repeat(list[1] === "where" ? 0 : Math.max(...list[2].split(",").map(weightOf))));
  return (rest.match(/\.[\w-]+|\[[^\]]*\]|:[\w-]+/g) ?? []).length;
}

test("weightOf", () => {
  for (const [selector, want] of [[".a", 1], [":is(.a, .b):active", 2], [".a:is(:hover, [b][c=\"d\"]):not(:disabled)", 4], [".a:is(:hover, :where([b][c]))", 2]]) assert.equal(weightOf(selector), want, selector);
});

test("a press shows over the hover it comes with", () => {
  const rules = rulesOf(sourceOf("ui/actions.css")).filter(({ selectorText, declarations }) => selectorText.startsWith(":is(.button, .icon-button, ") && declarations.background);
  const [hovered, pressed] = [":hover", ":active"].map((state) => rules.findIndex(({ selectorText }) => selectorText.includes(state)));
  assert.ok(pressed > hovered && weightOf(rules[pressed].selectorText) >= weightOf(rules[hovered].selectorText));
});

test("a Ghost that has the focus lies on the canvas, but for the place shown and one that is on", () => {
  const { selectorText } = rulesOf(sourceOf("ui/actions.css")).find(({ selectorText, declarations }) => selectorText.startsWith(".button-ghost") && declarations["--action-ground"] === "var(--color-bg-canvas)");
  assert.equal(selectorText, '.button-ghost:focus-visible:not([aria-current="page"], [aria-pressed="true"])');
});

test("showSetting has a Setting button say what it is set to now, and keeps its icon", () => {
  const button = settingButton("Group", "Status", { glyph: "layers" });
  showSetting(button, "Lanes", "Priority");
  assert.equal(button.outerHTML, settingButton("Lanes", "Priority", { glyph: "layers" }).outerHTML);
});
