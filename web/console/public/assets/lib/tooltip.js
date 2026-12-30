// The tooltips: what a title says shows in a Tooltip (lib/ui/overlay.js) in place of the browser's own, once a mouse rests
// on what has it, or once the keyboard gives it the focus. What a chart's day says, its data-tooltip, shows at once, over
// its bar. The mouse may move onto a tooltip, which takes no press itself: one goes to what it covers. Escape or a press
// closes it. A touch opens none.

import { tooltip } from "./ui/overlay.js";

const gap = 4, barGap = 6, edge = 8; // between a tooltip and what it is of, or a chart's bar, and between it and the window's edges
const restTimeout = 400, leaveTimeout = 100; // how long before a title shows, and how long a tooltip stays once the pointer left

// What has a tooltip. A frame's title only names it, and a field's says what it takes, which the keyboard doesn't ask for
// each time it reaches one.
const owners = "[title]:not(iframe), [data-tooltip]";
const fields = "input, select, textarea";
// What a tooltip that covers it gives way to, once the mouse is there.
const pressables = "a[href], button, input, select, textarea, label, summary, [data-tooltip]";
// What opens over the page and closes with Escape itself.
const overlays = 'dialog, [role="menu"], [role="listbox"], [role="dialog"]';

let shown = null; // the tooltip that shows: { el, owner, title, x, changes }
let resting = 0, leaving = 0;
let pointerX = 0, pointerY = 0;

// hideTooltip closes the tooltip that shows, if any, and shows no other that was about to.
function hideTooltip() {
  clearTimeout(resting);
  closeTooltip();
}

// closeTooltip closes the tooltip that shows, if any, and gives what it is of its title back, unless the page set another.
function closeTooltip() {
  leaving = clearTimeout(leaving);
  if (!shown) return;
  const { el, owner, title, changes } = shown;
  shown = null;
  changes.disconnect();
  el.remove();
  if (title && !owner.hasAttribute("title")) owner.setAttribute("title", title);
}

// showTooltip shows what owner says, to the mouse that rests at x or, without one, to the keyboard. Nothing shows for what
// has its menu or its panel open, or holds a Principal whose card is.
function showTooltip(owner, x = null) {
  hideTooltip();
  const words = owner?.isConnected && (owner.dataset.tooltip || owner.title);
  if (!words || owner.matches('[aria-haspopup][aria-expanded="true"]') || owner.querySelector('[aria-describedby="principal-popover"]')) return;
  const el = tooltip(words, { popover: "manual" });
  (owner.closest("dialog") || document.body).append(el);
  el.showPopover();
  shown = { el, owner, title: null, x, changes: new MutationObserver(follow) };
  shown.changes.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["title", "data-tooltip"] });
  takeTitle();
  stand();
}

// takeTitle takes the title from what the mouse is on until its tooltip closes, or the browser would show it too.
function takeTitle() {
  const { owner, x, changes } = shown;
  if (x === null || !owner.title) return;
  shown.title = owner.title;
  owner.removeAttribute("title");
  changes.takeRecords();
}

// follow keeps the tooltip true to what it is of, which the page may take away, or give another title, under it.
function follow() {
  const { el, owner, title } = shown;
  const words = owner.isConnected && (owner.dataset.tooltip || (owner.hasAttribute("title") ? owner.title : title));
  if (!words) return hideTooltip();
  if (words === el.textContent) return;
  el.textContent = words;
  takeTitle();
  stand();
}

// stand puts the tooltip 4 under what it is of, or over it where only that has the room; in its middle, or by the mouse
// on what is wider than the tooltip. That of a menu's row is beside the menu, to cover none of its other rows, and that
// of a chart's day is 6 over its bar.
function stand() {
  const { el, owner, x } = shown;
  const isDay = owner.matches("[data-tooltip]"), menu = owner.closest('[role="menu"], [role="listbox"]');
  const { left, right, top, bottom } = (isDay ? owner.firstElementChild : owner).getBoundingClientRect();
  const width = el.offsetWidth, height = el.offsetHeight, lastLeft = document.documentElement.clientWidth - edge - width;
  const middle = x === null || right - left <= width ? (left + right) / 2 : Math.max(left + width / 2, Math.min(right - width / 2, x));
  const isOver = isDay || bottom + gap + height > window.innerHeight - edge;
  let at = [middle - width / 2, isOver ? top - (isDay ? barGap : gap) - height : bottom + gap];
  if (menu) {
    const beside = menu.getBoundingClientRect(), after = beside.right + gap, before = beside.left - gap - width;
    if (after <= lastLeft || before >= edge) at = [after <= lastLeft ? after : before, (top + bottom - height) / 2];
  }
  Object.assign(el.style, { left: Math.round(Math.max(edge, Math.min(lastLeft, at[0]))) + "px", top: Math.round(Math.max(edge, at[1])) + "px" });
}

// restTimeoutOf is how long a mouse, or the focus, is on target before its tooltip shows.
const restTimeoutOf = (target) => (target.closest(owners)?.matches("[data-tooltip]") ? 0 : restTimeout);

// keepsTooltip says whether the tooltip that shows stays while the mouse is on target: on what the tooltip is of, or, by
// where the mouse is, on the tooltip itself, unless something else to press lies under it there.
function keepsTooltip(target) {
  const { el, owner } = shown;
  const inner = target.closest(owners);
  if (owner.contains(target)) return !inner || inner.contains(owner);
  const { left, right, top, bottom } = el.getBoundingClientRect(), covered = target.closest(pressables);
  return pointerX >= left && pointerX <= right && pointerY >= top && pointerY <= bottom && (!covered || covered.contains(owner));
}

// moved hears the mouse move on target while a tooltip shows, which goes once the mouse has left it for a moment.
function moved(target) {
  if (keepsTooltip(target)) leaving = clearTimeout(leaving);
  else leaving ||= setTimeout(closeTooltip, leaveTimeout);
}

// pointed hears the mouse move onto target, whose own tooltip shows once it rests there.
function pointed(target) {
  clearTimeout(resting);
  // A line that is cut has its title only once the pointer is in it (lib/ui/containers.js cutLine), so this looks again.
  if (!shown || !keepsTooltip(target)) resting = setTimeout(() => showTooltip(target.closest(owners), pointerX), restTimeoutOf(target));
}

// focused hears target take the focus.
function focused(target) {
  hideTooltip();
  if (target.matches(owners) && target.matches(":focus-visible") && !target.matches(fields)) resting = setTimeout(() => showTooltip(target), restTimeoutOf(target));
}

// showTooltips shows the page's tooltips from now on.
export function showTooltips() {
  const listen = (type, heard) => document.addEventListener(type, heard, true);
  const heardMouse = (type, heard) => listen(type, (e) => {
    if (e.pointerType !== "mouse") return;
    [pointerX, pointerY] = [e.clientX, e.clientY];
    if (shown) moved(e.target);
    heard?.(e.target);
  });
  heardMouse("pointermove");
  heardMouse("pointerover", pointed);
  listen("pointerdown", hideTooltip);
  listen("focusin", (e) => focused(e.target));
  listen("focusout", hideTooltip);
  listen("keydown", (e) => {
    if (e.key !== "Escape" || !shown) return;
    const { owner, x } = shown;
    hideTooltip();
    // Escape closes the tooltip alone, and not the menu or the dialog that it stands over, with what was done in it. One of the
    // page's own, which a mouse at rest shows with nobody asking for it, goes with whatever else the key does.
    if (x !== null && !owner.closest(overlays)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  });
  listen("scroll", () => { if (shown) stand(); });
  document.documentElement.addEventListener("pointerleave", hideTooltip);
}
