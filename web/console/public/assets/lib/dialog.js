// The dialogs a page opens: this opens the Dialog that lib/ui/overlay.js draws, runs what its action does, and takes it
// off the page once it closes. Escape, the x, Cancel and a press on the scrim close one, but not what shows a secret once.

import { h } from "./dom.js";
import { closeMenu } from "./menu.js";
import { showBusy, showReady } from "./ui/actions.js";
import { copyField } from "./ui/forms.js";
import { dialog, dialogNote } from "./ui/overlay.js";

// firstStops are where the focus starts in a dialog in which nothing asks for it: its first field, the first thing that it
// lists, the name of the first it is to list, or the first of its actions, which does nothing yet.
const firstStops = [".dialog-body :is(input, select, textarea):enabled", ".dialog-rows a", ".dialog-add input", ".dialog-actions > button"];

// showDialog shows el, a dialog, over the page, with the focus on what asks for it, else on the first of firstStops.
// What is open over the page closes, and the dialog does as Back or Forward takes its viewer to another page, unless only its button closes it, or isBusy answers that its action runs. It answers el,
// which fires close as it goes, and then leaves the page.
export function showDialog(el, isBusy = () => false) {
  closeMenu();
  const shown = new AbortController(), address = pageAddress();
  // A link to a fragment of the page fires popstate too, and leaves its reader where they are.
  if (el.getAttribute("closedby") !== "none") window.addEventListener("popstate", () => { if (pageAddress() !== address && !isBusy()) el.close(); }, { signal: shown.signal });
  el.addEventListener("close", () => {
    shown.abort();
    el.remove();
  });
  document.body.append(el);
  el.showModal();
  if (!el.querySelector("[autofocus]")) firstStops.map((stop) => el.querySelector(stop)).find(Boolean)?.focus();
  return el;
}

const pageAddress = () => location.pathname + location.search;

// dialogLink are the attributes of a link to href, the address that shows a dialog over a page of its own. Pressed, it has
// open show the dialog over this page instead, and leaves another tab to the browser.
export const dialogLink = (href, open) => ({ href, onclick: (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  open();
} });

// openDialog opens a dialog of the rest, as dialog takes it (lib/ui/overlay.js), whose action calls submit once its
// fields are valid, and whose second action, where it has one, calls it with true. It closes once submit's promise is
// kept. When that fails it stays, to try again, and says why over its body, unless the error is marked shown: a field then
// says what is wrong with it. question, where given, answers what the x, Escape and a press on the scrim ask before what
// was written goes, the title, the text and the button that ask takes, or nothing while there is nothing to lose. They do
// nothing while the action runs, and neither does Back.
export function openDialog({ submit, question, ...drawn }) {
  let isBusy = false;
  const leave = async () => {
    if (isBusy) return;
    const asked = question();
    let isLeft = !asked;
    if (asked) await ask(...asked, async () => { isLeft = true; });
    if (isLeft) el.close();
  };
  const { el, form, button, second, refusal } = dialog({ ...drawn, ...(question ? { leave } : {}) });
  const act = async (isSecond) => {
    const [pressed, waits] = isSecond ? [second, button] : [button, second];
    isBusy = true;
    showBusy(pressed);
    if (waits) waits.disabled = true;
    refusal.el.hidden = true;
    try {
      await submit(isSecond);
      el.close();
    } catch (err) {
      if (!err.shown) refusal.fail(err);
      showReady(pressed);
      if (waits) waits.disabled = false;
      isBusy = false;
    }
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    act(false);
  });
  second?.addEventListener("click", () => { if (form.reportValidity()) act(true); });
  return showDialog(el, () => isBusy);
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
