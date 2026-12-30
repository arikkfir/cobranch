// Tests of how a button opens a menu or a panel over the page (lib/menu.js): on a click, which Enter, Space and a touch
// are too, and on a resting mouse where it is told to; what each key does in it, where the focus goes, what closes it
// and where it stands. What it holds is in overlay.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { showDialog } from "../public/assets/lib/dialog.js";
import { closeMenu, handOver, openOver, place } from "../public/assets/lib/menu.js";
import { ghostButton, secondaryButton, segmentedControl } from "../public/assets/lib/ui/actions.js";
import { choicesButton, menu, menuButton, menuItem, openPopover, popoverButton } from "../public/assets/lib/ui/overlay.js";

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

test("a menu opens at the row that it says is chosen, wherever that is in it", async (t) => {
  const cases = [
    { name: "the thing shown", chosen: { "aria-current": "true" }, want: "Row 9" }, { name: "the page shown", chosen: { "aria-current": "page" }, want: "Row 9" }, { name: "the choice made", chosen: { checked: true }, want: "Row 9" },
    { name: "one of several, which says nothing of where to start", chosen: { checked: true, several: true }, want: "Row 0" }, { name: "none", chosen: {}, want: "Row 0" },
  ];
  for (const { name, chosen, want } of cases) {
    await t.test(name, () => {
      const button = menuButton(secondaryButton("Go"), () => Array.from({ length: 12 }, (_, i) => Object.assign(menuItem("Row " + i, i === 9 ? chosen : {}), { offsetTop: 32 * i, offsetHeight: 32 })));
      body.replaceChildren(button);
      button.click();
      assert.equal(focusedWords(), want);
      closeMenu();
    });
  }
});

test("a menu with a chosen row stays where that shows, unless the focus goes elsewhere in it", async (t) => {
  for (const { key, want } of [{ key: "ArrowDown", want: ["Row 5", true] }, { key: "ArrowUp", want: ["Row 11", false] }]) {
    await t.test(key, () => {
      let isStill = null;
      const rowOf = (i) => {
        const row = menuItem("Row " + i, i === 5 ? { checked: true } : {}), { focus } = row;
        return Object.assign(row, { offsetTop: 32 * i, offsetHeight: 32, focus({ preventScroll } = {}) { isStill = preventScroll; focus.call(row); } });
      };
      const button = menuButton(secondaryButton("Go"), () => Array.from({ length: 12 }, (_, i) => rowOf(i)));
      body.replaceChildren(button);
      button.focus();
      pressKey(key);
      assert.deepEqual([focusedWords(), isStill], want);
      closeMenu();
    });
  }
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

test("what opens from a form's button gives its field the focus, where that is the heir", () => {
  const field = h("input", { "aria-label": "Message" });
  body.append(field);
  for (const leave of [() => pressKey("Escape"), () => shown().querySelector(".menu-item").click()]) {
    openOver(menu("Ask", [menuItem("Builder")]), sort, { heir: field });
    leave();
    assert.deepEqual([shown(), document.activeElement === field], [null, true]);
  }
});

test("a menu that takes the focus itself picks no row by a key, and one that writes goes on in the heir", async (t) => {
  const field = h("input", { "aria-label": "Message" }), pressRow = (key) => () => { pressKey("ArrowDown"); return pressKey(key); };
  const cases = [
    { name: "Enter", press: () => pressKey("Enter"), wantOpen: true },
    { name: "Enter held", press: () => pressKey("Enter", { repeat: true }), wantOpen: true },
    { name: "an arrow", press: () => pressKey("ArrowDown"), wantOpen: true, wantRow: true },
    { name: "a letter", press: () => pressKey("a") },
    { name: "a letter on a row", press: pressRow("é") },
    { name: "Space", press: () => pressKey(" ") },
    { name: "Space on a row, which presses it", press: pressRow(" "), wantOpen: true, wantRow: true },
    { name: "Backspace", press: () => pressKey("Backspace") },
    { name: "a word being composed", press: () => pressKey("Process", { isComposing: true }) },
    { name: "a shortcut", press: () => pressKey("a", { ctrlKey: true }), wantOpen: true },
  ];
  for (const { name, press, wantOpen = false, wantRow = false } of cases) {
    await t.test(name, () => {
      body.replaceChildren(sort, field);
      const el = menu("Ask", [menuItem("Builder", { onclick: () => taken.push("Builder") })]);
      openOver(el, sort, { heir: field, focusOn: "itself" });
      assert.equal(document.activeElement === el, true);
      press();
      const at = document.activeElement;
      assert.deepEqual([!!shown(), at === field, at === el.querySelector(".menu-item"), taken], [wantOpen, !wantOpen, wantRow, []]);
    });
  }
  await t.test("a menu whose button has the focus back keeps such a key", () => {
    sort.click();
    assert.deepEqual([pressKey("a").defaultPrevented, focusedWords()], [false, "Name"]);
  });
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
  assert.deepEqual([shown().style.left, shown().style.top, drawn.getAttribute("aria-expanded"), sort.getAttribute("aria-expanded")], ["300px", "136px", "true", "false"]);
  fire(drawn, "pointerdown");
  assert.ok(shown(), "a press on it is no press elsewhere");
  pressKey("Escape");
  assert.deepEqual([shown(), document.activeElement === drawn, drawn.getAttribute("aria-expanded")], [null, true, "false"]);
  handOver(sort);
  assert.equal(sort.getAttribute("aria-expanded"), "false", "nothing is open");
});

test("what is open closes as the window's new width hides its button, and stays by one that shows", () => {
  sort.click();
  fire(window, "resize");
  assert.ok(shown());
  sort.hidden = true;
  fire(window, "resize");
  assert.equal(shown(), null);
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
  after.focus();
  assert.ok(shown(), "the mouse still rests on it, wherever the focus goes");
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

test("the mouse crosses the gap to a menu that opened on a hover over a bridge, which goes with it", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const more = Object.assign(menuButton(secondaryButton("More"), () => [menuItem("Rename")], { hover: true, gap: 12 }), { left: 100, top: 20, offsetWidth: 80, offsetHeight: 36 });
  const bridge = () => body.querySelector(".app-popover-bridge");
  body.append(more);
  more.click();
  assert.equal(bridge(), null, "one that a click opened stays without");
  closeMenu();
  fire(more, "pointerenter", { pointerType: "mouse" });
  t.mock.timers.tick(100);
  Object.assign(shown(), { left: 60, top: 68, offsetWidth: 160, offsetHeight: 200 });
  fire(window, "resize");
  assert.deepEqual(["left", "top", "width", "height"].map((side) => bridge().style[side]), ["60px", "56px", "160px", "12px"], "as wide as both");
  fire(bridge(), "pointerover");
  fire(bridge(), "pointerdown");
  t.mock.timers.tick(1000);
  assert.ok(shown(), "the mouse may rest there, or press");
  fire(after, "pointerover");
  t.mock.timers.tick(200);
  assert.deepEqual([shown(), bridge()], [null, null]);
});

test("a menu's rows are drawn again in place, and the one that had the focus keeps it", async (t) => {
  const issue = (words, href) => menuItem(words, { href });
  const reading = [issue("All issues", "/issues"), issue("Rotate keys", "/issues/61"), menuItem("New issue")];
  const agents = (builder) => [menuItem("All agents", { href: "/agents" }), menuItem("Builder", { tail: builder }), menuItem("Reviewer", { tail: "free" })];
  const themes = () => segmentedControl("Theme", ["Light", "Dark"].map((name) => ({ value: name, glyph: "sun", "aria-label": name })), "Light", () => {});
  const cases = [
    { name: "by where it leads", focused: "Rotate keys", next: [issue("All issues", "/issues"), issue("Show pushes", "/issues/42"), issue("Rotate API keys", "/issues/61"), menuItem("New issue")], want: "Rotate API keys" },
    { name: "by what it says, where it leads nowhere", focused: "New issue", next: [issue("All issues", "/issues"), menuItem("New issue")], want: "New issue" },
    { name: "by its words, whatever its tail says by now", reading: agents("fixing #1"), focused: "Builder", next: agents("free"), want: "Builder" },
    { name: "by its name, where it is an icon alone", reading: [themes()], focused: "Dark", next: [themes()], want: "Dark" },
    { name: "the menu itself, once it is gone", focused: "Rotate keys", next: [issue("All issues", "/issues"), menuItem("New issue")], want: "Issues" },
  ];
  // nameOf is what a row, or the menu, is called, without its tail.
  const nameOf = (row) => row.getAttribute("aria-label") ?? row.querySelector(".menu-item-words").textContent;
  for (const { name, reading: rowsRead = reading, focused, next, want } of cases) {
    await t.test(name, () => {
      closeMenu();
      let rows = rowsRead, redraw;
      const button = menuButton(secondaryButton("Issues"), (again) => { redraw = again; return rows; });
      body.append(button);
      button.click();
      const el = shown();
      el.querySelectorAll(".menu-item, .segment").find((row) => nameOf(row) === focused).focus();
      rows = next;
      redraw();
      assert.deepEqual([shown() === el, next.every((row) => el.contains(row)), el.contains(document.activeElement)], [true, true, true]);
      assert.equal(nameOf(document.activeElement), want);
    });
  }
});

test("a menu whose rows are drawn again stands where its new size has the room", () => {
  let redraw;
  const button = Object.assign(menuButton(secondaryButton("Issues"), (again) => { redraw = again; return [menuItem("All issues")]; }, { align: "end" }), { left: 400, top: 800, offsetWidth: 100, offsetHeight: 32 });
  body.append(button);
  button.click();
  assert.deepEqual([shown().style.left, shown().style.top], ["500px", "836px"]);
  Object.assign(shown(), { offsetWidth: 280, scrollHeight: 300 });
  redraw();
  assert.deepEqual([shown().style.left, shown().style.top, shown().style.bottom], ["220px", "auto", "104px"], "over its button");
});

test("a menu whose rows are drawn again stays scrolled where it was", () => {
  let redraw;
  const button = menuButton(secondaryButton("Repositories"), (again) => { redraw = again; return [menuItem("api"), menuItem("website")]; });
  body.append(button);
  button.click();
  shown().scrollTop = 120;
  redraw();
  assert.equal(shown().scrollTop, 120);
});

test("a menu that opened on a hover loses its bridge once the focus is in it", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const button = menuButton(secondaryButton("Issues"), () => [menuItem("All issues")], { hover: true });
  body.append(button);
  fire(button, "pointerenter", { pointerType: "mouse" });
  t.mock.timers.tick(1000);
  assert.notEqual(body.querySelector(".app-popover-bridge"), null);
  button.click();
  assert.deepEqual([shown() === null, body.querySelector(".app-popover-bridge")], [false, null], "its viewer's now: a click under the button reaches the page");
});

test("only the opening that a menu's rows were read for has them drawn again", async () => {
  const redraws = [];
  let count = 0;
  const button = menuButton(secondaryButton("Issues"), (redraw) => { redraws.push(redraw); return [menuItem("Issue " + ++count)]; }, { hover: true });
  body.append(button);
  button.click();
  after.focus();
  redraws[0]();
  assert.deepEqual([shown(), count], [null, 1], "closed meanwhile");
  button.click();
  redraws[0]();
  assert.equal(shown().textContent, "Issue 2", "opened again since");
  redraws[1]();
  assert.equal(shown().textContent, "Issue 3");
  closeMenu();
  const read = menuButton(secondaryButton("Agents"), (redraw) => { redraws.push(redraw); return Promise.resolve([menuItem("Agent " + ++count)]); });
  body.append(read);
  read.click();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(shown().textContent, "Agent 4");
  redraws.at(-1)();
  closeMenu();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(shown(), null, "closed while its rows were read again");
});

test("a press whose rows are read first opens them unless its viewer asked for something else since", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const rest = (button) => { fire(button, "pointerenter", { pointerType: "mouse" }); t.mock.timers.tick(100); };
  const cases = [
    { name: "nothing since", act() {}, want: "Agent" },
    { name: "another, which is open", act: ({ other }) => other.click(), want: "Labels" },
    { name: "another, which is closed again", act: ({ other }) => { other.click(); other.click(); }, want: undefined },
    { name: "another, whose rows come first", act: ({ slower }) => slower.click(), want: "Slower" },
    { name: "none, though a hover opened a menu", act: ({ hovered }) => rest(hovered), want: "Agent" },
    { name: "none, though a hover opened a menu that closed again", act: ({ hovered }) => { rest(hovered); fire(body, "pointerover"); t.mock.timers.tick(200); }, want: "Agent" },
    { name: "one that keeps open what a hover opened", act: ({ hovered }) => { rest(hovered); hovered.click(); }, want: "Hovered" },
    { name: "a row of a menu that a hover opened", act: ({ hovered }) => { rest(hovered); shown().querySelector("[role=menuitem]").click(); }, want: undefined },
    { name: "Escape, which closes what a hover opened", act: ({ hovered }) => { rest(hovered); pressKey("Escape"); }, want: undefined },
    { name: "one that opened a dialog", act: () => showDialog(h("dialog", {}, h("button", {}, "Create"))), want: undefined },
  ];
  for (const { name, act, want } of cases) {
    await t.test(name, async () => {
      closeMenu();
      const { promise, resolve } = Promise.withResolvers();
      const read = menuButton(secondaryButton("Agents"), () => promise), other = menuButton(secondaryButton("Labels"), () => [menuItem("Labels")]);
      const slower = menuButton(secondaryButton("Slower"), () => Promise.resolve([menuItem("Slower")])), hovered = menuButton(secondaryButton("Hovered"), () => [menuItem("Hovered")], { hover: true });
      body.replaceChildren(read, other, slower, hovered);
      read.click();
      act({ other, slower, hovered });
      for (let turn = 0; turn < 4; turn++) await Promise.resolve();
      resolve([menuItem("Agent")]);
      for (let turn = 0; turn < 4; turn++) await Promise.resolve();
      assert.equal(shown()?.textContent, want);
    });
  }
});

test("a row that has its menu drawn again leaves it open", () => {
  let isFailed = true;
  const button = menuButton(secondaryButton("Issues"), (redraw) => (isFailed ? menuItem("Try again", { keepsOpen: true, onclick: () => { isFailed = false; redraw(); } }) : menuItem("All issues")));
  body.append(button);
  button.click();
  document.activeElement.click();
  assert.deepEqual([shown().textContent, document.activeElement === shown()], ["All issues", true]);
  pressKey("ArrowDown");
  assert.equal(focusedWords(), "All issues");
});

test("a link's menu opens beside where the link leads", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const followed = [];
  const heard = (e) => { if (e.target.closest("a")) followed.push(e.defaultPrevented); };
  document.addEventListener("click", heard);
  t.after(() => document.removeEventListener("click", heard));
  const place = menuButton(ghostButton("Issues", { href: "/acme/issues" }), () => [menuItem("All issues", { href: "/acme/issues" }), menuItem("Epics")], { hover: true });
  const press = (pointerType, detail = 1) => { if (pointerType) fire(place, "pointerdown", { pointerType }); return fire(place, "click", { detail }); };
  const rest = () => { fire(place, "pointerenter", { pointerType: "mouse" }); t.mock.timers.tick(100); };
  const cases = [
    { name: "a click leads there, and opens nothing", act: () => press("mouse"), followed: [false], open: false },
    { name: "Enter too", act: () => press(null, 0), followed: [false], open: false },
    { name: "a click before the mouse has rested opens nothing later", act: () => { fire(place, "pointerenter", { pointerType: "mouse" }); press("mouse"); t.mock.timers.tick(100); }, followed: [false], open: false },
    { name: "a click closes what the hover opened, and leads there", act: () => { rest(); return press("mouse"); }, followed: [false], open: false },
    { name: "a finger's first tap opens its menu on its first row", act: () => press("touch"), followed: [], isPrevented: true, open: true, focused: "All issues" },
    { name: "the next leads there", act: () => { press("touch"); return press("touch"); }, followed: [false], open: false },
    { name: "Enter leads there after a finger's press that came to nothing", act: () => { fire(place, "pointerdown", { pointerType: "touch" }); press(null, 0); }, followed: [false], open: false },
    { name: "the down arrow opens its menu on its first row", act: () => { place.focus(); pressKey("ArrowDown"); }, followed: [], open: true, focused: "All issues" },
    { name: "the down arrow goes into a menu that a hover opened", act: () => { place.focus(); rest(); pressKey("ArrowDown"); }, followed: [], open: true, focused: "All issues" },
    { name: "a hover opens its menu, and leaves the focus", act: rest, followed: [], open: true, focused: "" },
  ];
  for (const { name, act, followed: want, isPrevented = false, open, focused } of cases) {
    await t.test(name, () => {
      body.append(place);
      const pressed = act();
      assert.deepEqual([followed.splice(0), Boolean(pressed?.defaultPrevented), Boolean(shown())], [want, isPrevented, open]);
      if (open) assert.equal(document.activeElement === body ? "" : focusedWords(), focused);
      if (!open || !focused) return;
      pressKey("Escape");
      assert.deepEqual([shown(), document.activeElement === place], [null, true]);
    });
  }
});

test("a hover over a link leaves what the page has open, and what was picked in it", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const saved = [];
  const labels = choicesButton(secondaryButton("Labels"), [{ id: "bug", name: "Bug" }, { id: "chore", name: "Chore" }], (added) => saved.push(added.map((c) => c.name)));
  const place = menuButton(ghostButton("Issues", { href: "/acme/issues" }), () => [menuItem("All issues")], { hover: true });
  body.append(place, labels);
  labels.click();
  document.activeElement.click();
  const { activeElement } = document;
  fire(place, "pointerenter", { pointerType: "mouse" });
  t.mock.timers.tick(1000);
  assert.deepEqual([shown().getAttribute("aria-label"), document.activeElement === activeElement, saved], ["Labels", true, []]);
  labels.click();
  assert.deepEqual(saved, [["Bug"]]);
});

test("the mouse goes from one place's menu to the next one's", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const places = ["Issues", "Agents"].map((name) => menuButton(ghostButton(name, { href: "/" + name }), () => [menuItem("All of them")], { hover: true }));
  body.append(...places);
  for (const place of places) {
    fire(place, "pointerenter", { pointerType: "mouse" });
    fire(place, "pointerover");
    t.mock.timers.tick(100);
    assert.deepEqual([body.querySelectorAll(".app-popover").length, shown().getAttribute("aria-label")], [1, place.textContent]);
    fire(place, "pointerleave");
  }
});

test("a menu that the focus went into stays as the mouse leaves it, and as it rests on another place", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const [issues, agents] = ["Issues", "Agents"].map((name) => menuButton(ghostButton(name, { href: "/" + name }), () => [menuItem("All of them"), menuItem("One")], { hover: true }));
  const rest = (place) => { fire(place, "pointerenter", { pointerType: "mouse" }); fire(place, "pointerover"); t.mock.timers.tick(100); };
  const leave = () => { fire(issues, "pointerleave"); fire(after, "pointerover"); t.mock.timers.tick(150); };
  const pressDown = () => { issues.focus(); pressKey("ArrowDown"); };
  const cases = [
    { name: "by the down arrow", act: () => { pressDown(); leave(); } },
    { name: "by the down arrow, right after the mouse left", act: () => { leave(); pressDown(); } },
    { name: "by a press in it", act: () => { shown().querySelector(".menu-item").focus(); leave(); } },
  ];
  for (const { name, act } of cases) {
    await t.test(name, () => {
      body.append(issues, agents);
      rest(issues);
      act();
      t.mock.timers.tick(1000);
      rest(agents);
      t.mock.timers.tick(1000);
      assert.deepEqual([shown()?.getAttribute("aria-label"), focusedWords()], ["Issues", "All of them"]);
      closeMenu();
    });
  }
});

test("a hover whose rows are read first opens its menu only where it still would", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const saved = [];
  const choose = () => choicesButton(secondaryButton("Labels"), [{ id: "bug", name: "Bug" }, { id: "chore", name: "Chore" }], (added) => saved.push(added.map((c) => c.name)));
  const link = () => ghostButton("Issues", { href: "/acme/issues" });
  const cases = [
    { name: "where the mouse still rests", act() {}, want: "Issues", focused: false },
    { name: "in the place of another that a hover opened", act: ({ other }) => { fire(other, "pointerenter", { pointerType: "mouse" }); t.mock.timers.tick(100); }, want: "Issues", focused: false },
    { name: "not once the mouse left", act: ({ place }) => fire(place, "pointerleave"), want: null },
    { name: "not over what a press opened, whose choice stays unsaved", act: ({ labels }) => { labels.click(); document.activeElement.click(); }, want: "Labels", focused: true },
    { name: "not once a click led to the place", act: ({ place }) => fire(place, "click", { detail: 1 }), want: null },
    { name: "with the focus, once a click asked for it", draw: () => secondaryButton("Issues"), act: ({ place }) => place.click(), want: "Issues", focused: true },
    { name: "with the focus, once the down arrow asked for it", act: ({ place }) => { place.focus(); pressKey("ArrowDown"); }, want: "Issues", focused: true },
  ];
  for (const { name, draw = link, act, want, focused = false } of cases) {
    await t.test(name, async () => {
      closeMenu();
      saved.length = 0;
      const answers = [];
      const place = menuButton(draw(), () => new Promise((resolve) => answers.push(() => resolve([menuItem("All issues")]))), { hover: true });
      const other = menuButton(ghostButton("Agents", { href: "/acme/agents" }), () => [menuItem("All agents")], { hover: true }), labels = choose();
      body.replaceChildren(place, other, labels);
      body.focus();
      fire(place, "pointerenter", { pointerType: "mouse" });
      t.mock.timers.tick(100);
      act({ place, other, labels });
      answers.forEach((answer) => answer());
      for (let i = 0; i < 4; i++) await Promise.resolve();
      assert.deepEqual([shown()?.getAttribute("aria-label") ?? null, Boolean(shown()?.contains(document.activeElement)), saved], [want, focused, []]);
    });
  }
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
    { name: "with its middle at its button's", at: { left: 400, top: 100 }, align: "center", want: { left: "310px", top: "136px", bottom: "auto", maxHeight: "756px" } },
    { name: "as far under it as it is told", at: { left: 400, top: 100 }, room: { gap: 12 }, want: { left: "400px", top: "144px", bottom: "auto", maxHeight: "748px" } },
    { name: "as far over it", at: { left: 400, top: 840 }, room: { gap: 12 }, want: { left: "400px", top: "auto", bottom: "72px", maxHeight: "820px" } },
    { name: "no higher than it is told", at: { left: 400, top: 100 }, room: { maxHeight: 480 }, want: { left: "400px", top: "136px", bottom: "auto", maxHeight: "480px" } },
    { name: "under it, where that has the room for as high as it may be", at: { left: 400, top: 750 }, room: { maxHeight: 90 }, want: { left: "400px", top: "786px", bottom: "auto", maxHeight: "90px" } },
    { name: "within the window's end", at: { left: 1080, top: 100 }, want: { left: "912px", top: "136px", bottom: "auto", maxHeight: "756px" } },
    { name: "within the window's start", at: { left: 20, top: 100 }, align: "end", want: { left: "8px", top: "136px", bottom: "auto", maxHeight: "756px" } },
  ];
  for (const { name, at, align, room, want } of cases) {
    await t.test(name, () => {
      const el = menu("Sort", []), button = secondaryButton("Sort");
      Object.assign(el, { offsetWidth: 280, offsetHeight: 200, clientHeight: 200, scrollHeight: 200 });
      Object.assign(button, { offsetWidth: 100, offsetHeight: 32, ...at });
      place(el, button, align, room);
      const { left, top, bottom, maxHeight } = el.style;
      assert.deepEqual({ left, top, bottom, maxHeight }, want);
    });
  }
});
