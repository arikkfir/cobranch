// Tests of what a person fills in (lib/ui/forms.js): the markup of each component, and the name and the description that
// it gives to assistive technology; what a Form field says of a control that is refused; and how an Editable word
// changes, and what it says until then. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { closeMenu } from "../public/assets/lib/menu.js";
import { checkbox, clearSearch, copyButton, copyField, dateField, editableWord, fieldRow, formField, groupField, ledField, option, optionsField, pickedSwatch, pickField, radio, searchField, select, selectBox, sentence, sentences, showChoices, showError, showHelp, showPicked, showRefusal, showValue, swatches, switchControl, textArea,
  textField, wordPanel } from "../public/assets/lib/ui/forms.js";
import { rulesOf, sourceOf } from "./support/stylesheet.js";

// markupOf is el's markup with its IDs counted from 1, whatever was drawn before it, and its icons left out.
function markupOf(el) {
  const counted = [];
  return el.outerHTML.replace(/<svg.*?<\/svg>/g, "…").replace(/form-\d+/g, (id) => "form-" + ((counted.includes(id) ? counted : (counted.push(id), counted)).indexOf(id) + 1));
}

const input = (attrs) => h("input", attrs);

for (const { name, drawn, markup } of [
  { name: "a Field, which is as high as today's pages", drawn: textField({ name: "slug", required: true, value: "website" }), markup: `<input class="field field-s" name="slug" required="true" value="website"></input>` },
  { name: "a Field at L that holds code, of a type of its own", drawn: textField({ size: "l", code: true, type: "url", disabled: true, class: "mirror-url" }), markup: `<input class="field field-l field-code mirror-url" type="url" disabled></input>` },
  { name: "a Field whose value goes on from what stands before it, which its label names", drawn: formField("Name", ledField("acme/", textField({ size: "l", code: true }))),
    markup: `<div class="form-field"><label class="form-field-label" for="form-1">Name</label><div class="field-led"><span title="acme/">acme/</span><input class="field field-l field-code" id="form-1" aria-describedby="form-2"></input></div><div class="form-field-help" aria-live="polite" id="form-2"></div></div>` },
  { name: "a Field for a day that holds none yet, and says so", drawn: dateField({ "aria-label": "Expires on", hidden: true }), markup: `<input class="field field-s" type="date" aria-label="Expires on" data-empty="true" hidden></input>` },
  { name: "a Text area", drawn: textArea({ rows: 4, placeholder: "What should change?" }), markup: `<textarea class="text-area text-area-s" rows="4" placeholder="What should change?"></textarea>` },
  { name: "a Text area at L that holds code", drawn: textArea({ size: "l", code: true, readonly: true, class: "reviewer-paths" }), markup: `<textarea class="text-area text-area-l text-area-code reviewer-paths" readonly="true"></textarea>` },
  { name: "a select of choices, some under a label, without the label that has none", drawn: select([["", "Nobody"], null, { label: "Members", choices: [["m1", "Max"]] }, { label: "Agents", choices: [] }], { size: "l", name: "who", class: "issue-who" }),
    markup: `<select class="field field-l issue-who" name="who"><option value="">Nobody</option><optgroup label="Members"><option value="m1">Max</option></optgroup></select>` },
  { name: "a select under its chevron", drawn: selectBox(select([])), markup: `<div class="field-select"><select class="field field-s"></select><span class="icon" aria-hidden="true">…</span></div>` },
  { name: "a Copy field, which its label names", drawn: copyField("cbk_1"), markup: `<div class="copy-field copy-field-l"><code title="cbk_1">cbk_1</code><button class="button button-secondary button-s" type="button"><span class="icon" aria-hidden="true">…</span>Copy</button></div>` },
  { name: "a Copy field at S that says itself what it holds", drawn: copyField("/acme.git", { size: "s", name: "HTTPS", class: "clone-way" }),
    markup: `<div class="copy-field copy-field-s clone-way" role="group" aria-label="HTTPS"><code title="/acme.git">/acme.git</code><button class="icon-button icon-button-ghost icon-button-28" type="button" aria-label="Copy" title="Copy"><span class="icon" aria-hidden="true">…</span></button></div>` },
  { name: "a Copy field that was copied", drawn: copyField("/acme.git", { size: "s", copied: true }),
    markup: `<div class="copy-field copy-field-s"><code title="/acme.git">/acme.git</code><button class="icon-button icon-button-ghost icon-button-28" type="button" aria-label="Copied" title="Copied"><span class="icon" aria-hidden="true">…</span></button></div>` },
  { name: "an Editable word", drawn: editableWord("Name", "Acme", { field: () => null, save() {} }),
    markup: `<button class="editable-word" type="button" aria-label="Name: Acme" aria-busy="false" aria-haspopup="dialog" aria-expanded="false"><span>Acme</span></button>` },
  { name: "an Editable word that is code, one of a few choices, while it saves", drawn: editableWord("Address", "acme", { code: true, choices: [], save() {}, state: "saving", class: "org-slug" }),
    markup: `<button class="editable-word editable-word-code org-slug" type="button" aria-label="Address: acme, saving" aria-busy="true" aria-haspopup="menu" aria-expanded="false"><span>acme</span><span class="icon icon-spin" aria-hidden="true">…</span></button>` },
  { name: "an Editable word just saved", drawn: editableWord("Name", "Acme", { field: () => null, save() {}, state: "saved" }),
    markup: `<button class="editable-word" type="button" aria-label="Name: Acme, saved" aria-busy="false" aria-haspopup="dialog" aria-expanded="false"><span>Acme</span><span class="icon" aria-hidden="true">…</span></button>` },
  { name: "an Editable word that its reader can't change", drawn: editableWord("Address", "acme", { code: true }), markup: `<span class="editable-word editable-word-code">acme</span>` },
  { name: "an Editable word that a dialog changes", drawn: editableWord("Visibility", "private", { opens() {} }),
    markup: `<button class="editable-word" type="button" aria-label="Visibility: private" aria-busy="false" aria-haspopup="dialog"><span>private</span></button>` },
  { name: "Sentences", drawn: sentences(h("i"), null, h("b")), markup: `<div class="sentences"><i></i><b></b></div>` },
  { name: "a Sentence", drawn: sentence("At cobranch.example/", editableWord("Address", "acme"), "."),
    markup: `<div class="sentence"><p class="sentence-words">At cobranch.example/<span class="editable-word">acme</span>.</p><p class="sentence-refusal" role="alert"></p></div>` },
  { name: "a Sentence whose comma and full stop stay with the words before them", drawn: sentence("It is ", editableWord("Name", "Acme", { opens() {} }), [", at ", editableWord("Address", "acme", { opens() {} })], "."),
    markup: `<div class="sentence"><p class="sentence-words">It is <button class="editable-word" type="button" aria-label="Name: Acme" aria-busy="false" aria-haspopup="dialog"><span>Acme</span><span class="editable-word-sign">,</span></button> at `
      + `<button class="editable-word" type="button" aria-label="Address: acme" aria-busy="false" aria-haspopup="dialog"><span>acme</span><span class="editable-word-sign">.</span></button></p><p class="sentence-refusal" role="alert"></p></div>` },
  { name: "a Word panel", drawn: wordPanel(formField("Name", textField({ size: "l" })), () => {}, () => {}),
    markup: `<form class="word-panel"><div class="form-field"><label class="form-field-label" for="form-1">Name</label><input class="field field-l" id="form-1" aria-describedby="form-2"></input><div class="form-field-help" aria-live="polite" id="form-2"></div></div>`
      + `<div class="word-panel-actions"><button class="button button-ghost button-m" type="button">Cancel</button><button class="button button-primary button-m" type="submit">Save</button></div></form>` },
  { name: "a Form field, whose label and help are its control's", drawn: formField("Name", input({ name: "name" }), "Unique here."),
    markup: `<div class="form-field"><label class="form-field-label" for="form-1">Name</label><input name="name" id="form-1" aria-describedby="form-2"></input><div class="form-field-help" aria-live="polite" id="form-2">Unique here.</div></div>` },
  { name: "a Form field without help, of a control in a box that has an ID, which its page lays out", drawn: formField("Title", h("span", {}, input({ id: "title" })), null, { class: "issue-title" }),
    markup: `<div class="form-field issue-title"><label class="form-field-label" for="title">Title</label><span><input id="title" aria-describedby="form-1"></input></span><div class="form-field-help" aria-live="polite" id="form-1"></div></div>` },
  { name: "a Form field of a select, which it draws under its chevron, and the control it brings", drawn: formField("Expiry", [select([["never", "Never"]]), input({ type: "date", "aria-label": "Expires on" })]),
    markup: `<div class="form-field"><label class="form-field-label" for="form-1">Expiry</label><div class="field-select"><select class="field field-s" id="form-1" aria-describedby="form-2"><option value="never">Never</option></select><span class="icon" aria-hidden="true">…</span></div><input type="date" aria-label="Expires on"></input><div class="form-field-help" aria-live="polite" id="form-2"></div></div>` },
  { name: "a Form field of several controls, which its label names together", drawn: groupField("Body", [input({ "aria-label": "Name" }), input({ "aria-label": "Value" })], "Up to four."),
    markup: `<div class="form-field" role="group" aria-labelledby="form-1" aria-describedby="form-2"><span class="form-field-label" id="form-1">Body</span><input aria-label="Name"></input><input aria-label="Value"></input><div class="form-field-help" aria-live="polite" id="form-2">Up to four.</div></div>` },
  { name: "a Form field of Options, one of which is picked", drawn: optionsField("How", [option(radio({ name: "how" }), "Squash")], null, { role: "radiogroup" }),
    markup: `<div class="form-field form-field-options" role="radiogroup" aria-labelledby="form-1" aria-describedby="form-2"><span class="form-field-label" id="form-1">How</span><label class="option"><input class="radio" type="radio" name="how"></input><span>Squash</span></label><div class="form-field-help" aria-live="polite" id="form-2"></div></div>` },
  { name: "Form fields side by side, whose help describes the control of each", drawn: fieldRow([formField("Name", input({ name: "name" })), formField("Role", select([["r1", "Member"]]))], ["Unique here. ", h("i")]),
    markup: `<div class="form-row"><div class="form-field"><label class="form-field-label" for="form-1">Name</label><input name="name" id="form-1" aria-describedby="form-2 form-3"></input><div class="form-field-help" aria-live="polite" id="form-2"></div></div>`
      + `<div class="form-field"><label class="form-field-label" for="form-4">Role</label><div class="field-select"><select class="field field-s" id="form-4" aria-describedby="form-5 form-3"><option value="r1">Member</option></select><span class="icon" aria-hidden="true">…</span></div><div class="form-field-help" aria-live="polite" id="form-5"></div></div>`
      + `<p class="form-field-help" aria-live="polite" id="form-3">Unique here. <i></i></p></div>` },
  { name: "Form fields side by side, whose help describes a group of controls, or of none, as a whole", drawn: fieldRow([groupField("How", radio({ name: "how" })), groupField("Body", "Nothing yet.")], "Of each push."),
    markup: `<div class="form-row"><div class="form-field" role="group" aria-labelledby="form-1" aria-describedby="form-2 form-3"><span class="form-field-label" id="form-1">How</span><input class="radio" type="radio" name="how"></input><div class="form-field-help" aria-live="polite" id="form-2"></div></div>`
      + `<div class="form-field" role="group" aria-labelledby="form-4" aria-describedby="form-5 form-3"><span class="form-field-label" id="form-4">Body</span>Nothing yet.<div class="form-field-help" aria-live="polite" id="form-5"></div></div>`
      + `<p class="form-field-help" aria-live="polite" id="form-3">Of each push.</p></div>` },
  { name: "Form fields side by side, with no help on them all", drawn: fieldRow([h("div", { class: "form-field" })]), markup: `<div class="form-row"><div class="form-field"></div></div>` },
  { name: "a Search field, which is as high as today's pages, and named by what it finds", drawn: searchField("Find a repository", () => {}, { value: "web", maxlength: 200, class: "repositories-search" }),
    markup: `<div class="search-field search-field-s repositories-search"><span class="icon" aria-hidden="true">…</span><input type="search" placeholder="Find a repository" aria-label="Find a repository" value="web" maxlength="200"></input>`
      + `<button class="icon-button icon-button-ghost icon-button-28 search-field-clear" type="button" aria-label="Clear" title="Clear"><span class="icon" aria-hidden="true">…</span></button></div>` },
  { name: "a Search field that a key goes to, which it shows", drawn: searchField("Go to file", () => {}, { shortcut: "T" }).children[3], markup: '<kbd class="key search-field-key" aria-hidden="true">T</kbd>' },
  { name: "the words of a Search field that a key goes to", drawn: searchField("Go to file", () => {}, { shortcut: "T" }).children[1], markup: '<input type="search" placeholder="Go to file" aria-label="Go to file" aria-keyshortcuts="T"></input>' },
  { name: "a Search field at M with a name of its own", drawn: searchField("Go to file", () => {}, { size: "m", "aria-label": "Go to a file", type: "text" }).children[1],
    markup: `<input type="text" placeholder="Go to file" aria-label="Go to a file"></input>` },
  { name: "a Checkbox", drawn: checkbox({ name: "shared", value: "yes" }), markup: `<input class="checkbox" type="checkbox" name="shared" value="yes"></input>` },
  { name: "a disabled Checkbox that its page lays out", drawn: checkbox({ class: "row-pick", disabled: true }), markup: `<input class="checkbox row-pick" type="checkbox" disabled></input>` },
  { name: "a Radio", drawn: radio({ name: "method", value: "squash", required: true }), markup: `<input class="radio" type="radio" name="method" value="squash" required="true"></input>` },
  { name: "a Switch, which says it is one", drawn: switchControl({ "aria-label": "Hide whitespace" }), markup: `<input class="switch" type="checkbox" role="switch" aria-label="Hide whitespace"></input>` },
  { name: "an Option", drawn: option(checkbox({ value: "owner" }), "Owner"), markup: `<label class="option"><input class="checkbox" type="checkbox" value="owner"></input><span>Owner</span></label>` },
  { name: "an Option with help, which describes its control and isn't in its name", drawn: option(radio({ name: "where", value: "all" }), "Everywhere", "Including what comes later."),
    markup: `<label class="option"><input class="radio" type="radio" name="where" value="all" aria-labelledby="form-1" aria-describedby="form-2"></input><span id="form-1">Everywhere</span><span class="option-help" id="form-2">Including what comes later.</span></label>` },
  { name: "Swatches, one of which is picked", drawn: swatches("color", [["blue", "Blue", "info"], ["red", "Red", "danger"]], "red", { class: "label-colors", "aria-label": "Colour" }),
    markup: `<div class="swatches label-colors" aria-label="Colour"><label class="swatch swatch-info" title="Blue"><input type="radio" name="color" value="blue" aria-label="Blue"></input></label>` +
      `<label class="swatch swatch-danger" title="Red"><input type="radio" name="color" value="red" aria-label="Red"></input></label></div>` },
  { name: "an Option of code that its page lays out", drawn: option(checkbox(), h("code", {}, "repo.read"), null, { class: "row-pick" }),
    markup: `<label class="option row-pick"><input class="checkbox" type="checkbox"></input><span><code>repo.read</code></span></label>` },
]) {
  test(name, () => assert.equal(markupOf(drawn), markup));
}

test("a box starts on when it is said to be, and tells of a change", () => {
  for (const build of [checkbox, radio, switchControl]) {
    let changeCount = 0;
    const el = build({ checked: true, onchange: () => changeCount++ });
    assert.equal(el.checked, true);
    el.dispatchEvent({ type: "change" });
    assert.equal(changeCount, 1);
  }
});

test("a Copy field copies its value and says so for two seconds, or selects it where the clipboard refuses", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const clipboard = { writeText: async (text) => { clipboard.text = text; } };
  let selected = null;
  Object.defineProperty(globalThis, "navigator", { value: { clipboard }, configurable: true });
  globalThis.getSelection = () => ({ selectAllChildren: (el) => { selected = el.textContent; } });
  const press = async (el) => { el.querySelector("button").click(); await new Promise(setImmediate); };
  for (const size of ["l", "s"]) {
    const el = copyField("cbk_1", { size });
    const says = () => { const button = el.querySelector("button"); return button.getAttribute("aria-label") || button.textContent; };
    await press(el);
    assert.deepEqual([clipboard.text, says(), selected], ["cbk_1", "Copied", null], size);
    t.mock.timers.tick(2000);
    assert.equal(says(), "Copy", size);
    delete clipboard.text;
  }
  clipboard.writeText = async () => { throw new Error("denied"); };
  await press(copyField("cbk_2"));
  assert.equal(selected, "cbk_2");
});

test("a Copy button copies the lines it is given, or selects those shown where the clipboard refuses", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const clipboard = { writeText: async (text) => { clipboard.text = text; } };
  let selected = null;
  Object.defineProperty(globalThis, "navigator", { value: { clipboard }, configurable: true });
  globalThis.getSelection = () => ({ selectAllChildren: (el) => { selected = el; } });
  const lines = "git branch -M main\ngit push -u origin main", shown = h("pre", {}, lines);
  const button = copyButton(lines, shown);
  const press = async () => { button.click(); await new Promise(setImmediate); };
  await press();
  assert.deepEqual([clipboard.text, button.textContent, selected], [lines, "Copied", null]);
  t.mock.timers.tick(2000);
  assert.equal(button.textContent, "Copy");
  clipboard.writeText = async () => { throw new Error("denied"); };
  await press();
  assert.equal(selected, shown);
});

// A Sentence whose words change, one picked and one typed: their saves wait in saves, for the test to keep or refuse.
function changedSentence(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const saves = [];
  const save = (value) => new Promise((resolve, reject) => saves.push({ value, keep: resolve, refuse: (why) => reject(new Error(why)) }));
  const readers = editableWord("Readers", "its members", { choices: [["private", "its members"], ["public", "everyone"]], save });
  const name = editableWord("Name", "Acme", { field: (value) => formField("Name", textField({ size: "l", value })), save });
  const el = sentence(name, " is read by ", readers);
  document.body.replaceChildren(el);
  const settled = () => new Promise(setImmediate);
  return { readers, name, saves, settled, says: (word) => word.getAttribute("aria-label"), why: () => el.querySelector(".sentence-refusal").textContent,
    pick: (words) => { readers.click(); document.body.querySelectorAll(".menu-item").find((item) => item.textContent === words).click(); },
    panel: () => document.body.querySelector(".word-panel"), type: (value) => {
      name.click();
      const form = document.body.querySelector(".word-panel");
      form.querySelector("input").value = value;
      form.dispatchEvent({ type: "submit", preventDefault() {} });
    } };
}

test("an Editable word that is picked shows what it will be while it saves, then a check for two seconds", async (t) => {
  const s = changedSentence(t);
  s.pick("its members");
  assert.equal(s.saves.length, 0, "picking what it is changes nothing");
  s.pick("everyone");
  assert.deepEqual([s.says(s.readers), s.saves[0].value, document.activeElement], ["Readers: everyone, saving", "public", s.readers]);
  s.readers.click();
  assert.equal(document.body.querySelector(".menu"), null, "it opens nothing while it saves");
  s.saves[0].keep();
  await s.settled();
  assert.equal(s.says(s.readers), "Readers: everyone, saved");
  t.mock.timers.tick(2000);
  assert.equal(s.says(s.readers), "Readers: everyone");
});

test("a change within those two seconds keeps its own loader when they end", async (t) => {
  const s = changedSentence(t);
  s.pick("everyone");
  s.saves[0].keep();
  await s.settled();
  t.mock.timers.tick(1000);
  s.pick("its members");
  t.mock.timers.tick(1000);
  assert.equal(s.says(s.readers), "Readers: its members, saving");
});

test("a change kept within those two seconds keeps its own check for two seconds of its own", async (t) => {
  const s = changedSentence(t);
  s.pick("everyone");
  s.saves[0].keep();
  await s.settled();
  t.mock.timers.tick(1000);
  s.pick("its members");
  s.saves[1].keep();
  await s.settled();
  t.mock.timers.tick(1000);
  assert.equal(s.says(s.readers), "Readers: its members, saved");
  t.mock.timers.tick(1000);
  assert.equal(s.says(s.readers), "Readers: its members");
});

test("a change that is refused goes back to what the word was, and the Sentence says why until the next", async (t) => {
  const s = changedSentence(t);
  s.pick("everyone");
  s.saves[0].refuse("only an Owner opens it.");
  await s.settled();
  assert.deepEqual([s.says(s.readers), s.why()], ["Readers: its members", "Only an Owner opens it."]);
  s.type("Orchard");
  assert.equal(s.why(), "");
});

test("a change refused since somebody else made one shows theirs, and the next starts from it", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const saved = [];
  const refusals = [Object.assign(new Error("Somebody else changed it."), { value: "members" })];
  const word = editableWord("Readers", "its members", { choices: [["private", "its members"], ["members", "its members and guests"], ["public", "everyone"]], save: async (value) => { saved.push(value); if (refusals.length) throw refusals.pop(); } });
  const el = sentence("It is read by ", word, ".");
  document.body.replaceChildren(el);
  const pick = async (words) => { word.click(); document.body.querySelectorAll(".menu-item").find((item) => item.textContent === words).click(); await new Promise(setImmediate); };
  await pick("everyone");
  assert.deepEqual([word.textContent, el.querySelector(".sentence-refusal").textContent], ["its members and guests.", "Somebody else changed it."]);
  await pick("its members and guests");
  assert.deepEqual(saved, ["public"], "picking what it is now changes nothing");
  await pick("its members");
  assert.deepEqual([saved, word.textContent], [["public", "private"], "its members."], "the full stop stays while the words change");
});

test("an Editable word whose value has other words is typed as its value, and shows the words of what it becomes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const saved = [], typedFrom = [];
  const word = editableWord("Issue key", "KF-1, KF-2", { value: "KF", wordsOf: (key) => key + "-1, " + key + "-2", save: async (key) => { saved.push(key); },
    field: (key) => { typedFrom.push(key); return formField("Issue key", textField({ size: "l", value: key })); } });
  document.body.replaceChildren(sentence(word));
  const type = async (key) => {
    word.click();
    const form = document.body.querySelector(".word-panel");
    form.querySelector("input").value = key;
    form.dispatchEvent({ type: "submit", preventDefault() {} });
    await new Promise(setImmediate);
  };
  await type("KF");
  assert.deepEqual([saved, document.body.querySelector(".word-panel")], [[], null], "typing what it is changes nothing, and closes the panel");
  await type("ACME");
  word.click();
  assert.deepEqual([saved, word.textContent, typedFrom], [["ACME"], "ACME-1, ACME-2", ["KF", "KF", "ACME"]]);
});

test("an Editable word that takes several saves what was added and removed as its menu closes, and keeps the last one", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const saved = [];
  const names = { google: "Google", github: "GitHub", okta: "Okta" };
  const word = editableWord("Sign-in", "Google", { picks: Object.entries(names).map(([id, name]) => ({ id, name, checked: id === "google" })), keepOne: true, why: "One stays.",
    wordsOf: (ids) => ids.map((id) => names[id]).join(" or "), save: async (ids, added, removed) => { saved.push([ids, added.map((one) => one.id), removed.map((one) => one.id)]); } });
  document.body.replaceChildren(sentence(word));
  const pick = (words) => document.body.querySelectorAll(".menu-item").find((item) => item.textContent.startsWith(words)).click();
  word.click();
  pick("Google");
  closeMenu();
  assert.deepEqual(saved, [], "the last one stays");
  word.click();
  pick("GitHub");
  pick("Google");
  closeMenu();
  assert.equal(word.getAttribute("aria-label"), "Sign-in: GitHub, saving");
  await new Promise(setImmediate);
  word.click();
  pick("Okta");
  closeMenu();
  await new Promise(setImmediate);
  assert.deepEqual([saved, word.textContent], [[[["github"], ["github"], ["google"]], [["github", "okta"], ["okta"], []]], "GitHub or Okta"]);
});

test("an Editable word that a dialog changes hands it the word", () => {
  const opened = [];
  const word = editableWord("Visibility", "private", { opens: (el) => opened.push(el) });
  word.click();
  assert.deepEqual(opened, [word]);
});

test("an Editable word that is typed opens a Popover, and goes to its field", (t) => {
  const s = changedSentence(t);
  s.name.click();
  const popover = s.panel().parentElement;
  assert.deepEqual([popover.className, popover.getAttribute("role"), popover.getAttribute("aria-label"), document.activeElement], ["popover app-popover", "dialog", "Name", s.panel().querySelector("input")]);
});

test("a Word panel stays open until what was typed is kept, and says why it is refused", async (t) => {
  const s = changedSentence(t);
  s.type(" Orchard ");
  const button = s.panel().querySelector(".button-primary");
  assert.deepEqual([s.says(s.name), s.saves[0].value, button.disabled], ["Name: Orchard, saving", "Orchard", true]);
  button.focus();
  s.saves[0].refuse("orchard is taken.");
  await s.settled();
  assert.deepEqual([s.says(s.name), said(s.panel()).words, button.disabled, s.why(), document.activeElement], ["Name: Acme", "Orchard is taken.", false, "", s.panel().querySelector("input")]);
  s.panel().dispatchEvent({ type: "submit", preventDefault() {} });
  s.saves[1].keep();
  await s.settled();
  assert.deepEqual([s.says(s.name), s.panel(), document.activeElement], ["Name: Orchard, saved", null, s.name]);
});

test("a value kept once its Word panel is closed leaves alone the menu that is open by then", async (t) => {
  const s = changedSentence(t);
  s.type("Orchard");
  s.panel().querySelector(".button-ghost").click();
  s.readers.click();
  const menu = document.body.querySelector(".menu");
  menu.focus();
  s.saves[0].keep();
  await s.settled();
  assert.deepEqual([s.says(s.name), menu.isConnected, document.activeElement], ["Name: Orchard, saved", true, menu]);
});

test("a Sentence says why a change to one of its words was refused, until it is told nothing", () => {
  const word = editableWord("Address", "acme", { code: true });
  const refusal = sentence("At ", word, ".").querySelector(".sentence-refusal");
  showRefusal(word, "It stays acme: orchard is taken.");
  assert.deepEqual([refusal.children.length, refusal.textContent], [2, "It stays acme: orchard is taken."]);
  showRefusal(word);
  assert.equal(refusal.children.length, 0);
});

test("the Sentence says why a change is refused whose Word panel was closed meanwhile", async (t) => {
  const s = changedSentence(t);
  s.type("Orchard");
  s.panel().querySelector(".button-ghost").click();
  s.saves[0].refuse("Orchard is taken.");
  await s.settled();
  assert.deepEqual([s.says(s.name), s.why()], ["Name: Acme", "Orchard is taken."]);
});

test("a Text area starts as its value, which is its default until its viewer types", () => {
  assert.equal(textArea({ value: "First." }).defaultValue, "First.");
  assert.equal(textArea({}).defaultValue, "");
});

test("a Field and a Text area in focus lose the veil that the pointer lays over them", () => {
  const veils = rulesOf(sourceOf("ui/forms.css")).filter(({ selectorText, declarations }) => selectorText.startsWith(":is(.field, .text-area)") && /--color-bg-veil\b/.test(declarations["background-image"]));
  assert.ok(veils.length);
  for (const { selectorText } of veils) assert.match(selectorText, /:not\([^)]*:focus-visible\b/);
});

test("a Field for a day says whether it is empty, as it is drawn and each time that changes", () => {
  const el = dateField({ value: "2026-12-28" });
  const empty = [el.getAttribute("data-empty")];
  for (const value of ["", "2027-01-01"]) {
    showValue(el, value);
    empty.push(el.getAttribute("data-empty"));
  }
  assert.deepEqual(empty, ["false", "true", "false"]);
});

test("a select picks its value among its choices, and those that take their place", () => {
  const el = select([["a", "A"], { label: "More", choices: [["b", "B"]] }], { value: "b" });
  const picked = () => el.querySelectorAll("option").filter((choice) => choice.selected).map((choice) => choice.getAttribute("value"));
  assert.deepEqual(picked(), ["b"]);
  showChoices(el, [["b", "B"], ["c", "C"]], "c");
  assert.deepEqual([el.textContent, picked()], ["BC", ["c"]]);
});

test("a Field for several choices says those picked, and opens them", () => {
  const field = pickField(() => [h("p", {}, "The choices")], { name: "Who reads it", size: "l" });
  showPicked(field, "", "Nobody yet");
  assert.equal(markupOf(field), `<div class="field-select"><button class="field field-l" type="button" aria-haspopup="dialog" aria-expanded="false" data-empty="true">Nobody yet</button><span class="icon" aria-hidden="true">…</span></div>`);
  document.body.replaceChildren(field);
  field.querySelector("button").click();
  assert.equal(document.querySelector(".popover").textContent.includes("The choices"), true);
  closeMenu();
  showPicked(field, "Job build of website", "Nobody yet");
  const { textContent, dataset } = field.querySelector("button");
  assert.deepEqual([textContent, dataset.empty], ["Job build of website", "false"]);
});

test("a Field whose choices are searched opens the search over the rows it finds", () => {
  const field = pickField(() => [searchField("Find a repository", () => {}), [h("button", { class: "menu-item" }, "web")]], { name: "Repository", searched: true });
  document.body.replaceChildren(field);
  const button = field.querySelector("button");
  assert.equal(button.getAttribute("aria-haspopup"), "dialog");
  button.click();
  const opened = document.querySelector(".menu");
  assert.deepEqual([opened.getAttribute("aria-label"), opened.classList.contains("menu-of-field"), !!opened.querySelector("input"), opened.querySelector(".menu-item").textContent], ["Repository", true, true, "web"]);
  closeMenu();
});

test("a Search field searches for its words, trimmed, each time they change, and for nothing once it is cleared", () => {
  const searched = [];
  const el = searchField("Find a repository", (words) => searched.push(words));
  const [, control, clear] = el.children;
  control.value = " web ";
  control.dispatchEvent(new Event("input"));
  clear.click();
  assert.deepEqual([searched, control.value], [["web", ""], ""]);
  control.value = "docs";
  clearSearch(el);
  assert.deepEqual([searched, control.value], [["web", "", ""], ""]);
});

test("a press on a Search field's icon, or on its x, goes to its words", () => {
  const [glyph, control, clear] = searchField("Find a repository", () => {}).children;
  let focusCount = 0;
  control.focus = () => focusCount++;
  for (const pressed of [glyph, clear]) pressed.click();
  assert.equal(focusCount, 2);
});

test("showValue has a control hold a value and tells of it, as typing does", () => {
  const control = textField({ name: "startLine" });
  const heard = [];
  h("form", { oninput: (e) => heard.push(e.target.value) }, control);
  showValue(control, 2);
  assert.deepEqual(heard, [2]);
});

// said is what el, a Form field, says under its controls, whether as an error, and which of its controls it marks.
const said = (el) => {
  const [line] = el.querySelectorAll(".form-field-help");
  return { words: line.textContent, error: line.className.includes("form-field-error"), marked: el.querySelectorAll("input").filter((control) => control.getAttribute("aria-invalid") === "true").map((control) => control.getAttribute("name")) };
};

test("showError puts an error in place of a Form field's help, until its control changes or showHelp", () => {
  const control = input({ name: "slug" });
  const el = formField("Slug", control, ["Its URL, ", h("code", {}, "acme/website"), null]);
  const help = { words: "Its URL, acme/website", error: false, marked: [] };
  showError(el, "website is taken. Pick another.");
  assert.deepEqual(said(el), { words: "website is taken. Pick another.", error: true, marked: ["slug"] });
  control.dispatchEvent(new Event("change", { bubbles: true }));
  assert.equal(said(el).error, true, "leaving the control changes nothing");
  control.dispatchEvent(new Event("input", { bubbles: true }));
  assert.deepEqual(said(el), help);
  showHelp(el, "site is free.");
  assert.deepEqual(said(el), { words: "site is free.", error: false, marked: [] });
  showError(el, "Couldn't check site.");
  showHelp(el);
  assert.deepEqual(said(el), { words: "site is free.", error: false, marked: [] });
});

// controlOf is a control that its form refuses for why, or takes when that is empty.
const controlOf = (name, why, attrs) => Object.assign(input({ name, ...attrs }), { validationMessage: why, validity: { valid: !why } });
const take = (control) => { control.validity = { valid: true }; };

// A change that leaves the form nothing to refuse ends an error, whichever control of the field it comes from.
for (const { name, change, ends } of [
  { name: "the refused control holds something else, which may be wrong too", change: ({ refused }) => showValue(refused, "a"), ends: true },
  { name: "another control is picked, which answers for the refused one", change: ({ refused, other }) => { take(refused); other.dispatchEvent(new Event("input", { bubbles: true })); }, ends: true },
  { name: "another control's page asks the refused one for nothing as it hears of its change", change: ({ refused, other }) => {
    other.addEventListener("change", () => take(refused));
    for (const type of ["input", "change"]) other.dispatchEvent(new Event(type, { bubbles: true }));
  }, ends: true },
  { name: "the refused control is taken away, and its page tells of a change", change: ({ refused, el }) => { refused.remove(); el.children[1].dispatchEvent(new Event("change", { bubbles: true })); }, ends: true },
  { name: "another control changes, and the refused one is still wrong", change: ({ other }) => showValue(other, "b"), ends: false },
]) {
  test("a Form field's error " + (ends ? "ends" : "stays") + " once " + name, () => {
    const [refused, other] = [controlOf("a", "Fill out this field."), controlOf("b", "")];
    const el = groupField("Header", h("div", {}, refused, other), "Up to four.");
    showError(el, "Fill out this field.", refused);
    change({ refused, other, el });
    assert.equal(said(el).error, !ends);
    assert.equal(refused.getAttribute("aria-invalid"), ends ? null : "true");
  });
}

test("what an error says describes the control it marks, beside what describes it already, until it ends", () => {
  const [plain, helped] = [controlOf("a", ""), controlOf("b", "", { "aria-describedby": "b-help" })];
  const el = groupField("Header", [plain, helped], "Up to four.");
  const lineID = el.querySelector(".form-field-help").getAttribute("id");
  const described = () => [plain, helped].map((control) => control.getAttribute("aria-describedby"));
  showError(el, "It is empty.", plain);
  assert.deepEqual(described(), [lineID, "b-help"]);
  showError(el, "It is empty.", helped);
  assert.deepEqual([described(), said(el).marked], [[null, "b-help " + lineID], ["b"]], "one control at a time");
  showHelp(el);
  assert.deepEqual(described(), [null, "b-help"]);
  const single = formField("Name", controlOf("c", ""));
  const own = () => single.querySelector("input").getAttribute("aria-describedby");
  const before = own();
  showError(single, "It is empty.");
  assert.equal(own(), before, "a control that its label names is described by the line all along");
  showHelp(single);
  assert.equal(own(), before);
});

// refuse has form refuse its controls in turn, as the browser does when it is sent, and answers which of them took the
// focus and how many of the browser's bubbles were left to show.
function refuse(form, fieldOf) {
  let focused = null, bubbleCount = form.elements.length;
  for (const control of form.elements.filter((c) => !c.validity.valid)) {
    control.focus = () => { focused = control.getAttribute("name"); };
    fieldOf(control).dispatchEvent({ type: "invalid", target: control, preventDefault: () => bubbleCount-- });
  }
  return { focused, bubbleCount };
}

test("a Form field says why its form refuses a control, and the first refused takes the focus", async (t) => {
  // control is a control that its form refuses for why, or takes when that is empty.
  const control = (name, title, why, patternMismatch = false) => Object.assign(input({ name }), { title, validationMessage: why, validity: { valid: !why, patternMismatch } });
  const cases = [
    { name: "the browser's words", controls: [control("a", "", "Fill out this field.")], want: { words: "Fill out this field.", error: true, marked: ["a"] }, focused: "a" },
    { name: "the control's title, where its pattern is broken", controls: [control("a", "Lower case letters.", "Match the requested format.", true)], want: { words: "Lower case letters.", error: true, marked: ["a"] }, focused: "a" },
    { name: "the browser's words, where another rule than the pattern is", controls: [control("a", "Lower case letters.", "Fill out this field.")], want: { words: "Fill out this field.", error: true, marked: ["a"] }, focused: "a" },
    { name: "of several controls, the first one refused", controls: [control("a", "", ""), control("b", "", "Fill out this field."), control("c", "", "Pick an item.")], want: { words: "Fill out this field.", error: true, marked: ["b"] }, focused: "b" },
  ];
  for (const { name, controls, want, focused } of cases) {
    await t.test(name, () => {
      const form = { elements: controls };
      controls.forEach((c) => { c.form = form; });
      const el = groupField("Header", controls, "Up to four.");
      const refusedCount = controls.filter((c) => !c.validity.valid).length;
      assert.deepEqual(refuse(form, () => el), { focused, bubbleCount: controls.length - refusedCount });
      assert.deepEqual(said(el), want);
    });
  }
  await t.test("in the second of two fields, which leaves the focus to the first", () => {
    const controls = [control("a", "", "Fill out this field."), control("b", "", "Pick an item.")];
    const form = { elements: controls };
    controls.forEach((c) => { c.form = form; });
    const fields = controls.map((c) => formField("Name", c));
    assert.deepEqual(refuse(form, (c) => fields[controls.indexOf(c)]), { focused: "a", bubbleCount: 0 });
    assert.deepEqual(fields.map((el) => said(el).words), ["Fill out this field.", "Pick an item."]);
  });
  await t.test("in a field within another, which alone says it", () => {
    const refused = control("a", "", "Fill out this field.");
    refused.form = { elements: [refused] };
    const outer = groupField("Pushes", formField("Branches", refused), "One a line.");
    assert.deepEqual(refuse(refused.form, () => outer), { focused: null, bubbleCount: 1 });
    assert.equal(outer.children.at(-1).textContent, "One a line.");
  });
});

test("pickedSwatch answers the colour picked since the Swatches were drawn", () => {
  const el = swatches("color", [["blue", "Blue", "info"], ["red", "Red", "danger"]], "red");
  const [blue, red] = el.querySelectorAll("input");
  assert.equal(pickedSwatch(el), "red");
  Object.assign(red, { checked: false });
  Object.assign(blue, { checked: true });
  assert.equal(pickedSwatch(el), "blue");
});
