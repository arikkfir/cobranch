// Tests of what an issue's page says of the agent that has it (lib/sentences/journey.js): the sentence over the issue, its stop,
// the agent's row, why it stopped and what its work came to. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

// What these sentences import listens to the page as it loads, which this test doesn't look at.
Object.assign(globalThis, { window: globalThis, location: new URL("https://console.test/acme/issues"), matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} },
  addEventListener() {}, setInterval: () => 0 });
const { agentLine, answeredFirst, answeredMeanwhile, askedFor, broughtFigures, busySays, endedSays, journeySentence, journeyStop, keptUntil, noBranchSays, refusedSays, stoppedSays, tasksOf, tookTime } = await import("../public/assets/lib/sentences/journey.js");
const { atWhen, sinceWhen } = await import("../public/assets/lib/format.js");

const now = new Date(2026, 10, 7, 17, 0);
// on is a moment of November 7, 2026, or of another of its days, as the API writes one.
const on = (hour, minute = 0, day = 7) => new Date(2026, 10, day, hour, minute).toISOString();
const builder = { id: "a1", displayName: "Builder", isAgent: true }, dana = { id: "u1", displayName: "Dana" }, noa = { id: "u2", displayName: "Noa" }, app = { id: "r1", slug: "app" };
const issueOf = (more) => ({ number: 2, identifier: "ACME-2", status: "in_progress", repository: app, blockedBy: [], ...more });
const driveOf = (state, more) => ({ id: "d1", agent: builder, assignedBy: dana, state, task: { number: 4, state: "running" }, plans: [], createdAt: on(14, 58), updatedAt: on(15), spentUSD: "0", ...more });
const plan = (state, more) => ({ number: 1, state, postedAt: on(15), ...(["approved", "changes_asked"].includes(state) ? { answeredBy: noa, answeredAt: on(15, 2) } : {}), ...more });
const branchOf = (name, more) => ({ name, number: 419, repository: app, stage: "active", verb: "fixes", ...more });
const own = branchOf("acme-2-task-4", { linkedAt: on(15, 20) }), dropped = branchOf("acme-2-task-3", { linkedAt: on(15, 10), stage: "abandoned" }), theirs = branchOf("acme-2-by-hand", { linkedAt: on(15, 30) });
// joined is a sentence as a person reads it, its lead set off.
const joined = (sentence) => sentence && sentence.lead.map((part) => part.words ?? part).join("") + "|" + sentence.rest.map((part) => part.words ?? part).join("");

test("an issue's sentence while an agent has it", async (t) => {
  const needs = (what, more) => driveOf("needs_you", { needs: what, ...more });
  const cases = [
    { name: "its task waits for its turn", drive: driveOf("planning", { task: { number: 4, state: "queued" } }), tone: "ai", want: "Builder has it, and starts soon.|It plans first, and pushes nothing before a yes." },
    { name: "it writes its first plan", drive: driveOf("planning"), tone: "ai", want: "Builder has it, and writes its plan.|It reads the issue and the code, and pushes nothing before a yes." },
    { name: "it writes another", drive: driveOf("planning", { plans: [plan("changes_asked")] }), tone: "ai", want: "Builder writes plan 2,|with the changes that Noa asked for. It pushes nothing before a yes." },
    { name: "another, asked for by someone gone", drive: driveOf("planning", { plans: [plan("changes_asked", { answeredBy: undefined })] }), tone: "ai", want: "Builder writes plan 2,|with the changes that someone since gone asked for. It pushes nothing before a yes." },
    { name: "its plan waits", drive: needs("approval", { plans: [plan("waiting")] }), tone: "warning", want: "Builder has it, and its plan waits for a yes.|It read the issue and the code, and pushed nothing." },
    { name: "a later plan waits, with a branch pushed", drive: needs("approval", { plans: [plan("waiting")] }), branches: [own], tone: "warning", want: "Builder has it, and its plan waits for a yes.|It pushes nothing more before that." },
    { name: "it has a question", drive: needs("answer"), branches: [own], tone: "warning", want: "Builder has a question, and waits for an answer.|What it pushed is kept." },
    { name: "its task stopped", drive: needs("resume"), tone: "warning", want: "Builder stopped before the work was done.|It pushed nothing." },
    { name: "it works, and pushed nothing yet", drive: driveOf("working", { plans: [plan("approved")] }), tone: "ai", want: "In progress.|Builder does what plan 1 says." },
    { name: "it works, on the branch that it pushed", drive: driveOf("working", { plans: [plan("approved")] }), branches: [dropped, own, theirs], tone: "ai", want: "In progress.|Builder does what plan 1 says, and pushed #419." },
    { name: "asleep", drive: driveOf("asleep"), tone: "neutral", want: "In progress, and Builder is done for now.|It did what its plan says. Asleep it costs nothing." },
    { name: "paused", drive: driveOf("working", { pausedAt: on(15), pausedBy: dana }), tone: "neutral", want: "In progress, and paused.|Builder stopped where it was. It goes on once someone resumes it." },
    { name: "paused while its plan waits", drive: driveOf("needs_you", { needs: "approval", pausedAt: on(15), plans: [plan("waiting")] }), tone: "neutral", want: "Builder is paused, and its plan waits for a yes.|A yes counts, and its work starts once someone resumes it." },
    { name: "ended, on an issue opened again", issue: { status: "todo" }, drive: driveOf("ended", { endedAt: on(16) }), tone: "neutral", want: /^Planned\. Builder has it, and does nothing about it\.\|Its work ended when the issue closed, and starts over with a plan\.$/ },
    { name: "at work on an issue in review: the issue's own sentence says more", issue: { status: "in_review" }, drive: driveOf("working"), want: null },
    { name: "on a blocked issue", issue: { blockedBy: ["ACME-1"] }, drive: driveOf("working"), want: null },
    { name: "on a closed one", issue: { status: "delivered" }, drive: driveOf("ended"), want: null },
  ];
  for (const { name, issue, drive, branches = [], tone, want } of cases) {
    await t.test(name, () => {
      const sentence = journeySentence(issueOf(issue), drive, branches);
      if (want === null) return assert.equal(sentence, null);
      assert[want instanceof RegExp ? "match" : "equal"](joined(sentence), want);
      assert.equal(sentence.tone, tone);
    });
  }
});

test("a closed issue's sentence says what became of its agent's work", () => {
  assert.equal(endedSays(issueOf({ status: "delivered" }), driveOf("ended"), []), " Builder’s work on it ended.");
  assert.equal(endedSays(issueOf({ status: "canceled" }), driveOf("ended"), [own]), " Builder’s work on it ended too. What it pushed is kept.");
  assert.equal(endedSays(issueOf({ status: "duplicate" }), driveOf("ended"), []), " Builder’s work on it ended too. It pushed nothing.");
  assert.equal(endedSays(issueOf(), driveOf("working"), []), "");
});

test("the stop that an issue is at says where its agent stands", () => {
  const stop = (drive, task = null, issue) => { const { state, note } = journeyStop(issueOf(issue), drive, task, now); return [state, note]; };
  assert.deepEqual(stop(driveOf("needs_you", { needs: "approval", plans: [plan("waiting")] })), ["needs-you", "Plan posted " + sinceWhen(on(15), now)]);
  assert.deepEqual(stop(driveOf("needs_you", { needs: "answer", updatedAt: on(16, 20) })), ["needs-you", "Asked " + atWhen(on(16, 20), now)]);
  assert.deepEqual(stop(driveOf("needs_you", { needs: "resume" }), { endedAt: on(16, 26) }), ["needs-you", "Stopped " + atWhen(on(16, 26), now)]);
  assert.deepEqual(stop(driveOf("planning", { task: { number: 4, state: "queued" } })), ["agent", "Since " + sinceWhen(on(14, 58), now)]);
  assert.deepEqual(stop(driveOf("planning")), ["agent", "Builder plans"]);
  assert.deepEqual(stop(driveOf("planning", { plans: [plan("changes_asked")] })), ["agent", "Builder plans again"]);
  assert.deepEqual(stop(driveOf("working")), ["agent", "Builder works"]);
  assert.deepEqual(stop(driveOf("working", { pausedAt: on(15, 16) })), ["agent", "Paused " + atWhen(on(15, 16), now)]);
  assert.deepEqual(stop(driveOf("working"), null, { status: "in_review" }), [undefined, undefined], "a branch says more by then");
  assert.deepEqual(stop(driveOf("ended")), [undefined, undefined]);
});

test("the agent's row says where it stands and since when", async (t) => {
  const stopped = (more) => driveOf("needs_you", { needs: "resume", ...more }), task = (state, more) => ({ number: 4, state, startedAt: on(15, 2), endedAt: on(16, 26), ...more });
  const cases = [
    { name: "queued", drive: driveOf("planning", { task: { number: 4, state: "queued" } }), word: "Planning", since: "Waits for its turn" },
    { name: "planning", drive: driveOf("planning"), word: "Planning", since: "No plan yet" },
    { name: "planning again", drive: driveOf("planning", { plans: [plan("changes_asked")] }), task: task("running"), word: "Planning", since: "It started again " + atWhen(on(15, 2), now) },
    { name: "working", drive: driveOf("working"), task: task("running"), word: "Working", since: "Since " + sinceWhen(on(15, 2), now) },
    { name: "asleep", drive: driveOf("asleep"), task: task("done"), word: "Asleep", since: "Since " + sinceWhen(on(16, 26), now) },
    { name: "its plan waits, for whoever may answer", drive: driveOf("needs_you", { needs: "approval", plans: [plan("waiting")] }), word: "Needs you", since: "Waits since " + sinceWhen(on(15), now) },
    { name: "and for a reader", drive: driveOf("needs_you", { needs: "approval", plans: [plan("waiting")] }), directs: false, word: "Waits for a person", since: "Since " + sinceWhen(on(15), now) },
    { name: "its task failed", drive: stopped(), task: task("failed"), word: "Needs you", since: "Its task failed " + atWhen(on(16, 26), now) },
    { name: "its task reached its limit", drive: stopped(), task: task("failed", { capReached: true }), word: "Needs you", since: "Its task reached its limit " + atWhen(on(16, 26), now) },
    { name: "its task was cancelled", drive: stopped(), task: task("cancelled"), word: "Needs you", since: "Its task was cancelled " + atWhen(on(16, 26), now) },
    { name: "whoever assigned it is gone", drive: stopped({ assignedBy: undefined }), task: task("failed"), word: "Needs you", since: "Waits since " + sinceWhen(on(16, 26), now), given: "Assigned by someone since gone, " + atWhen(on(14, 58), now) },
    { name: "paused", drive: driveOf("working", { pausedAt: on(15, 16), pausedBy: noa }), word: "Paused", since: "By Noa " + atWhen(on(15, 16), now) },
    { name: "ended with the issue", issue: { status: "canceled" }, drive: driveOf("ended", { endedAt: on(16, 50) }), word: "Ended", since: /, with the issue$/ },
    { name: "ended, on an issue opened again", issue: { status: "todo" }, drive: driveOf("ended", { endedAt: on(16, 50) }), word: "Ended", since: /, when the issue closed$/ },
  ];
  for (const { name, issue, drive, task = null, directs = true, word, since, given = "Assigned by Dana " + atWhen(on(14, 58), now) } of cases) {
    await t.test(name, () => {
      const line = agentLine(issueOf(issue), drive, task, directs, now);
      assert[since instanceof RegExp ? "match" : "equal"](line.since, since);
      assert.deepEqual([line.word, line.given], [word, given]);
    });
  }
});

test("why an agent stopped, and what starts it again", () => {
  const drive = driveOf("needs_you", { needs: "resume" });
  const why = (task, of = drive) => { const { title, text } = stoppedSays(of, task); return [title, text]; };
  assert.deepEqual(why({ state: "failed", reason: "The provider refused every call." }), ["Builder’s task failed", "The provider refused every call."]);
  assert.deepEqual(why({ state: "failed", reason: "failed" }), ["Builder’s task failed", ""], "a reason that only repeats the state says nothing");
  assert.deepEqual(why({ state: "failed", capReached: true, cap: "5.00" })[0], "Builder’s task reached $5.00");
  assert.deepEqual(why({ state: "cancelled", cancelledBy: noa, reason: "Wrong way." }), ["Noa cancelled Builder’s task", "“Wrong way.”"]);
  assert.deepEqual(why({ state: "cancelled" }), ["Someone since gone cancelled Builder’s task", ""]);
  assert.deepEqual(why(null), ["Builder’s task ended before the work was done", ""], "a viewer who reads no task");
  assert.equal(why(null, driveOf("needs_you", { needs: "resume", assignedBy: undefined }))[0], "Builder can’t go on");
});

test("what stands in place of the branches says what the viewer may know", () => {
  assert.equal(noBranchSays(driveOf("planning")), "No branch yet. It pushes one once its plan has a yes.");
  assert.equal(noBranchSays(driveOf("working", { plans: [plan("approved")] })), "No branch yet. Builder pushes one as it works.");
  assert.equal(noBranchSays(driveOf("working", { task: undefined })), "No branch that you may see.");
});

test("what a delivered issue took", () => {
  for (const [from, to, want] of [[on(14, 58), on(17, 31), "2 h 33 min"], [on(14), on(16), "2 h"], [on(14), on(14, 9), "9 min"], [on(14), on(14), "1 min"], [on(14, 0, 5), on(16, 0, 6), "1 day 2 h"], [on(14, 0, 4), on(14, 0, 6), "2 days"]]) assert.equal(tookTime(from, to), want);
  const drive = driveOf("ended", { plans: [plan("replaced"), plan("approved", { number: 2 })], spentUSD: "11.84", endedAt: on(17, 31) });
  const figures = (task, of = drive) => broughtFigures(of, task, on(17, 31)).map(({ value, says }) => value + " " + says);
  assert.deepEqual(figures({ issue: { taskIndex: 6 } }), ["2 h 33 min from the assignment to Delivered", "$11.84 in 6 tasks, the plan’s among them", "2 plans the second approved by Noa"]);
  assert.deepEqual(figures(null, { ...drive, plans: [plan("approved")] }).slice(1), ["$11.84 by all of its tasks", "1 plan approved by Noa"]);
  assert.equal(figures(null, { ...drive, plans: [] }).length, 2);
  assert.equal(tasksOf({ issue: { taskIndex: 6 } }), "Its 6 tasks, step by step");
  assert.equal(tasksOf({ issue: { taskIndex: 1 } }), "Its task, step by step");
  assert.match(keptUntil(drive, now), /21/, "two weeks later");
});

test("what an answer to a plan meets", () => {
  const drive = driveOf("working");
  assert.equal(askedFor(plan("changes_asked"), now), "Noa asked for changes to plan 1 " + atWhen(on(15, 2), now));
  assert.equal(answeredFirst(drive, plan("changes_asked")).text, "Your yes didn’t count. Builder writes plan 2 with what Noa asked for.");
  assert.equal(answeredFirst(drive, plan("replaced")).title, "Plan 1 doesn’t wait any more");
  for (const [state, title] of [["approved", "Noa approved plan 1 while you wrote"], ["changes_asked", "Noa asked for changes to plan 1 while you wrote"], ["replaced", "Plan 1 was replaced while you wrote"], ["closed", "Plan 1 was closed while you wrote"]]) assert.equal(answeredMeanwhile(drive, plan(state)).title, title);
  assert.equal(refusedSays("Builder", { code: "drive.assigner_gone" }).title, "Builder can’t start on it");
  assert.equal(refusedSays("Builder", { message: "Failed to fetch" }, true).text, "Cobranch didn’t answer. The plan still waits, and what you wrote is still here.");
  assert.equal(refusedSays("Builder", { status: 403, message: "You may not." }, false).text, "You may not. The plan still waits.");
});

test("what an agent that may be given an issue is on", () => {
  assert.equal(busySays(2, "Writes code.\nAnd more"), "Works on two issues now. Writes code");
  assert.equal(busySays(0, ""), "Free now.");
});
