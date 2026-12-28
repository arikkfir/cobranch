// The pieces of a form, as B's components draw them (components.css): a field's label, control and help (Input, Select,
// Textarea, Copy field), a checkbox beside its label, and the banner that says why it failed.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { banner } from "./ui/containers.js";

// field is a control with its label above it and its help under it.
export const field = (label, control, help) => h("label", { class: "field" }, h("span", { class: "field-label" }, label), control,
  help ? h("span", { class: "field-help" }, help) : null);

// input is an Input; selectBox puts a select in a Select, with its chevron; textarea is a Textarea.
export const input = (attrs) => h("input", { class: "input", ...attrs });
export const selectBox = (select) => h("div", { class: "select" }, select);
export const textarea = (attrs) => h("textarea", { class: "textarea", ...attrs });

// copyField is a Copy field: value, read-only, with a button that copies it, under its label and over its help; where
// the clipboard refuses, the button selects the value instead, for the viewer to copy.
export function copyField(label, value, help) {
  const text = h("code", {}, value);
  const copy = h("button", { class: "icon-btn icon-btn-ghost icon-btn-sm", type: "button", "aria-label": "Copy", title: "Copy",
    onclick: () => navigator.clipboard.writeText(value).then(() => { copy.replaceChildren(icon("check")); copy.title = "Copied"; })
      .catch(() => getSelection().selectAllChildren(text)) }, icon("copy"));
  return h("div", { class: "field" }, label ? h("span", { class: "field-label" }, label) : null, h("div", { class: "copy-field" }, text, copy),
    help ? h("span", { class: "field-help" }, help) : null);
}

// checkbox is a Checkbox, the box before its label.
export const checkbox = (box, label) => h("label", { class: "checkbox" }, box, label);

// radioOption is an Option: a radio of the group name, checked or not, its label, a line under it on what it means, and
// what it holds below that.
export const radioOption = (name, value, label, checked, helper, ...more) => h("div", { class: "option" },
  h("label", { class: "radio" }, h("input", { type: "radio", name, value, checked }), label),
  helper ? h("p", { class: "option-helper" }, helper) : null, ...more);

// failure is a danger banner, hidden until fail(err) shows what went wrong, which it then does until the page draws again;
// a warning instead for an error whose tone says so, such as a refusal that asks to confirm.
export function failure() {
  const el = banner("danger");
  el.hidden = true;
  return { el, fail: (err) => {
    const shown = banner(err.tone === "warning" ? "warning" : "danger", null, err.message);
    el.className = shown.className;
    el.setAttribute("role", shown.getAttribute("role"));
    el.replaceChildren(...shown.children);
    el.hidden = false;
  } };
}
