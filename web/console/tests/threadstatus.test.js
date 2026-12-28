// Tests of what a thread's end says of its answer (lib/chat.js threadBoard): that an agent works on it, why the task its
// last message asked for ended without one, or, in a conversation that only the viewer reads, why nobody will answer; and
// that a status that says the same stays as its task moves on. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, location: { href: "http://console.test/", pathname: "/", search: "", hash: "" }, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
  localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0 });
Object.assign(document, { hidden: false, createTextNode: (text) => text });

let task = null; // the task the API answers
let agents = []; // the organization's agents
const answer = (body) => Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, json: async () => body });
globalThis.fetch = (url) => answer(url.includes("/tasks/") ? task : { agents });
const { threadBoard } = await import("../public/assets/lib/chat.js");
const { setMe } = await import("../public/assets/lib/state.js");
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const noa = { id: "p1", displayName: "Noa Levi", username: "noa" }, omer = { id: "p2", displayName: "Omer Katz", username: "omer" };
const builder = { id: "a1", displayName: "Builder", username: "builder" };
const said = (id, author, extra = {}) => ({ id, version: 1, body: "Words.", author, createdAt: "2026-12-18T09:00:00Z", ...extra });
const asked = (author) => said("m1", author, { askedTaskNumber: 7, askedAgent: builder });
const running = { number: 7, version: 1, state: "running", agent: builder };
setMe(noa);

const thread = (messages) => ({ id: "t1", version: 1, createdAt: "2026-12-18T09:00:00Z", messages });

// placed draws a thread of messages in a conversation whose subject is s, and answers its view, once what it asks for is
// read, and the board that draws it.
async function placed(messages, s) {
  let view;
  const board = threadBoard({ chat: "/orgs/acme/chat", ...s }, { post: true, moderate: false, signal: AbortSignal.abort(), fail() {}, attach: (v) => { view = v; } });
  board.place(thread(messages));
  await tick();
  return { board, view };
}

test("a thread's end", async (t) => {
  const cases = [
    { name: "says that an agent answers another member", messages: [asked(omer)], task: running, want: "Builder is answering Omer Katz" },
    { name: "says that an agent answers the viewer", messages: [asked(noa)], task: running, want: "Builder is answering you" },
    { name: "says nothing while the task waits for its turn", messages: [asked(omer)], task: { ...running, state: "queued" }, want: "" },
    { name: "says why a task failed", messages: [asked(omer)], task: { ...running, state: "failed", reason: "the model's limit was reached" }, want: "Builder couldn't answer: task #7 failed: the model's limit was reached." },
    { name: "says who cancelled a task", messages: [asked(omer)], task: { ...running, state: "cancelled", reason: "Cancelled", cancelledBy: omer }, want: "Builder won't answer: task #7 was cancelled by Omer Katz." },
    { name: "says that a task ended without an answer", messages: [asked(omer)], task: { ...running, state: "succeeded" }, want: "Builder ended task #7 without answering here." },
    { name: "says nothing once the agent answered", messages: [asked(omer), said("m2", builder, { taskNumber: 7 })], task: { ...running, state: "succeeded" }, want: "" },
    { name: "says nothing where others read the conversation", messages: [said("m1", noa)], want: "" },
    { name: "says that asking takes a permission", messages: [said("m1", noa)], subject: { alone: true }, want: "Nobody will answer this: only you read this conversation, and asking an agent takes the Assign tasks permission." },
    { name: "says that there are no agents to ask", messages: [said("m1", noa)], subject: { alone: true, ask: true }, want: "Nobody will answer this: the organization has no agents yet. An admin creates one to ask it here." },
    { name: "says that the message asks no agent", messages: [said("m1", noa)], subject: { alone: true, ask: true }, agents: [builder],
      want: "Nobody will answer this: it asks no agent. Pick one with Ask, or type @, to give it a task in this thread." },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      task = c.task;
      agents = c.agents || [];
      assert.equal((await placed(c.messages, c.subject)).view.status.textContent, c.want);
    });
  }
});

test("a status that says the same stays as its thread is drawn again", async () => {
  task = running;
  const { board, view } = await placed([asked(omer)]);
  const before = view.status.firstChild;
  board.apply({ kind: "message.edited", thread: thread(), message: { ...asked(omer), version: 2, body: "Other words." } });
  assert.equal(view.status.textContent, "Builder is answering Omer Katz");
  assert.equal(view.status.firstChild, before);
});
