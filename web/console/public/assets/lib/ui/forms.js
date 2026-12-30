// What a person fills in, as Figma's Components page draws it (ui/forms.css): a Field, for a text, a date or a choice, and a
// Text area; a Form field, which names one, says what it is for and what is wrong with it; a Search field; a Checkbox,
// a Radio, a Switch, the Option that says what one of them picks, and Swatches; a Copy field, for a value to take away; and a
// Sentence, a setting read as words, whose Editable words open what changes them. Every page draws them here, so a
// change to their markup is one change. The attributes a builder takes are its control's own, such as name, checked or
// onchange, and class for what its page's layout says of it.

import { h } from "../dom.js";
import { capitalized } from "../format.js";
import { icon } from "../icons.js";
import { closeMenu, opens } from "../menu.js";
import { ghostButton, iconButton, primaryButton, secondaryButton, setIcon, showBusy, showReady } from "./actions.js";
import { choicesButton, menuButton, menuItem, popoverButton, searchMenu } from "./overlay.js";
import { key } from "./status.js";

// classes are the names that hold, those a condition leaves out aside.
const classes = (...names) => names.filter(Boolean).join(" ");

let idCount = 0; // numbers the parts that another part names, such as a control's help

// identified is el with an ID, its own or a new one, for another part to name.
function identified(el) {
  if (!el.getAttribute("id")) el.setAttribute("id", "form-" + ++idCount);
  return el;
}

// names has el named, or described, by part, as attribute says: aria-labelledby or aria-describedby.
const names = (el, attribute, part) => el.setAttribute(attribute, identified(part).getAttribute("id"));

// describes adds part to what describes el, if anything does.
function describes(el, part) {
  const partIDs = el.getAttribute("aria-describedby")?.split(" ") ?? [], id = identified(part).getAttribute("id");
  if (!partIDs.includes(id)) el.setAttribute("aria-describedby", [...partIDs, id].join(" "));
}

// textField is a Field, for one line of text, or for a number where its type says so. size is s, the height of the pages
// that still have today's layout, or l; code sets a value that is read as code, such as a key or a path.
export const textField = ({ size = "s", code, class: layoutClass, ...attrs } = {}) =>
  h("input", { class: classes("field", "field-" + size, code && "field-code", layoutClass), ...attrs });

// ledField is field, a textField in code, whose value goes on from lead, such as the address that a name ends. A long lead is
// cut, so that half of the Field is left for the value.
export function ledField(lead, field) {
  const el = h("div", { class: "field-led" }, h("span", { title: lead }, lead), field);
  el.style.setProperty("--lead-length", lead.length);
  return el;
}

// dateField is a Field for a day, which is typed or picked in the browser's calendar. It says itself whether it is empty,
// since a date has no placeholder that CSS could ask for.
export function dateField(attrs) {
  const el = textField({ type: "date", ...attrs });
  const showEmpty = () => el.setAttribute("data-empty", String(!el.value));
  el.addEventListener("input", showEmpty);
  showEmpty();
  return el;
}

// textArea is a Text area, for several lines, which start as value; its size and code are a Field's. A textarea takes
// that as its default, as an input takes its value attribute, so what differs from it is what the viewer typed.
export function textArea({ value, size = "s", code, class: layoutClass, ...attrs } = {}) {
  const el = h("textarea", { class: classes("text-area", "text-area-" + size, code && "text-area-code", layoutClass), ...attrs });
  el.defaultValue = value || "";
  return el;
}

// select is a Field, for one of choices, value once it is said and the first until then. A choice is its value and its
// words, or a label and the choices under it; one that is null, or a label over none, isn't offered.
export function select(choices, { value, size = "s", class: layoutClass, ...attrs } = {}) {
  const el = h("select", { class: classes("field", "field-" + size, layoutClass), ...attrs });
  showChoices(el, choices, value);
  return el;
}

// showChoices has el, a select, offer choices in place of those it had, and picks value, or the first.
export function showChoices(el, choices, value) {
  const optionsOf = (offered) => offered.filter(Boolean).map((choice) => (!choice.label ? h("option", { value: choice[0], selected: choice[0] === value }, choice[1])
    : choice.choices.length ? h("optgroup", { label: choice.label }, optionsOf(choice.choices)) : null));
  el.replaceChildren(...optionsOf(choices).filter(Boolean));
}

// selectBox is el, a select, under its chevron, for a page that places it beside others. A Form field that holds a
// select alone draws it so by itself.
export const selectBox = (el) => h("div", { class: "field-select" }, el, icon("chevron-down"));

// pickField is a Field for any of several choices: what content answers, where they are picked, opens under it as wide as it,
// in a Popover that name names. With searched, that is a Search field and the rows it finds, in a Menu (searchMenu).
// showPicked has it say words, those picked, or, with none, empty.
export function pickField(content, { name, size = "s", searched = false, class: layoutClass, ...attrs } = {}) {
  const el = h("button", { class: classes("field", "field-" + size, layoutClass), type: "button", ...attrs }), opening = { box: el, maxHeight: 280 };
  if (!searched) return selectBox(popoverButton(el, content, { name, ...opening }));
  el.setAttribute("aria-haspopup", "dialog");
  return selectBox(opens(el, () => searchMenu(name, ...content(), { isOfField: true }), opening));
}
export function showPicked(field, words, empty) {
  const el = field.querySelector("button");
  el.setAttribute("data-empty", String(!words));
  el.replaceChildren(words || empty);
}

// searchField is a Search field, which finds words in what its page shows, and stands on the page or in the header of a
// Settings card, rather than in a form: placeholder says what it finds, and search takes the words each time they change. Its x empties it, and a
// press anywhere on it, as on its icon, goes to the words. shortcut, a letter, is the key that goes there from anywhere on
// the page (lib/shortcuts.js focusField), which it shows while it is empty.
export function searchField(placeholder, search, { size = "s", shortcut, class: layoutClass, ...attrs } = {}) {
  const input = h("input", { type: "search", placeholder, "aria-label": placeholder, "aria-keyshortcuts": shortcut, oninput: () => search(input.value.trim()), ...attrs });
  const el = h("div", { class: classes("search-field", "search-field-" + size, layoutClass), onclick: () => input.focus() }, icon("search"), input,
    iconButton("x", "Clear", { size: 28, class: "search-field-clear", onclick: () => clearSearch(el) }), shortcut ? key(shortcut, { class: "search-field-key", "aria-hidden": "true" }) : null);
  return el;
}

// clearSearch empties el, a Search field, and searches for nothing.
export const clearSearch = (el) => showValue(el.querySelector("input"), "");

// showValue has control hold value, and tells whoever listens to it, as typing it does.
export function showValue(control, value) {
  control.value = value;
  control.dispatchEvent(new Event("input", { bubbles: true }));
}

// copying is what the press of a Copy button does: it copies value, and has the button say so for two seconds with say,
// which gives it an icon and a word. Where the clipboard refuses, it selects shown, the element that shows the value,
// for the viewer to copy.
const copying = (value, shown, say) => async () => {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    return getSelection().selectAllChildren(shown);
  }
  say("check", "Copied");
  setTimeout(() => say("copy", "Copy"), 2000);
};

// copyButton is a Button that copies value, which the element shown shows above it, such as a few lines of commands.
export function copyButton(value, shown) {
  const button = secondaryButton("Copy", { glyph: "copy", onclick: copying(value, shown, (glyph, word) => button.replaceChildren(icon(glyph), word)) });
  return button;
}

// copyField is a Copy field: value, which nobody changes here, and a button that copies it. name says what the value
// is where no label does. size is l, for a secret shown once, or s, for an address in a menu. copied has it say that it
// copied from the start, for as long as nobody presses it.
export function copyField(value, { size = "l", name, copied, class: layoutClass } = {}) {
  const text = h("code", { title: value }, value);
  const say = (glyph, word) => (size === "l" ? button.replaceChildren(icon(glyph), word) : setIcon(button, glyph, word));
  const button = size === "l" ? copyButton(value, text) : iconButton("copy", "Copy", { onclick: copying(value, text, say) });
  if (copied) say("check", "Copied");
  return h("div", { class: classes("copy-field", "copy-field-" + size, layoutClass), role: name ? "group" : null, "aria-label": name }, text, button);
}

// box builds what is on or off, by its type and role: a checkbox and a switch by itself, a radio as one of its name's.
const box = (component, type, role) => ({ class: layoutClass, ...attrs } = {}) => h("input", { class: classes(component, layoutClass), type, role, ...attrs });

// checkbox is a Checkbox, any number of a list on, such as a role's permissions or the files one has viewed; radio is a
// Radio, one of its name's on; switchControl is a Switch, one thing on or off, which acts at once.
export const checkbox = box("checkbox", "checkbox");
export const radio = box("radio", "radio");
export const switchControl = box("switch", "checkbox", "switch");

// option is an Option: control, a checkbox, a radio or a switch, beside words, on what it picks, and over help, on what
// that means, if any. A press on the words presses the control. They alone name it, and the help describes it.
export function option(control, words, help, { class: layoutClass } = {}) {
  const name = h("span", {}, words);
  const line = help ? h("span", { class: "option-help" }, help) : null;
  if (line) {
    names(control, "aria-labelledby", name);
    names(control, "aria-describedby", line);
  }
  return h("label", { class: classes("option", layoutClass) }, control, name, line);
}

// swatches are a Swatch for each of colors, a value, its name and its tone: a Radio that shows the colour alone, so its
// tooltip names it. name is the group's, and value the one picked. pickedSwatch answers the value picked since.
export const swatches = (name, colors, value, { class: layoutClass, ...attrs } = {}) => h("div", { class: classes("swatches", layoutClass), ...attrs },
  colors.map(([color, words, tone]) => h("label", { class: "swatch swatch-" + tone, title: words }, h("input", { type: "radio", name, value: color, checked: color === value, "aria-label": words }))));
export const pickedSwatch = (el) => el.querySelector("input:checked").value;

// controlIn is the control that el is or holds: a select stands in a box that draws its chevron.
const controlIn = (el) => (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) ? el : el.querySelector("input, select, textarea"));

// said is what each Form field says: help, line, which shows it, and refused, the control whose error has its place, with
// describedBy, the IDs of what describes that control besides.
const said = new WeakMap();

// drawnField is a Form field of role, if any: name over content and over help. Where its form refuses a control that it
// holds, it says why in place of the browser's bubble: that control's title where the pattern of what it takes is
// broken, and the browser's own words otherwise. The first control the form refuses takes the focus. Of a field within
// another, that field alone says it. The error ends once that control holds something else, or once another change
// leaves nothing to refuse, such as the second radio of a group that is picked, or a control that is taken away.
function drawnField(name, content, help, { role, class: layoutClass }) {
  const line = h("div", { class: "form-field-help", "aria-live": "polite" }, help);
  const parts = [content].flat(Infinity).filter(Boolean).map((part) => (part.tagName === "SELECT" ? selectBox(part) : part));
  const el = h("div", { class: classes("form-field", layoutClass), role }, name, parts, line);
  said.set(el, { help, line, refused: null });
  el.addEventListener("invalid", (e) => {
    const { validity, title, validationMessage, form } = e.target;
    if (e.target.closest(".form-field") !== el) return;
    const refused = [...form.elements].filter((control) => !control.validity.valid);
    e.preventDefault();
    if (e.target === refused.find((control) => el.contains(control))) showError(el, (validity.patternMismatch && title) || validationMessage, e.target);
    if (e.target === refused[0]) e.target.focus();
  }, true);
  // The refused control's own change event tells only that its viewer left it, maybe since it was refused.
  const settle = ({ type, target }) => {
    const { refused } = said.get(el);
    if (refused && (target === refused ? type === "input" : !el.contains(refused) || refused.validity.valid)) showHelp(el);
  };
  el.addEventListener("input", settle);
  el.addEventListener("change", settle);
  return el;
}

// formField is a Form field for one control: label, which a press on takes to it, control, and help. A control may bring
// others that name themselves, such as the date that a select asks for: a list, the one that label names first. One that
// stands under what it is for, with no label over it, names itself.
export function formField(label, control, help, { class: layoutClass } = {}) {
  const named = identified(controlIn([control].flat()[0]));
  const el = drawnField(label ? h("label", { class: "form-field-label", for: named.getAttribute("id") }, label) : null, control, help, { class: layoutClass });
  names(named, "aria-describedby", said.get(el).line);
  return el;
}

// groupField is a Form field for several controls, or for one that has a name of its own, such as a Segmented control:
// content under label, which names them all, and over help. role is group, or radiogroup where one of them is picked.
export function groupField(label, content, help, { role = "group", class: layoutClass } = {}) {
  const name = h("span", { class: "form-field-label" }, label);
  const el = drawnField(name, content, help, { role, class: layoutClass });
  names(el, "aria-labelledby", name);
  names(el, "aria-describedby", said.get(el).line);
  return el;
}

// optionsField is a groupField for Options, which stand further apart than a control and its label do.
export const optionsField = (label, options, help, { class: layoutClass, ...attrs } = {}) =>
  groupField(label, options, help, { class: classes("form-field-options", layoutClass), ...attrs });

// fieldRow is Form fields side by side, or one under the other where they have no room, over help on them all, if any, which
// may change as what they hold does. The help describes what each field's own does: a groupField, or another's control.
export function fieldRow(fields, help) {
  const line = help ? h("p", { class: "form-field-help", "aria-live": "polite" }, help) : null;
  if (line) for (const field of fields) describes(field.getAttribute("role") ? field : controlIn(field), line);
  return h("div", { class: "form-row" }, fields, line);
}

// showError has el, a Form field, say what is wrong with what control holds and what to do, until it changes. The words
// describe that control, beside what else does.
export function showError(el, words, control = controlIn(el)) {
  const { line } = said.get(el);
  clearRefusal(el);
  const describedBy = control.getAttribute("aria-describedby");
  describes(control, line);
  control.setAttribute("aria-invalid", "true");
  Object.assign(said.get(el), { refused: control, describedBy });
  line.className = "form-field-help form-field-error";
  line.replaceChildren(words);
}

// showHelp has el, a Form field, say that nothing is wrong, and help, or the help it had.
export function showHelp(el, help = said.get(el).help) {
  const { line } = said.get(el);
  clearRefusal(el);
  said.get(el).help = help;
  line.className = "form-field-help";
  line.replaceChildren(...[help].flat(Infinity).filter(Boolean));
}

// clearRefusal takes from the control that el, a Form field, says an error of, if any, what showError gave it.
function clearRefusal(el) {
  const { refused, describedBy } = said.get(el);
  if (!refused) return;
  refused.removeAttribute("aria-invalid");
  if (describedBy) refused.setAttribute("aria-describedby", describedBy);
  else refused.removeAttribute("aria-describedby");
  said.get(el).refused = null;
}

// sentences are the Sentences of one part of the settings, one under the other, at the width they read well in.
export const sentences = (...list) => h("div", { class: "sentences" }, list);

// sentence is a Sentence: a setting read as words, of strings and Editable words, over a line that says why a change to
// one of them was refused, until the next.
export const sentence = (...content) => h("div", { class: "sentence" }, h("p", { class: "sentence-words" }, joined(content.flat(Infinity))), h("p", { class: "sentence-refusal", role: "alert" }));

// joined is parts with the comma or the full stop that follows an Editable word in the word's button, after its words: a line
// may end after a button, whatever comes next, and one whose words take several lines is as wide as the Sentence.
const joined = (parts) => parts.map((part, i) => {
  const word = parts[i - 1], sign = typeof part === "string" && word?.tagName === "BUTTON" ? part.match(/^[.,:]/)?.[0] : null;
  if (!sign) return part;
  word.firstElementChild.after(h("span", { class: "editable-word-sign" }, sign));
  return part.slice(1);
});

// showRefusal has the Sentence that holds el, an Editable word, say why a change to it was refused, or nothing.
export const showRefusal = (el, why) => el.closest(".sentence")?.querySelector(".sentence-refusal").replaceChildren(...(why ? [icon("circle-alert"), h("span", {}, why)] : []));

// editableWord is an Editable word: words, a value in a Sentence, which a press opens to change. name says which
// setting it is, for assistive technology. What it opens is one of these:
//   choices, one of a few, each its value and its words: a menu of them. asks, given the one picked and what saves it, opens a
//     dialog that asks first, where it answers one: the word changes only once that saves it;
//   picks, any of a few, each its id, its name, whether it is checked and maybe its title: a menu that takes several, whose
//     value is the IDs of those checked. With keepOne the last one stays, and why says so;
//   field, for what is typed: a Word panel of the Form field that field builds, given the value;
//   opens, which is given the word, for one that a dialog of the page changes.
// value is what the words stand for, and wordsOf the words for a value, where the two aren't the same. save takes the
// value picked or typed, then for picks those added and those removed, and answers once it is kept. The word shows what it
// will be meanwhile, and then a check for two seconds, or goes back to what it was, or to the value that the refusal
// holds, which somebody else gave it meanwhile (lib/settingvalues.js). A refusal whose isKept is false holds one that stands
// though it wasn't kept: picking it again tries again. Without save or opens, for who may not change it, it
// is plain. code sets it as code, and state, saving or saved, is what it starts in, if anything.
export function editableWord(name, words, { choices, asks, picks, keepOne, why, field, opens, save, code, state, class: layoutClass,
  value = picks ? picks.filter((one) => one.checked).map((one) => one.id) : choices?.find((choice) => choice[1] === words)?.[0] ?? words, wordsOf = (one) => choices?.find((choice) => choice[0] === one)?.[1] ?? one } = {}) {
  const look = { class: classes("editable-word", code && "editable-word-code", layoutClass) };
  if (!save && !opens) return h("span", look, words);
  const text = h("span");
  const show = (said, shown) => {
    el.setAttribute("aria-label", name + ": " + said + (shown ? ", " + shown : ""));
    el.setAttribute("aria-busy", String(shown === "saving"));
    text.textContent = said;
    el.querySelector(".icon")?.remove();
    if (shown) el.append(icon(shown === "saving" ? "loader-circle" : "check"));
  };
  const several = picks?.map((one) => ({ ...one }));
  const hold = (held) => {
    [value, words] = [held, wordsOf(held)];
    several?.forEach((one) => { one.checked = held.includes(one.id); });
  };
  // The check of a change ends two seconds after it, unless a later change has drawn the word since.
  let changeCount = 0, isKept = true;
  const change = async (next, ...parts) => {
    const count = ++changeCount;
    showRefusal(el);
    show(wordsOf(next), "saving");
    try {
      await save(next, ...parts);
    } catch (err) {
      isKept = err.isKept ?? true;
      if (Object.hasOwn(err, "value")) hold(err.value);
      show(words);
      throw err;
    }
    isKept = true;
    hold(next);
    show(words, "saved");
    setTimeout(() => { if (count === changeCount) show(words); }, 2000);
  };
  const refuse = (err) => showRefusal(el, capitalized(err.message));
  const close = () => { closeMenu(); el.focus(); };
  const choose = (one) => { if ((one !== value || !isKept) && !asks?.(one, () => change(one))) change(one).catch(refuse); };
  const items = () => choices.map(([one, said]) => menuItem(said, { checked: one === value, onclick: () => choose(one) }));
  const pickSeveral = (added, removed, picked) => change(picked.map((one) => one.id), added, removed).catch(refuse);
  // A panel that was closed before its change was refused can't say why, so the Sentence does.
  const panel = () => {
    const form = wordPanel(field(value), (typed) => (typed === value ? null : change(typed).catch((err) => { if (!form.isConnected) refuse(err); throw err; })), close);
    return form;
  };
  const el = h("button", { ...look, type: "button" }, text);
  show(words, state);
  if (opens) {
    el.setAttribute("aria-haspopup", "dialog");
    el.addEventListener("click", () => opens(el));
    return el;
  }
  return choices ? menuButton(el, items, { name }) : several ? choicesButton(el, several, pickSeveral, { keepOne, why, name }) : popoverButton(el, panel, { name });
}

// wordPanel is a Word panel, what an Editable word opens in a Popover when its value is typed: field, a Form field, over Cancel and
// Save. save takes the value, and answers once it is kept; close closes the panel then. Until then it stays open, and
// field says why the value is refused.
export function wordPanel(field, save, close) {
  const button = primaryButton("Save", { size: "m", type: "submit" });
  const submit = async (e) => {
    e.preventDefault();
    const control = controlIn(field);
    showBusy(button);
    try {
      await save(control.value.trim());
      if (el.isConnected) close();
    } catch (err) {
      showReady(button);
      showError(field, capitalized(err.message));
      control.focus();
    }
  };
  const el = h("form", { class: "word-panel", onsubmit: submit }, field, h("div", { class: "word-panel-actions" }, ghostButton("Cancel", { size: "m", onclick: close }), button));
  return el;
}
