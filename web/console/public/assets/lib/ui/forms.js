// What a person fills in, as Figma's Components page draws it (ui/forms.css): a Field, for a text or a choice, and a
// Text area; a Form field, which names one, says what it is for and what is wrong with it; a Search field; a Checkbox,
// a Radio, a Switch, and the Option that says what one of them picks; and a Copy field, for a value to take away. Every
// page draws them here, so a change to their markup is one change. The attributes a builder takes are its control's
// own, such as name, checked or onchange, and class for what its page's layout says of it.

import { h } from "../dom.js";
import { icon } from "../icons.js";
import { iconButton, secondaryButton, setIcon } from "./actions.js";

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

// textField is a Field, for one line of text, or for a date or a number where its type says so. size is s, the height of
// the pages that still have today's layout, or l; code sets a value that is read as code, such as a key or a path.
export const textField = ({ size = "s", code, class: layoutClass, ...attrs } = {}) =>
  h("input", { class: classes("field", "field-" + size, code && "field-code", layoutClass), ...attrs });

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

// searchField is a Search field, which finds words in what its page shows, and stands on the page rather than on a card
// or a form: placeholder says what it finds, and search takes the words each time they change. Its x empties it.
export function searchField(placeholder, search, { size = "s", class: layoutClass, ...attrs } = {}) {
  const input = h("input", { type: "search", placeholder, "aria-label": placeholder, oninput: () => search(input.value.trim()), ...attrs });
  const el = h("div", { class: classes("search-field", "search-field-" + size, layoutClass) }, icon("search"), input,
    iconButton("x", "Clear", { size: 28, class: "search-field-clear", onclick: () => { clearSearch(el); input.focus(); } }));
  return el;
}

// clearSearch empties el, a Search field, and searches for nothing.
export function clearSearch(el) {
  const input = el.querySelector("input");
  input.value = "";
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

// copyField is a Copy field: value, which nobody changes here, and a button that copies it and says so for two seconds.
// Where the clipboard refuses, the button selects the value instead, for the viewer to copy. name says what the value
// is where no label does. size is l, for a secret shown once, or s, for an address in a menu. copied has it say so from
// the start, for as long as nobody presses it.
export function copyField(value, { size = "l", name, copied, class: layoutClass } = {}) {
  const text = h("code", { title: value }, value);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return getSelection().selectAllChildren(text);
    }
    say("check", "Copied");
    setTimeout(() => say("copy", "Copy"), 2000);
  };
  const button = size === "l" ? secondaryButton("Copy", { glyph: "copy", onclick: copy }) : iconButton("copy", "Copy", { onclick: copy });
  const say = (glyph, word) => (size === "l" ? button.replaceChildren(icon(glyph), word) : setIcon(button, glyph, word));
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

// controlIn is the control that el is or holds: a select stands in a box that draws its chevron.
const controlIn = (el) => (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) ? el : el.querySelector("input, select, textarea"));

const helps = new WeakMap(); // what each Form field's help says while no error has its place, and the line that shows it

// drawnField is a Form field of role, if any: name over content and over help. Where its form refuses a control that it
// holds, it says why in place of the browser's bubble: that control's title where the pattern of what it takes is
// broken, and the browser's own words otherwise. The first control the form refuses takes the focus. Of a field within
// another, that field alone says it.
function drawnField(name, content, help, { role, class: layoutClass }) {
  const line = h("div", { class: "form-field-help", "aria-live": "polite" }, help);
  const parts = [content].flat(Infinity).filter(Boolean).map((part) => (part.tagName === "SELECT" ? selectBox(part) : part));
  const el = h("div", { class: classes("form-field", layoutClass), role }, name, parts, line);
  helps.set(el, { help, line });
  el.addEventListener("invalid", (e) => {
    const { validity, title, validationMessage, form } = e.target;
    if (e.target.closest(".form-field") !== el) return;
    const refused = [...form.elements].filter((control) => !control.validity.valid);
    e.preventDefault();
    if (e.target === refused.find((control) => el.contains(control))) showError(el, (validity.patternMismatch && title) || validationMessage, e.target);
    if (e.target === refused[0]) e.target.focus();
  }, true);
  el.addEventListener("input", (e) => { if (e.target.getAttribute("aria-invalid")) showHelp(el); });
  return el;
}

// formField is a Form field for one control: label, which a press on takes to it, control, and help. A control may bring
// others that name themselves, such as the date that a select asks for: a list, the one that label names first.
export function formField(label, control, help, { class: layoutClass } = {}) {
  const named = identified(controlIn([control].flat()[0]));
  const el = drawnField(h("label", { class: "form-field-label", for: named.getAttribute("id") }, label), control, help, { class: layoutClass });
  names(named, "aria-describedby", helps.get(el).line);
  return el;
}

// groupField is a Form field for several controls, or for one that has a name of its own, such as a Segmented control:
// content under label, which names them all, and over help. role is group, or radiogroup where one of them is picked.
export function groupField(label, content, help, { role = "group", class: layoutClass } = {}) {
  const name = h("span", { class: "form-field-label" }, label);
  const el = drawnField(name, content, help, { role, class: layoutClass });
  names(el, "aria-labelledby", name);
  names(el, "aria-describedby", helps.get(el).line);
  return el;
}

// optionsField is a groupField for Options, which stand further apart than a control and its label do.
export const optionsField = (label, options, help, { class: layoutClass, ...attrs } = {}) =>
  groupField(label, options, help, { class: classes("form-field-options", layoutClass), ...attrs });

// showError has el, a Form field, say what is wrong with what control holds and what to do, until it changes.
export function showError(el, words, control = controlIn(el)) {
  const { line } = helps.get(el);
  control.setAttribute("aria-invalid", "true");
  line.className = "form-field-help form-field-error";
  line.replaceChildren(words);
}

// showHelp has el, a Form field, say that nothing is wrong, and help, or the help it had.
export function showHelp(el, help = helps.get(el).help) {
  const { line } = helps.get(el);
  helps.set(el, { help, line });
  el.querySelectorAll("input, select, textarea").forEach((control) => control.removeAttribute("aria-invalid"));
  line.className = "form-field-help";
  line.replaceChildren(...[help].flat(Infinity).filter(Boolean));
}
