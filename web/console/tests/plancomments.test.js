// Tests of an issue's conversation while a plan of its agent waits (lib/chat.js threadBoard): under which comments it
// says that they don't answer the plan, and what Reply does in the plan's thread and in another. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { api, boardOf, builder, noa, omer, said, settled, threadOf } from "./support/threads.js";

const at = (time) => ({ createdAt: "2026-12-28T" + time + "Z" });
const planMessage = said("m1", builder, { taskNumber: 7, body: "My plan.", ...at("10:00:00") }), comment = said("m2", noa, at("10:05:00"));
const planThread = (...messages) => threadOf([planMessage, ...messages], { id: "t1" }), another = (message) => threadOf([message], { id: "t2" });
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim(), theirAnswer = "Your answers, or what should change";
const buttonIn = (el, words) => el.querySelectorAll("button").find((b) => wordsOf(b) === words);
const focused = () => document.activeElement?.getAttribute("aria-label");

// drawn are the threads of issue 2's conversation as Noa sees them: the issue's agent waits for an answer to its plan, unless state
// says what became of it, and Noa may give it, unless ask is false. work is what else is so of the agent's work, and plan of the plan.
async function drawn(t, threads, { state = "waiting", ask = true, work = {}, plan = {} } = {}) {
  const stop = new AbortController(), els = [];
  t.after(() => stop.abort());
  document.body.replaceChildren();
  document.body.focus();
  api.drive = { id: "d1", version: 1, state: "needs_you", agent: builder, plans: [{ number: 1, state, messageID: "m1", threadID: "t1", postedAt: at("10:00:00").createdAt, ...plan }], ...work };
  const [first, ...rest] = threads;
  const { board } = await boardOf(first, { drive: "/orgs/acme/issues/2/drive", ask }, { signal: stop.signal, attach: (v) => { els.push(v.el); document.body.append(v.el); } });
  rest.forEach(board.place);
  await settled();
  return els;
}

test("a comment that answers no plan says so", async (t) => {
  const says = "Builder still waits: a comment doesn't answer its plan. Answer the plan";
  const cases = [
    { name: "in the plan's thread", threads: [planThread(comment)], want: [says] },
    { name: "in a thread of its own", threads: [another(comment), planThread()], want: [says] },
    { name: "not one from before the plan", threads: [planThread(), another(said("m0", noa, at("09:00:00")))], want: [] },
    { name: "not somebody else's", threads: [planThread(said("m2", omer, at("10:05:00")))], want: [] },
    { name: "not once the plan is approved", threads: [planThread(comment)], options: { state: "approved" }, want: [] },
    { name: "not to a viewer who may not assign agents", threads: [planThread(comment)], options: { ask: false }, want: [] },
  ];
  for (const { name, threads, options, want } of cases) {
    await t.test(name, async (t) => {
      const els = await drawn(t, threads, options);
      assert.deepEqual(els.flatMap((el) => el.querySelectorAll(".status-reply").map(wordsOf)), want);
    });
  }
});

test("Answer the plan opens the form of the plan's answer", async (t) => {
  const [el] = await drawn(t, [another(comment), planThread()]);
  const link = el.querySelectorAll("a").find((a) => wordsOf(a) === "Answer the plan"), pressed = { type: "click", isPrevented: false, preventDefault() { this.isPrevented = true; } };
  link.dispatchEvent(pressed);
  assert.deepEqual([link.getAttribute("href"), pressed.isPrevented, focused()], ["#message-m1", true, theirAnswer]);
});

test("Reply", async (t) => {
  const cases = [
    { name: "in the thread of a plan that waits opens the form of the plan's answer", place: 0, want: theirAnswer, replyCount: 0 },
    { name: "in another thread opens its own", place: 1, want: "Reply", replyCount: 1 },
    { name: "in the thread of a plan with an answer opens its own", state: "approved", place: 0, want: "Reply", replyCount: 1 },
  ];
  for (const { name, place, state, want, replyCount } of cases) {
    await t.test(name, async (t) => {
      const els = await drawn(t, [planThread(), another(said("m2", omer, at("10:05:00")))], { state });
      buttonIn(els[place], "Reply").click();
      assert.deepEqual([focused(), els.flatMap((el) => el.querySelectorAll(".composer")).length], [want, replyCount]);
    });
  }
});

test("Edit and Delete show on the viewer's message", async (t) => {
  const answered = { state: "approved", plan: { replyID: "m2" } }, both = ["Edit", "Delete"];
  const cases = [
    { name: "but not on the answers its agent works from", options: { ...answered, work: { state: "working" } }, want: [] },
    { name: "nor on the changes that somebody asked for", options: { ...answered, state: "changes_asked", work: { state: "planning" } }, want: [] },
    { name: "again once the agent's work ended", options: { ...answered, work: { state: "ended" } }, want: both },
    { name: "and on any other", options: { state: "approved", plan: { replyID: "m3" }, work: { state: "working" } }, want: both },
  ];
  for (const { name, options, want } of cases) {
    await t.test(name, async (t) => {
      const [el] = await drawn(t, [planThread(comment)], options);
      const shown = el.querySelectorAll("button").filter((b) => !b.hidden).map((b) => b.getAttribute("aria-label"));
      assert.deepEqual(shown.filter((label) => both.includes(label)), want);
    });
  }
});
