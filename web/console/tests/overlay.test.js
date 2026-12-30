// Tests of what opens over a page (lib/ui/overlay.js): the markup of a Menu, its rows and what sets them apart, a
// Popover, a Tooltip and a Dialog in each state, and the names and roles they give to assistive technology; what each
// button opens; and how a menu of several choices saves them. How a menu opens, moves and closes is in menu.test.js, a
// dialog in dialog.test.js and a tooltip in tooltip.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { closeMenu } from "../public/assets/lib/menu.js";
import { ghostButton, secondaryButton } from "../public/assets/lib/ui/actions.js";
import { failure } from "../public/assets/lib/ui/containers.js";
import { choicesButton, choicesValue, dialog, dialogAdd, dialogAddName, dialogNote, dialogRow, dialogRows, draftAgentButton, draftFact, draftFacts, draftSubject, draftSubjectShown, draftText, draftWords, fullSizeDialog, lockItem, menu, menuButton, menuDivider, menuGroup, menuHeading, menuItem, menuNote, moreButton, popover, popoverButton, showDraftFact, showChecked, showSaving,
  searchMenu, tooltip } from "../public/assets/lib/ui/overlay.js";

const { body } = document;
const glyph = (name) => icon(name).outerHTML;
const words = (text) => `<span class="menu-item-text"><span class="menu-item-words">${text}</span></span>`;
const mark = (name) => `<span class="menu-item-mark">${name ? glyph(name) : ""}</span>`;
// markupOf is el's markup, with its dialog's number as N.
const markupOf = (el) => el.outerHTML.replace(/dialog-\d+/g, "dialog-N");
const refusal = failure().el.outerHTML;
const closeCross = `<button class="icon-button icon-button-ghost icon-button-32" type="button" aria-label="Close" title="Close">${glyph("x")}</button>`;
const header = (title, cross = closeCross) => `<header class="dialog-header"><h2 class="dialog-title" id="dialog-N-title">${title}</h2>${cross}</header>`;

for (const { name, drawn, markup } of [
  { name: "a Menu item", drawn: menuItem("Rename"), markup: `<button class="menu-item" type="button" role="menuitem">${words("Rename")}</button>` },
  { name: "a Menu item with its icon, and a count at its end", drawn: menuItem("Epics", { glyph: "boxes", tail: "12" }),
    markup: `<button class="menu-item" type="button" role="menuitem">${glyph("boxes")}${words("Epics")}<span class="menu-item-tail">12</span></button>` },
  { name: "a Menu item that goes to a page is a link", drawn: menuItem("Settings", { lead: h("i", {}, "S"), href: "/settings", "data-nav": "" }),
    markup: `<a class="menu-item" role="menuitem" href="/settings" data-nav=""><i>S</i>${words("Settings")}</a>` },
  { name: "a Menu item whose words are code", drawn: menuItem("rotate.go", { code: true }), markup: `<button class="menu-item" type="button" role="menuitem">${words("rotate.go").replace("menu-item-words", "menu-item-words menu-item-code")}</button>` },
  { name: "a Menu item for what can't be undone", drawn: menuItem("Delete", { glyph: "trash-2", danger: true }), markup: `<button class="menu-item menu-item-danger" type="button" role="menuitem">${glyph("trash-2")}${words("Delete")}</button>` },
  { name: "a Menu item that is the choice made", drawn: menuItem("Todo", { checked: true }), markup: `<button class="menu-item" type="button" role="menuitemradio" aria-checked="true">${words("Todo")}${mark("check")}</button>` },
  { name: "a Menu item that is another choice", drawn: menuItem("Todo", { checked: false }), markup: `<button class="menu-item" type="button" role="menuitemradio" aria-checked="false">${words("Todo")}${mark()}</button>` },
  { name: "a Menu item that is one of several choices", drawn: menuItem("Bug", { checked: true, several: true }), markup: `<button class="menu-item" type="button" role="menuitemcheckbox" aria-checked="true">${words("Bug")}${mark("check")}</button>` },
  { name: "a Menu item that is a choice of some alone", drawn: menuItem("Bug", { checked: "mixed", several: true }), markup: `<button class="menu-item" type="button" role="menuitemcheckbox" aria-checked="mixed">${words("Bug")}${mark("minus")}</button>` },
  { name: "a Menu item that can't be taken now, and why", drawn: menuItem("Archive", { why: "It is main." }),
    markup: `<button class="menu-item" type="button" role="menuitem" aria-disabled="true"><span class="menu-item-text"><span class="menu-item-words">Archive</span><span class="menu-item-why">It is main.</span></span></button>` },
  { name: "a Menu item that leaves its menu open", drawn: menuItem("Try again", { keepsOpen: true }), markup: `<button class="menu-item" type="button" role="menuitem" data-keeps-open="">${words("Try again")}</button>` },
  { name: "a Menu item that its page lays out", drawn: menuItem("Rename", { class: "row-pick", title: "Names it anew" }), markup: `<button class="menu-item row-pick" type="button" role="menuitem" title="Names it anew">${words("Rename")}</button>` },
  { name: "a Menu heading, which its group is named after", drawn: menuGroup("Built in", [menuDivider()]),
    markup: `<div role="group" aria-label="Built in"><div class="menu-heading" role="presentation">Built in</div><hr class="menu-divider"></hr></div>` },
  { name: "a Menu heading that names no group", drawn: menuHeading("Noa Levi"), markup: `<div class="menu-heading" role="presentation">Noa Levi</div>` },
  { name: "a Menu note", drawn: menuNote("A view sets ", h("em", {}, "which"), " issues show."), markup: `<p class="menu-note">A view sets <em>which</em> issues show.</p>` },
  { name: "a Menu", drawn: menu("More for web", menuNote("Nothing.")), markup: `<div class="menu" role="menu" aria-label="More for web" tabindex="-1"><p class="menu-note">Nothing.</p></div>` },
  { name: "a Menu that its page lays out", drawn: menu("Views", [], { class: "issues-views" }), markup: `<div class="menu issues-views" role="menu" aria-label="Views" tabindex="-1"></div>` },
  { name: "a Popover", drawn: popover("Clone", "Its address"), markup: `<div class="popover" role="dialog" aria-label="Clone" tabindex="-1">Its address</div>` },
  { name: "a Popover that its page sets the width of", drawn: popover("Clone", [], { class: "clone-ways" }), markup: `<div class="popover clone-ways" role="dialog" aria-label="Clone" tabindex="-1"></div>` },
  { name: "a Tooltip", drawn: tooltip("Copy", { popover: "manual" }), markup: `<div class="tooltip" role="tooltip" popover="manual">Copy</div>` },
  { name: "a button that opens a Menu", drawn: menuButton(ghostButton("Sort"), () => []), markup: `<button class="button button-ghost button-s" type="button" aria-haspopup="menu" aria-expanded="false">Sort</button>` },
  { name: "the button of what else can be done", drawn: moreButton("More for web", () => []),
    markup: `<button class="icon-button icon-button-ghost icon-button-28" type="button" aria-label="More for web" title="More" aria-haspopup="menu" aria-expanded="false">${glyph("ellipsis")}</button>` },
  { name: "a button that opens a Popover", drawn: popoverButton(ghostButton("Clone"), () => []), markup: `<button class="button button-ghost button-s" type="button" aria-haspopup="dialog" aria-expanded="false">Clone</button>` },
  { name: "a Dialog, named by its title, whose action sends its form", drawn: dialog({ title: "Invite someone", body: "By email.", action: "Invite" }).el,
    markup: `<dialog class="dialog" aria-labelledby="dialog-N-title">${header("Invite someone")}<form class="dialog-body" id="dialog-N-form">${refusal}By email.</form><footer class="dialog-actions">` +
      `<button class="button button-secondary button-l" type="button">Cancel</button><button class="button button-primary button-l" type="submit" form="dialog-N-form">Invite</button></footer></dialog>` },
  { name: "a Dialog of a step that can't be undone, with another action away from it", drawn: dialog({ title: "Delete web?", body: "", action: "Delete", danger: true, lead: "Archive" }).el,
    markup: `<dialog class="dialog" aria-labelledby="dialog-N-title">${header("Delete web?")}<form class="dialog-body" id="dialog-N-form">${refusal}</form><footer class="dialog-actions"><div class="dialog-lead">Archive</div>` +
      `<button class="button button-secondary button-l" type="button">Cancel</button><button class="button button-destructive button-l" type="submit" form="dialog-N-form">Delete</button></footer></dialog>` },
  { name: "a Dialog with a second action, in Cancel's place", drawn: dialog({ title: "Answer", body: "", action: "Approve", also: "Ask for changes" }).el,
    markup: `<dialog class="dialog" aria-labelledby="dialog-N-title">${header("Answer")}<form class="dialog-body" id="dialog-N-form">${refusal}</form><footer class="dialog-actions dialog-actions-two">` +
      `<button class="button button-secondary button-l" type="button">Ask for changes</button><button class="button button-primary button-l" type="submit" form="dialog-N-form">Approve</button></footer></dialog>` },
  { name: "a Dialog that puts an agent to work", drawn: dialog({ title: "Give Builder a task", body: "", action: "Give the task", ai: true }).el,
    markup: `<dialog class="dialog" aria-labelledby="dialog-N-title">${header("Give Builder a task")}<form class="dialog-body" id="dialog-N-form">${refusal}</form><footer class="dialog-actions">` +
      `<button class="button button-secondary button-l" type="button">Cancel</button><button class="button button-ai button-l" type="submit" form="dialog-N-form">Give the task</button></footer></dialog>` },
  { name: "a wide Dialog that only shows", drawn: dialog({ title: "Releases", body: "", wide: true }).el,
    markup: `<dialog class="dialog dialog-wide" aria-labelledby="dialog-N-title">${header("Releases")}<form class="dialog-body" id="dialog-N-form">${refusal}</form>` +
      `<footer class="dialog-actions"><button class="button button-secondary button-l" type="button">Close</button></footer></dialog>` },
  { name: "a Dialog that only its button closes, with a word on what it shows", drawn: dialog({ title: "web is ready", body: dialogNote("It never ends."), done: "I copied it" }).el,
    markup: `<dialog class="dialog" aria-labelledby="dialog-N-title" closedby="none">${header("web is ready", "")}<form class="dialog-body" id="dialog-N-form">${refusal}<p class="dialog-note">It never ends.</p></form>` +
      `<footer class="dialog-actions"><button class="button button-secondary button-l" type="button">I copied it</button></footer></dialog>` },
  { name: "a Dialog of a draft, with another way to send it", drawn: dialog({ title: "A new issue in Acme", tools: "Write", body: draftWords(draftSubject({ name: "title" }), draftText({ name: "description" })), other: draftAgentButton("Give it"), action: "Create", draft: true }).el,
    markup: `<dialog class="dialog dialog-wide dialog-draft" aria-labelledby="dialog-N-title">${header("A new issue in Acme", "Write" + closeCross)}<form class="dialog-body" id="dialog-N-form">${refusal}<div class="draft-words">` +
      `<textarea class="draft-subject" rows="1" name="title"></textarea><textarea class="draft-text" name="description"></textarea></div></form><footer class="dialog-actions">` +
      `<button class="button button-secondary button-l draft-agent" type="button">${glyph("sparkles")}Give it</button><button class="button button-primary button-l" type="submit" form="dialog-N-form">Create</button></footer></dialog>` },
  { name: "a draft's words as they will show", drawn: draftWords(draftSubjectShown("Links open"), "At once."), markup: `<div class="draft-words"><p class="draft-subject">Links open</p>At once.</div>` },
  { name: "a Dialog that lists things, with what adds one in its actions' place", drawn: dialog({ title: "Labels of Acme", body: dialogRows("Labels", [dialogRow({ tag: "bug", words: "What is wrong", aside: "2 issues", more: "More", href: "/a" })]), foot: dialogAdd({ name: dialogAddName({ placeholder: "New label" }) }, "Add") }).el,
    markup: `<dialog class="dialog dialog-listing" aria-labelledby="dialog-N-title">${header("Labels of Acme")}<form class="dialog-body" id="dialog-N-form">${refusal}<ul class="dialog-rows" aria-label="Labels"><li class="dialog-row">` +
      `<a class="dialog-row-tag" data-nav="" href="/a">bug</a><span class="dialog-row-words">What is wrong</span><span class="dialog-row-aside">2 issues</span>More</li></ul></form>` +
      `<form class="dialog-add"><input class="dialog-add-name" type="text" autocomplete="off" placeholder="New label"></input><div class="dialog-add-rest">Add</div></form></dialog>` },
  { name: "a Dialog that lists things to whom may add none", drawn: dialog({ title: "Labels of Acme", body: "None.", foot: null }).el,
    markup: `<dialog class="dialog dialog-listing" aria-labelledby="dialog-N-title">${header("Labels of Acme")}<form class="dialog-body" id="dialog-N-form">${refusal}None.</form></dialog>` },
  { name: "a Dialog of a drawing at its full size", drawn: fullSizeDialog("Diagram", h("img", { src: "/a.png" })),
    markup: `<dialog class="dialog dialog-full-size" aria-label="Diagram"><div class="dialog-drawing" tabindex="-1" autofocus=""><img src="/a.png"></img></div></dialog>` },
]) {
  test(name, () => assert.equal(markupOf(drawn), markup));
}

test("showChecked marks a choice, and lockItem locks one and unlocks it", () => {
  const row = menuItem("Bug", { checked: false, several: true }), plain = row.outerHTML;
  showChecked(row, "mixed");
  assert.deepEqual([row.getAttribute("aria-checked"), row.querySelector(".menu-item-mark").innerHTML], ["mixed", glyph("minus")]);
  showChecked(row, false);
  lockItem(row, "An issue has one at least.");
  lockItem(row, "It has one alone.");
  assert.deepEqual([row.getAttribute("aria-disabled"), row.textContent], ["true", "BugIt has one alone."]);
  lockItem(row, null);
  assert.equal(row.outerHTML, plain);
});

// opened is what button, on the page, opens as it is pressed.
function opened(button) {
  closeMenu();
  body.replaceChildren(button);
  button.click();
  return body.querySelector(".app-popover");
}

test("what a button opens is named after it", async (t) => {
  const rows = () => [menuItem("Rename")], content = () => "Its address";
  const cases = [
    { name: "a menu, by the button's words", button: menuButton(secondaryButton("Sort"), rows), want: ["menu", "Sort"] },
    { name: "a menu, by the button's name", button: moreButton("More for web", rows), want: ["menu", "More for web"] },
    { name: "a menu, by a name of its own", button: menuButton(secondaryButton("Todo"), rows, { name: "Status" }), want: ["menu", "Status"] },
    { name: "a popover, by the button's words", button: popoverButton(secondaryButton("Clone"), content), want: ["dialog", "Clone"] },
    { name: "a popover, by a name of its own", button: popoverButton(secondaryButton("main"), content, { name: "Branch" }), want: ["dialog", "Branch"] },
  ];
  for (const { name, button, want } of cases) {
    await t.test(name, () => {
      const el = opened(button);
      assert.deepEqual([el.getAttribute("role"), el.getAttribute("aria-label")], want);
    });
  }
});

test("the menu of what else can be done ends where its button does", () => {
  const more = Object.assign(moreButton("More for web", () => [menuItem("Rename")]), { left: 400, top: 100, offsetWidth: 28, offsetHeight: 28 });
  body.replaceChildren(more);
  document.documentElement.clientWidth = 1200;
  more.click();
  const drawn = Object.assign(body.querySelector(".menu"), { offsetWidth: 260 });
  window.dispatchEvent({ type: "resize" });
  assert.equal(drawn.style.left, "168px");
});

test("a menu with nothing to open doesn't, and one whose rows are read first opens once they are", async () => {
  assert.equal(opened(menuButton(secondaryButton("Sort"), () => null)), null);
  const read = Promise.withResolvers();
  assert.equal(opened(menuButton(secondaryButton("Agents"), () => read.promise)), null);
  read.resolve([menuItem("Builder")]);
  await new Promise(setImmediate);
  assert.equal(body.querySelector(".menu").textContent, "Builder");
});

// The choices of the menus below, by their ids, which are their names too.
const choices = [{ id: "a", name: "a", checked: true }, { id: "b", name: "b" }, { id: "c", name: "c", mixed: true }];
const rows = () => body.querySelectorAll("[role=menuitemcheckbox]");
const press = (id) => rows().find((row) => row.querySelector(".menu-item-words").textContent === id).click();
const pressOutside = () => body.dispatchEvent({ type: "pointerdown" });
const pressEscape = () => document.activeElement.dispatchEvent({ type: "keydown", key: "Escape", bubbles: true });

test("a menu found by name goes from its field to the first row found: Enter takes it, and the down arrow leads there", () => {
  const taken = [], rows = ["Bug", "Docs", "Gifts"].map((name) => menuItem(name, { onclick: () => taken.push(name) })), field = h("input", { type: "search" });
  const el = searchMenu("Labels", field, rows), press = (key) => field.dispatchEvent({ type: "keydown", key, bubbles: true, preventDefault() {} });
  document.body.append(el);
  rows[0].hidden = true;
  press("Enter");
  press("ArrowDown");
  assert.deepEqual([taken, document.activeElement === rows[1]], [["Docs"], true]);
  rows.forEach((row) => { row.hidden = true; });
  press("Enter");
  assert.deepEqual(taken, ["Docs"], "nothing found, nothing taken");
  el.remove();
});

test("a menu of several choices saves those whose check changed, as it closes", async (t) => {
  const cases = [
    { name: "nothing picked", picks: [], marks: ["true", "false", "mixed"], want: null },
    { name: "an unchecked one", picks: ["b"], marks: ["true", "true", "mixed"], want: [["b"], [], ["a", "b"]] },
    { name: "a checked one", picks: ["a"], marks: ["false", "false", "mixed"], want: [[], ["a"], []] },
    { name: "a mixed one, checked", picks: ["c"], marks: ["true", "false", "true"], want: [["c"], [], ["a", "c"]] },
    { name: "a mixed one, checked and unchecked", picks: ["c", "c"], marks: ["true", "false", "false"], want: [[], ["c"], ["a"]] },
    { name: "one picked and put back", picks: ["b", "b"], marks: ["true", "false", "mixed"], want: null },
    { name: "Escape saves nothing", picks: ["b", "c"], marks: ["true", "true", "true"], close: pressEscape, want: null },
  ];
  for (const { name, picks, marks, close = pressOutside, want } of cases) {
    await t.test(name, () => {
      let saved = null;
      opened(choicesButton(secondaryButton("Labels"), choices, (...lists) => { saved = lists.map((list) => list.map(({ id }) => id)); }));
      picks.forEach(press);
      assert.deepEqual(rows().map((row) => row.getAttribute("aria-checked")), marks);
      assert.equal(saved, null, "nothing is saved while it is open");
      close();
      assert.deepEqual([saved, rows().length], [want, 0]);
    });
  }
});

test("a choice says its name, or words of its own, and its title", () => {
  opened(choicesButton(secondaryButton("Labels"), [{ id: "a", name: "a", title: "Why" }, { id: "b", name: "b", words: h("i", {}, "B") }], () => {}));
  assert.deepEqual(rows().map((row) => [row.querySelector(".menu-item-words").innerHTML, row.getAttribute("title")]), [["a", "Why"], ["<i>B</i>", null]]);
});

test("the last choice still checked stays, and says why, where one must", () => {
  let saved = null;
  opened(choicesButton(secondaryButton("Roles"), choices.slice(0, 2), (added, removed) => { saved = [added, removed].map((list) => list.map(({ id }) => id)); }, { keepOne: true, why: "A member has a role." }));
  const stands = () => rows().map((row) => [row.getAttribute("aria-checked"), row.querySelector(".menu-item-why")?.textContent ?? null]);
  const start = [["true", "A member has a role."], ["false", null]];
  assert.deepEqual(stands(), start);
  press("a");
  assert.deepEqual(stands(), start, "it does nothing");
  press("b");
  assert.deepEqual(stands(), [["true", null], ["true", null]]);
  press("a");
  assert.deepEqual(stands(), [["false", null], ["true", "A member has a role."]]);
  pressOutside();
  assert.deepEqual(saved, [["b"], ["a"]]);
});

test("a choice that must stay as it is does nothing, and says why, whatever else is picked", () => {
  let saved = null;
  opened(choicesButton(secondaryButton("Roles"), [{ ...choices[0], why: "Acme keeps an Owner." }, choices[1]], (added, removed) => { saved = [added, removed].map((list) => list.map(({ id }) => id)); }));
  const whys = () => rows().map((row) => [row.getAttribute("aria-checked"), row.querySelector(".menu-item-why")?.textContent ?? null]);
  press("a");
  assert.deepEqual(whys(), [["true", "Acme keeps an Owner."], ["false", null]]);
  press("b");
  press("a");
  assert.deepEqual(whys(), [["true", "Acme keeps an Owner."], ["true", null]]);
  pressOutside();
  assert.deepEqual(saved, [["b"], []]);
});

test("a value of several choices says those checked, and those picked while they save", async () => {
  const saving = Promise.withResolvers();
  const button = choicesValue({ choices: choices.slice(0, 2), save: () => saving.promise, empty: "None", name: "Labels" });
  assert.equal(button.textContent, "a");
  assert.equal(opened(button).getAttribute("aria-label"), "Labels");
  press("a");
  pressOutside();
  assert.deepEqual([button.textContent, button.getAttribute("aria-busy")], ["None", "true"]);
  button.click();
  assert.equal(body.querySelector(".menu"), null, "it opens nothing while it saves");
  saving.reject(new Error("refused"));
  await new Promise(setImmediate);
  assert.deepEqual([button.textContent, button.getAttribute("aria-busy")], ["a", null], "as it was, when the page didn't draw itself again");
});

test("a saving button that its page drew again meanwhile is left alone", async () => {
  const button = secondaryButton("Todo"), saving = Promise.withResolvers();
  body.replaceChildren(button);
  showSaving(button, "In review", saving.promise);
  button.remove();
  saving.resolve();
  await new Promise(setImmediate);
  assert.equal(button.textContent, "In review");
});

test("a draft's button says what it sets and to what, and reads as less until it is set", () => {
  const button = draftFact();
  const cases = [
    { value: { lead: icon("user"), shown: "Nobody yet", isSet: false }, want: { name: "Assignee: Nobody yet", isEmpty: "true", markup: glyph("user") + `<span class="draft-fact-words">Nobody yet</span>` } },
    { value: { shown: "Size S", says: "S" }, want: { name: "Assignee: S", isEmpty: "false", markup: `<span class="draft-fact-words">Size S</span>` } },
    { value: { shown: [h("b", {}, "bug"), h("b", {}, "ci")], says: "bug, ci" }, want: { name: "Assignee: bug, ci", isEmpty: "false", markup: `<span class="draft-fact-pills"><b>bug</b><b>ci</b></span>` } },
  ];
  for (const { value, want } of cases) {
    showDraftFact(button, "Assignee", value);
    assert.deepEqual({ name: button.getAttribute("aria-label"), isEmpty: button.getAttribute("data-empty"), markup: button.innerHTML }, want);
  }
  const row = draftFacts("Properties", [button]);
  assert.deepEqual([row.getAttribute("role"), row.getAttribute("aria-label")], ["group", "Properties"]);
});

test("Enter in a draft's subject line goes on to its text, and a line break pasted there is a space", () => {
  let nextCount = 0;
  const subject = draftSubject({ next: () => nextCount++ });
  const enter = (keys = {}) => {
    const e = { type: "keydown", key: "Enter", isPrevented: false, preventDefault() { this.isPrevented = true; }, ...keys };
    subject.dispatchEvent(e);
    return e.isPrevented;
  };
  assert.deepEqual([enter(), enter({ isComposing: true }), enter({ metaKey: true }), enter({ key: "a" }), nextCount], [true, false, false, false, 1]);
  subject.value = "Links open \n at once\r\nin a tab";
  subject.dispatchEvent({ type: "input" });
  assert.equal(subject.value, "Links open at once in a tab");
});
