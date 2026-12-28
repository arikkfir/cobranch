// The popovers that open from an anchor: a button's menu (lib/menu.js), the @ menu (lib/mentionmenu.js) and the
// Principal card (lib/principal.js). They all lie outside the page, wherever they opened
// from, so this keeps which of them opened from the shell (the sidebar, the top bar, the conversation pane): a page
// that follows its lists draws itself again behind those, since the draw leaves the shell as it is, and waits for any
// other to close (lib/live.js, lib/issuegroups.js). Go to file's list (lib/code.js) opens without it, so it always
// holds the draw.
//
// It imports nothing, so its tests run in Node (web/console/tests/live.test.js).

// pageParts are what a page draws into: its heading and its content (lib/layout.js frame).
const pageParts = ".app-page-heading, main.page";

const shellPopovers = new WeakSet(); // the popovers that opened from the shell

// showPopover puts el, a popover (of class app-popover) that opens from anchor, in parent. Whether anchor is in the
// shell is asked now, since the page may draw it anew while its popover is open, as a filter's chip is by its editor.
// An anchor drawn away before that was the page's: a menu that closes for this one may redraw it.
export function showPopover(el, anchor, parent = document.body) {
  if (anchor.isConnected && !anchor.closest(pageParts)) shellPopovers.add(el);
  parent.append(el);
}

// pageCovered is whether something is open that a draw of the page would pull its anchor or its data from under: a
// dialog, wherever it opened from, or a popover not known to be the shell's.
export const pageCovered = () => !!document.querySelector("dialog[open]") || [...document.querySelectorAll(".app-popover")].some((el) => !shellPopovers.has(el));
