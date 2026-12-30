// Tests of what a thread's end says of its answer (lib/chat.js threadBoard): that an agent works on it, why the task its
// last message asked for ended without one, or, in a conversation that only the viewer reads, why nobody will answer; and
// that a status that says the same stays as its task moves on. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { api, asked, boardOf, builder, noa, omer, said, threadOf } from "./support/threads.js";

const running = { number: 7, version: 1, state: "running", agent: builder };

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
      Object.assign(api, { task: c.task, agents: c.agents || [] });
      assert.equal((await boardOf(threadOf(c.messages), c.subject)).view.status.textContent, c.want);
    });
  }
});

test("a status that says the same stays as its thread is drawn again, though time passes", async (t) => {
  const endedAt = new Date(Date.now() - 60e3).toISOString();
  const cases = [
    { name: "an agent's work on an answer", task: running, want: /^Builder is answering Omer Katz$/ },
    { name: "a task that failed", task: { ...running, state: "failed", reason: "no model", endedAt }, want: /^Builder couldn't answer: task #7 failed: no model\. .+ago$/ },
    { name: "a task that was cancelled", task: { ...running, state: "cancelled", endedAt }, want: /^Builder won't answer: task #7 was cancelled\. .+ago$/ },
    { name: "a task that ended without an answer", task: { ...running, state: "succeeded", endedAt }, want: /^Builder ended task #7 without answering here\. .+ago$/ },
  ];
  for (const c of cases) {
    await t.test(c.name, async (t) => {
      api.task = c.task;
      const { board, view } = await boardOf(threadOf([asked(omer)])), status = view.status.firstChild;
      const now = Date.now();
      t.mock.method(Date, "now", () => now + 3600e3);
      board.apply({ kind: "message.edited", thread: threadOf(), message: { ...asked(omer), version: 2, body: "Other words." } });
      assert.match(view.status.textContent, c.want);
      assert.equal(view.status.firstChild, status);
    });
  }
});

test("a status that says something else takes its place", async () => {
  api.task = running;
  const { board, view } = await boardOf(threadOf([asked(omer)]));
  board.apply({ kind: "message.posted", thread: threadOf(), message: said("m2", builder, { taskNumber: 7 }) });
  assert.equal(view.status.textContent, "Builder is answering Omer Katz");
  board.apply({ kind: "message.deleted", thread: threadOf(), message: { ...asked(omer), version: 2, deletedAt: "2026-12-18T10:00:00Z" } });
  assert.equal(view.status.textContent, "", "the message that asked is gone");
});

test("a list whose newest messages show still shows them once a status comes under one", async (t) => {
  const cases = [
    { name: "why nobody will answer", messages: [said("m1", noa)], subject: { alone: true, ask: true } },
    { name: "why a task failed", messages: [asked(omer)], task: { ...running, state: "failed" } },
  ];
  for (const { name, messages, subject, task = null } of cases) {
    for (const isAtEnd of [true, false]) {
      await t.test(name + (isAtEnd ? "" : ", but not one whose reader is further up"), async () => {
        Object.assign(api, { task, agents: [] });
        const shownAsKept = []; // whether the status shows by the time the list is held at its end
        const { view } = await boardOf(threadOf(messages), subject, { atBottom: () => isAtEnd, keepDown: (was) => { if (was) shownAsKept.push(!!document.querySelector(".status-reply")); } });
        assert.notEqual(view.status.textContent, "");
        assert.equal(shownAsKept.at(-1), isAtEnd ? true : undefined);
      });
    }
  }
});
