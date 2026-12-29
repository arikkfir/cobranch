const byID = (id) => document.getElementById(id);
export const app = byID("app");
export const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "hidden" || k === "disabled" || k === "checked" || k === "selected") el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
};

// replaceKeepingScroll replaces an element's children and keeps one part of them scrolled where it was. The part is
// the first descendant that selector finds, before and after. A page that draws a scrolled list again calls it, so the
// list doesn't jump back to its top.
export const replaceKeepingScroll = (el, selector, ...children) => {
  const before = el.querySelector(selector);
  const top = before ? before.scrollTop : 0;
  el.replaceChildren(...children);
  const after = el.querySelector(selector);
  if (after) after.scrollTop = top;
};

// putChildren makes nodes the children of el, in their order, leaving in place each that is there already, so that it
// keeps its focus, its scroll and the drag it is in. Those gone go first, or one that stays would move past them.
export function putChildren(el, nodes) {
  const kept = new Set(nodes);
  for (let child = el.firstChild; child;) {
    const next = child.nextSibling;
    if (!kept.has(child)) child.remove();
    child = next;
  }
  let at = el.firstChild;
  for (const node of nodes) {
    if (node === at) at = at.nextSibling; else el.insertBefore(node, at);
  }
}
