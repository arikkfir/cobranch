// Tests of the conversation host (lib/conversationhost.js): that each of its buttons and its keys open and close it,
// that a page without a conversation has neither, and what a move does to it. What it draws is in conversation.test.js, and
// what its keys are in shortcuts.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { app, answers, settled, tellWindow } from "./support/shell.js";

const { branchSubject } = await import("../public/assets/lib/chat.js");
const { h } = await import("../public/assets/lib/dom.js");
const { frame, showMove } = await import("../public/assets/lib/layout.js");
const { converse, conversationElement, setOpen } = await import("../public/assets/lib/conversationhost.js");
const { showShellPage } = await import("../public/assets/lib/organization.js");
const { showHome } = await import("../public/assets/pages/home.js");
const state = await import("../public/assets/lib/state.js");

const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read"] };
const subjectOf = (key) => ({ key, title: key, scope: "Private to you", chat: "/chats/" + key, post: true });
for (const key of ["org:acme", "agent:a1"]) answers["/chats/" + key + "/threads"] = { threads: [] };
state.setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [] });

// show draws a page whose conversation is subject, or that has none.
async function show(subject) {
  const main = frame({ org, can: () => true, crumbs: [{ label: "Page" }], subject });
  main.append(h("h1", {}, "Page"), h("a", { href: "/acme/issues" }, "Issues"));
  await settled();
}
const buttons = () => app.querySelectorAll('[aria-label="Conversation"]').filter((el) => el.tagName === "BUTTON");
const isHidden = () => buttons().map((button) => button.hidden);
const isPressed = () => buttons().map((button) => button.getAttribute("aria-pressed"));
const isOpen = () => !conversationElement().hidden;
const title = () => conversationElement().querySelector(".app-pane-subject")?.textContent;
// pressKeys presses the pane's keys, and answers whether the Console took them from the browser.
function pressKeys() {
  let isTaken = false;
  tellWindow({ type: "keydown", key: "j", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, preventDefault: () => { isTaken = true; } });
  return isTaken;
}

beforeEach(async () => {
  await show(subjectOf("org:acme"));
  setOpen(false);
});

test("the island's button and a phone's each open and close the pane, and both say which it is", () => {
  assert.equal(buttons().length, 2);
  for (const button of buttons()) {
    button.click();
    assert.deepEqual([isOpen(), isPressed()], [true, ["true", "true"]]);
    button.click();
    assert.deepEqual([isOpen(), isPressed()], [false, ["false", "false"]]);
  }
});

test("the keys open it where only a phone's header shows, and give its button the focus back", async (t) => {
  const [ofIsland, ofPhone] = buttons();
  t.after(() => { ofIsland.parentElement.hidden = false; });
  ofIsland.parentElement.hidden = true;
  assert.deepEqual([pressKeys(), isOpen()], [true, true]);
  await settled();
  conversationElement().querySelector("button").focus();
  pressKeys();
  assert.deepEqual([isOpen(), document.activeElement === ofPhone], [false, true]);
});

test("a page without a conversation", async (t) => {
  // draws are the ways a page has none. Each leaves its buttons their room on the island and in a phone's header.
  const draws = [
    { name: "one that says so", draw: () => show(null) },
    { name: "one that finds out late", draw: () => show(Promise.resolve(null)) },
    { name: "one of the Console's own", draw: () => showShellPage({ default: ({ main }) => main.append(h("h1", {}, "Preferences")) }, "settings", []) },
    { name: "the Console's home", draw: () => showHome() },
  ];
  Object.assign(answers, { "/home": { yours: { repositories: [] }, public: { repositories: [] } }, "/installation": {} });
  for (const { name, draw } of draws) {
    await t.test(name + " hides its buttons, which keep their room, and its keys do nothing", async () => {
      await draw();
      await settled();
      assert.deepEqual([isHidden(), app.querySelectorAll(".island-room").length], [[true, true], 2]);
      assert.deepEqual([pressKeys(), isOpen()], [false, false]);
    });
  }
  await t.test("hides the pane, which the next page with one shows again, as it was", async () => {
    setOpen(true);
    await show(null);
    assert.equal(isOpen(), false);
    await show(subjectOf("agent:a1"));
    assert.deepEqual([isHidden(), isPressed(), isOpen(), title()], [[false, false], ["true", "true"], true, "agent:a1"]);
  });
  await t.test("leaves the conversation that the pane is pinned to for the next page", async (t) => {
    setOpen(true);
    await settled();
    const pin = (words) => { conversationElement().querySelector(".app-pane-mode").click(); document.body.querySelectorAll(".menu-item").find((row) => row.textContent === words).click(); };
    pin("Pinned");
    t.after(() => pin("Following"));
    await show(null);
    await show(subjectOf("agent:a1"));
    assert.deepEqual([isOpen(), title()], [true, "org:acme"]);
  });
});

test("a move to another page", async (t) => {
  const moveTo = (path) => { location.href = "https://cobranch.test" + path; showMove(); };
  const widths = [{ name: "on a phone, where the pane covers the page, closes it", isPhone: true, want: false }, { name: "beside the pane leaves it open", isPhone: false, want: true }];
  for (const { name, isPhone, want } of widths) {
    await t.test(name, async (t) => {
      t.mock.method(globalThis, "matchMedia", (query) => ({ matches: isPhone && query === "(max-width: 767px)", addEventListener() {} }));
      setOpen(true);
      moveTo("/acme/issues");
      assert.deepEqual([isOpen(), isPressed()], [want, [String(want), String(want)]]);
      await show(subjectOf("agent:a1"));
      assert.equal(isOpen(), want, "and so it stays as the page shows");
    });
  }
  await t.test("leaves the focus, and the next letters, to what its viewer writes in the conversation", async () => {
    const focusIn = (el) => { el.focus(); moveTo("/acme/issues"); };
    const field = h("textarea"), citation = h("a", { href: "/acme/issues/ACME-2" }, "ACME-2");
    setOpen(true);
    await settled();
    conversationElement().append(field, citation);
    focusIn(field);
    await show(subjectOf("org:acme"));
    assert.equal(document.activeElement === field, true);
    focusIn(citation);
    await show(subjectOf("org:acme"));
    assert.equal(document.activeElement.textContent, "Page", "a link in it leads to the page, as any other does");
  });
});

test("whoever wrote the branch's head resolves a review's thread there, which holds their merge", async (t) => {
  const path = "/orgs/acme/repos/web", chat = path + "/branches/x/chat";
  answers[chat] = { threads: [{ id: "t1", version: 1, reviewID: "r1", createdAt: "2026-12-18T09:00:00Z", messages: [] }] };
  for (const { name, writer, want } of [{ name: "another's head", writer: "u2", want: 0 }, { name: "the viewer's own", writer: "u1", want: 1 }]) {
    await t.test(name, async () => {
      answers[path + "/branches/x"] = { name: "x", commit: { author: { principal: { id: writer } } } };
      setOpen(true);
      await show(branchSubject(org, { slug: "web" }, path, {}, "x", (permission) => permission === "messages.post"));
      assert.equal(conversationElement().querySelectorAll(".thread button").filter((button) => button.textContent === "Resolve").length, want);
    });
  }
});
