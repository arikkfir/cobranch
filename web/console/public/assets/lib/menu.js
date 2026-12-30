// The engine of what a button opens over the page and that goes away again: a Menu, a Popover, and what other families
// open the same way, such as a Word panel. It says where such a thing stands, what the keys do in it and what closes it;
// the builders say what it is and what it holds (lib/ui/overlay.js). One is open at a time.

import { h } from "./dom.js";
import { showPopover } from "./popovers.js";

const edge = 8; // between what opens and the window's edges
const restTimeout = 100, leaveTimeout = 200; // how long a mouse rests on a button that opens on a hover, and how long after it left the menu stays

let open = null; // what is open now: { el, anchor, close, focusWithin, stand, hovered, redraw }, anchor the button or the link it stands by, hovered while a hover alone holds it open

// askCount counts what the viewer asked for: that something opens, stays open or closes, a dialog, another page. The last
// one wins over a press whose rows are still read (toggleOver). A mouse that rests on a button or leaves it asks nothing.
let askCount = 0;

// closeMenu closes what is open now, if anything, for what the viewer asked for since: whatever covers the page or takes
// its place calls it, open menu or not.
export function closeMenu() {
  askCount++;
  open?.close();
}

// closeMenuIn closes what is open where it opened from in holder, which is about to go. The focus in it goes back to what
// it opened from, so that whoever takes holder away can hand it on.
export function closeMenuIn(holder) {
  if (!open || !holder.contains(open.anchor)) return;
  const { el, anchor, close } = open, isFocusIn = el.contains(document.activeElement);
  close();
  if (isFocusIn) anchor.focus({ preventScroll: true });
}

// place puts el by box, gap under it, or over it with align above, and on the other side where only that has the room;
// its start is at box's start, or with align end its end at box's end, or center its middle at box's middle, within the
// window. It is at most as high as its room, and as maxHeight.
export function place(el, box, align = "start", { gap = 4, maxHeight = Infinity } = {}) {
  const { left, right, top, bottom } = box.getBoundingClientRect();
  const height = Math.min(maxHeight, el.scrollHeight + el.offsetHeight - el.clientHeight);
  const rooms = { over: top - gap - edge, under: window.innerHeight - bottom - gap - edge };
  const [side, other] = align === "above" ? ["over", "under"] : ["under", "over"];
  const isOver = (height > rooms[side] && rooms[other] > rooms[side] ? other : side) === "over";
  const start = { center: (left + right - el.offsetWidth) / 2, end: right - el.offsetWidth }[align] ?? left;
  const last = document.documentElement.clientWidth - edge - el.offsetWidth;
  Object.assign(el.style, { left: Math.round(Math.max(edge, Math.min(last, start))) + "px",
    top: isOver ? "auto" : Math.round(bottom + gap) + "px", bottom: isOver ? Math.round(window.innerHeight - top + gap) + "px" : "auto",
    maxHeight: Math.floor(Math.min(maxHeight, isOver ? rooms.over : rooms.under)) + "px" });
}

// span has bridge fill what is between el and box, as wide as the two together.
function span(bridge, el, box) {
  const ends = [el, box].map((one) => one.getBoundingClientRect());
  const left = Math.min(...ends.map((end) => end.left)), top = Math.min(...ends.map((end) => end.bottom));
  Object.assign(bridge.style, { left: left + "px", top: top + "px", width: Math.max(...ends.map((end) => end.right)) - left + "px", height: Math.max(...ends.map((end) => end.top)) - top + "px" });
}

// rowsOf are what the arrows move through in el: the rows of a menu, those that are locked too, the values that a panel
// has checked, and the segments of a control in either.
const rowsOf = (el) => [...el.querySelectorAll("[role^=menuitem], [role=checkbox], .segment")];
const fields = "select, input, textarea";
const isMenu = (el) => el.getAttribute("role") === "menu";
// stopsOf are what Tab moves through in el, a panel.
const stopsOf = (el) => [...el.querySelectorAll("a[href], button, select, input, textarea")].filter((stop) => !stop.disabled && !stop.closest("[hidden]"));

// openOver opens el, a Menu or a panel, from anchor, a button, by which it stands (place, whose options the rest are), or
// by box and as wide as it, when given. focusOn is which of a menu's rows takes the focus, first, which is the chosen one
// where the menu says which that is, or last, itself for the menu, where a key goes to a row before one can press it, or
// none for one that opened under a resting mouse; a panel's first stop does. A menu longer than its room opens at its
// chosen row. heir is what the focus goes to from it, in anchor's stead, as a form's field that sending it opened el from,
// in which whoever writes on goes on. onClose hears it close, however it does, told whether Escape closed it.
export function openOver(el, anchor, { align = "start", box = null, focusOn = "first", heir = anchor, onClose = null, ...room } = {}) {
  open?.close();
  const listening = new AbortController();
  const listen = (target, type, heard) => target.addEventListener(type, heard, { capture: true, signal: listening.signal });
  // What the mouse crosses, unseen, from anchor to a menu that opened as it rested there, which would close meanwhile.
  const bridge = focusOn === "none" ? h("div", { class: "app-popover-bridge" }) : null;
  const holds = (target) => [el, shown.anchor, bridge].some((held) => held?.contains(target));
  const close = (escaped = false) => {
    if (open !== shown) return;
    open = null;
    listening.abort();
    el.remove();
    bridge?.remove();
    shown.anchor.setAttribute("aria-expanded", "false");
    onClose?.(escaped);
  };
  const leave = (escaped) => {
    const isFocusHere = holds(document.activeElement) || document.activeElement === document.body;
    askCount++;
    close(escaped);
    if (isFocusHere) (heir === anchor ? shown.anchor : heir).focus({ preventScroll: true });
  };
  const chosen = isMenu(el) ? el.querySelector('[aria-current], [role=menuitemradio][aria-checked="true"]') : null;
  const focusWithin = (which) => {
    if (which === "itself") return el.focus();
    const row = isMenu(el) ? (which === "last" ? rowsOf(el).at(-1) : chosen ?? rowsOf(el)[0]) : null;
    (row ?? stopsOf(el)[0] ?? el).focus({ preventScroll: Boolean(chosen) && row === chosen }); // the chosen one shows already
  };
  const stand = () => {
    const by = box || shown.anchor;
    if (!by.isConnected) return;
    place(el, by, align, room);
    if (bridge?.isConnected) span(bridge, el, by);
  };
  const shown = { el, anchor, close, focusWithin, stand, hovered: focusOn === "none" };

  if (box) el.style.width = box.offsetWidth + "px";
  showPopover(el, anchor);
  if (bridge) el.before(bridge);
  stand();
  if (chosen) el.scrollTop = chosen.offsetTop - (el.clientHeight - chosen.offsetHeight) / 2;
  open = shown;
  anchor.setAttribute("aria-expanded", "true");
  listen(document, "pointerdown", (e) => { if (!holds(e.target)) closeMenu(); });
  listen(document, "focusin", (e) => {
    if (!holds(e.target)) {
      if (!shown.hovered) close(); // the mouse alone holds one that it opened, wherever the focus goes, as to a page that shows
    } else if (el.contains(e.target)) {
      if (shown.hovered) askCount++;
      shown.hovered = false; // its viewer is in it now, and no mouse closes it
      bridge?.remove(); // nor crosses to it, and what lies under the bridge is the page's again
    }
  });
  listen(document, "keydown", (e) => {
    if (heir !== anchor && writes(e) && el.contains(document.activeElement)) leave(); // before the key writes, so that it does in heir
    else pressed(e, el, shown.anchor, leave);
  });
  let leaving = 0;
  listen(document, "pointerover", (e) => {
    if (open.hovered && !holds(e.target)) leaving ||= setTimeout(() => { if (shown.hovered) close(); }, leaveTimeout);
    else leaving = clearTimeout(leaving);
  });
  listen(window, "resize", () => {
    const by = box || shown.anchor;
    if (by.isConnected && !by.getClientRects().length) close(); // the new width hides what it opened from, as the island on a phone
    else stand();
  });
  listen(window, "scroll", (e) => { if (!el.contains(e.target)) stand(); });
  // A row that acts, leads somewhere or is one choice closes its menu before it does what it is for, so that a dialog it
  // opens hands the focus back to the button. One of several choices leaves it open, as does one that says so, and a
  // locked one does nothing.
  listen(el, "click", (e) => {
    const row = e.target.closest("[role^=menuitem]");
    if (row?.getAttribute("aria-disabled") === "true") {
      e.preventDefault();
      e.stopPropagation();
    } else if (row && !row.matches("[role=menuitemcheckbox], [data-keeps-open]")) leave();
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

// writes is whether key event e writes or rubs out in a field that has the focus, but for a Space that presses a menu's row.
const writes = (e) => !e.ctrlKey && !e.metaKey && !e.altKey && (e.isComposing || [...e.key].length === 1 || ["Backspace", "Dead", "Process"].includes(e.key)) && !(e.key === " " && document.activeElement.matches("[role^=menuitem]"));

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
// it, for one whose rows are read first, and nothing, for one that can't open. It is given redraw, which has it answer
// again, for as long as what it answered is open, and shows that in its place (replaceRows): what is read once its menu
// opened calls it as it comes. isWanted, where given, is asked as it is about to open, whether it still should: unless
// given, for as long as the viewer asked for nothing else.
export function toggleOver(anchor, build, { isWanted, ...options } = {}) {
  if (!isWanted) {
    const ask = ++askCount;
    isWanted = () => ask === askCount;
  }
  if (open?.anchor === anchor) return closeMenu();
  const draw = (show) => {
    const built = build(redraw);
    if (built instanceof Promise) built.then((el) => el && show(el));
    else if (built) show(built);
  };
  const redraw = () => { if (open?.redraw === redraw) draw((el) => { if (open?.redraw === redraw) replaceRows(el); }); };
  draw((el) => {
    if (!anchor.isConnected || open?.anchor === anchor || !isWanted()) return;
    openOver(el, anchor, options);
    open.redraw = redraw;
  });
}

// nameOf is what tells a row from its menu's others across two draws: where it leads, or what it is called, but never its
// tail, which says how that stands by now.
const nameOf = (row) => row.getAttribute("href") ?? row.getAttribute("aria-label") ?? (row.querySelector(".menu-item-words") ?? row).textContent;

// replaceRows has what is open hold what drawn, the same menu drawn anew, holds, in its place, scrolled as it was. The row
// that had the focus has it again (nameOf). Where it is gone the menu itself takes the focus, so that no key meant for it
// presses another.
function replaceRows(drawn) {
  const { el, stand } = open;
  const had = rowsOf(el).find((row) => row === document.activeElement);
  const top = el.scrollTop;
  el.replaceChildren(...drawn.childNodes);
  stand();
  el.scrollTop = top;
  if (!had) return;
  (rowsOf(el).find((row) => nameOf(row) === nameOf(had)) ?? el).focus({ preventScroll: true });
}

// opens makes anchor, a button, open what build answers (toggleOver): on a click, which Enter, Space and a touch are too,
// and on the arrows where it opens a menu. With hover, it also opens while a mouse rests on the button, without taking
// the focus or the place of one that opened otherwise or has the focus, and closes once the mouse left them both; a click
// then keeps it open. A busy button opens nothing.
//
// Where anchor is a link, a click and Enter lead to its page, and its menu opens on the arrows, on a hover, and on a
// finger's first tap, since no finger hovers: the next one leads there, as one of the menu's rows does.
export function opens(anchor, build, { hover = false, ...options } = {}) {
  let resting = 0; // the timer of a mouse that rests on anchor, until it leaves, or a press or a key asks for more
  let isTapped = false;
  const isLink = anchor.tagName === "A";
  const isOpen = () => open?.anchor === anchor;
  const toggle = (focusOn, isWanted) => { if (anchor.getAttribute("aria-busy") !== "true") toggleOver(anchor, build, { ...options, focusOn, isWanted }); };
  const endRest = () => { resting = clearTimeout(resting); };
  anchor.setAttribute("aria-expanded", "false");
  if (isLink) anchor.addEventListener("pointerdown", (e) => { isTapped = e.pointerType !== "mouse"; });
  anchor.addEventListener("click", (e) => {
    endRest();
    if (isLink) {
      const isFirstTap = isTapped && e.detail !== 0 && !isOpen(); // a click whose detail is 0 is the keyboard's
      if (!isFirstTap) {
        if (isOpen()) closeMenu();
        return;
      }
      e.preventDefault();
      e.stopPropagation(); // the router follows a link whatever became of its click
    }
    if (isOpen() && open.hovered) open.focusWithin("first");
    else toggle("first");
  });
  anchor.addEventListener("keydown", (e) => {
    if (isOpen() || anchor.getAttribute("aria-haspopup") !== "menu" || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    e.preventDefault();
    endRest();
    toggle(e.key === "ArrowUp" ? "last" : "first");
  });
  if (!hover) return anchor;
  const mayHover = () => Boolean(resting) && (!open || (open.hovered && !isOpen()));
  anchor.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") resting = setTimeout(() => { if (mayHover()) toggle("none", mayHover); }, restTimeout); });
  anchor.addEventListener("pointerleave", endRest);
  return anchor;
}
