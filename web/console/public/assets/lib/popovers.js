// The popovers that open from an anchor: a button's menu (lib/menu.js), the @ menu (lib/mentionmenu.js), Go to file's
// list (lib/code.js) and the Principal card (lib/principal.js). They all lie outside the page, wherever they opened
// from, so this keeps which of them opened from the page: a page that follows its lists draws itself again only once
// those have closed (lib/live.js, lib/issuegroups.js). One of the shell's (the sidebar's, the top bar's, the
// conversation pane's) holds nothing back, since the draw leaves the shell as it is.
//
// It imports nothing, so its tests run in Node (web/console/tests/live.test.js).

// pageParts are what a page draws into: its heading and its content (lib/layout.js frame).
const pageParts = ".app-page-heading, main.page";

const pagePopovers = new WeakSet(); // the popovers that opened from the page

// showPopover puts el, a popover (of class app-popover) that opens from anchor, in parent. Whether anchor is in the
// page is asked now, since it may be drawn anew while its popover is open, as a filter's chip is by its editor.
export function showPopover(el, anchor, parent = document.body) {
  if (anchor.closest(pageParts)) pagePopovers.add(el);
  parent.append(el);
}

// pageCovered is whether something is open that a draw of the page would pull its anchor or its data from under: a
// dialog, or a popover that opened from the page.
export const pageCovered = () => !!document.querySelector("dialog[open]") || [...document.querySelectorAll(".app-popover")].some((el) => pagePopovers.has(el));
