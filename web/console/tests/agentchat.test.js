// Tests of the chat with an agent over any page (lib/agentchat.js): what opens and closes it, whom it is with, which chat it
// shows, what its viewer wrote and didn't send, how it says that the agent answered, and what a move does to it. What the
// page of all the chats does is in agentchatpage.test.js, and what the keys are in shortcuts.test.js. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { abandoned, app, answers, asked, hold, resizeWindow, sent, settled, statuses, tellWindow } from "./support/shell.js";
import { builder, button, chatOf, critic, org, pathOf, press, retired, said, showChats, showIssues, taskOf, threadOf, tied } from "./support/agentchats.js";

const { agentChatElement, chatWith, closeAgentChat, startChat } = await import("../public/assets/lib/agentchat.js");
const { readAgents } = await import("../public/assets/lib/agents.js");
const { h } = await import("../public/assets/lib/dom.js");
const { showOutside, showMove } = await import("../public/assets/lib/layout.js");

const chat = agentChatElement(), isOpen = () => !chat.hidden;
const buttons = () => app.querySelectorAll("button").filter((el) => (el.getAttribute("aria-label") ?? "").startsWith("Chat") && !chat.contains(el));
const answered = (id, body, number, by = builder) => said(id, body, { author: by, taskNumber: number });
const asking = (id, body, number) => said(id, body, { askedAgent: builder, askedTaskNumber: number });
const name = () => chat.querySelector(".agent-chat-name")?.textContent ?? null;
const composerText = () => chat.querySelector(".composer-text");
const shownMessages = () => chat.querySelectorAll(".message").filter((el) => !el.closest("[hidden]")).map((el) => el.id);
const introShows = () => !chat.querySelector(".agent-chat-intro").hidden;
// pressKeys presses the chat's keys, and answers whether the Console took them from the browser.
function pressKeys() {
  let isTaken = false;
  tellWindow({ type: "keydown", key: "j", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, preventDefault: () => { isTaken = true; } });
  return isTaken;
}
const settledTwice = async () => { await settled(); await settled(); };
async function opened() {
  buttons()[0].click();
  await settledTwice();
}
// send sends words from the composer that shows.
async function send(words) {
  composerText().value = words;
  chat.querySelector(".composer").requestSubmit();
  await settledTwice();
}

beforeEach(async () => {
  resizeWindow(1440);
  sent.length = 0;
  for (const path of Object.keys(answers)) if (path.includes("/conversation") || path.includes("/tasks/")) delete answers[path];
  Object.assign(answers, { [chatOf(builder)]: { threads: [threadOf("t1", [said("m1", "Why does it fail?"), answered("m2", "It has no space.", 218)])] }, [chatOf(critic)]: { threads: [] },
    "/orgs/acme/tasks/218": taskOf(218, builder, "succeeded") });
  await showIssues();
  await chatWith(builder.id); // whom the browser remembers
  closeAgentChat();
  document.body.focus();
});
afterEach(() => showOutside({ class: "centered" }, h("main"))); // or what is said there would go on being read

test("the island's button, a phone's and the keys each open and close it, and both buttons say which it is", async () => {
  const says = () => buttons().map((el) => el.getAttribute("aria-expanded"));
  assert.equal(buttons().length, 2);
  for (const toggle of [...buttons().map((el) => () => el.click()), () => assert.equal(pressKeys(), true)]) {
    toggle();
    assert.deepEqual([isOpen(), says()], [true, ["true", "true"]]);
    await settledTwice();
    toggle();
    assert.deepEqual([isOpen(), says()], [false, ["false", "false"]]);
  }
});

test("it shows the latest chat with the agent whom the viewer talked to last, and knows nothing of the page", async () => {
  await opened();
  assert.deepEqual([name(), shownMessages(), introShows()], ["Builder", ["message-m1", "message-m2"], false]);
  assert.equal(chat.querySelector(".agent-chat-readers").textContent, "Only you and Builder");
  assert.equal(chat.querySelector(".message-task").textContent, "Task #218Answered$0.09");
  assert.equal(button(chat, "All your chats with Builder").getAttribute("href"), pathOf(builder) + "#thread-t1", "where the page of its own shows the same");
  await send("And now?");
  assert.deepEqual(sent.map(([, , body]) => body), [{ body: "And now?", askedAgentID: builder.id }]);
});

test("a chat without a message says what the agent is for, and one that starts asks it", async () => {
  await chatWith(critic.id);
  assert.deepEqual([name(), introShows(), shownMessages()], ["Critic", true, []]);
  assert.match(chat.querySelector(".agent-chat-intro").textContent, /^Ask Critic anythingOnly you two read it\. It isn’t about the page you are on, so name what you mean, like ACME-42 or #412\.$/);
  const started = threadOf("t5", [said("m5", "Read #412.", { askedAgent: critic, askedTaskNumber: 7 })]);
  answers[chatOf(critic) + "/threads"] = started;
  await send("Read #412.");
  assert.deepEqual([sent, introShows(), shownMessages(), composerText().value], [[["POST", chatOf(critic) + "/threads", { body: "Read #412." }]], false, ["message-m5"], ""]);
});

test("the agents to chat with say what was said last with each, and choosing one shows its chat", async () => {
  await opened();
  press(chat.querySelector(".agent-chat-agent"));
  await settledTwice();
  const choices = chat.querySelectorAll(".agent-chat-choice");
  assert.deepEqual(choices.map((el) => [el.querySelector(".agent-chat-choice-name").textContent, el.querySelector(".agent-chat-choice-last").textContent, !!el.getAttribute("aria-current")]),
    [["Builder", "It has no space.", true], ["Critic", "Not talked to yet", false]], "and a retired one isn't there");
  assert.equal(document.activeElement, choices[0]);
  assert.deepEqual([closeAgentChat(), isOpen(), !!composerText()], [true, true, true], "Escape goes back to the chat first");
  press(chat.querySelector(".agent-chat-agent"));
  press(chat.querySelectorAll(".agent-chat-choice")[1]);
  await settledTwice();
  assert.deepEqual([name(), document.activeElement === composerText()], ["Critic", true]);
  closeAgentChat();
  await opened();
  assert.equal(name(), "Critic", "which opens the next time");
});

test("New chat leaves the one that showed, whose words wait, and so do those of the new one", async () => {
  await opened();
  composerText().value = "Half a thought";
  press(button(chat, "New chat"));
  assert.deepEqual([shownMessages(), introShows(), composerText().value, document.activeElement === composerText()], [[], true, "", true]);
  composerText().value = "Another";
  closeAgentChat();
  await opened();
  assert.equal(composerText().value, "Half a thought");
  press(button(chat, "New chat"));
  assert.equal(composerText().value, "Another");
  composerText().value = "";
});

test("what was written goes with the chat to its own page, and back", async () => {
  await opened();
  composerText().value = "Half a thought";
  const main = await showChats(builder, answers[chatOf(builder)].threads);
  assert.deepEqual([isOpen(), main.querySelector(".composer-text").value], [false, "Half a thought"]);
  main.querySelector(".composer-text").value += ", whole";
  await showIssues();
  await opened();
  assert.equal(composerText().value, "Half a thought, whole");
  composerText().value = "";
});

test("a page starts a new chat with words of its own, which the viewer finishes", async () => {
  startChat("Why did run 7 fail?");
  await settledTwice();
  assert.deepEqual([isOpen(), name(), introShows(), composerText().value, document.activeElement === composerText(), sent], [true, "Builder", true, "Why did run 7 fail?", true, []]);
  composerText().value = "";
});

test("closed as a message is on its way, it keeps the words that couldn't be sent, and follows nothing more", async (t) => {
  const messages = chatOf(builder) + "/threads/t1/messages", updates = chatOf(builder) + "/updates";
  t.after(() => { delete statuses[messages]; });
  hold(updates);
  await opened();
  const release = hold(messages, 1);
  statuses[messages] = 500;
  await send("And now?");
  abandoned.length = 0;
  closeAgentChat();
  assert.deepEqual(abandoned, [], "the message may yet be sent");
  release();
  await settledTwice();
  assert.deepEqual(abandoned, [updates]);
  await opened();
  assert.equal(composerText().value, "And now?");
  composerText().value = "";
});

test("a chat that is read late follows nothing, once it was opened again or another agent was chosen", async () => {
  const updates = chatOf(builder) + "/updates", release = hold(chatOf(builder), 1);
  hold(updates);
  chatWith(builder.id);
  await settledTwice();
  closeAgentChat();
  chatWith(builder.id);
  await settledTwice();
  asked.length = abandoned.length = 0;
  release();
  await settledTwice();
  assert.deepEqual([asked, shownMessages()], [[], ["message-m1", "message-m2"]]);
  press(chat.querySelector(".agent-chat-agent"));
  await settledTwice();
  const choices = chat.querySelectorAll(".agent-chat-choice"), releaseCritic = hold(chatOf(critic), 1);
  press(choices[1]);
  press(choices[0]);
  releaseCritic();
  await settledTwice();
  assert.equal(name(), "Builder");
  showOutside({ class: "centered" }, h("main"));
  await settledTwice();
  assert.deepEqual(abandoned, [updates], "and the one that shows stops with its page");
});

test("an agent that can't be asked here never leads to another", async (t) => {
  for (const agent of [tied, retired]) {
    await t.test(agent.name, async () => {
      await chatWith(agent.id);
      assert.deepEqual([name(), chat.querySelector(".agent-chat-intro-title").textContent, composerText()], [null, "No agent to ask", null]);
    });
  }
});

test("the buttons say that the agent answered while its chat was closed, until one opens", async (t) => {
  const says = () => buttons().map((el) => el.getAttribute("aria-label")), all = answers["/orgs/acme/agents"].agents;
  const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  for (const { name: caseName, agents, opens } of [{ name: "with it", agents: all, opens: "Builder" }, { name: "with another, since it was retired meanwhile", agents: [critic], opens: "Critic" }]) {
    await t.test(caseName, async (t) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      t.after(async () => {
        answers["/orgs/acme/agents"] = { agents: all };
        await readAgents(org, true);
      });
      answers["/orgs/acme/tasks/219"] = taskOf(219, builder, "running");
      answers[chatOf(builder)] = { threads: [threadOf("t1", [asking("m3", "And now?", 219)])] };
      buttons()[0].click();
      await settle();
      assert.match(chat.querySelector(".message-task").textContent, /^Task #219Working/);
      closeAgentChat();
      assert.deepEqual(says(), ["Chat", "Chat"]);
      answers["/orgs/acme/tasks/219"] = taskOf(219, builder, "succeeded", { version: 2 });
      t.mock.timers.tick(5000);
      await settle();
      assert.deepEqual(says(), ["Chat, an agent answered", "Chat, an agent answered"]);
      answers["/orgs/acme/agents"] = { agents };
      await readAgents(org, true);
      buttons()[0].click();
      await settle();
      assert.deepEqual([name(), says()], [opens, ["Chat", "Chat"]]);
      closeAgentChat();
    });
  }
});

test("Escape in it closes it, and gives the focus back to the button that shows", async () => {
  await opened();
  const [island] = buttons();
  assert.equal(document.activeElement, composerText());
  composerText().dispatchEvent({ type: "keydown", key: "Escape", bubbles: true, preventDefault() {} });
  assert.deepEqual([isOpen(), document.activeElement === island, closeAgentChat()], [false, true, false]);
});

test("a move to another page leaves it open, with the focus in it, and on a phone closes it", async () => {
  await opened();
  const text = composerText();
  location.href = "https://cobranch.test/acme/web";
  showMove();
  await showIssues();
  assert.deepEqual([isOpen(), composerText() === text, document.activeElement === text], [true, true, true]);
  resizeWindow(390);
  showMove();
  assert.equal(isOpen(), false);
});

test("who has no chat", async (t) => {
  const visited = { ...org, viewerPermissions: [] };
  const cases = [{ name: "a visitor", draw: () => showIssues(() => false, visited) }, { name: "a page of no organization", draw: () => showIssues(() => false, null) }];
  for (const { name, draw } of cases) {
    await t.test(name + ": the buttons hide, one that was open closes, and the keys do nothing", async () => {
      await showIssues();
      await opened();
      await draw();
      assert.deepEqual([isOpen(), buttons().map((el) => el.hidden), pressKeys()], [false, [true, true], false]);
    });
  }
});

test("where there is no agent to ask, it says so", async (t) => {
  const south = { ...org, id: "o2", slug: "south", name: "South" };
  answers["/orgs/south/agents"] = { agents: [] };
  const cases = [{ name: "an organization without one", can: () => true, of: south }, { name: "a viewer who may ask none", can: (permission) => permission !== "agents.assign", of: org }];
  for (const { name: caseName, can, of } of cases) {
    await t.test(caseName, async () => {
      await showIssues(can, of);
      await opened();
      assert.deepEqual([isOpen(), chat.querySelector(".agent-chat-intro-title").textContent, composerText(), name()], [true, "No agent to ask", null, null]);
    });
  }
});

test("it is out of sight until it is read, says when it can't be, and drops what comes once it closed", async (t) => {
  t.after(() => { delete statuses[chatOf(critic)]; });
  const isBusy = () => chat.getAttribute("aria-busy");
  const release = hold(chatOf(critic), 1);
  chatWith(critic.id);
  await settledTwice();
  assert.equal(isBusy(), "true");
  closeAgentChat();
  release();
  await settledTwice();
  assert.deepEqual([isOpen(), name()], [false, null]);
  statuses[chatOf(critic)] = 500;
  chatWith(critic.id);
  await settledTwice();
  assert.deepEqual([isBusy(), /couldn’t be read: Refused/.test(chat.textContent)], [null, true]);
  assert.ok(button(chat, "Close"));
});
