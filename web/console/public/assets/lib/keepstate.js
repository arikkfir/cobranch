// Drawing a page again without losing what its viewer did to it. A page draws itself again whole, with new elements,
// once a list it shows changes (lib/live.js); replaceKeeping puts them in place of those shown in one step, and
// carries over what the elements shown held that the new ones would lose: a frame's loaded document, how far a part
// was scrolled, and the focus.
//
// It keeps the page's new elements, not the old ones that look the same: each draw's handlers know the elements and
// the data of that draw, so a page of some old elements and some new would filter, follow or save the wrong ones.
//
// It imports only lib/scroll.js, which imports nothing, so its tests run in Node (web/console/tests/keepstate.test.js).

import { scrollTop, setScrollTop } from "./scroll.js";

// keyOf is what tells an element from its siblings across two draws: its data-key, else its id, else none.
const keyOf = (el) => el.getAttribute("data-key") || el.id || "";

// pairsOf pairs each of the elements olds with the one of news that stands for the same thing: the one of its name
// with its key, or, without a key, the one of its name and class at its place among those, as long as the two draws
// hold as many of them. Where they don't, one was added or removed, a row of a list or a notice above a section, and
// place no longer tells which is which: those pair with none, and what they held is lost, not given to another.
export function pairsOf(olds, news) {
  const kindOf = (el) => el.nodeName + (keyOf(el) ? "#" + keyOf(el) : "." + (el.getAttribute("class") || ""));
  const byKind = (els) => Map.groupBy(els, kindOf);
  const newKinds = byKind(news);
  return [...byKind(olds)].flatMap(([kind, alike]) => {
    const others = newKinds.get(kind) || [];
    return alike.length === others.length ? alike.map((old, i) => [old, others[i]]) : [];
  });
}

// keeps is whether old, an element shown, stays in place of now, the one a draw made for it: a frame of the same
// document, which would load again, or an element the page marks as its own to keep with data-keep, of the same value.
export function keeps(old, now) {
  const same = (name) => old.getAttribute(name) === now.getAttribute(name);
  if (old.nodeName === "IFRAME") return same("src") && same("srcdoc");
  return old.getAttribute("data-keep") !== null && same("data-keep");
}

// stateOf is what the elements olds hold that the elements news, drawn in their place, would lose: kept, each element
// that stays with the one it stays in place of; scrolled, each new element with how far its old one was scrolled;
// sized, each new frame with the height its page gave the old one (lib/markdown.js renderedFrame); and focused, the
// new element of the one that had the focus, active.
export function stateOf(olds, news, active) {
  const state = { kept: [], scrolled: [], sized: [], focused: null };
  const walk = (oldEls, newEls) => {
    for (const [old, now] of pairsOf(oldEls, newEls)) {
      if (old === now) continue;
      if (old.nodeName === "IFRAME" && old.style.height) state.sized.push([now, old.style.height]);
      if (keeps(old, now)) { state.kept.push([old, now]); continue; }
      if (old.scrollTop || old.scrollLeft) state.scrolled.push([now, old.scrollTop, old.scrollLeft]);
      if (old === active) state.focused = now;
      walk([...old.children], [...now.children]);
    }
  };
  walk(olds, news);
  return state;
}

// passFocus gives the focus of active to the element that stands for it now, if one does, and leaves the page where it is.
export function passFocus(active, focused) {
  if (!focused?.isConnected) return;
  if (active.tabIndex < 0) focused.tabIndex = -1; // a heading takes the focus from code alone (lib/layout.js)
  focused.focus({ preventScroll: true });
}

// ownOf are those of nodes that are among before, the children shown, as long as they are in the same order in both.
function ownOf(before, nodes) {
  const own = nodes.filter((node) => before.includes(node)), kept = new Set(own);
  return before.filter((node) => kept.has(node)).every((node, i) => node === own[i]) ? kept : new Set();
}

// putAmong puts nodes, elements, in el in their order around own, those that it holds already, over what else it holds.
function putAmong(el, nodes, own) {
  let next = null;
  for (const node of nodes.toReversed()) {
    if (!own.has(node)) el.insertBefore(node, next);
    next = node;
  }
}

// replaceKeeping replaces el's children with nodes, as replaceChildren does, in one step, and keeps what stateOf finds
// in those shown, and how far the page was scrolled. An element stays only where the
// browser can move it without loading it again (moveBefore); elsewhere its new one takes its place, as before. A new
// frame is as tall as the old one until its document loads, so that the page stays long enough for its scroll. One of nodes
// that el holds already, such as a page's activity, is never taken out of it, so that it loses nothing at all.
export function replaceKeeping(el, nodes) {
  const replace = Object.getPrototypeOf(el).replaceChildren;
  const before = [...el.childNodes];
  const top = scrollTop();
  const active = el.ownerDocument.activeElement;
  const state = stateOf([...el.children], nodes.filter((n) => n.nodeType === 1), active);
  for (const [now, height] of state.sized) now.style.height = height;
  const own = ownOf(before, nodes), keepsSome = state.kept.length > 0 && typeof el.moveBefore === "function";
  if (own.size) putAmong(el, nodes, own);
  if (keepsSome) {
    if (!own.size) el.append(...nodes);
    for (const [old, now] of state.kept) {
      now.parentNode.moveBefore(old, now);
      now.remove();
    }
    const staying = new Set([...nodes, ...state.kept.map(([old]) => old)]);
    before.filter((n) => !staying.has(n)).forEach((n) => n.remove());
  } else if (own.size) {
    before.filter((n) => !own.has(n)).forEach((n) => n.remove());
  } else {
    replace.call(el, ...nodes);
  }
  for (const [now, partTop, partLeft] of state.scrolled) Object.assign(now, { scrollTop: partTop, scrollLeft: partLeft });
  passFocus(active, state.focused);
  if (el.isConnected && before.length) setScrollTop(top);
}
