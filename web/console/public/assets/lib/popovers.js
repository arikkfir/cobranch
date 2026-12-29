// The popovers that open from an anchor: what a button opens (lib/menu.js), the @ menu (lib/mentionmenu.js), Go to
// file's list (lib/code.js) and the Principal card (lib/principal.js). They all lie outside the page, wherever they
// opened from, so this keeps which of them opened from the shell (the island, a phone's header and bar, the conversation pane): a
// page that follows its lists draws itself again behind those, since the draw leaves the shell as it is, and waits for
// any other to close (lib/live.js, lib/issuegroups.js).
//
// It imports nothing, so its tests run in Node (web/console/tests/live.test.js).

// pageParts are what a page draws into: its breadcrumbs, its heading and its content (lib/layout.js frame).
const pageParts = ".app-crumbs, .app-page-heading, main.page";

const shellPopovers = new WeakSet(); // the popovers that opened from the shell

// showPopover shows el as a popover (app-popover) that opens from anchor, over the page, or over the dialog that holds
// anchor: a modal dialog makes all that is outside it inert. Whether anchor is in the shell is asked now, since the
// page may draw it anew while its popover is open, as a filter's chip is by its editor. An anchor drawn away before
// that was the page's: a menu that closes for this one may redraw it.
export function showPopover(el, anchor) {
  if (anchor.isConnected && !anchor.closest(pageParts)) shellPopovers.add(el);
  el.classList.add("app-popover");
  (anchor.closest("dialog") || document.body).append(el);
}

// pageCovered is whether something is open that a draw of the page would pull its anchor or its data from under: a
// dialog, wherever it opened from, or a popover not known to be the shell's.
export const pageCovered = () => !!document.querySelector("dialog[open]") || [...document.querySelectorAll(".app-popover")].some((el) => !shellPopovers.has(el));
