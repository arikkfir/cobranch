// Tests of the conversation host (lib/conversationhost.js): that each of its buttons and its keys open and close it,
// that a page without a conversation has neither, where a page has its conversation, and what a move does to it. What it draws is in conversation.test.js, and
// what its keys are in shortcuts.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { app, answers, asked, hold, resizeWindow, settled, statuses, tellWindow } from "./support/shell.js";

const { branchSubject } = await import("../public/assets/lib/chat.js");
const { h } = await import("../public/assets/lib/dom.js");
const { hasActivity } = await import("../public/assets/lib/shownactivity.js");
const { frame, showMove } = await import("../public/assets/lib/layout.js");
const { closeConversationOver, compose, converse, conversationElement, converseOn, goToThread, openMessage, setOpen } = await import("../public/assets/lib/conversationhost.js");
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
// placed is a subject that its page has in placement, "over" it or as the "page" itself.
const placed = (key, placement) => Object.assign(subjectOf(key), { placement });
const placeNow = () => (isOpen() ? /app-conversation-(\w+)/.exec(conversationElement().className)[1] : null);
const moveTo = (path) => { location.href = "https://cobranch.test" + path; showMove(); };
const buttons = () => app.querySelectorAll('[aria-label="Conversation"]').filter((el) => el.tagName === "BUTTON");
const isHidden = () => buttons().map((button) => button.hidden);
const isPressed = () => buttons().map((button) => button.getAttribute("aria-pressed"));
const isOpen = () => !conversationElement().hidden;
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

test("Escape closes a conversation over the page, and leaves one that is the page", async (t) => {
  const cases = [{ name: "one over the page", placement: "over", want: [true, false, true] }, { name: "one that is the page", placement: "page", want: [false, true, false] }, { name: "one that is closed", placement: "over", isClosed: true, want: [false, false, false] }];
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
});

test("a move to another page", async (t) => {
  await t.test("closes a conversation over the page", async () => {
    await show(placed("branch:x", "over"));
    setOpen(true);
    moveTo("/acme/issues");
    assert.equal(placeNow(), null);
    await show(placed("branch:y", "over"));
    assert.equal(placeNow(), null, "and so it stays as the page shows");
  });
  await t.test("leaves the focus, and the next letters, to what its viewer writes in the conversation", async () => {
    const focusIn = (el) => { el.focus(); moveTo("/acme/issues"); };
    const field = h("textarea"), citation = h("a", { href: "/acme/issues/ACME-2" }, "ACME-2");
    await show(placed("branch:x", "page"));
    await settled();
    conversationElement().append(field, citation);
    focusIn(field);
    await show(placed("branch:x", "page"));
    assert.equal(document.activeElement === field, true);
    focusIn(citation);
    await show(placed("branch:x", "page"));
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
  for (const [path, rest] of [["branches", ["x"]], ["archived", ["b7"]]]) {
    const page = await import("../public/assets/pages/repo/" + path + ".js"), hasActivityAt = (search) => { Object.assign(location, { search }); return page.hasActivity({ rest }); };
    assert.deepEqual([page.placement, ...["", "?tab=merge", "?tab=changes"].map(hasActivityAt)], ["over", true, true, false], path + ": of a branch's pages, the one that reviews its change has no room for its activity");
  }
  Object.assign(location, { search: "" });
  const { placement: placementOfAgents } = await import("../public/assets/pages/org/agents.js");
  const agent = "0191d2a0-0000-7000-8000-00000000000a";
  assert.deepEqual([["", []], ["activity", []], [agent, []], [agent, ["conversation"]], [agent, ["tasks", "7"]], ["activity", ["conversation"]]].map(([sub, rest]) => placementOfAgents({ sub, rest })),
    [undefined, undefined, undefined, "page", undefined, undefined], "of the pages of Agents, an agent's conversation alone is one");
  const ctx = { org }, fallback = subjectOf("org:acme"), own = subjectOf("branch:x");
  const placementIn = async (m) => (await subjectOfPage(m, ctx, fallback)).placement;
  assert.deepEqual([await placementIn({ placement: "over", subject: () => own }), await placementIn({ placement: "over", subject: async () => ({ ...own }) }), await placementIn({ placement: "over", subject: async () => null }), await placementIn({ placement: "over", subject: () => null })],
    ["over", "over", undefined, undefined], "a page without a subject of its own has its organization's, which has no place");
  assert.equal((await subjectOfPage({ placement: "page" }, ctx, fallback)).placement, "page", "a Conversation page has its repository's, or its organization's, itself");
  assert.equal((await subjectOfPage({}, ctx, fallback)).placement, undefined, "which has no place on any other");
  assert.equal((await subjectOfPage({ placement: ({ sub }) => sub, subject: () => own }, { org, sub: "over" }, fallback)).placement, "over", "a module of several pages has one for each");
  const visited = { ...org, viewerPermissions: [] };
  assert.equal((await subjectOfPage({ placement: "over", visitorsSeeSubject: true, subject: () => own }, { org: visited }, null)).placement, "over", "a visitor's too");
});

test("over its page a conversation is closed until its viewer opens it", async () => {
  await show(placed("branch:x", "over"));
  assert.equal(placeNow(), null);
  buttons()[0].click();
  assert.deepEqual([placeNow(), title(), isPressed()], ["over", "branch:x", ["true", "true"]]);
  await show(placed("branch:x", "over"));
  assert.equal(placeNow(), "over", "a page drawn again leaves it");
  conversationElement().querySelector('[aria-label="Close the conversation"]').click();
  assert.deepEqual([placeNow(), isPressed(), buttons().includes(document.activeElement)], [null, ["false", "false"], true], "the focus goes to what opens it again");
  await show(subjectOf("org:acme"));
  pressKeys();
  assert.deepEqual([placeNow(), title()], ["over", "org:acme"], "one that names no place is over the page");
});

test("a conversation is out of sight until it is read, or fails to be", async (t) => {
  t.after(() => { delete statuses["/chats/branch:y"]; });
  for (const [name, status] of [["read", undefined], ["not read", 500]]) {
    await t.test(name, async () => {
      if (status) statuses["/chats/branch:y"] = status;
      await show(subjectOf("org:acme"));
      const release = hold("/chats/branch:y", 1);
      setOpen(true);
      await show(placed("branch:y", "over"));
      const isBusy = () => conversationElement().getAttribute("aria-busy");
      assert.deepEqual([placeNow(), isBusy()], ["over", "true"]);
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
  setOpen(true);
  await show(placed("branch:z", "over"));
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
    setOpen(true);
    await show({ ...placed("branch:x", "over"), ...(ask === undefined ? {} : { ask }) }, can);
    assert.equal(!!conversationElement().querySelector(".button-ai"), want, name);
  }
});

test("a page's conversation comes with the page, and not before it", async () => {
  setOpen(true);
  await show(placed("branch:x", "over"));
  const main = frame({ org, can: () => true, crumbs: [{ label: "Page" }], subject: placed("branch:y", "over") });
  await settled();
  assert.equal(drawnChat(), "/chats/branch:x", "the page before still shows, with its own");
  main.append(h("h1", {}, "Page"));
  await settled();
  assert.equal(drawnChat(), "/chats/branch:y");
  const late = Promise.withResolvers();
  moveTo("/acme/web/branches/x");
  setOpen(true);
  await show(late.promise);
  assert.equal(isOpen(), false, "one still to be known leaves none of another page's");
  late.resolve(placed("branch:x", "over"));
  await settled();
  assert.deepEqual([isOpen(), drawnChat()], [true, "/chats/branch:x"]);
  const again = Promise.withResolvers(), field = conversationElement().querySelector(".composer-text"), readCount = asked.length;
  field.focus();
  await show(again.promise);
  again.resolve(placed("branch:x", "over"));
  await settled();
  assert.deepEqual([conversationElement().querySelector(".composer-text") === field, document.activeElement === field, asked.length], [true, true, readCount],
    "a page that draws itself again leaves its own, as its viewer has it");
});

test("a link to a message opens its conversation, in each place, and one element has its ID", async (t) => {
  const message = { id: "m1", version: 1, body: "Words.", author: { id: "u2", displayName: "Omer Katz", username: "omer" }, createdAt: "2026-12-18T09:00:00Z" };
  answers["/chats/branch:x"] = { threads: [{ id: "t1", version: 1, createdAt: "2026-12-18T09:00:00Z", messages: [message] }] };
  t.after(() => { answers["/chats/branch:x"] = { threads: [] }; location.hash = ""; });
  for (const [placement, want] of [["over", "over"], [undefined, "over"], ["page", "page"]]) {
    await t.test(placement ?? "a page that names none", async () => {
      location.hash = "";
      await show(subjectOf("org:acme"));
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

const builder = { id: "a1", name: "Builder", description: "Writes changes" };
const shown = (selector) => conversationElement().querySelectorAll(selector).filter((el) => !el.closest("[hidden]"));
const composer = () => shown(".composer").at(-1)?.querySelector(".composer-text");
// showWriting draws a page whose conversation, open unless isClosed, is that of an issue whose viewer may ask an agent, with more.
async function showWriting({ threads = [], isClosed, ...more } = {}) {
  const chat = "/orgs/acme/issues/3/chat" + (more.key ?? "");
  Object.assign(answers, { "/orgs/acme/agents": { agents: [builder] }, [chat]: { threads } });
  await show({ ...placed("issue:3", "over"), ask: true, placeholder: "Comment on the issue", ...more, chat });
  setOpen(!isClosed);
  await settled();
}

test("a page starts a message, which opens its conversation, for its viewer to finish", async () => {
  await showWriting({ isClosed: true });
  compose("Write a report about ", true);
  await settled();
  const text = composer(), selections = [];
  assert.deepEqual([isOpen(), text.value], [true, "Write a report about "]);
  const rows = document.body.querySelectorAll(".ask-menu-row");
  assert.deepEqual([rows.map((row) => row.textContent), document.activeElement === rows[0]], [["BuilderWrites changes"], true], "the agents to ask open, with the focus");
  rows[0].click();
  assert.equal(document.activeElement === text, true, "the words have it once an agent is picked");
  text.setSelectionRange = (...range) => selections.push(range);
  compose("Write a report about ");
  assert.deepEqual([text.value, selections], ["Write a report about ", [[21, 21]]], "written once, with the caret after them");
  text.value = "Start with the limit";
  compose("Write a report about ");
  assert.equal(text.value, "Start with the limit\n\nWrite a report about ", "after the viewer's own words");
});

test("words that a page starts stay with its own conversation", async () => {
  await showWriting({ isClosed: true, key: "issue:8" });
  compose("Write a report about ", true);
  await showWriting({ key: "issue:9" });
  assert.deepEqual([composer().value, document.body.querySelectorAll(".ask-menu-row").length], ["", 0]);
});

test("who may start a thread, and whom it asks", async (t) => {
  for (const [name, more, want, wantNote] of [
    ["a member who may ask an agent", {}, ["Ask"]],
    ["a member who may not", { ask: false }, ["Send"]],
    ["a member in an agent's conversation, where every thread asks it", { asks: builder }, ["Send"]],
    ["a member who may not ask the agent of its conversation", { ask: false, asks: builder }, []],
    ["a visitor", { post: false, note: "Only members write here." }, [], "Only members write here."],
    ["anyone once its branch was archived", { gone: true }, []],
  ]) {
    await t.test(name, async () => {
      await showWriting({ key: name.replaceAll(" ", "-"), ...more });
      assert.deepEqual([[...shown(".button-ai").map(() => "Ask"), ...shown(".composer-send").map(() => "Send")], shown(".composer-note")[0]?.textContent], [want, wantNote]);
    });
  }
});

test("a reply to a thread resolved since keeps its words, and has its height once the thread is unfolded", async () => {
  const thread = { id: "t1", version: 1, createdAt: "2026-12-18T09:00:00Z", messages: [] };
  const reply = () => conversationElement().querySelector(".thread .composer-text");
  await showWriting({ threads: [thread] });
  shown(".thread button").find((button) => button.textContent === "Reply").click();
  reply().value = "And the tests";
  setOpen(false);
  thread.resolvedAt = "2026-12-19T09:00:00Z";
  setOpen(true);
  await settled();
  assert.deepEqual([reply().value, reply().closest("form").hidden], ["And the tests", true]);
  reply().scrollHeight = 60; // which a text folded away doesn't have
  shown(".thread-fold button")[0].click();
  assert.equal(reply().style.height, "60px");
});
