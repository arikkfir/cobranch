// Tests of the page of the viewer's chats with an agent (lib/agentchatpage.js): what its list says of a chat, which one
// shows, by the address, how one starts, what a phone shows, and what it shares with the chat over any page
// (agentchat.test.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { app, answers, asked, hold, resizeWindow, sent, settled, tellWindow } from "./support/shell.js";
import { builder, button, chatOf, critic, moves, noa, pathOf, press, retired, said, scrolledPage, showChats, showIssues, taskOf, threadOf, tied } from "./support/agentchats.js";

const { goToThread } = await import("../public/assets/lib/agentchatpage.js");
const chat = chatOf(builder);
const answered = (id, body, number, extra = {}) => said(id, body, { author: builder, taskNumber: number, ...extra });
const secrets = threadOf("t2", [said("m3", "Two secrets share a limit.", { askedAgent: builder, askedTaskNumber: 219 }), answered("m4", "They do.", 219)]);
const mirror = threadOf("t1", [said("m1", "# The mirror\n\nIt fell behind.", { askedAgent: builder, askedTaskNumber: 218 }), answered("m2", "Fixed.", 218)], { resolvedAt: "2026-12-18T10:00:00Z", resolvedBy: noa });
Object.assign(answers, { "/orgs/acme/tasks/218": taskOf(218, builder, "succeeded"), "/orgs/acme/tasks/219": taskOf(219, builder, "succeeded") });

let main;
const show = async (hash = "", threads = [secrets, mirror], options = {}) => { main = await showChats(builder, threads, { hash, ...options }); };
const rows = () => main.querySelectorAll(".thread-row");
const rowNamed = (title) => rows().find((row) => row.querySelector(".thread-row-title").textContent === title);
const shownRow = () => rows().filter((row) => row.getAttribute("aria-current")).map((row) => row.querySelector(".thread-row-title").textContent);
const title = () => main.querySelector(".open-thread-title")?.textContent ?? null;
const shownMessages = () => main.querySelectorAll(".message").filter((el) => !el.closest("[hidden]")).map((el) => el.id);
const composerText = () => main.querySelector(".composer-text");
const introShows = () => !main.querySelector(".agent-chat-intro").hidden;

beforeEach(() => {
  resizeWindow(1440);
  moves.length = sent.length = 0;
});
after(() => showIssues()); // or the page would go on reading its tasks

test("without a chat in its address, the newest shows whole beside the list, which marks it", async () => {
  await show();
  assert.deepEqual([rows().length, main.querySelector(".thread-list-count").textContent, shownRow(), title(), shownMessages()],
    [2, "2 chats", ["Two secrets share a limit."], "Two secrets share a limit.", ["message-m3", "message-m4"]]);
  assert.deepEqual(rowNamed("The mirror").querySelectorAll(".thread-row-words, .thread-row-people").map((el) => el.textContent), ["Fixed.", "Only you and Builder"]);
  assert.equal(main.querySelector("h1").textContent, "Your chats with Builder.");
  assert.deepEqual(main.querySelectorAll(".message-task").filter((el) => !el.closest("[hidden]")).map((el) => el.textContent), ["Task #219Answered$0.09"]);
});

test("the agents to chat with lead to their own pages, a retired one's while it shows", async (t) => {
  const places = () => main.querySelectorAll(".segment").map((el) => [el.textContent, el.getAttribute("href"), !!el.getAttribute("aria-current")]);
  const placeOf = (agent, isShown) => [agent.name, pathOf(agent), isShown];
  await show();
  assert.deepEqual(places(), [placeOf(builder, true), placeOf(critic, false)]);
  await t.test("a retired agent takes no more messages", async () => {
    main = await showChats(retired, [threadOf("t9", [said("m9", "Write it down.")])]);
    assert.deepEqual(places(), [placeOf(builder, false), placeOf(critic, false), placeOf(retired, true)]);
    assert.deepEqual([shownMessages(), composerText(), button(main, "New chat"), main.querySelector(".composer-note").textContent], [["message-m9"], null, undefined, "Scribe is retired, and takes no more work."]);
  });
  await t.test("nor does one that works in a repository alone", async () => {
    main = await showChats(tied, []);
    assert.deepEqual([composerText(), main.querySelector(".composer-note").textContent], [null, "Mender works in web alone: ask it on a branch there."]);
  });
});

test("who may not ask an agent reads what they said, and why they can say no more", async () => {
  await show("", [secrets], { can: (permission) => permission !== "agents.assign" });
  assert.deepEqual([shownMessages(), composerText(), button(main, "New chat"), main.querySelector(".thread-list-note")], [["message-m3", "message-m4"], null, undefined, null]);
  assert.equal(main.querySelector(".composer-note").textContent, "Asking an agent takes the Assign tasks permission.");
});

test("a chat, or a message, that the address names shows, one that was resolved once too, as any other", async (t) => {
  for (const hash of ["#thread-t1", "#message-m2"]) {
    await t.test(hash, async () => {
      await show(hash);
      assert.deepEqual([shownRow(), shownMessages(), main.textContent.includes("Resolved"), button(main, "Reopen")], [["The mirror"], ["message-m1", "message-m2"], false, undefined]);
      assert.deepEqual(main.querySelectorAll(".message-linked").map((el) => el.id), hash === "#message-m2" ? ["message-m2"] : []);
    });
  }
});

test("an address whose message is gone says so, over the newest chat, until another is opened", async () => {
  await show("#message-gone");
  const saysSo = () => main.querySelectorAll(".notice").some((el) => !el.hidden && el.textContent.includes("This message isn't in this conversation"));
  assert.deepEqual([saysSo(), shownRow()], [true, ["Two secrets share a limit."]]);
  press(rowNamed("The mirror"));
  await settled();
  assert.equal(saysSo(), false);
});

test("a press on a row goes to its chat's address, and Back to the one before", async () => {
  await show();
  press(rowNamed("The mirror"));
  await settled();
  assert.deepEqual([moves, shownRow()], [[pathOf(builder) + "#thread-t1"], ["The mirror"]]);
  location.hash = "";
  assert.equal(goToThread(), true);
  await settled();
  assert.deepEqual(shownRow(), ["Two secrets share a limit."]);
  location.href = "https://cobranch.test/acme/web";
  assert.equal(goToThread(), false, "another page's address isn't for it");
});

test("what is written in a chat waits there, as another shows and for the viewer's return to the page", async () => {
  await show("#thread-t1");
  composerText().value = "Half a thought";
  press(rowNamed("Two secrets share a limit."));
  await settled();
  assert.equal(composerText().value, "");
  press(rowNamed("The mirror"));
  await settled();
  assert.equal(composerText().value, "Half a thought");
  press(rowNamed("Two secrets share a limit."));
  await settled();
  await show("#thread-t1");
  assert.equal(composerText().value, "Half a thought");
  composerText().value = "";
});

test("New chat shows a composer, and the chat that it starts takes its address", async () => {
  await show();
  press(button(main, "New chat"));
  await settled();
  assert.deepEqual([location.hash, title(), shownRow(), shownMessages(), introShows(), document.activeElement === composerText()], ["#thread-new", "New chat", [], [], true, true]);
  const started = threadOf("t3", [said("m5", "Which runs wait?")]);
  Object.assign(answers, { [chat + "/threads"]: started, [chat + "/threads/t3"]: started });
  composerText().value = "Which runs wait?";
  main.querySelector(".composer").requestSubmit();
  await settled();
  await settled();
  assert.deepEqual(sent, [["POST", chat + "/threads", { body: "Which runs wait?" }]], "which asks its agent by itself");
  assert.deepEqual([location.hash, title(), shownRow(), rows().length, introShows()], ["#thread-t3", "Which runs wait?", ["Which runs wait?"], 3, false]);
});

test("a message in a chat asks its agent, unless it still works there, and then reads it", async (t) => {
  const messages = chat + "/threads/t2/messages";
  t.after(() => { delete answers[messages]; });
  Object.assign(answers, { [messages]: said("m6", "And the third?", { askedAgent: builder, askedTaskNumber: 219 }), [chat + "/threads/t2"]: secrets });
  await show();
  composerText().value = "And the third?";
  main.querySelector(".composer").requestSubmit();
  await settled();
  await settled();
  assert.deepEqual(sent, [["POST", messages, { body: "And the third?", askedAgentID: builder.id }]]);
  assert.deepEqual([shownMessages(), composerText().value], [["message-m3", "message-m4", "message-m6"], ""]);
});

test("without a chat yet it has no list, and says what the agent is for", async () => {
  await show("", []);
  assert.deepEqual([main.querySelector(".thread-list").hidden, title(), introShows(), !!composerText()], [true, null, true, true]);
  assert.match(main.querySelector(".agent-chat-intro").textContent, /^Ask Builder anythingOnly you two read it\. Name what you mean, like ACME-42 or #412\.$/);
});

test("the first chat that starts elsewhere joins one that its viewer is about to start", async (t) => {
  t.after(() => { delete answers[chat + "/updates"]; });
  answers[chat + "/updates"] = { updates: [{ kind: "thread.started", thread: mirror }], updatesCursor: "c2" };
  const release = hold(chat + "/updates", 1);
  await show("", []);
  composerText().value = "Half a thought";
  delete answers[chat + "/updates"];
  release();
  await settled();
  assert.deepEqual([rows().length, title(), composerText().value], [1, "New chat", "Half a thought"]);
  composerText().value = "";
});

test("the chat that the address names once older ones are read shows, whichever it named before", async (t) => {
  const read = globalThis.fetch, older = chat + "/older";
  t.after(() => { globalThis.fetch = read; });
  globalThis.fetch = (url, options) => read(url, options).then((r) => ({ ...r, headers: { get: (name) => (name === "Link" && new URL(url, location.href).pathname.endsWith(chat) ? `</v1${older}>; rel="next"` : r.headers.get(name)) } }));
  answers[older] = { threads: [mirror] };
  const release = hold(older, 1);
  await show("#message-gone", [secrets]);
  location.hash = "#thread-t1";
  release();
  await settled();
  await settled();
  assert.deepEqual([shownRow(), shownMessages(), main.querySelector(".thread-list-count").textContent], [["The mirror"], ["message-m1", "message-m2"], "2 chats"]);
});

test("a page that its viewer left reads no more of the older chats", async (t) => {
  const read = globalThis.fetch, older = chat + "/older";
  t.after(() => { globalThis.fetch = read; });
  globalThis.fetch = (url, options) => read(url, options).then((r) => ({ ...r, headers: { get: (name) => (name === "Link" ? `</v1${older}>; rel="next"` : r.headers.get(name)) } }));
  answers[older] = { threads: [mirror] };
  const release = hold(older, 1);
  await show("#message-gone", [secrets]);
  await showIssues();
  asked.length = 0;
  release();
  for (let i = 0; i < 4; i++) await settled();
  assert.deepEqual(asked.filter((path) => path === older), []);
});

test("a phone shows the list, or the chat that the address names, whose way back is the list", async () => {
  resizeWindow(390);
  const showsThread = () => main.querySelector(".conversation-columns").classList.contains("conversation-columns-thread");
  await show();
  assert.deepEqual([showsThread(), shownRow()], [false, []]);
  press(rowNamed("The mirror"));
  await settled();
  assert.deepEqual([showsThread(), shownRow()], [true, ["The mirror"]]);
  scrolledPage.scrollTo({ top: 900 });
  press(button(main, "Chats"));
  await settled();
  assert.deepEqual([showsThread(), location.hash, scrolledPage.scrollTop], [false, "", 0], "from its top");
  document.body.focus();
  press(button(main, "New chat"));
  await settled();
  assert.deepEqual([showsThread(), document.activeElement === composerText()], [true, true], "a new one has the focus in its composer");
});

test("no chat opens over it: the island's Chat, and its keys, lead to its composer", async () => {
  await show();
  const [island] = app.querySelectorAll('[aria-label="Chat"]'), over = app.querySelector(".app-agent-chat");
  for (const opening of [() => island.click(), () => tellWindow({ type: "keydown", key: "j", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, preventDefault() {} })]) {
    document.body.focus();
    opening();
    assert.deepEqual([over.hidden, document.activeElement === composerText()], [true, true]);
  }
  resizeWindow(390);
  press(button(main, "Chats"));
  await settled();
  const thread = main.querySelector(".open-thread");
  thread.hidden = true; // as the styles have it, beside a phone's list
  document.body.focus();
  island.click();
  thread.hidden = false;
  await settled();
  assert.deepEqual([over.hidden, location.hash, document.activeElement === composerText()], [true, "#thread-new", true], "from a phone's list, a new chat's");
  resizeWindow(1440);
  await showIssues();
  island.click();
  await settled();
  await settled();
  assert.equal(over.hidden, false, "on any other page it opens");
  island.click();
});

test("a composer has the height of its words as its chat shows, since one that is out of the page has none", async () => {
  await show();
  press(button(main, "New chat"));
  await settled();
  composerText().value = "Which runs wait?\n\nAnd which failed?";
  composerText().scrollHeight = 76;
  press(rowNamed("The mirror"));
  await settled();
  press(button(main, "New chat"));
  await settled();
  assert.deepEqual([composerText().value.length, composerText().style.height], [35, "76px"]);
  composerText().value = "";
});
