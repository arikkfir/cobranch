// Tests of the Console's keyboard shortcuts (lib/shortcuts.js): the conversation's is ⌘J on a Mac and Ctrl+J
// elsewhere, with no other modifier, and the palette's the same with K; and toggleConversation answers it only once a
// press and only where a toggle of the conversation's shows; ⌘Enter (Ctrl+Enter elsewhere) in a text area sends its form
// as its button would, and only while it can be sent; and Escape leaves the page only when nothing else takes it. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { conversationKey, conversationKeyARIA, conversationKeyName, focusComposer, focusField, hintSend, leavePage, paletteKey, paletteKeyARIA, paletteKeyName, sendForm, sendKey, sendKeyARIA, sendKeyName, toggleConversation } from "../public/assets/lib/shortcuts.js";

const key = (over) => ({ key: "j", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...over });

test("conversationKey", () => {
  const cases = [
    { name: "⌘J on a Mac", e: key({ metaKey: true }), onMac: true, want: true },
    { name: "⌘J with Caps Lock", e: key({ key: "J", metaKey: true }), onMac: true, want: true },
    { name: "Ctrl+J on a Mac breaks a line", e: key({ ctrlKey: true }), onMac: true, want: false },
    { name: "Ctrl+J elsewhere", e: key({ ctrlKey: true }), onMac: false, want: true },
    { name: "the Windows key with J elsewhere", e: key({ metaKey: true }), onMac: false, want: false },
    { name: "both modifiers", e: key({ metaKey: true, ctrlKey: true }), onMac: true, want: false },
    { name: "J alone", e: key({}), onMac: true, want: false },
    { name: "with Shift", e: key({ metaKey: true, shiftKey: true }), onMac: true, want: false },
    { name: "with Alt", e: key({ ctrlKey: true, altKey: true }), onMac: false, want: false },
    { name: "another letter", e: key({ key: "k", metaKey: true }), onMac: true, want: false },
    { name: "an event with no key", e: key({ key: undefined, metaKey: true }), onMac: true, want: false },
  ];
  for (const c of cases) assert.equal(conversationKey(c.e, c.onMac), c.want, c.name);
});

test("focusField", () => {
  const cases = [
    { name: "the field's letter", want: true }, { name: "its letter with Caps Lock", e: { key: "T" }, want: true }, { name: "another letter", e: { key: "u" } }, { name: "a held key", e: { repeat: true } },
    { name: "with a modifier", e: { metaKey: true } }, { name: "typed in a field, a menu or a dialog", isTyped: true }, { name: "taken already", e: { defaultPrevented: true } }, { name: "a field that doesn't show", isHidden: true },
  ];
  for (const { name, e, isTyped, isHidden, want = false } of cases) {
    const seen = { prevented: false, focused: false };
    const field = { getAttribute: () => "T", getClientRects: () => (isHidden ? [] : [{}]), focus: () => { seen.focused = true; } };
    globalThis.document = { querySelectorAll: () => [field] };
    focusField({ ...key({ key: "t" }), target: { closest: () => (isTyped ? {} : null) }, preventDefault: () => { seen.prevented = true; }, ...e });
    delete globalThis.document;
    assert.deepEqual(seen, { prevented: want, focused: want }, name);
  }
});

test("leavePage", () => {
  const cases = [
    { name: "Escape", want: true }, { name: "another key", e: { key: "Enter" } }, { name: "a held Escape, which closed something", e: { repeat: true } }, { name: "with a modifier", e: { shiftKey: true } },
    { name: "taken by a menu, a card or a list", e: { defaultPrevented: true } }, { name: "in a field", isTyped: true }, { name: "with a dialog open, which the browser closes", hasDialog: true },
    { name: "on a page of no list", isLeft: false, wantAsked: true },
  ];
  for (const { name, e, isTyped, hasDialog, isLeft = true, want = false, wantAsked = want } of cases) {
    const seen = { prevented: false, asked: false };
    globalThis.document = { querySelector: () => (hasDialog ? {} : null) };
    leavePage({ ...key({ key: "Escape" }), target: { closest: () => (isTyped ? {} : null) }, preventDefault: () => { seen.prevented = true; }, ...e }, () => { seen.asked = true; return isLeft; });
    delete globalThis.document;
    assert.deepEqual(seen, { prevented: want, asked: wantAsked }, name);
  }
});

test("conversationKeyName", () => {
  assert.equal(conversationKeyName(true), "⌘J");
  assert.equal(conversationKeyName(false), "Ctrl+J");
  assert.equal(conversationKeyARIA(true), "Meta+J");
  assert.equal(conversationKeyARIA(false), "Control+J");
});

test("the palette's shortcut", () => {
  const cases = [
    { name: "⌘K on a Mac", e: key({ key: "k", metaKey: true }), onMac: true, want: true },
    { name: "Ctrl+K on a Mac deletes to the line's end", e: key({ key: "k", ctrlKey: true }), onMac: true, want: false },
    { name: "Ctrl+K elsewhere", e: key({ key: "K", ctrlKey: true }), onMac: false, want: true },
    { name: "with Shift", e: key({ key: "k", ctrlKey: true, shiftKey: true }), onMac: false, want: false },
    { name: "the conversation's", e: key({ metaKey: true }), onMac: true, want: false },
  ];
  for (const c of cases) assert.equal(paletteKey(c.e, c.onMac), c.want, c.name);
  assert.deepEqual([true, false].map((onMac) => [paletteKeyName(onMac), paletteKeyARIA(onMac)]), [["⌘K", "Meta+K"], ["Ctrl+K", "Control+K"]]);
});

test("toggleConversation", () => {
  const cases = [
    { name: "opens a closed conversation", isHostHidden: true, wantOpen: true },
    { name: "closes an open one", isHostHidden: false, wantOpen: false },
    { name: "closing from inside it focuses the toggle", isHostHidden: false, within: true, wantOpen: false, wantFocus: true },
    { name: "unless closing it gave the focus to something else, such as the ask bar", isHostHidden: false, within: true, given: {}, wantOpen: false },
    { name: "opening never moves the focus", isHostHidden: true, within: true, wantOpen: true },
    { name: "a held key toggles once", e: { repeat: true }, isHostHidden: true },
    { name: "another key", e: { key: "k" }, isHostHidden: true },
    { name: "a page that shows no toggle", toggleShown: false, isHostHidden: true },
  ];
  for (const c of cases) {
    const seen = { prevented: false, focused: false, open: undefined };
    const inside = {}, body = {};
    const toggle = c.toggleShown === false ? undefined : { focus: () => { seen.focused = true; } };
    const host = { hidden: c.isHostHidden, ownerDocument: { body, activeElement: c.within ? inside : null }, contains: (el) => el === inside };
    toggleConversation({ ...key({ metaKey: true }), preventDefault: () => { seen.prevented = true; }, ...c.e }, toggle, host, (open) => { seen.open = open; if (c.given) host.ownerDocument.activeElement = c.given; }, true);
    assert.equal(seen.open, c.wantOpen, c.name);
    assert.equal(seen.prevented, c.wantOpen !== undefined, c.name + ": preventDefault");
    assert.equal(seen.focused, !!c.wantFocus, c.name + ": focus");
  }
});

test("focusComposer", () => {
  const cases = [
    { name: "the shortcut leads to the composer", isTaken: true },
    { name: "a held key does it once", e: { repeat: true }, isTaken: false },
    { name: "another key", e: { key: "k" }, isTaken: false },
    { name: "a conversation that is still read has none, and the browser doesn't get the key", composer: null, isTaken: true },
  ];
  for (const { name, e, composer = {}, isTaken } of cases) {
    let isPrevented = false, focusCount = 0;
    if (composer) composer.focus = () => { focusCount++; };
    focusComposer({ ...key({ metaKey: true }), preventDefault: () => { isPrevented = true; }, ...e }, { querySelector: () => composer }, true);
    assert.deepEqual([isPrevented, focusCount], [isTaken, isTaken && composer ? 1 : 0], name);
  }
});

test("sendKey", () => {
  const enter = (over) => key({ key: "Enter", ...over });
  const cases = [
    { name: "⌘Enter on a Mac", e: enter({ metaKey: true }), onMac: true, want: true },
    { name: "Ctrl+Enter elsewhere", e: enter({ ctrlKey: true }), onMac: false, want: true },
    { name: "Enter alone breaks a line", e: enter({}), onMac: true, want: false },
    { name: "Enter alone elsewhere", e: enter({}), onMac: false, want: false },
    { name: "Ctrl+Enter on a Mac", e: enter({ ctrlKey: true }), onMac: true, want: false },
    { name: "the Windows key with Enter elsewhere", e: enter({ metaKey: true }), onMac: false, want: false },
    { name: "both modifiers", e: enter({ metaKey: true, ctrlKey: true }), onMac: true, want: false },
    { name: "with Shift", e: enter({ metaKey: true, shiftKey: true }), onMac: true, want: false },
    { name: "with Alt", e: enter({ ctrlKey: true, altKey: true }), onMac: false, want: false },
    { name: "another key", e: key({ metaKey: true }), onMac: true, want: false },
  ];
  for (const c of cases) assert.equal(sendKey(c.e, c.onMac), c.want, c.name);
});

test("sendKeyName", () => {
  assert.equal(sendKeyName(true), "⌘Enter");
  assert.equal(sendKeyName(false), "Ctrl+Enter");
  assert.equal(sendKeyARIA(true), "Meta+Enter");
  assert.equal(sendKeyARIA(false), "Control+Enter");
});

// form is as much of a form as sendForm and hintSend use: its text area, holding value, and its elements in order, a
// Cancel before the submit button as a dialog's footer has them, unless o says otherwise. sent lists the buttons it
// was submitted with.
function form(o = {}) {
  const button = (attrs) => ({ type: "submit", disabled: false, title: "", textContent: " Add comment ", attributes: {}, setAttribute(k, v) { this.attributes[k] = v; },
    hasAttribute(k) { return k in this.attributes; }, ...attrs });
  const submit = button(o.button);
  const f = { sent: [], requestSubmit(by) { this.sent.push(by); } };
  const text = { tagName: o.tagName || "TEXTAREA", form: o.formless ? null : f, required: !!o.required, value: o.value ?? "Looks off by one." };
  f.elements = [text, button({ type: "button", textContent: "Cancel" }), ...(o.noSubmit ? [] : [submit, button({ textContent: "Second" })])];
  return { f, text, submit };
}

test("sendForm", () => {
  const cases = [
    { name: "⌘Enter on a Mac sends", want: true },
    { name: "Ctrl+Enter elsewhere sends", e: { metaKey: false, ctrlKey: true }, onMac: false, want: true },
    { name: "a required text area with text sends", o: { required: true }, want: true },
    { name: "an optional text area sends empty", o: { value: "" }, want: true },
    { name: "Enter alone breaks a line", e: { metaKey: false } },
    { name: "Ctrl+Enter on a Mac", e: { metaKey: false, ctrlKey: true } },
    { name: "a held key sends once", e: { repeat: true } },
    { name: "while an IME composes", e: { isComposing: true } },
    { name: "a text area that answered the key itself", e: { defaultPrevented: true } },
    { name: "while sending", o: { button: { disabled: true } } },
    { name: "a required text area that is empty", o: { required: true, value: "" } },
    { name: "a required text area of blanks", o: { required: true, value: " \n " } },
    { name: "a form with no submit button", o: { noSubmit: true } },
    { name: "a text area in no form", o: { formless: true } },
    { name: "an input, which Enter sends by itself", o: { tagName: "INPUT" } },
  ];
  for (const c of cases) {
    const { f, text, submit } = form(c.o);
    let prevented = false;
    sendForm({ ...key({ key: "Enter", metaKey: true }), target: text, defaultPrevented: false, repeat: false, isComposing: false,
      preventDefault: () => { prevented = true; }, ...c.e }, c.onMac ?? true);
    assert.deepEqual(f.sent, c.want ? [submit] : [], c.name);
    assert.equal(prevented, !!c.want, c.name + ": preventDefault");
  }
});

test("hintSend", () => {
  const cases = [
    { name: "on a Mac", onMac: true, wantTitle: "Add comment (⌘Enter)", wantARIA: "Meta+Enter" },
    { name: "elsewhere", onMac: false, wantTitle: "Add comment (Ctrl+Enter)", wantARIA: "Control+Enter" },
    { name: "a button with a title of its own", o: { button: { title: "Send (Enter)" } }, onMac: true, wantTitle: "Send (Enter)" },
    { name: "a hinted button whose label changed", o: { button: { title: "Add comment (⌘Enter)", textContent: "Continue on GitHub", attributes: { "aria-keyshortcuts": "Meta+Enter" } } },
      onMac: true, wantTitle: "Continue on GitHub (⌘Enter)", wantARIA: "Meta+Enter" },
    { name: "a form with no submit button", o: { noSubmit: true }, onMac: true, wantTitle: "" },
    { name: "an input", o: { tagName: "INPUT" }, onMac: true, wantTitle: "" },
  ];
  for (const c of cases) {
    const { text, submit } = form(c.o);
    hintSend({ target: text }, c.onMac);
    assert.equal(submit.title, c.wantTitle, c.name);
    assert.equal(submit.attributes["aria-keyshortcuts"], c.wantARIA, c.name + ": aria-keyshortcuts");
  }
});
