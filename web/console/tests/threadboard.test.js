// Tests of what a thread shows of its messages, and in a chat with an agent of its tasks (lib/chat.js threadBoard), and of where the
// focus goes as a viewer works in it; what its end says is in threadstatus.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rulesOf, sourceOf } from "./support/stylesheet.js";
import { api, asked, boardOf, builder, noa, omer, said, settled, threadOf } from "./support/threads.js";
import { orgPages } from "../public/assets/lib/assets.js";

const anchor = { sha: "9f3c2e1d00", path: "graph/worker.go", startLine: 142, endLine: 144 };
const resolved = { resolvedAt: "2026-12-18T10:00:00Z", resolvedBy: omer };
const two = [said("m1", omer), said("m2", noa)];
const textOf = (el) => el?.textContent ?? null;
// buttonIn is the button in el that says or is called words.
const buttonIn = (el, words) => el.querySelectorAll("button").find((button) => (button.getAttribute("aria-label") || button.textContent) === words);

test("what stands for a resolved thread, once it is folded", async (t) => {
  const cases = [
    { name: "in a conversation", options: {}, want: /^Resolved by Omer Katz · .+ · 2 messages · Omer Katz: Words\.Show$/ },
    { name: "on a line", options: { inline: true }, want: /^Resolved by Omer Katz · .+ · 2 messages · Omer Katz: Words\.Show$/ },
  ];
  for (const { name, options, want } of cases) {
    await t.test(name, async () => {
      const { board, view } = await boardOf(threadOf(two, { anchor }), {}, options);
      assert.equal(view.row.hidden, true);
      board.place(threadOf(undefined, { anchor, version: 2, ...resolved }));
      assert.match(view.row.textContent, want);
    });
  }
});

test("how the tasks of a chat with an agent stand", async (t) => {
  const task = { number: 7, version: 1, agent: builder, spentUSD: "0.09" }, chat = { faceSize: 24, onTask() {} };
  const question = said("m1", noa, { askedTaskNumber: 7, askedAgent: builder }), answer = (id) => said(id, builder, { taskNumber: 7 });
  // lines are what stands under each message of its task, and links where they lead.
  const cases = [
    { name: "asked, and answered by none yet: under what asked for it", messages: [question], task: { ...task, state: "queued" }, want: ["Task #7Queued"] },
    { name: "answered: under the last answer, with what it cost", messages: [question, answer("m2"), answer("m3")], task: { ...task, state: "succeeded" }, want: ["", "", "Task #7Answered$0.09"] },
    { name: "failed before it answered, and why", messages: [question], task: { ...task, state: "failed", reason: "Out of budget" }, want: ["Task #7Failed$0.09"], title: "Out of budget" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      api.task = c.task;
      const { view } = await boardOf(threadOf(c.messages), { ask: true, asks: builder }, { chat }), line = view.list.querySelector(".message-task");
      assert.deepEqual(view.list.children.map((message) => textOf(message.querySelector(".message-task")) ?? ""), c.want);
      assert.deepEqual([line.querySelector("a").getAttribute("href"), line.querySelector(".message-task-state").getAttribute("title") ?? null], ["/acme/agents/a1/tasks/7", c.title ?? null]);
      assert.deepEqual([view.list.querySelector(".message-asked"), view.foot.hidden], [null, true], "each message asks the same agent, and the composer answers the thread");
    });
  }
});

test("Show opens a resolved thread, and Hide folds it", async () => {
  const { view } = await boardOf(threadOf(two, resolved));
  const shown = () => [view.list, view.status, view.foot].map((part) => !part.hidden);
  assert.deepEqual(shown(), [false, false, false]);
  buttonIn(view.row, "Show").click();
  assert.deepEqual(shown(), [true, true, true]);
  buttonIn(view.row, "Hide").click();
  assert.deepEqual(shown(), [false, false, false]);
});

test("what a message shows of an agent", async (t) => {
  const task = { number: 7, version: 1, state: "succeeded", agent: builder };
  const cases = [
    { name: "one it posted leads to the task it worked", message: said("m1", builder, { taskNumber: 7 }), mark: ["Agent", "/acme/agents/a1/tasks/7"], asks: null },
    { name: "one it posted, to a visitor, who reads no agents and no tasks", message: said("m1", builder, { authorKind: "agent" }), mark: ["Agent", null], asks: null },
    { name: "one that asked it names it, its task and how that stands", message: asked(omer), mark: null, asks: ["Asked Builder#7Done", "/agents/a1/tasks/7"] },
    { name: "one that asked an agent since gone", message: { ...asked(omer), askedAgent: null }, mark: null, asks: ["Asked an agent since gone#7Done", "/tasks/7"] },
    { name: "a person's that asked none", message: said("m1", omer), mark: null, asks: null },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      api.task = task;
      const { view } = await boardOf(threadOf([c.message])), mark = view.list.querySelector(".message-agent"), asks = view.list.querySelector(".message-asked");
      assert.deepEqual(mark && [mark.textContent, mark.getAttribute("href")], c.mark);
      assert.equal(view.list.querySelector(".avatar").matches(".avatar-agent"), Boolean(c.mark), "its face is an agent's when an agent posted it");
      assert.deepEqual(asks && [asks.textContent, asks.children.at(-2).getAttribute("href")], c.asks && [c.asks[0], "/acme" + c.asks[1]]);
    });
  }
});

test("whom a message asked and how its task stands are laid out alike, on the line of their row", async () => {
  const rules = rulesOf(sourceOf("ui/conversation.css"));
  // layoutOf is how the sheet lays out what item, one of the row's, holds.
  const layoutOf = (item) => {
    const { display, "align-items": alignment } = Object.assign({}, ...rules.filter(({ selectorText }) => item.matches(selectorText.replace(".message-asked > ", ""))).map(({ declarations }) => declarations));
    return [display, alignment];
  };
  api.task = { number: 7, version: 1, state: "succeeded", agent: builder };
  const { view } = await boardOf(threadOf([asked(omer)])), [agent, , state] = view.list.querySelector(".message-asked").children;
  assert.deepEqual([agent, state].map((item) => [item.textContent, ...layoutOf(item)]), [["Asked Builder", "inline-flex", "center"], ["Done", "inline-flex", "center"]]);
});

test("the card of an artifact that a message brought", async (t) => {
  orgPages.set("artifacts", "pages/org/artifacts.js");
  const artifact = { id: "f1", mediaType: "text/markdown", audience: "private", owner: noa };
  const cases = [
    { name: "its owner opens it", artifact, note: "Markdown · only you", href: "/acme/artifacts/f1" },
    { name: "whom it is shared with opens it", artifact: { ...artifact, owner: omer }, note: "Markdown · shared with you", href: "/acme/artifacts/f1" },
    { name: "who may not read it sees its kind alone", artifact: null, note: "Report", href: null },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      api.artifact = c.artifact;
      const { view } = await boardOf(threadOf([said("m1", omer, { artifact: { id: "f1", title: "Two limits", kind: "report" } })])), card = view.list.querySelector(".artifact-card");
      assert.deepEqual([".artifact-card-title", ".artifact-card-note"].map((name) => textOf(card.querySelector(name))), ["Two limits", c.note]);
      assert.equal(card.querySelector("a")?.getAttribute("href") ?? null, c.href);
    });
  }
  orgPages.delete("artifacts");
});

test("a thread's size, in its conversation and on a line of a change", async (t) => {
  const cases = [
    { name: "in its conversation", options: {}, thread: "thread", message: "message", body: "message-body message-body-plain", face: "avatar-28", id: "message-m1" },
    { name: "on a line", options: { inline: true }, thread: "thread thread-on-line", message: "message message-on-line", body: "message-body message-body-plain message-body-small", face: "avatar-24", id: null },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const { el } = (await boardOf(threadOf([said("m1", omer)]), {}, c.options)).view, message = el.querySelector(".message");
      assert.deepEqual({ thread: el.className, message: message.className, body: message.querySelector(".message-body").className, id: message.getAttribute("id") }, { thread: c.thread, message: c.message, body: c.body, id: c.id });
      assert.ok(message.querySelector(".avatar").className.split(" ").includes(c.face), message.querySelector(".avatar").className);
    });
  }
});

test("Escape closes a reply, which gives the focus back to Reply", async () => {
  const { view } = await boardOf(threadOf(two)), reply = buttonIn(view.foot, "Reply");
  reply.click();
  const text = view.el.querySelector(".composer-text");
  assert.equal(document.activeElement, text);
  document.activeElement = document.body; // what a browser does as the text it is on goes
  text.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(view.el.querySelector(".composer"), null);
  assert.equal(document.activeElement, reply);
});

test("the focus stays with what a viewer works on as its thread is drawn again", async (t) => {
  const { board, view } = await boardOf(threadOf(two));
  const message = () => view.list.children[1];
  await t.test("on what they may do with a message that changed", () => {
    buttonIn(message(), "Edit").focus();
    board.apply({ kind: "message.edited", thread: threadOf(), message: { ...two[1], version: 2, body: "Other words." } });
    assert.equal(document.activeElement, buttonIn(message(), "Edit"));
    assert.match(message().textContent, /Other words\./);
  });
  await t.test("on Reply, as the thread changed", () => {
    buttonIn(view.foot, "Reply").focus();
    board.apply({ kind: "thread.changed", thread: threadOf(undefined, { version: 2 }) });
    assert.equal(document.activeElement, buttonIn(view.foot, "Reply"));
  });
  await t.test("anywhere else, untouched", () => {
    document.activeElement = document.body;
    board.apply({ kind: "thread.changed", thread: threadOf(undefined, { version: 3 }) });
    assert.equal(document.activeElement, document.body);
  });
});

test("the focus goes to what follows the control that a viewer used, which its use takes away", async (t) => {
  const { view } = await boardOf(threadOf(two), {}, { moderate: true });
  // use does act, which takes away the control that has the focus: a browser then gives the focus to the page's body.
  const use = async (act) => {
    document.activeElement = document.body;
    act();
    await settled();
  };
  const press = (button) => use(() => button.click());
  const submit = (form) => use(() => form.dispatchEvent({ type: "submit", preventDefault() {} }));
  await t.test("Cancel leaves an edit: Edit", async () => {
    buttonIn(view.list.children[1], "Edit").click();
    await press(buttonIn(view.list, "Cancel"));
    assert.equal(document.activeElement, buttonIn(view.list.children[1], "Edit"));
  });
  await t.test("Save ends one: Edit", async () => {
    buttonIn(view.list.children[1], "Edit").click();
    api.changed.push({ ...two[1], version: 2, body: "Other words." });
    await submit(view.list.querySelector(".message-form"));
    assert.equal(document.activeElement, buttonIn(view.list.children[1], "Edit"));
    assert.match(view.list.children[1].textContent, /Other words\./);
  });
  await t.test("a reply that is sent goes: Reply", async () => {
    buttonIn(view.foot, "Reply").click();
    view.el.querySelector(".composer-text").value = "A reply.";
    api.changed.push(said("m3", noa, { body: "A reply." }));
    api.thread = threadOf(undefined, { version: 1 });
    await submit(view.el.querySelector(".composer"));
    assert.equal(document.activeElement, buttonIn(view.foot, "Reply"));
    assert.equal(view.list.children.length, 3);
  });
  await t.test("Resolve folds the thread: Show", async () => {
    api.changed.push(threadOf(undefined, { version: 2, ...resolved }));
    await press(buttonIn(view.foot, "Resolve"));
    assert.equal(document.activeElement, buttonIn(view.row, "Show"));
  });
  await t.test("Reopen takes its row away: Resolve", async () => {
    buttonIn(view.row, "Show").click();
    api.changed.push(threadOf(undefined, { version: 3 }));
    await press(buttonIn(view.foot, "Reopen"));
    assert.equal(document.activeElement, buttonIn(view.foot, "Resolve"));
  });
});
