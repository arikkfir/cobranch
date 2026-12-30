// What can't be undone, behind a dialog that asks for a name typed out before it does it: a repository's or an organization's
// deletion, and an archived branch's.

import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { formField, textField } from "./ui/forms.js";

// confirmByName opens a danger dialog titled title that says what goes (text), and whose action waits for name to be
// typed as it is before it calls submit (lib/dialog.js openDialog); placeholder, when given, shows in the empty field.
export function confirmByName({ title, text, name, placeholder, action, submit }) {
  const typedName = textField({ name: "confirm", required: true, autocomplete: "off", spellcheck: false, placeholder });
  const dialog = openDialog({ title, action, danger: true, body: [h("p", {}, text), formField("Type " + name + " to confirm", typedName)], submit });
  const confirm = dialog.querySelector('[type="submit"]');
  const check = () => { confirm.disabled = typedName.value.trim() !== name; };
  typedName.addEventListener("input", check);
  check();
}
