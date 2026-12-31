// The Console's keyboard shortcuts: which key each is, and how a button's title says it.

const mac = () => /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || "");

// withCommand is whether key event e is key held with ⌘ on a Mac, with Ctrl elsewhere, and with no other modifier, so that
// what Ctrl does in a field on a Mac stays as it is.
const withCommand = (e, key, onMac) => (e.key || "").toLowerCase() === key && e.metaKey === onMac && e.ctrlKey === !onMac && !e.altKey && !e.shiftKey;

// conversationKey is whether key event e is the conversation's shortcut: ⌘J on a Mac, Ctrl+J elsewhere.
export const conversationKey = (e, onMac = mac()) => withCommand(e, "j", onMac);

// conversationKeyName is the shortcut as a title says it, and conversationKeyARIA as aria-keyshortcuts names it.
export const conversationKeyName = (onMac = mac()) => (onMac ? "⌘J" : "Ctrl+J");
export const conversationKeyARIA = (onMac = mac()) => (onMac ? "Meta+J" : "Control+J");

// paletteKey is whether key event e is the palette's shortcut, ⌘K on a Mac and Ctrl+K elsewhere; paletteKeyName is it as a
// Key and a title say it, and paletteKeyARIA as aria-keyshortcuts names it.
export const paletteKey = (e, onMac = mac()) => withCommand(e, "k", onMac);
export const paletteKeyName = (onMac = mac()) => (onMac ? "⌘K" : "Ctrl+K");
export const paletteKeyARIA = (onMac = mac()) => (onMac ? "Meta+K" : "Control+K");

// focusComposer answers key event e when it is the conversation's shortcut on a Conversation page, where nothing opens or
// closes: it puts the focus in the composer of host, which holds the conversation.
export function focusComposer(e, host, onMac = mac()) {
  if (e.repeat || !conversationKey(e, onMac)) return;
  e.preventDefault();
  host.querySelector(".composer-text")?.focus();
}

// toggleConversation answers key event e when it is the conversation's shortcut, pressed once, on a page that
// shows toggle, one of the conversation's: it opens or closes host, which holds it, with setOpen, and closing from
// inside it hands the focus to the toggle, which stays on screen, unless setOpen gave it to something else. Any other
// event is left to the page and the browser.
export function toggleConversation(e, toggle, host, setOpen, onMac = mac()) {
  if (e.repeat || !conversationKey(e, onMac) || !toggle) return;
  e.preventDefault();
  const { ownerDocument } = host, isFocusIn = () => host.contains(ownerDocument.activeElement);
  const within = !host.hidden && isFocusIn();
  setOpen(host.hidden);
  if (within && (isFocusIn() || ownerDocument.activeElement === ownerDocument.body)) toggle.focus();
}

// focusField answers key event e when its key is a letter that a field of the page shown names as the way to it, in its
// aria-keyshortcuts (lib/ui/forms.js searchField): it puts the focus there. A letter that somebody types, or presses in a
// menu or a dialog, and one with a modifier stays what it is.
export function focusField(e) {
  if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || !/^[a-z]$/i.test(e.key || "")) return;
  if (e.target.closest?.("input, select, textarea, [contenteditable], [role=menu], [role=dialog], dialog")) return;
  const field = [...document.querySelectorAll("input[aria-keyshortcuts]")].find((el) => el.getAttribute("aria-keyshortcuts") === e.key.toUpperCase() && el.getClientRects().length);
  if (!field) return;
  e.preventDefault(); // or the field would hold the letter
  field.focus();
}

// leavePage answers key event e when it is Escape, pressed once, that nothing on the page takes: it calls leave, which answers
// whether it left anything. What is open takes the key before, a dialog as the browser closes it, and a field that somebody
// types in keeps it.
export function leavePage(e, leave) {
  if (e.key !== "Escape" || e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  if (e.target.closest?.("input:not([type=checkbox], [type=radio]), select, textarea, [contenteditable]") || document.querySelector("dialog[open]")) return;
  if (leave()) e.preventDefault();
}

// sendKey is whether key event e is the shortcut that sends a text area's form: ⌘Enter on a Mac, Ctrl+Enter elsewhere,
// and no other modifier. sendKeyName is it as a title says it, sendKeyGlyphs as a Key does, and sendKeyARIA as
// aria-keyshortcuts names it.
export const sendKey = (e, onMac = mac()) => e.key === "Enter" && e.metaKey === onMac && e.ctrlKey === !onMac && !e.altKey && !e.shiftKey;
export const sendKeyName = (onMac = mac()) => (onMac ? "⌘Enter" : "Ctrl+Enter");
export const sendKeyGlyphs = (onMac = mac()) => (onMac ? "⌘↵" : "Ctrl ↵");
export const sendKeyARIA = (onMac = mac()) => (onMac ? "Meta+Enter" : "Control+Enter");

// sendButton is the button that sends text area text's form, the one Enter in its fields would press: the form's first
// submit button, wherever it sits (a dialog's is in its footer), or null when it is in no form or one with none.
const sendButton = (text) => text.tagName === "TEXTAREA" && text.form ? [...text.form.elements].find((el) => el.type === "submit") || null : null;

// sendForm answers key event e when it is the send shortcut, pressed once, in a text area: it submits the form as its
// button would, the form's checks and its handler included. It does nothing while the button is disabled (the form is
// sending), when the text area is required and holds only blanks, or when the text area answered the key itself (the
// chat's composer sends on Enter).
export function sendForm(e, onMac = mac()) {
  if (e.defaultPrevented || e.repeat || e.isComposing || !sendKey(e, onMac)) return;
  const button = sendButton(e.target);
  if (!button || button.disabled || (e.target.required && !e.target.value.trim())) return;
  e.preventDefault();
  e.target.form.requestSubmit(button);
}

// hintSend has the button a text area's form sends with say the shortcut, in its title and aria-keyshortcuts, each time
// the text area takes the focus (focus event e), after the label the button has then; a button with a title of its own
// keeps it.
export function hintSend(e, onMac = mac()) {
  const button = sendButton(e.target);
  if (!button || (button.title && !button.hasAttribute("aria-keyshortcuts"))) return;
  button.title = button.textContent.trim() + " (" + sendKeyName(onMac) + ")";
  button.setAttribute("aria-keyshortcuts", sendKeyARIA(onMac));
}
