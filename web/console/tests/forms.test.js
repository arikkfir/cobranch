// Tests of what a person fills in (lib/ui/forms.js): the markup of a Form field, a Checkbox, a Radio, a Switch and an
// Option, and the name and the description that each gives to assistive technology; and what a Form field says of a
// control that is refused. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { checkbox, clearSearch, copyField, formField, groupField, option, optionsField, radio, searchField, select, selectBox, showChoices, showError, showHelp, switchControl, textArea, textField } from "../public/assets/lib/ui/forms.js";

// markupOf is el's markup with its IDs counted from 1, whatever was drawn before it, and its icons left out.
function markupOf(el) {
  const counted = [];
  return el.outerHTML.replace(/<svg.*?<\/svg>/g, "…").replace(/form-\d+/g, (id) => "form-" + ((counted.includes(id) ? counted : (counted.push(id), counted)).indexOf(id) + 1));
}

const input = (attrs) => h("input", attrs);

for (const { name, drawn, markup } of [
  { name: "a Field, which is as high as today's pages", drawn: textField({ name: "slug", required: true, value: "website" }), markup: `<input class="field field-s" name="slug" required="true" value="website"></input>` },
  { name: "a Field at L that holds code, of a type of its own", drawn: textField({ size: "l", code: true, type: "url", disabled: true, class: "mirror-url" }), markup: `<input class="field field-l field-code mirror-url" type="url" disabled></input>` },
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
  { name: "a Search field, which is as high as today's pages, and named by what it finds", drawn: searchField("Find a repository", () => {}, { value: "web", maxlength: 200, class: "repositories-search" }),
    markup: `<div class="search-field search-field-s repositories-search"><span class="icon" aria-hidden="true">…</span><input type="search" placeholder="Find a repository" aria-label="Find a repository" value="web" maxlength="200"></input>`
      + `<button class="icon-button icon-button-ghost icon-button-28 search-field-clear" type="button" aria-label="Clear" title="Clear"><span class="icon" aria-hidden="true">…</span></button></div>` },
  { name: "a Search field at M with a name of its own", drawn: searchField("Go to file", () => {}, { size: "m", "aria-label": "Go to a file", type: "text" }).children[1],
    markup: `<input type="text" placeholder="Go to file" aria-label="Go to a file"></input>` },
  { name: "a Checkbox", drawn: checkbox({ name: "shared", value: "yes" }), markup: `<input class="checkbox" type="checkbox" name="shared" value="yes"></input>` },
  { name: "a disabled Checkbox that its page lays out", drawn: checkbox({ class: "row-pick", disabled: true }), markup: `<input class="checkbox row-pick" type="checkbox" disabled></input>` },
  { name: "a Radio", drawn: radio({ name: "method", value: "squash", required: true }), markup: `<input class="radio" type="radio" name="method" value="squash" required="true"></input>` },
  { name: "a Switch, which says it is one", drawn: switchControl({ "aria-label": "Hide whitespace" }), markup: `<input class="switch" type="checkbox" role="switch" aria-label="Hide whitespace"></input>` },
  { name: "an Option", drawn: option(checkbox({ value: "owner" }), "Owner"), markup: `<label class="option"><input class="checkbox" type="checkbox" value="owner"></input><span>Owner</span></label>` },
  { name: "an Option with help, which describes its control and isn't in its name", drawn: option(radio({ name: "where", value: "all" }), "Everywhere", "Including what comes later."),
    markup: `<label class="option"><input class="radio" type="radio" name="where" value="all" aria-labelledby="form-1" aria-describedby="form-2"></input><span id="form-1">Everywhere</span><span class="option-help" id="form-2">Including what comes later.</span></label>` },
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

test("a Text area starts as its value, which is its default until its viewer types", () => {
  assert.equal(textArea({ value: "First." }).defaultValue, "First.");
  assert.equal(textArea({}).defaultValue, "");
});

test("a select picks its value among its choices, and those that take their place", () => {
  const el = select([["a", "A"], { label: "More", choices: [["b", "B"]] }], { value: "b" });
  const picked = () => el.querySelectorAll("option").filter((choice) => choice.selected).map((choice) => choice.getAttribute("value"));
  assert.deepEqual(picked(), ["b"]);
  showChoices(el, [["b", "B"], ["c", "C"]], "c");
  assert.deepEqual([el.textContent, picked()], ["BC", ["c"]]);
});

test("a Search field searches for its words, trimmed, each time they change, and for nothing once it is cleared", () => {
  const searched = [];
  const el = searchField("Find a repository", (words) => searched.push(words));
  const [, control, clear] = el.children;
  let focused = false;
  control.focus = () => { focused = true; };
  control.value = " web ";
  control.dispatchEvent(new Event("input"));
  clear.click();
  assert.deepEqual([searched, control.value, focused], [["web", ""], "", true]);
  control.value = "docs";
  clearSearch(el);
  assert.deepEqual([searched, control.value], [["web", "", ""], ""]);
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
  el.dispatchEvent({ type: "input", target: control });
  assert.deepEqual(said(el), help);
  showHelp(el, "site is free.");
  assert.deepEqual(said(el), { words: "site is free.", error: false, marked: [] });
  showError(el, "Couldn't check site.");
  showHelp(el);
  assert.deepEqual(said(el), { words: "site is free.", error: false, marked: [] });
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
