// Tests of how a button opens a menu or a panel over the page (lib/menu.js): on a click, which Enter, Space and a touch
// are too, and on a resting mouse where it is told to; what each key does in it, where the focus goes, what closes it
// and where it stands. What it holds is in overlay.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { closeMenu, handOver, openOver, place } from "../public/assets/lib/menu.js";
import { secondaryButton, segmentedControl } from "../public/assets/lib/ui/actions.js";
import { menu, menuButton, menuItem, openPopover, popoverButton } from "../public/assets/lib/ui/overlay.js";

const { body } = document;
document.documentElement.clientWidth = 1200;
const fire = (el, type, more = {}) => {
  const event = { type, bubbles: true, defaultPrevented: false, ...more };
  el.dispatchEvent(event);
  return event;
};
const pressKey = (key, more) => fire(document.activeElement, "keydown", { key, ...more });
const shown = () => body.querySelector(".app-popover");
const focusedWords = () => document.activeElement.textContent;

// taken are the rows that did what they are for. sort opens a menu of four rows, the third locked, clone a Popover of a
// field and two buttons, the last of them disabled, and after stands past them on the page.
let taken = [], sort, clone, after;
beforeEach(() => {
  closeMenu();
  taken = [];
  const row = (words, options) => menuItem(words, { onclick: () => taken.push(words), ...options });
  sort = menuButton(secondaryButton("Sort"), () => [row("Name"), row("Bug", { checked: false, several: true }), row("Spend", { why: "It is off." }), row("Date")]);
  clone = popoverButton(secondaryButton("Clone"), () => [h("input", { "aria-label": "Address" }), secondaryButton("Copy"), secondaryButton("Open", { disabled: true })]);
  after = secondaryButton("After");
  body.replaceChildren(sort, clone, after);
  body.focus();
});

test("a click opens a menu on its first row, and another closes it", () => {
  sort.click();
  assert.deepEqual([focusedWords(), sort.getAttribute("aria-expanded")], ["Name", "true"]);
  sort.click();
  assert.deepEqual([shown(), sort.getAttribute("aria-expanded")], [null, "false"]);
});

test("the arrows open a menu from its button, on its first row or its last, and nothing else", () => {
  for (const [key, words] of [["ArrowDown", "Name"], ["ArrowUp", "Date"]]) {
    sort.focus();
    assert.equal(pressKey(key).defaultPrevented, true, "the page doesn't scroll");
    assert.equal(focusedWords(), words);
    closeMenu();
  }
  sort.focus();
  pressKey("a");
  clone.focus();
  pressKey("ArrowDown");
  assert.equal(shown(), null);
});

test("the keys move through a menu's rows, the locked one too", async (t) => {
  for (const { from = "Name", key, want } of [{ key: "ArrowDown", want: "Bug" }, { from: "Date", key: "ArrowDown", want: "Name" }, { key: "ArrowUp", want: "Date" }, { from: "Bug", key: "ArrowDown", want: "SpendIt is off." },
    { from: "Bug", key: "End", want: "Date" }, { from: "Date", key: "Home", want: "Name" }]) {
    await t.test(`${key} from ${from}`, () => {
      closeMenu();
      sort.click();
      shown().querySelectorAll(".menu-item").find((row) => row.textContent === from).focus();
      assert.deepEqual([pressKey(key).defaultPrevented, focusedWords()], [true, want]);
    });
  }
});

test("Escape closes only what is open, and gives its button the focus back", () => {
  const heard = [];
  document.addEventListener("keydown", (e) => heard.push(e.key));
  for (const button of [sort, clone]) {
    button.click();
    pressKey("Escape");
    assert.deepEqual([shown(), document.activeElement === button, heard], [null, true, []], "the page, which may close something of its own, doesn't hear it");
    pressKey("Escape");
    assert.deepEqual(heard.splice(0), ["Escape"], "it hears the next one");
  }
});

test("Tab leaves a menu from its button, so that what follows the button is next", () => {
  sort.click();
  assert.deepEqual([pressKey("Tab").defaultPrevented, shown(), document.activeElement === sort], [false, null, true]);
  sort.click();
  assert.equal(pressKey("Tab", { shiftKey: true }).defaultPrevented, true, "Shift+Tab stops at the button itself");
  assert.equal(document.activeElement === sort, true);
});

test("Tab moves through a panel, and leaves it past its last stop, or its first", () => {
  clone.click();
  assert.equal(document.activeElement.getAttribute("aria-label"), "Address");
  pressKey("Tab");
  assert.ok(shown(), "its button follows");
  shown().querySelector("button").focus();
  pressKey("Tab");
  assert.deepEqual([shown(), document.activeElement === clone], [null, true], "one that is disabled is no stop");
  clone.click();
  assert.equal(pressKey("Tab", { shiftKey: true }).defaultPrevented, true);
  assert.equal(shown(), null);
});

test("a panel opens on what comes first in it, whatever that is, and a menu on its first row", async (t) => {
  const field = (attrs) => h("select", { "aria-label": "Group by", ...attrs });
  const draw = () => segmentedControl("Draw groups as", [{ value: "grids", words: "Separate grids" }, { value: "tree", words: "One tree" }], "grids", () => {});
  const cases = [
    { name: "a field, before a segmented control", el: () => [field(), draw()], want: "Group by" },
    { name: "a segmented control, before a field", el: () => [draw(), field()], want: "Separate grids" },
    { name: "past what can't be used", el: () => [field({ disabled: true }), h("div", { hidden: true }, field()), draw()], want: "Separate grids" },
    { name: "the panel itself, with nothing to use", el: () => "Nothing yet.", want: "Panel" },
    { name: "a menu's row, past what no arrow reaches", isMenu: true, el: () => [field(), menuItem("Rename")], want: "Rename" },
  ];
  for (const { name, isMenu, el, want } of cases) {
    await t.test(name, () => {
      if (isMenu) openOver(menu("Menu", el()), after);
      else openPopover(after, "Panel", el());
      assert.equal(document.activeElement.getAttribute("aria-label") ?? focusedWords(), want);
      closeMenu();
    });
  }
});

test("a panel's field keeps its arrows", () => {
  clone.click();
  const event = pressKey("ArrowDown");
  assert.deepEqual([event.defaultPrevented, document.activeElement.tagName], [false, "INPUT"]);
});

test("a row closes its menu before it does what it is for", async (t) => {
  for (const { words, isOpen, want } of [{ words: "Name", isOpen: false, want: ["Name"] }, { words: "Bug", isOpen: true, want: ["Bug"] }, { words: "SpendIt is off.", isOpen: true, want: [] }]) {
    await t.test(words, () => {
      closeMenu();
      taken = [];
      sort.click();
      const openAsTaken = [];
      const row = shown().querySelectorAll(".menu-item").find((one) => one.textContent === words);
      row.addEventListener("click", () => openAsTaken.push(!!shown()));
      row.click();
      assert.deepEqual([!!shown(), taken, openAsTaken], [isOpen, want, want.map(() => isOpen)]);
      if (!isOpen) assert.equal(document.activeElement === sort, true, "a dialog that it opens gives the focus back to the button");
    });
  }
});

test("a press, or the focus, elsewhere closes what is open, and in it doesn't", () => {
  const closed = [];
  for (const act of [() => fire(after, "pointerdown"), () => after.focus()]) {
    openOver(menu("More", menuItem("Rename")), sort, { onClose: (escaped) => closed.push(escaped) });
    fire(shown().querySelector(".menu-item"), "pointerdown");
    assert.ok(shown());
    act();
    assert.equal(shown(), null);
  }
  assert.deepEqual(closed, [false, false]);
  assert.equal(document.activeElement === after, true, "the focus stays where the viewer put it");
});

test("one is open at a time", () => {
  sort.click();
  clone.click();
  assert.deepEqual([body.querySelectorAll(".app-popover").length, sort.getAttribute("aria-expanded"), clone.getAttribute("aria-expanded")], [1, "false", "true"]);
});

test("openPopover opens a panel from an anchor that is no button of its own, and closes it when it is open", () => {
  const open = () => openPopover(after, "Assign", secondaryButton("Give"));
  open();
  assert.deepEqual([shown().getAttribute("aria-label"), focusedWords()], ["Assign", "Give"]);
  open();
  assert.equal(shown(), null);
});

test("what is open goes on from what its page drew in its button's place", () => {
  sort.click();
  const drawn = Object.assign(secondaryButton("Sort: name"), { left: 300, top: 100, offsetWidth: 100, offsetHeight: 32 });
  sort.replaceWith(drawn);
  handOver(drawn);
  fire(window, "resize");
  assert.deepEqual([shown().style.left, shown().style.top, drawn.getAttribute("aria-expanded"), sort.getAttribute("aria-expanded")], ["300px", "136px", "true", "false"]);
  fire(drawn, "pointerdown");
  assert.ok(shown(), "a press on it is no press elsewhere");
  pressKey("Escape");
  assert.deepEqual([shown(), document.activeElement === drawn, drawn.getAttribute("aria-expanded")], [null, true, "false"]);
  handOver(sort);
  assert.equal(sort.getAttribute("aria-expanded"), "false", "nothing is open");
});

test("a menu that opens on a hover does so without the focus, and closes once the mouse left", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const more = menuButton(secondaryButton("More"), () => [menuItem("Rename")], { hover: true });
  body.append(more);
  const rest = (pointerType = "mouse") => { fire(more, "pointerenter", { pointerType }); t.mock.timers.tick(100); };
  rest("touch");
  assert.equal(shown(), null, "a touch only clicks");
  fire(more, "pointerenter", { pointerType: "mouse" });
  fire(more, "pointerleave");
  t.mock.timers.tick(100);
  assert.equal(shown(), null, "a mouse on its way past opens nothing");
  rest();
  assert.deepEqual([!!shown(), document.activeElement === body], [true, true]);
  assert.equal(pressKey("ArrowDown").defaultPrevented, false, "the page keeps its keys");
  fire(after, "pointerover");
  t.mock.timers.tick(150);
  fire(shown(), "pointerover");
  t.mock.timers.tick(300);
  assert.ok(shown(), "the mouse came back in time");
  fire(after, "pointerover");
  t.mock.timers.tick(200);
  assert.equal(shown(), null);
  rest();
  more.click();
  assert.equal(focusedWords(), "Rename", "a click keeps it open, on its first row");
  fire(after, "pointerover");
  t.mock.timers.tick(200);
  assert.ok(shown());
  pressKey("Escape");
  rest();
  pressKey("Escape");
  assert.equal(shown(), null, "Escape closes one without the focus too");
  sort.click();
  rest();
  assert.equal(shown().getAttribute("aria-label"), "Sort", "it takes no other's place");
});

test("a busy button opens nothing", () => {
  sort.setAttribute("aria-busy", "true");
  sort.click();
  assert.equal(shown(), null);
});

test("what opens in a dialog is part of it, or a press couldn't reach it", () => {
  const holder = h("dialog", {}, sort);
  body.append(holder);
  sort.click();
  assert.equal(shown().parentElement === holder, true);
});

test("a menu follows what it stands by as that moves, and stays where it is once that is gone", async (t) => {
  const composer = Object.assign(h("form", {}), { left: 40, top: 500, offsetWidth: 400, offsetHeight: 90 });
  for (const { name, by, options, moves } of [
    { name: "its button", by: () => sort, options: {}, moves: [["scroll", 100, "104px"], ["resize", 200, "204px"]] },
    { name: "a box, as wide as it", by: () => composer, options: { box: composer }, moves: [["scroll", 300, "394px"], ["resize", 200, "294px"]] },
  ]) {
    await t.test(name, () => {
      body.append(composer);
      openOver(menu("More", menuItem("Rename")), sort, options);
      assert.equal(shown().style.width, options.box ? "400px" : undefined);
      for (const [type, top, want] of moves) {
        by().top = top;
        fire(window, type);
        assert.equal(shown().style.top, want, type);
      }
      const { top } = shown().style;
      by().remove();
      by().top = 0;
      fire(window, "resize");
      assert.equal(shown().style.top, top);
      closeMenu();
    });
  }
});

test("where a menu stands", async (t) => {
  // A menu of 280 by 200, by a button of 100 by 32 in a window of 1200 by 900.
  const cases = [
    { name: "under its button", at: { left: 400, top: 100 }, want: { left: "400px", top: "136px", bottom: "auto", maxHeight: "756px" } },
    { name: "at its button's end", at: { left: 400, top: 100 }, align: "end", want: { left: "220px", top: "136px", bottom: "auto", maxHeight: "756px" } },
    { name: "over it, where it was told to", at: { left: 400, top: 500 }, align: "above", want: { left: "400px", top: "auto", bottom: "404px", maxHeight: "488px" } },
    { name: "over it, where only that has the room", at: { left: 400, top: 800 }, want: { left: "400px", top: "auto", bottom: "104px", maxHeight: "788px" } },
    { name: "under it, where only that has the room", at: { left: 400, top: 50 }, align: "above", want: { left: "400px", top: "86px", bottom: "auto", maxHeight: "806px" } },
    { name: "within the window's end", at: { left: 1080, top: 100 }, want: { left: "912px", top: "136px", bottom: "auto", maxHeight: "756px" } },
    { name: "within the window's start", at: { left: 20, top: 100 }, align: "end", want: { left: "8px", top: "136px", bottom: "auto", maxHeight: "756px" } },
  ];
  for (const { name, at, align, want } of cases) {
    await t.test(name, () => {
      const el = menu("Sort", []), button = secondaryButton("Sort");
      Object.assign(el, { offsetWidth: 280, offsetHeight: 200, clientHeight: 200, scrollHeight: 200 });
      Object.assign(button, { offsetWidth: 100, offsetHeight: 32, ...at });
      place(el, button, align);
      const { left, top, bottom, maxHeight } = el.style;
      assert.deepEqual({ left, top, bottom, maxHeight }, want);
    });
  }
});
