// What can't be undone, as a page offers it: a card whose button opens a dialog that asks for a name
// typed out before it does it. A repository's Danger zone and an archived branch's Delete for good draw theirs with
// these, and an organization's General opens the dialog from its foot.

import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { destructiveButton } from "./ui/actions.js";
import { card, listOf, listRow } from "./ui/containers.js";
import { formField, textField } from "./ui/forms.js";

// dangerCard is a card of one row: what its button, labelled action, does (title, over meta), and opens.
export const dangerCard = ({ title, meta, action, open }) => card({}, listOf(listRow({ title, meta, wrapped: true }, destructiveButton(action, { onclick: open }))));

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
