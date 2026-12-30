// The dialogs a page opens: this opens the Dialog that lib/ui/overlay.js draws, runs what its action does, and takes it
// off the page once it closes. Escape, the x, Cancel and a press on the scrim close one, but not what shows a secret once.

import { h } from "./dom.js";
import { closeMenu } from "./menu.js";
import { showBusy, showReady } from "./ui/actions.js";
import { copyField } from "./ui/forms.js";
import { dialog, dialogNote } from "./ui/overlay.js";

// showDialog shows el, a dialog, over the page, with the focus on what asks for it, else on its first field, or on the
// first of its actions, which does nothing yet. What is open over the page closes. It answers el, which fires close as it
// goes, and then leaves the page.
export function showDialog(el) {
  closeMenu();
  el.addEventListener("close", () => el.remove());
  document.body.append(el);
  el.showModal();
  if (!el.querySelector("[autofocus]")) (el.querySelector(".dialog-body :is(input, select, textarea):enabled") ?? el.querySelector(".dialog-actions > button"))?.focus();
  return el;
}

// openDialog opens a dialog of the rest, as dialog takes it (lib/ui/overlay.js), whose action calls submit once its
// fields are valid. It closes once submit's promise is kept. When that fails it stays, to try again, and says why over
// its body, unless the error is marked shown: a field then says what is wrong with it.
export function openDialog({ submit, ...drawn }) {
  const { el, form, button, refusal } = dialog(drawn);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    showBusy(button);
    refusal.el.hidden = true;
    try {
      await submit();
      el.close();
    } catch (err) {
      if (!err.shown) refusal.fail(err);
      showReady(button);
    }
  });
  return showDialog(el);
}

// showOnce shows a secret that Cobranch never shows again: value, which name says what it is, to copy, under text, and over
// note where there is more to say. It stays until its reader says that they copied it, so nothing else closes it, and opens
// on Copy rather than on that.
export function showOnce({ title, text, value, name, note }) {
  const field = copyField(value, { name });
  field.querySelector("button").setAttribute("autofocus", "");
  return showDialog(dialog({ title, body: [h("p", {}, text), field, note ? dialogNote(note) : null], done: "I copied it" }).el);
}

// giveSecret opens a dialog of the rest, as openDialog takes it, whose action has give ask the API for something with a new
// secret. Then it shows that secret, as shownOf draws the API's answer for showOnce, over the page drawn again by refresh:
// also when the dialog was closed before the API answered, since nobody else ever sees it.
export function giveSecret({ give, shownOf, refresh, ...drawn }) {
  const asking = openDialog({ ...drawn, submit: async () => {
    const given = await give();
    asking.close();
    showOnce(shownOf(given));
    refresh().catch(() => {}); // the page follows what it lists, so a draw that fails here comes once the secret is copied
  } });
}

// ask asks title before a step that can't be undone, says in text what goes, and takes the step (act) once its button,
// named label, is pressed. It resolves once the dialog closes, done or cancelled.
export const ask = (title, text, label, act) => new Promise((resolve) => openDialog({ title, body: h("p", {}, text), action: label, danger: true, submit: act }).addEventListener("close", resolve));
