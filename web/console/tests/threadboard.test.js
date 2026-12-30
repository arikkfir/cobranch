// Tests of what a thread shows of its messages and of the lines it is on (lib/chat.js threadBoard), and of where the
// focus goes as a viewer works in it; what its end says is in threadstatus.test.js. And of what stands in the place of a
// conversation that is gone. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rulesOf, sourceOf } from "./support/stylesheet.js";
import { api, asked, boardOf, builder, noa, omer, said, settled, threadOf } from "./support/threads.js";
import { orgPages } from "../public/assets/lib/assets.js";
import { conversation } from "../public/assets/lib/chat.js";

const anchor = { sha: "9f3c2e1d00", path: "graph/worker.go", startLine: 142, endLine: 144 };
const resolved = { resolvedAt: "2026-12-18T10:00:00Z", resolvedBy: omer };
const two = [said("m1", omer), said("m2", noa)];
const textOf = (el) => el?.textContent ?? null;
// buttonIn is the button in el that says or is called words.
const buttonIn = (el, words) => el.querySelectorAll("button").find((button) => (button.getAttribute("aria-label") || button.textContent) === words);

test("where a thread says which lines it is on", async (t) => {
  // under is what stands under each of its messages, and row what its row says, once it is folded.
  const cases = [
    { name: "on no lines", thread: {}, under: [null, null], row: null },
    { name: "on lines: under the first message", thread: { anchor }, under: ["worker.go:142–144", null], row: null },
    { name: "from a review", thread: { anchor, reviewID: "r1" }, under: ["worker.go:142–144From a review", null], row: null },
    { name: "from a review, on no lines", thread: { reviewID: "r1" }, under: ["From a review", null], row: null },
    { name: "on lines that are gone", thread: { anchor, outdated: true }, under: ["worker.go:142–144OutdatedThe lines changed after 9f3c2e1; this thread is about that version.", null], row: null },
    { name: "on lines whose place others took", thread: { anchor, outdated: true, position: { ...anchor, changed: true } },
      under: ["worker.go:142–144OutdatedThe lines changed after 9f3c2e1; this thread is about that version.", null], row: null },
    { name: "on lines that only moved", thread: { anchor, outdated: true, position: anchor }, under: ["worker.go:142–144", null], row: null },
    { name: "resolved: in its row", thread: { anchor, ...resolved }, under: [null, null], row: /^Resolved by Omer Katz · .+ · 2 messagesworker\.go:142–144Show$/ },
    { name: "resolved, from a review", thread: { anchor, reviewID: "r1", ...resolved }, under: [null, null], row: /2 messagesworker\.go:142–144From a reviewShow$/ },
    { name: "resolved, on no lines", thread: resolved, under: [null, null], row: /^Resolved by Omer Katz · .+ · 2 messagesShow$/ },
    { name: "in a diff, which shows them", thread: { anchor, reviewID: "r1", outdated: true }, options: { inline: true }, under: [null, null], row: null },
    { name: "in a diff, resolved: how it starts", thread: { anchor, reviewID: "r1", ...resolved }, options: { inline: true }, under: [null, null], row: /^Resolved by Omer Katz · .+ · 2 messages · Omer Katz: Words\.Show$/ },
  ];
  for (const c of cases) {
    const check = ({ list, row }) => {
      assert.deepEqual(list.children.map((message) => textOf(message.querySelector(".thread-anchor"))), c.under);
      if (c.row) assert.match(row.textContent, c.row);
      else assert.equal(row.hidden, true);
    };
    await t.test(c.name, async () => check((await boardOf(threadOf(two, c.thread), {}, c.options)).view));
    await t.test(c.name + ", once its thread and its first message are drawn again", async () => {
      const { board, view } = await boardOf(threadOf(two, c.options ? { anchor } : {}), {}, c.options);
      board.apply({ kind: "message.edited", thread: threadOf(undefined, { version: 2, ...c.thread }), message: { ...two[0], version: 2 } });
      check(view);
    });
  }
});

test("the lines a thread is on lead to them", async () => {
  const { view } = await boardOf(threadOf(two, { anchor })), lines = view.list.querySelector(".thread-lines");
  assert.deepEqual([lines.getAttribute("href"), lines.getAttribute("title")], ["/acme/web/blob/9f3c2e1d00/graph/worker.go#L142-L144", "graph/worker.go:142–144 at 9f3c2e1"]);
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
    { name: "one it posted leads to the task it worked", message: said("m1", builder, { taskNumber: 7 }), mark: ["Agent", "/agents/a1/tasks/7"], asks: null },
    { name: "one that asked it names it, its task and how that stands", message: asked(omer), mark: null, asks: ["Asked Builder#7Done", "/agents/a1/tasks/7"] },
    { name: "one that asked an agent since gone", message: { ...asked(omer), askedAgent: null }, mark: null, asks: ["Asked an agent since gone#7Done", "/tasks/7"] },
    { name: "a person's that asked none", message: said("m1", omer), mark: null, asks: null },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      api.task = task;
      const { view } = await boardOf(threadOf([c.message])), mark = view.list.querySelector(".message-agent"), asks = view.list.querySelector(".message-asked");
      assert.deepEqual(mark && [mark.textContent, mark.getAttribute("href")], c.mark && [c.mark[0], "/acme" + c.mark[1]]);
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

test("a conversation that is gone says so, with nowhere to write", async () => {
  const el = await conversation({ chat: "/orgs/acme/issues/9/chat", post: true }, AbortSignal.abort());
  assert.equal(el.querySelector(".conversation-empty").textContent, "This conversation is goneWhat it was about was deleted, or you can't see it any more.");
  assert.equal(el.querySelector("form"), null);
});
