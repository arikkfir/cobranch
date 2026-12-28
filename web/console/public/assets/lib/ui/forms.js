// What a person fills in, as Figma's Components page draws it (ui/forms.css): a Checkbox, a Radio, a Switch, and the
// Option that says what one of them picks. Every page draws them here, so a change to their markup is one change. The
// attributes a builder takes are its control's own, such as name, checked or onchange, and class for what its page's
// layout says of it.

import { h } from "../dom.js";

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
