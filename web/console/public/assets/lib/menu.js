// The engine of what a button opens over the page and that goes away again: a Menu, a Popover, and what other families
// open the same way, such as a Word panel. It says where such a thing stands, what the keys do in it and what closes it;
// the builders say what it is and what it holds (lib/ui/overlay.js). One is open at a time.

import { showPopover } from "./popovers.js";

const gap = 4, edge = 8; // between what opens and what it opens from, and between it and the window's edges
const restTimeout = 100, leaveTimeout = 200; // how long a mouse rests on a button that opens on a hover, and how long after it left the menu stays

let open = null; // what is open now: { el, anchor, close, focusWithin, hovered }, anchor the button it stands by

// closeMenu closes what is open now, if anything.
export function closeMenu() {
  if (open) open.close();
}

// place puts el by box, 4 under it, or over it with align above, and on the other side where only that has the room; its
// start is at box's start, or its end at box's end with align end, within the window. It is at most as high as its room.
export function place(el, box, align = "start") {
  const { left, right, top, bottom } = box.getBoundingClientRect();
  const height = el.scrollHeight + el.offsetHeight - el.clientHeight;
  const rooms = { over: top - gap - edge, under: window.innerHeight - bottom - gap - edge };
  const [side, other] = align === "above" ? ["over", "under"] : ["under", "over"];
  const isOver = (height > rooms[side] && rooms[other] > rooms[side] ? other : side) === "over";
  const last = document.documentElement.clientWidth - edge - el.offsetWidth;
  Object.assign(el.style, { left: Math.round(Math.max(edge, Math.min(last, align === "end" ? right - el.offsetWidth : left))) + "px",
    top: isOver ? "auto" : Math.round(bottom + gap) + "px", bottom: isOver ? Math.round(window.innerHeight - top + gap) + "px" : "auto", maxHeight: Math.floor(isOver ? rooms.over : rooms.under) + "px" });
}

// rowsOf are what the arrows move through in el: the rows of a menu, those that are locked too, the values that a panel
// has checked, and the segments of a control in either.
const rowsOf = (el) => [...el.querySelectorAll("[role^=menuitem], [role=checkbox], .segment")];
const fields = "select, input, textarea";
const isMenu = (el) => el.getAttribute("role") === "menu";
// stopsOf are what Tab moves through in el, a panel.
const stopsOf = (el) => [...el.querySelectorAll("a[href], button, select, input, textarea")].filter((stop) => !stop.disabled && !stop.closest("[hidden]"));

// openOver opens el, a Menu or a panel, from anchor, a button, by which it stands (place), or by box and as wide as it,
// when given. focusOn is which of a menu's rows takes the focus, first or last, or none for one that opened under a
// resting mouse; a panel's first stop does. onClose hears it close, however it does, told whether Escape closed it.
export function openOver(el, anchor, { align = "start", box = null, focusOn = "first", onClose = null } = {}) {
  closeMenu();
  const listening = new AbortController();
  const listen = (target, type, heard) => target.addEventListener(type, heard, { capture: true, signal: listening.signal });
  const holds = (target) => el.contains(target) || shown.anchor.contains(target);
  const close = (escaped = false) => {
    if (open !== shown) return;
    open = null;
    listening.abort();
    el.remove();
    shown.anchor.setAttribute("aria-expanded", "false");
    onClose?.(escaped);
  };
  const leave = (escaped) => {
    const isFocusHere = holds(document.activeElement) || document.activeElement === document.body;
    close(escaped);
    if (isFocusHere) shown.anchor.focus({ preventScroll: true });
  };
  const focusWithin = (which) => ((isMenu(el) ? rowsOf(el).at(which === "last" ? -1 : 0) : null) ?? stopsOf(el)[0] ?? el).focus();
  const stand = () => {
    const by = box || shown.anchor;
    if (by.isConnected) place(el, by, align);
  };
  const shown = { el, anchor, close, focusWithin, stand, hovered: focusOn === "none" };

  if (box) el.style.width = box.offsetWidth + "px";
  showPopover(el, anchor);
  stand();
  open = shown;
  anchor.setAttribute("aria-expanded", "true");
  listen(document, "pointerdown", (e) => { if (!holds(e.target)) close(); });
  listen(document, "focusin", (e) => { if (!holds(e.target)) close(); });
  listen(document, "keydown", (e) => pressed(e, el, shown.anchor, leave));
  let leaving = 0;
  listen(document, "pointerover", (e) => {
    if (open.hovered && !holds(e.target) && !el.contains(document.activeElement)) leaving ||= setTimeout(close, leaveTimeout);
    else leaving = clearTimeout(leaving);
  });
  listen(window, "resize", stand);
  listen(window, "scroll", (e) => { if (!el.contains(e.target)) stand(); });
  // A row that acts, leads somewhere or is one choice closes its menu before it does what it is for, so that a dialog it
  // opens hands the focus back to the button. One of several choices leaves it open, and a locked one does nothing.
  listen(el, "click", (e) => {
    const row = e.target.closest("[role^=menuitem]");
    if (row?.getAttribute("aria-disabled") === "true") {
      e.preventDefault();
      e.stopPropagation();
    } else if (row && row.getAttribute("role") !== "menuitemcheckbox") leave();
  });
  if (focusOn !== "none") focusWithin(focusOn);
}

// handOver has what is open now, if anything, stand by next, and later hand it the focus, once a page drew next in place of
// the button that it opened from.
export function handOver(next) {
  if (!open) return;
  open.anchor.setAttribute("aria-expanded", "false");
  open.anchor = next;
  next.setAttribute("aria-expanded", "true");
  open.stand();
}

// pressed is what a key does while el is open from anchor. Escape closes it, and only it, and leave hands the focus back.
// In a menu the arrows, Home and End move between its rows, and Tab leaves it, as it leaves a panel past its last stop:
// from the button, so that the next stop is the one after it. A field keeps its keys.
function pressed(e, el, anchor, leave) {
  const at = document.activeElement;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    leave(true);
  } else if (!el.contains(at) && at !== anchor) return;
  else if (e.key === "Tab" && at !== anchor) {
    const all = isMenu(el) || el === at ? [at] : stopsOf(el);
    if (at !== (e.shiftKey ? all[0] : all.at(-1))) return;
    if (e.shiftKey) e.preventDefault();
    leave();
  } else if (!at.matches(fields)) {
    const rows = rowsOf(el), last = rows.length - 1, from = rows.indexOf(at);
    const to = { ArrowDown: from === last ? 0 : from + 1, ArrowUp: from <= 0 ? last : from - 1, Home: 0, End: last }[e.key];
    if (to === undefined || !rows.length) return;
    e.preventDefault();
    rows[to].focus();
  }
}

// toggleOver opens what build answers from anchor, or closes it when it is open from there. build may answer a promise of
// it, for one whose rows are read first, and nothing, for one that can't open.
export function toggleOver(anchor, build, options) {
  if (open?.anchor === anchor) return closeMenu();
  const show = (el) => { if (el && anchor.isConnected && open?.anchor !== anchor) openOver(el, anchor, options); };
  const built = build();
  if (built instanceof Promise) built.then(show);
  else show(built);
}

// opens makes anchor, a button, open what build answers (toggleOver): on a click, which Enter, Space and a touch are too,
// and on the arrows where it opens a menu. With hover, it also opens while a mouse rests on the button, without taking
// the focus, and closes once the mouse left them both; a click then keeps it open. A busy button opens nothing.
export function opens(anchor, build, { hover = false, ...options } = {}) {
  let resting = 0;
  const isOpen = () => open?.anchor === anchor;
  const toggle = (focusOn) => { if (anchor.getAttribute("aria-busy") !== "true") toggleOver(anchor, build, { ...options, focusOn }); };
  anchor.setAttribute("aria-expanded", "false");
  anchor.addEventListener("click", () => {
    clearTimeout(resting);
    if (!isOpen() || !open.hovered) return toggle("first");
    open.hovered = false;
    open.focusWithin("first");
  });
  anchor.addEventListener("keydown", (e) => {
    if (isOpen() || anchor.getAttribute("aria-haspopup") !== "menu" || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    e.preventDefault();
    toggle(e.key === "ArrowUp" ? "last" : "first");
  });
  if (!hover) return anchor;
  anchor.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") resting = setTimeout(() => { if (!open || (open.hovered && !isOpen())) toggle("none"); }, restTimeout); });
  anchor.addEventListener("pointerleave", () => clearTimeout(resting));
  return anchor;
}
