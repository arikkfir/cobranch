// Tests of the dialogs a page opens (lib/dialog.js): what has the focus as one opens, what closes it, and what its
// action does while it runs, once it is done and when it fails. What one looks like is in overlay.test.js. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";
import { ask, openDialog, showDialog, showOnce } from "../public/assets/lib/dialog.js";
import { h } from "../public/assets/lib/dom.js";
import { secondaryButton } from "../public/assets/lib/ui/actions.js";
import { fullSizeDialog, menuButton, menuItem } from "../public/assets/lib/ui/overlay.js";

const { body } = document;
beforeEach(() => body.replaceChildren());
const settled = () => new Promise(setImmediate);
const buttonIn = (el, words) => el.querySelectorAll("button").find((button) => (button.getAttribute("aria-label") || button.textContent) === words);
const submit = (el) => { el.querySelector("form").dispatchEvent({ type: "submit" }); return settled(); };
// press presses the pointer on one element and lets it go on another, or on the same: the click is the dialog's where the
// two differ, as a browser gives it to what holds both.
const press = (from, to = from) => { from.dispatchEvent({ type: "pointerdown", bubbles: true }); (from === to ? to : from.closest("dialog")).click(); };
const focused = () => document.activeElement.getAttribute("name") ?? document.activeElement.textContent;

test("a dialog opens with the focus on what a person does first", async (t) => {
  const field = (name, attrs) => h("input", { name, ...attrs });
  const cases = [
    { name: "its first field", body: [field("email"), field("role")], action: "Invite", want: "email" },
    { name: "the first that takes words", body: [field("email", { disabled: true }), field("role")], action: "Invite", want: "role" },
    { name: "the one that asks for it", body: [field("email"), field("role", { autofocus: "" })], action: "Invite", want: "role" },
    { name: "Cancel, before a step that can't be undone", body: "It goes for good.", action: "Delete", danger: true, want: "Cancel" },
    { name: "Close, where there is nothing else to do", body: "Read this.", want: "Close" },
  ];
  for (const { name, want, ...drawn } of cases) {
    await t.test(name, () => {
      body.focus();
      openDialog({ title: "A question", ...drawn });
      assert.equal(focused(), want);
    });
  }
});

test("a dialog leaves the page as it closes, however that is, and closes what was open in it", async (t) => {
  const cases = [
    { name: "Cancel", close: (el) => buttonIn(el, "Cancel").click() },
    { name: "the x", close: (el) => buttonIn(el, "Close").click() },
    { name: "a press on the scrim", close: (el) => press(el) },
    { name: "Escape, which the browser hears", close: (el) => el.close() },
  ];
  for (const { name, close } of cases) {
    await t.test(name, () => {
      const role = menuButton(secondaryButton("Role"), () => [menuItem("Owner")]);
      const el = openDialog({ title: "Invite someone", body: role, action: "Invite", submit: () => assert.fail("it does nothing") });
      assert.equal(el.open, true);
      role.click();
      const title = el.querySelector(".dialog-title");
      press(title);
      press(title, el);
      assert.equal(body.contains(el), true, "a press in it doesn't close it, nor does a selection that ends outside it");
      close(el);
      assert.deepEqual([body.contains(el), role.getAttribute("aria-expanded")], [false, "false"]);
    });
  }
});

test("a dialog that holds what was written asks before it closes, and not while its action runs", async () => {
  const done = Promise.withResolvers(), written = h("textarea", {});
  const el = openDialog({ title: "A new issue", body: written, action: "Create", submit: () => done.promise, question: () => (written.value ? ["Discard it?", "What you wrote goes with it.", "Discard"] : null) });
  const escape = () => { const e = { type: "keydown", key: "Escape", isPrevented: false, preventDefault() { this.isPrevented = true; } }; el.dispatchEvent(e); return e.isPrevented; };
  const asked = () => body.querySelectorAll("dialog").at(-1);
  written.value = "Links open";
  for (const leave of [() => assert.equal(escape(), true, "the browser closes nothing"), () => press(el), () => buttonIn(el, "Close").click(), () => el.dispatchEvent({ type: "cancel", preventDefault() {} })]) {
    leave();
    assert.equal(asked().querySelector(".dialog-title").textContent, "Discard it?");
    buttonIn(asked(), "Cancel").click();
    await settled();
    assert.equal(asked(), el, "it stays, with what was written");
  }
  submit(el);
  escape();
  press(el);
  assert.equal(asked(), el, "nothing closes it, or asks, while its action runs");
  done.reject(new Error("No network."));
  await settled();
  escape();
  await submit(asked());
  await settled();
  assert.equal(asked(), undefined, "Discard closes both");
});

test("a dialog that holds nothing yet closes unasked", () => {
  const el = openDialog({ title: "A new issue", body: h("textarea", {}), action: "Create", question: () => null });
  press(el);
  assert.equal(body.contains(el), false);
});

// goBack takes the viewer to address, as Back or Forward does.
const goBack = (address) => { location.href = new URL(address, location.href).href; window.dispatchEvent({ type: "popstate" }); };

test("a dialog closes as its viewer goes Back or Forward, but for one that only its button closes", () => {
  goBack("/acme/issues");
  const el = openDialog({ title: "Rename web", body: h("input", {}), action: "Rename" }), secret = showOnce({ title: "web is ready", text: "Copy it now.", value: "cbk_1", name: "Secret" });
  goBack("/acme/issues#comments");
  assert.equal(body.contains(el), true, "a fragment is of the same page");
  goBack("/acme");
  assert.deepEqual([body.contains(el), body.contains(secret)], [false, true]);
});

test("a dialog whose action runs stays as its viewer goes Back, and closes once it is done", async () => {
  goBack("/acme/issues");
  const done = Promise.withResolvers(), el = openDialog({ title: "Rename web", body: h("input", {}), action: "Rename", submit: () => done.promise });
  await submit(el);
  goBack("/acme");
  assert.equal(body.contains(el), true);
  done.resolve();
  await settled();
  assert.equal(body.contains(el), false);
});

test("what shows a secret once opens on Copy, and only its own button closes it", () => {
  const el = showOnce({ title: "web is ready", text: "Copy it now.", value: "cbk_1", name: "Secret", note: "It never ends." }), escape = { type: "cancel", isPrevented: false, preventDefault() { this.isPrevented = true; } };
  assert.equal(focused(), "Copy");
  press(el);
  el.dispatchEvent(escape);
  assert.deepEqual([escape.isPrevented, body.contains(el), buttonIn(el, "Close")], [true, true, undefined]);
  buttonIn(el, "I copied it").click();
  assert.equal(body.contains(el), false);
});

test("a dialog's action is busy while it runs, and closes the dialog once it is done", async () => {
  const done = Promise.withResolvers();
  const el = openDialog({ title: "Rename web", body: h("input", {}), action: "Rename", submit: () => done.promise }), button = buttonIn(el, "Rename");
  await submit(el);
  assert.deepEqual([button.disabled, body.contains(el)], [true, true]);
  done.resolve();
  await settled();
  assert.equal(body.contains(el), false);
});

test("a dialog's second action tells which was pressed, and the first waits meanwhile", async () => {
  const pressed = [], tries = [Promise.reject(new Error("No network.")), Promise.resolve()];
  const el = openDialog({ title: "Answer or ask for changes", body: h("textarea", {}), action: "Approve with answers", also: "Ask for changes", submit: (isSecond) => { pressed.push(isSecond); return tries.shift(); } });
  const approve = buttonIn(el, "Approve with answers"), changes = buttonIn(el, "Ask for changes");
  el.querySelector("form").reportValidity = () => false;
  changes.click();
  assert.deepEqual([pressed, buttonIn(el, "Cancel")], [[], undefined], "a field that holds nothing says so first");
  el.querySelector("form").reportValidity = () => true;
  changes.click();
  assert.deepEqual([changes.disabled, approve.disabled], [true, true]);
  await settled();
  assert.deepEqual([body.contains(el), changes.disabled, approve.disabled], [true, false, false], "it stays, to try again");
  await submit(el);
  assert.deepEqual([pressed, body.contains(el)], [[true, false], false]);
});

test("a dialog whose action fails stays, to try again, and says why unless a field does", async (t) => {
  const cases = [
    { name: "it says why", err: new Error("It is taken."), says: "It is taken." },
    { name: "a field says it", err: Object.assign(new Error("It is taken."), { shown: true }), says: null },
  ];
  for (const { name, err, says } of cases) {
    await t.test(name, async () => {
      const answers = [Promise.reject(err), Promise.resolve()];
      const el = openDialog({ title: "Rename web", body: h("input", {}), action: "Rename", submit: () => answers.shift() }), refusal = el.querySelector("[role=alert]");
      await submit(el);
      assert.deepEqual([body.contains(el), buttonIn(el, "Rename").disabled, refusal.hidden ? null : refusal.textContent], [true, false, says]);
      await submit(el);
      assert.deepEqual([body.contains(el), refusal.hidden], [false, true]);
    });
  }
});

test("ask takes its step once its button is pressed, and answers once it is closed", async () => {
  const deleted = [];
  const asked = (id) => ask("Delete " + id + "?", "It goes for good.", "Delete", async () => { deleted.push(id); });
  const cancelled = asked("a");
  assert.equal(buttonIn(body, "Delete").className, "button button-destructive button-l");
  buttonIn(body, "Cancel").click();
  await cancelled;
  const pressed = asked("b");
  await submit(body.querySelector("dialog"));
  await pressed;
  assert.deepEqual(deleted, ["b"]);
});

test("a drawing at its full size closes on a press outside it, and its page hears it", () => {
  let closedCount = 0;
  const el = showDialog(fullSizeDialog("Diagram", h("img", {}), { onclose: () => closedCount++ }));
  press(el.querySelector("img"));
  press(el.querySelector("img"), el);
  assert.equal(closedCount, 0);
  press(el);
  assert.deepEqual([closedCount, body.contains(el)], [1, false]);
});
