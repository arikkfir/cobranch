// Tests of how a page that follows its lists draws itself again (lib/live.js): at once while the viewer has a menu of
// the shell open or writes in the shell, and only once they are done with any dialog, or a menu or a field of the page
// (lib/popovers.js); keeping the page's filter. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

// matches is whether el is what selector, of one element, names: a tag, classes, and attributes with or without a value.
const matches = (el, selector) => [...selector.matchAll(/^\w+|\.[\w-]+|\[([\w-]+)(?:="([^"]*)")?\]/g)].every(([part, name, value]) =>
  name ? el.attributes.has(name) && (value === undefined || el.attributes.get(name) === value)
    : part.startsWith(".") ? el.className.split(" ").includes(part.slice(1)) : el.tagName === part.toUpperCase());
// found is whether el is what one of the selectors in list names, each an element's or that of one within another.
const found = (el, list) => list.split(", ").some((selector) => {
  const [last, within] = selector.split(" ").reverse();
  return matches(el, last) && (!within || !!el.parent?.closest(within));
});

// Element is as much of a DOM element as the menus, the Principal card and a page's redraw use.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName: tagName.toUpperCase(), className: "", innerHTML: "", value: "", defaultValue: "", children: [], attributes: new Map(), listeners: {}, parent: null, dataset: {}, style: {},
      classList: { contains: (name) => matches(this, "." + name) } });
  }
  get type() { return this.attributes.get("type") || "text"; }
  get parentElement() { return this.parent; }
  get isConnected() { return this === body || !!this.parent?.isConnected; }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  removeAttribute(k) { this.attributes.delete(k); }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  dispatchEvent(e) { (this.listeners[e.type] || []).forEach((fn) => fn(e)); }
  append(...children) { for (const c of children) if (c instanceof Element) { c.remove(); c.parent = this; this.children.push(c); } }
  replaceChildren(...children) { [...this.children].forEach((c) => c.remove()); this.append(...children); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  contains(el) { return el === this || this.children.some((c) => c.contains(el)); }
  closest(list) { return found(this, list) ? this : this.parent?.closest(list) || null; }
  querySelectorAll(list) { return this.children.flatMap((c) => [...(found(c, list) ? [c] : []), ...c.querySelectorAll(list)]); }
  querySelector(list) { return this.querySelectorAll(list)[0] || null; }
  getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }; }
  focus() { document.activeElement = this; }
  blur() { document.activeElement = body; this.dispatchEvent(new Event("blur")); }
}
const body = new Element("body");
globalThis.document = { createElement: (tag) => new Element(tag), createElementNS: (_, tag) => new Element(tag), getElementById: () => null, addEventListener() {}, removeEventListener() {},
  querySelector: (list) => body.querySelector(list), querySelectorAll: (list) => body.querySelectorAll(list), documentElement: new Element("html"), body, activeElement: body, hidden: false };
globalThis.window = globalThis;
globalThis.innerHeight = 900;
globalThis.location = new URL("http://console.test/acme");
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;

const { h } = await import("../public/assets/lib/dom.js");
const { drawAgain, followLists, keepingFilter } = await import("../public/assets/lib/live.js");
const { mentionMenu } = await import("../public/assets/lib/mentionmenu.js");
const { closeMenu, popover } = await import("../public/assets/lib/menu.js");
const { mentionsIn, principal } = await import("../public/assets/lib/principal.js");
const { setAgents } = await import("../public/assets/lib/state.js");
setAgents({ id: "o1", slug: "acme", name: "Acme" }, [{ id: "a1", name: "Builder", username: "builder" }], true);

let sidebar, heading, main, pane;
beforeEach(() => {
  sidebar = h("aside", { class: "app-sidebar" });
  heading = h("div", { class: "app-page-heading" });
  main = h("main", { class: "page" });
  pane = h("aside", { class: "app-pane" });
  body.replaceChildren(sidebar, h("div", { class: "app-content" }, heading, main), pane);
  document.activeElement = body;
});

// passes lets millis of the mocked time pass, with the promises each quarter of a second settles.
async function passes(millis) {
  for (let left = millis; left >= 0; left -= 250) {
    await new Promise((resolve) => setImmediate(resolve));
    if (left) mock.timers.tick(Math.min(left, 250));
  }
}

// menuOf opens a menu from a button in part, which calls onClose once it closes, and answers what closes it.
function menuOf(part, onClose) {
  const button = h("button");
  part.append(button);
  popover(button, "start", () => [h("button", { class: "menu-item" })], "", onClose);
  return closeMenu;
}
// writes types text in a text box in part, with the @ menu every Markdown text box has, and answers what clears it.
function writes(part, text) {
  const box = mentionMenu(h("textarea"));
  part.append(box);
  box.focus();
  Object.assign(box, { value: text, selectionStart: text.length, selectionEnd: text.length });
  box.dispatchEvent(new Event("input"));
  return () => { box.value = ""; box.blur(); };
}
// hovers rests the pointer on el, a principal, until its card opens, and answers what takes it away.
async function hovers(el) {
  el.dispatchEvent(new Event("mouseenter"));
  await passes(300);
  return () => el.dispatchEvent(new Event("mouseleave"));
}
const alice = { id: "u1", displayName: "Alice", username: "alice", kind: "user" };

test("a page whose list changes draws itself again", async (t) => {
  // open does what the viewer does, and answers what ends it; popoverCount is how many popovers that opens.
  const cases = [
    { name: "with nothing open", open: () => () => {}, popoverCount: 0, wantWaits: false },
    { name: "with a menu of the sidebar open", open: () => menuOf(sidebar), popoverCount: 1, wantWaits: false },
    { name: "with a menu of the conversation pane open", open: () => menuOf(pane), popoverCount: 1, wantWaits: false },
    { name: "with text in the pane's composer, which has the focus", open: () => writes(pane, "a draft"), popoverCount: 0, wantWaits: false },
    { name: "with the @ menu of the pane's composer open", open: () => writes(pane, "ask @bui"), popoverCount: 1, wantWaits: false },
    { name: "with a menu of the sidebar open and text in the pane's composer", open: () => { const clear = writes(pane, "a draft"), close = menuOf(sidebar); return () => { close(); clear(); }; },
      popoverCount: 1, wantWaits: false },
    { name: "with the card of a principal in the pane open", open: () => { const el = principal(alice); pane.append(el); return hovers(el); }, popoverCount: 1, wantWaits: false },
    { name: "after a menu of its own closes", open: () => menuOf(main), popoverCount: 1, wantWaits: true },
    { name: "after a menu of its heading closes", open: () => menuOf(heading), popoverCount: 1, wantWaits: true },
    { name: "after a menu closes whose button was drawn anew meanwhile", open: () => { const close = menuOf(main); main.replaceChildren(h("button")); return close; }, popoverCount: 1, wantWaits: true },
    { name: "after a menu closes whose button the menu before it drew anew as it closed", open: () => { menuOf(main, () => main.replaceChildren(h("button"))); return menuOf(main); }, popoverCount: 1, wantWaits: true },
    { name: "after a popover closes that didn't say where it opened from", open: () => { const list = h("div", { class: "app-popover" }); body.append(list); return () => list.remove(); }, popoverCount: 1, wantWaits: true },
    { name: "after the @ menu of one of its text boxes closes", open: () => writes(main, "ask @bui"), popoverCount: 1, wantWaits: true },
    { name: "after the card of one of its principals closes", open: () => { const el = principal(alice); main.append(el); return hovers(el); }, popoverCount: 1, wantWaits: true },
    { name: "after the card of a principal in one of its documents closes", open: () => {
      const mention = Object.assign(h("a", { class: "mention" }), { dataset: { username: "alice", kind: "user" }, textContent: "@alice" });
      Object.defineProperty(mention, "isConnected", { value: true });
      const frame = Object.assign(h("iframe"), { contentDocument: { querySelectorAll: () => [mention], createElement: document.createElement, importNode: (node) => node } });
      main.append(frame);
      mentionsIn(frame);
      return hovers(mention);
    }, popoverCount: 1, wantWaits: true },
    { name: "after a dialog closes", open: () => { const dialog = h("dialog", { open: "" }); body.append(dialog); return () => dialog.remove(); }, popoverCount: 0, wantWaits: true },
    { name: "after one of its fields loses the focus", open: () => writes(main, ""), popoverCount: 0, wantWaits: true },
    { name: "after a field of its own holds nothing unsaved", open: () => { const clear = writes(main, "a draft"); body.focus(); return clear; }, popoverCount: 0, wantWaits: true },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      mock.timers.enable({ apis: ["setTimeout"] });
      try {
        let change, drawCount = 0;
        globalThis.fetch = (url) => url.includes("waitSeconds") ? new Promise((resolve) => { change = () => resolve(Response.json({ branches: [] }, { headers: { ETag: '"2"' } })); })
          : Promise.resolve(Response.json({ members: [] }));
        const close = await c.open();
        assert.equal(body.querySelectorAll(".app-popover").length, c.popoverCount, "popovers open");
        followLists([["/branches", '"1"']], () => true, () => drawAgain(async () => { drawCount++; }, () => true));
        await passes(250);
        change();
        await passes(5000);
        assert.equal(drawCount, c.wantWaits ? 0 : 1, "draws while it is open");
        close();
        await passes(1250);
        assert.equal(drawCount, 1, "draws once it closed");
      } finally {
        mock.timers.reset();
      }
    });
  }
});

test("a page drawn again keeps its own filter, not a search field of the shell", async () => {
  const search = (value) => Object.assign(h("input", { type: "search" }), { value });
  const shellSearch = search("jump to");
  sidebar.append(shellSearch);
  main.append(search("fix"));
  main.children[0].focus();
  await keepingFilter(async () => main.replaceChildren(search("")));
  assert.deepEqual([shellSearch.value, main.children[0].value], ["jump to", "fix"]);
  assert.equal(document.activeElement, main.children[0]);
});
