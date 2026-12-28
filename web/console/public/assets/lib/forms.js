// The control of a form that ui/forms.css doesn't draw yet (components.css): Copy field.

import { h } from "./dom.js";
import { iconButton, setIcon } from "./ui/actions.js";
import { groupField } from "./ui/forms.js";

// copyField is a Copy field: value, read-only, with a button that copies it, under its label and over its help; where
// the clipboard refuses, the button selects the value instead, for the viewer to copy.
export function copyField(label, value, help) {
  const text = h("code", {}, value);
  const copy = iconButton("copy", "Copy", { onclick: () => navigator.clipboard.writeText(value).then(() => setIcon(copy, "check", "Copy", "Copied"))
      .catch(() => getSelection().selectAllChildren(text)) });
  return groupField(label, h("div", { class: "copy-field" }, text, copy), help);
}
