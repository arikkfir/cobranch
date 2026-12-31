// Tests of the conversation host (lib/conversationhost.js): that each of its buttons and its keys open and close it,
// that a page without a conversation has neither, where a page has its conversation, and what a move does to it. What it draws is in conversation.test.js, and
// what its keys are in shortcuts.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { app, answers, asked, hold, resizeWindow, settled, statuses, tellWindow } from "./support/shell.js";

const { branchSubject } = await import("../public/assets/lib/chat.js");
const { h } = await import("../public/assets/lib/dom.js");
const { frame, showMove } = await import("../public/assets/lib/layout.js");
const { closeConversationOver, closeOverPage, compose, converse, conversationElement, converseOn, goToThread, hasActivity, openMessage, openThread, setOpen } = await import("../public/assets/lib/conversationhost.js");
const { showShellPage, subjectOf: subjectOfPage } = await import("../public/assets/lib/organization.js");
const { showHome } = await import("../public/assets/pages/home.js");
const state = await import("../public/assets/lib/state.js");

const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read"] };
const subjectOf = (key) => ({ key, title: key, scope: "Private to you", chat: "/chats/" + key, post: true, readers: { words: "Only you" } });
for (const key of ["org:acme", "agent:a1", "branch:x", "branch:y"]) answers["/chats/" + key] = { threads: [] };
state.setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [] });

// show draws a page whose conversation is subject, or that has none, for a viewer who has permission as can says.
async function show(subject, can = () => true) {
  const main = frame({ org, can, crumbs: [{ label: "Page" }], subject });
  main.append(h("h1", {}, "Page"), h("a", { href: "/acme/issues" }, "Issues"));
  await settled();
}
// placed is a subject that its page has in placement, "beside" it or "over" it.
const placed = (key, placement) => Object.assign(subjectOf(key), { placement });
const placeNow = () => (isOpen() ? /app-conversation-(\w+)/.exec(conversationElement().className)[1] : null);
const moveTo = (path) => { location.href = "https://cobranch.test" + path; showMove(); };
const buttons = () => app.querySelectorAll('[aria-label="Conversation"]').filter((el) => el.tagName === "BUTTON");
const isHidden = () => buttons().map((button) => button.hidden);
const isPressed = () => buttons().map((button) => button.getAttribute("aria-pressed"));
const isOpen = () => !conversationElement().hidden;
const closeLabel = () => conversationElement().querySelector(".app-conversation-close").getAttribute("aria-label");
const title = () => conversationElement().querySelector(".app-conversation-subject")?.textContent;
// drawnChat is the conversation that the host read last, while it shows one.
const drawnChat = () => (isOpen() ? asked.filter((path) => path.startsWith("/chats/") && !path.endsWith("/updates")).at(-1) : null);
// pressKeys presses the conversation's keys, and answers whether the Console took them from the browser.
function pressKeys() {
  let isTaken = false;
  tellWindow({ type: "keydown", key: "j", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, preventDefault: () => { isTaken = true; } });
  return isTaken;
}

beforeEach(async () => {
  resizeWindow(1440);
  await show(subjectOf("org:acme"));
  setOpen(false);
});

test("the island's button and a phone's each open and close the conversation, and both say which it is", () => {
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

test("Escape closes a conversation over the page, and leaves one beside it", async (t) => {
  const cases = [{ name: "one over the page", placement: "over", want: [true, false, true] }, { name: "one beside it", placement: "beside", want: [false, true, false] }, { name: "one that is closed", placement: "over", isClosed: true, want: [false, false, false] }];
  for (const { name, placement, isClosed, want } of cases) {
    await t.test(name, async () => {
      await show(placed("branch:x", placement));
      setOpen(!isClosed);
      await settled();
      if (!isClosed) conversationElement().querySelector("button").focus();
      assert.deepEqual([closeConversationOver(), isOpen(), buttons().includes(document.activeElement)], want);
    });
  }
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
  await t.test("hides the one beside the page before, and the next page with one shows it again", async () => {
    await show(placed("branch:x", "beside"));
    assert.equal(isOpen(), true);
    await show(null);
    assert.equal(isOpen(), false);
    await show(placed("branch:y", "beside"));
    assert.deepEqual([isHidden(), isPressed(), drawnChat()], [[false, false], ["true", "true"], "/chats/branch:y"]);
  });
});

test("a move to another page", async (t) => {
  const places = [{ name: "closes a conversation over the page", placement: "over", want: null }, { name: "leaves one beside it open", placement: "beside", want: "beside" }];
  for (const { name, placement, want } of places) {
    await t.test(name, async () => {
      await show(placed("branch:x", placement));
      setOpen(true);
      moveTo("/acme/issues");
      assert.equal(placeNow(), want);
      await show(placed("branch:y", placement));
      assert.equal(placeNow(), want, "and so it stays as the page shows");
    });
  }
  await t.test("leaves the focus, and the next letters, to what its viewer writes in the conversation", async () => {
    const focusIn = (el) => { el.focus(); moveTo("/acme/issues"); };
    const field = h("textarea"), citation = h("a", { href: "/acme/issues/ACME-2" }, "ACME-2");
    await show(placed("branch:x", "beside"));
    await settled();
    conversationElement().append(field, citation);
    focusIn(field);
    await show(placed("branch:x", "beside"));
    assert.equal(document.activeElement === field, true);
    focusIn(citation);
    await show(placed("branch:x", "beside"));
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

test("where each page has its conversation, which every other has over it", async () => {
  const pages = { "org/issues": undefined, "repo/blob": "over", "repo/tree": "over", "repo/commits": "over", "repo/runs": "over", "repo/environments": "over",
    "org/conversation": "page", "repo/conversation": "page", "org/artifacts": undefined };
  for (const [path, want] of Object.entries(pages)) assert.equal((await import("../public/assets/pages/" + path + ".js")).placement, want, path);
  const { placement: placementOfBranches } = await import("../public/assets/pages/repo/branches.js");
  const placementAt = (search) => { Object.assign(location, { search }); return placementOfBranches(); };
  assert.deepEqual(["", "?tab=merge", "?tab=changes"].map(placementAt), ["beside", "beside", "over"], "of a branch's pages, the one that reviews its change has no room beside it");
  const { placement: placementOfArchived } = await import("../public/assets/pages/repo/archived.js");
  assert.deepEqual(["", "?tab=jobs", "?tab=changes"].map((search) => { Object.assign(location, { search }); return placementOfArchived(); }), ["beside", "beside", "over"], "as of an archived branch's");
  Object.assign(location, { search: "" });
  const { placement: placementOfAgents } = await import("../public/assets/pages/org/agents.js");
  const agent = "0191d2a0-0000-7000-8000-00000000000a";
  assert.deepEqual([["", []], ["activity", []], [agent, []], [agent, ["conversation"]], [agent, ["tasks", "7"]], ["activity", ["conversation"]]].map(([sub, rest]) => placementOfAgents({ sub, rest })),
    [undefined, undefined, undefined, "page", undefined, undefined], "of the pages of Agents, an agent's conversation alone is one");
  const ctx = { org }, fallback = subjectOf("org:acme"), own = subjectOf("branch:x");
  const placementIn = async (m) => (await subjectOfPage(m, ctx, fallback)).placement;
  assert.deepEqual([await placementIn({ placement: "over", subject: () => own }), await placementIn({ placement: "over", subject: async () => ({ ...own }) }), await placementIn({ placement: "over", subject: async () => null }), await placementIn({ placement: "beside", subject: () => null })],
    ["over", "over", undefined, undefined], "a page without a subject of its own has its organization's, which has no place");
  assert.equal((await subjectOfPage({ placement: "page" }, ctx, fallback)).placement, "page", "a Conversation page has its repository's, or its organization's, itself");
  assert.equal((await subjectOfPage({}, ctx, fallback)).placement, undefined, "which has no place on any other");
  assert.equal((await subjectOfPage({ placement: ({ sub }) => sub, subject: () => own }, { org, sub: "over" }, fallback)).placement, "over", "a module of several pages has one for each");
  const visited = { ...org, viewerPermissions: [] };
  assert.equal((await subjectOfPage({ placement: "beside", visitorsSeeSubject: true, subject: () => own }, { org: visited }, null)).placement, "beside", "a visitor's too");
});

test("beside its page a conversation is open until its viewer tucks it away, and over its page closed until they open it", async () => {
  await show(placed("branch:x", "beside"));
  assert.deepEqual([placeNow(), isPressed()], ["beside", ["true", "true"]]);
  conversationElement().querySelector('[aria-label="Tuck the conversation away"]').click();
  assert.deepEqual([placeNow(), isPressed(), buttons().includes(document.activeElement)], [null, ["false", "false"], true], "the focus goes to what opens it again");
  await show(placed("branch:y", "beside"));
  assert.equal(placeNow(), null, "the next page's stays away too");
  pressKeys();
  assert.equal(placeNow(), "beside");
  await show(placed("branch:x", "over"));
  assert.equal(placeNow(), null);
  buttons()[0].click();
  assert.equal(placeNow(), "over");
  await show(placed("branch:x", "over"));
  assert.equal(placeNow(), "over", "a page drawn again leaves it");
  moveTo("/acme/web/runs/2");
  assert.equal(placeNow(), null, "a move leaves the page it goes to in sight");
  await show(placed("branch:x", "over"));
  assert.equal(placeNow(), null);
  await show(subjectOf("org:acme"));
  buttons()[0].click();
  assert.deepEqual([placeNow(), title()], ["over", "org:acme"], "one that names no place is over the page");
  await show(placed("branch:x", "beside"));
  assert.equal(placeNow(), "beside");
});

test("in a window without room beside the page, its conversation lies over it, closed until its viewer opens it", async () => {
  await show(placed("branch:x", "beside"));
  await settled();
  const words = () => conversationElement().querySelector(".composer-text"), field = words();
  resizeWindow(1024);
  assert.equal(placeNow(), null);
  pressKeys();
  await settled();
  assert.equal(placeNow(), "over");
  words().value = "Half a thought";
  resizeWindow(1440);
  assert.deepEqual([placeNow(), words().value, words() === field], ["beside", "Half a thought", false]);
  resizeWindow(1024);
  assert.equal(placeNow(), "over", "as it was left there");
  pressKeys();
  resizeWindow(1440);
  assert.equal(placeNow(), "beside", "closing it there tucks none away here");
  resizeWindow(700, "print");
  assert.equal(placeNow(), "beside", "a sheet of paper is no window");
  resizeWindow(1440);
  resizeWindow(1024);
  pressKeys();
  resizeWindow(1440);
  moveTo("/acme/web/runs/2");
  await show(placed("branch:x", "over"));
  assert.equal(placeNow(), null, "a move closes what was opened over a narrower window");
  await show(placed("branch:x", "beside"));
  pressKeys();
  pressKeys();
  await show(placed("branch:x", "over"));
  pressKeys();
  await show(placed("branch:x", "beside"));
  assert.deepEqual([placeNow(), closeLabel()], ["beside", "Tuck the conversation away"], "the header is the place's, though the conversation stays");
  await show(placed("branch:x", "over"));
  assert.deepEqual([placeNow(), closeLabel(), title()], ["over", "Close the conversation", "branch:x"]);
});

test("a conversation is out of sight until it is read, or fails to be", async (t) => {
  t.after(() => { delete statuses["/chats/branch:y"]; });
  for (const [name, status] of [["read", undefined], ["not read", 500]]) {
    await t.test(name, async () => {
      if (status) statuses["/chats/branch:y"] = status;
      await show(subjectOf("org:acme"));
      const release = hold("/chats/branch:y", 1);
      await show(placed("branch:y", "beside"));
      const isBusy = () => conversationElement().getAttribute("aria-busy");
      assert.deepEqual([placeNow(), isBusy()], ["beside", "true"]);
      release();
      await settled();
      await settled();
      assert.deepEqual([isBusy(), conversationElement().textContent.includes("Refused")], [null, !!status]);
    });
  }
});

test("a conversation closed before it is read no longer says it is busy", async () => {
  await show(subjectOf("org:acme"));
  const release = hold("/chats/branch:z", 1);
  await show(placed("branch:z", "beside"));
  assert.equal(conversationElement().getAttribute("aria-busy"), "true");
  setOpen(false);
  assert.equal(conversationElement().getAttribute("aria-busy"), null);
  release();
  await settled();
  setOpen(true);
  await settled();
});

test("who may ask an agent in a conversation: who may on its page, unless its subject says", async () => {
  const cases = [
    { name: "on the page", can: () => true, want: true },
    { name: "not on the page", can: (permission) => permission !== "agents.assign", want: false },
    { name: "not of the subject", can: () => true, ask: false, want: false },
  ];
  for (const { name, can, ask, want } of cases) {
    await show(null);
    await show({ ...placed("branch:x", "beside"), ...(ask === undefined ? {} : { ask }) }, can);
    assert.equal(!!conversationElement().querySelector(".button-ai"), want, name);
  }
});

test("a page's conversation comes with the page, and not before it", async () => {
  await show(placed("branch:x", "beside"));
  const main = frame({ org, can: () => true, crumbs: [{ label: "Page" }], subject: placed("branch:y", "beside") });
  await settled();
  assert.equal(drawnChat(), "/chats/branch:x", "the page before still shows, with its own");
  main.append(h("h1", {}, "Page"));
  await settled();
  assert.equal(drawnChat(), "/chats/branch:y");
  const late = Promise.withResolvers();
  moveTo("/acme/web/branches/x");
  await show(late.promise);
  assert.equal(isOpen(), false, "one still to be known leaves none of another page's");
  late.resolve(placed("branch:x", "beside"));
  await settled();
  assert.deepEqual([isOpen(), drawnChat()], [true, "/chats/branch:x"]);
  const again = Promise.withResolvers(), field = conversationElement().querySelector(".composer-text"), readCount = asked.length;
  field.focus();
  await show(again.promise);
  again.resolve(placed("branch:x", "beside"));
  await settled();
  assert.deepEqual([conversationElement().querySelector(".composer-text") === field, document.activeElement === field, asked.length], [true, true, readCount],
    "a page that draws itself again leaves its own, as its viewer has it");
});

test("a link to a message opens its conversation, in each place, and one element has its ID", async (t) => {
  const message = { id: "m1", version: 1, body: "Words.", author: { id: "u2", displayName: "Omer Katz", username: "omer" }, createdAt: "2026-12-18T09:00:00Z" };
  answers["/chats/branch:x"] = { threads: [{ id: "t1", version: 1, createdAt: "2026-12-18T09:00:00Z", messages: [message] }] };
  t.after(() => { answers["/chats/branch:x"] = { threads: [] }; location.hash = ""; });
  for (const [width, placement, want] of [[1440, "beside", "beside"], [1440, "over", "over"], [1440, undefined, "over"], [1024, "beside", "over"]]) {
    await t.test(want + " at " + width, async () => {
      location.hash = "";
      await show(subjectOf("org:acme"));
      resizeWindow(width);
      location.hash = "#message-m1";
      await show(placed("branch:x", placement));
      await settled();
      assert.deepEqual([placeNow(), app.querySelectorAll("#message-m1").length, app.querySelectorAll("#thread-t1").length], [want, 1, 1]);
    });
  }
});

test("a page's conversation gives its place to an activity, where a link to a message then leads", async () => {
  await show(subjectOf("org:acme"));
  setOpen(true);
  const activity = h("section");
  let openCount = 0;
  app.append(activity);
  converseOn(false);
  hasActivity({ el: activity, open: () => { openCount++; } });
  assert.deepEqual([isOpen(), isHidden().every(Boolean)], [false, true]);
  openMessage("m1");
  assert.deepEqual([openCount, isOpen()], [1, false]);
  activity.remove();
  converseOn(true);
  await settled();
  assert.deepEqual([isOpen(), title(), openCount], [true, "org:acme", 1]);
});

test("this browser remembers whether a conversation beside its page is tucked away", async () => {
  await show(placed("branch:x", "beside"));
  for (const isTucked of [true, false]) {
    setOpen(!isTucked);
    const loaded = await import("../public/assets/lib/conversationhost.js?tucked=" + isTucked); // as the Console loads again
    loaded.converse(placed("branch:x", "beside"));
    await settled();
    assert.equal(loaded.conversationElement().hidden, isTucked);
    loaded.leave();
  }
});
