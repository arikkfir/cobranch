// Tests of the tooltips (lib/tooltip.js): what a mouse rests on, or the keyboard reaches, shows what it says, and what
// its title says once; what closes a tooltip and what keeps it; that it stays true to what it is of; and where it
// stands. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { choicesButton, menu, menuItem } from "../public/assets/lib/ui/overlay.js";
import { closeMenu } from "../public/assets/lib/menu.js";
import { openDialog } from "../public/assets/lib/dialog.js";
import { secondaryButton } from "../public/assets/lib/ui/actions.js";

const { body } = document;
document.documentElement.clientWidth = 1200;
// The timers that run, by their number, and wait, which lets time pass. The runner's own (mock.timers) lose another timer
// when one that has fired is cleared, as a tooltip's are.
const timers = new Map();
let now = 0, timerCount = 0;
globalThis.setTimeout = (act, millis) => { timers.set(++timerCount, { act, at: now + millis }); return timerCount; };
globalThis.clearTimeout = (id) => { timers.delete(id); };
function wait(millis) {
  const end = now + millis;
  for (let due; (due = [...timers].filter(([, { at }]) => at <= end).toSorted(([, a], [, b]) => a.at - b.at)[0]); ) {
    timers.delete(due[0]);
    now = due[1].at;
    due[1].act();
  }
  now = end;
}
// The observers of the page's changes, which change tells.
const observers = new Set();
globalThis.MutationObserver = class {
  constructor(callback) { this.callback = callback; }
  observe() { observers.add(this); }
  disconnect() { observers.delete(this); }
  takeRecords() {}
};
const change = (act) => { act(); for (const { callback } of observers) callback(); };
const { showTooltips } = await import("../public/assets/lib/tooltip.js");
showTooltips();

const fire = (el, type, more = {}) => el.dispatchEvent({ type, bubbles: true, ...more });
const shown = () => document.querySelector(".tooltip");
const said = () => shown()?.textContent ?? null;

// row holds copy where a test puts it there, and after follows on the page.
let copy, after, row;
beforeEach(() => {
  timers.clear();
  fire(body, "pointerdown");
  copy = h("button", { title: "Copy" }, h("i", {}));
  after = h("button", {}, "After");
  row = h("a", { href: "/a" });
  body.replaceChildren(copy, after);
  body.focus();
});
// point moves a mouse onto el, at x and y, and waits for millis.
function point(el, { x = 0, y = 0, millis = 400 } = {}) {
  for (const type of ["pointerover", "pointermove"]) fire(el, type, { clientX: x, clientY: y, pointerType: "mouse" });
  wait(millis);
}

test("a title shows once a mouse rests on what has it, or on what that holds, in place of the browser's own", () => {
  point(copy.firstChild, { millis: 399 });
  assert.equal(said(), null);
  wait(1);
  assert.deepEqual([said(), shown().getAttribute("role"), copy.hasAttribute("title")], ["Copy", "tooltip", false]);
  point(after, { millis: 100 });
  assert.deepEqual([said(), copy.getAttribute("title")], [null, "Copy"]);
});

test("a mouse on its way past shows nothing", () => {
  point(copy, { millis: 300 });
  point(after);
  assert.equal(said(), null);
});

test("a title shows once the keyboard reaches what has it, and stays its own", () => {
  copy.focus();
  wait(400);
  assert.deepEqual([said(), copy.getAttribute("title")], ["Copy", "Copy"], "assistive technology reads it");
  after.focus();
  assert.equal(said(), null);
});

test("what shows no tooltip", async (t) => {
  const cases = [
    { name: "a touch", el: () => copy, show: (el) => fire(el, "pointerover", { pointerType: "touch" }) },
    { name: "a frame, whose title only names it", el: () => h("iframe", { title: "Rendered document" }) },
    { name: "a field that the keyboard reaches", el: () => h("input", { title: "A name of your own" }), show: (el) => el.focus() },
    { name: "a button whose menu is open", el: () => h("button", { title: "More", "aria-haspopup": "menu", "aria-expanded": "true" }) },
    { name: "what holds a Principal whose card is open", el: () => h("p", { title: "Noa Levi, now" }, h("a", { "aria-describedby": "principal-popover" })) },
    { name: "what has nothing to say", el: () => h("p", {}, "Words") },
  ];
  for (const { name, el, show } of cases) {
    await t.test(name, () => {
      const owner = el();
      body.replaceChildren(owner);
      if (show) show(owner);
      else point(owner);
      wait(400);
      assert.equal(said(), null);
    });
  }
});

test("what closes a tooltip, and what keeps it", async (t) => {
  const cases = [
    { name: "Escape", act: () => fire(body, "keydown", { key: "Escape" }), want: null },
    { name: "another key", act: () => fire(body, "keydown", { key: "a" }), want: "Copy" },
    { name: "a press", act: () => fire(copy, "pointerdown"), want: null },
    { name: "a focus that goes nowhere else", act: () => fire(copy, "focusout"), want: null },
    { name: "a mouse that leaves the page", act: () => fire(document.documentElement, "pointerleave"), want: null },
    { name: "a mouse that moves in what it is of", act: () => point(copy.firstChild, { millis: 1000 }), want: "Copy" },
    { name: "a mouse that moves onto it", act: () => { point(body, { y: 30, millis: 99 }); point(body, { y: 40, millis: 1000 }); }, want: "Copy" },
    { name: "a mouse that moves onto it, over the row that holds what it is of", act: () => point(row, { y: 40, millis: 1000 }), want: "Copy" },
    { name: "a mouse that moves on past it", act: () => { point(body, { y: 40 }); point(body, { y: 90, millis: 100 }); }, want: null },
    { name: "a mouse that moves on it to what it covers, which can be pressed", act: () => point(after, { y: 40, millis: 100 }), want: null },
    { name: "a mouse that moves to another title", act: () => { after.title = "What follows"; point(after); }, want: "What follows" },
  ];
  for (const { name, act, want } of cases) {
    await t.test(name, () => {
      fire(body, "pointerdown");
      row.replaceChildren(copy);
      body.replaceChildren(row, after);
      point(copy);
      assert.equal(said(), "Copy");
      Object.assign(shown(), { top: 32, offsetWidth: 80, offsetHeight: 24 });
      act();
      assert.equal(said(), want);
    });
  }
});

test("Escape closes one thing at a time: the tooltip, the menu, which keeps its choices until then, and the dialog", () => {
  const heard = [];
  let saved = null;
  const labels = choicesButton(secondaryButton("Labels"), [{ id: "bug", name: "Bug", checked: true }, { id: "chore", name: "Chore", title: "Upkeep nobody sees" }], (added, removed) => { saved = [added, removed]; });
  const el = openDialog({ title: "New issue", body: labels, action: "Create" });
  el.addEventListener("keydown", (e) => heard.push(e.key));
  labels.click();
  const [bug, chore] = el.querySelectorAll(".menu-item");
  bug.click();
  chore.focus();
  wait(400);
  const stands = () => [said(), bug.isConnected && bug.getAttribute("aria-checked"), document.activeElement === labels];
  // The browser closes the dialog on an Escape that nothing takes.
  const closesDialog = () => { const event = { type: "keydown", key: "Escape", bubbles: true, defaultPrevented: false }; document.activeElement.dispatchEvent(event); return !event.defaultPrevented; };
  assert.deepEqual(stands(), ["Upkeep nobody sees", "false", false]);
  assert.deepEqual([closesDialog(), stands(), heard], [false, [null, "false", false], []]);
  assert.deepEqual([closesDialog(), stands(), heard], [false, [null, false, true], []]);
  assert.deepEqual([closesDialog(), saved, heard], [true, null, ["Escape"]]);
  el.close();
});

test("Escape goes on to the page past a tooltip that a mouse at rest shows, and not past the keyboard's", () => {
  const passes = () => { const event = { type: "keydown", key: "Escape", bubbles: true, defaultPrevented: false }; body.dispatchEvent(event); return !event.defaultPrevented; };
  point(copy);
  assert.deepEqual([said(), passes(), said()], ["Copy", true, null]);
  copy.focus();
  wait(400);
  assert.deepEqual([said(), passes(), said()], ["Copy", false, null]);
});

test("a row whose words are cut says them whole, to a mouse and to the keyboard, unless its title says more", async (t) => {
  const cases = [
    { name: "cut", width: 300, want: "release/2026-12-the-long-one" },
    { name: "whole", width: 200, want: null },
    { name: "cut, with a title", title: "Protected", width: 300, want: "Protected" },
  ];
  for (const { name, title, width, want } of cases) {
    const ways = { "a mouse": (el) => { fire(el, "pointerenter"); point(el); }, "the keyboard": (el) => { el.focus(); wait(400); } };
    for (const [by, reach] of Object.entries(ways)) {
      await t.test(name + ", reached by " + by, () => {
        closeMenu();
        fire(body, "pointerdown");
        const el = menuItem("release/2026-12-the-long-one", { title });
        Object.assign(el.querySelector(".menu-item-words"), { scrollWidth: width, clientWidth: 200 });
        body.replaceChildren(menu("Branches", el), after);
        reach(el);
        assert.equal(said(), want);
      });
    }
  }
});

test("a tooltip stays true to what it is of", async (t) => {
  const cases = [
    { name: "the page gives it another title", act: () => { copy.title = "Copied"; }, says: "Copied", titled: "Copied" },
    { name: "the page changes something else", act: () => after.replaceChildren("Later"), says: "Copy", titled: "Copy" },
    { name: "the page takes it away", act: () => copy.remove(), says: null, titled: "Copy" },
  ];
  for (const { name, act, says, titled } of cases) {
    await t.test(name, () => {
      body.replaceChildren(copy, after);
      copy.title = "Copy";
      point(copy);
      change(act);
      assert.equal(said(), says);
      fire(body, "pointerdown");
      assert.deepEqual([copy.title, observers.size], [titled, 0]);
    });
  }
});

test("a chart's day says how much it holds at once, to a mouse and to the keyboard, over its bar", () => {
  const bar = h("i", {}), day = h("div", { "data-tooltip": "4 tasks, Dec 28", tabindex: "0" }, bar);
  Object.assign(day, { left: 1180, top: 300, offsetWidth: 12, offsetHeight: 100 });
  Object.assign(bar, { left: 1180, top: 340, offsetWidth: 12, offsetHeight: 60 });
  body.append(day);
  point(day, { millis: 0 });
  assert.equal(said(), "4 tasks, Dec 28");
  Object.assign(shown(), { offsetWidth: 100, offsetHeight: 24 });
  fire(body, "scroll");
  assert.deepEqual([shown().style.left, shown().style.top], ["1092px", "310px"], "within the window, over the bar and not over the empty plot");
  fire(body, "pointerdown");
  day.focus();
  wait(0);
  assert.equal(said(), "4 tasks, Dec 28");
});

test("a tooltip in a dialog is part of it, or the dialog would cover it", () => {
  const holder = h("dialog", {}, copy);
  body.append(holder);
  point(copy);
  assert.equal(shown().parentElement === holder, true);
});

test("where a tooltip stands", async (t) => {
  // A tooltip of 80 by 24, in a window of 1200 by 900.
  const row = () => {
    const el = menuItem("Rename", { title: "Names it anew" });
    Object.assign(el, { left: 408, top: 140, offsetWidth: 264, offsetHeight: 36 });
    return el;
  };
  const inMenu = (left) => { const el = row(), holder = menu("More", el); Object.assign(holder, { left, top: 100, offsetWidth: 280, offsetHeight: 200 }); return { el, page: holder }; };
  const at = (left, top, offsetWidth, offsetHeight) => { const el = Object.assign(h("button", { title: "Copy" }), { left, top, offsetWidth, offsetHeight }); return { el, page: el }; };
  const cases = [
    { name: "4 under the middle of what it is of", ...at(400, 100, 28, 28), x: 401, want: ["374px", "132px"] },
    { name: "by the mouse, on what is wider", ...at(100, 100, 600, 40), x: 500, want: ["460px", "144px"] },
    { name: "within what is wider", ...at(100, 100, 600, 40), x: 105, want: ["100px", "144px"] },
    { name: "in the middle, for the keyboard", ...at(100, 100, 600, 40), want: ["360px", "144px"] },
    { name: "over it, at the window's foot", ...at(400, 860, 28, 28), x: 401, want: ["374px", "832px"] },
    { name: "within the window's end", ...at(1180, 100, 16, 28), x: 1185, want: ["1112px", "132px"] },
    { name: "beside a menu, for its row", ...inMenu(400), x: 500, want: ["684px", "146px"] },
    { name: "before a menu at the window's end", ...inMenu(900), x: 1000, want: ["816px", "146px"] },
  ];
  for (const { name, el, page, x, want } of cases) {
    await t.test(name, () => {
      fire(body, "pointerdown");
      body.replaceChildren(page);
      if (x === undefined) {
        el.focus();
        wait(400);
      } else point(el, { x });
      Object.assign(shown(), { offsetWidth: 80, offsetHeight: 24 });
      fire(body, "scroll");
      assert.deepEqual([shown().style.left, shown().style.top], want);
    });
  }
});
