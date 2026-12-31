// Tests of an issue's page while an agent has it (lib/journey.js): what the page reads of the work, the agent's row with what a
// viewer may do about it, and what stands under where the issue is in each state of the work. The words are in
// journeysentences.test.js, a plan's card in plancard.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, app, asked, sent, settled, statuses } from "./support/shell.js";
import "./support/messagewords.js";

globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
const { agentRow, journeyParts, readJourney } = await import("../public/assets/lib/journey.js"), { setAgents } = await import("../public/assets/lib/state.js");

const at = "2026-12-27T10:00:00Z", dana = { id: "u1", displayName: "Dana" }, builder = { id: "a1", displayName: "Builder" }, web = { id: "r1", slug: "web" };
const org = { id: "o1", slug: "acme" }, place = "/orgs/acme/issues/2", directs = ["issues.read", "issues.write", "messages.post", "agents.assign"];
const issueOf = (more) => ({ number: 2, identifier: "ACME-2", kind: "issue", status: "in_progress", assignee: builder, repository: web, blockedBy: [], ...more });
const driveOf = (state, more) => ({ id: "d1", agent: builder, assignedBy: dana, state, task: { number: 4, state: "running" }, threadID: "t1", plans: [], spentUSD: "0", createdAt: at, updatedAt: at, version: 1, ...more });
const approved = { number: 1, state: "approved", messageID: "m1", threadID: "t1", body: "Do it", postedAt: at, answeredBy: dana, answeredAt: at };
const waiting = { ...approved, state: "waiting", answeredBy: undefined, answeredAt: undefined }, changes = { ...approved, state: "changes_asked", request: "Leave the button." };
const task = { number: 4, state: "running", startedAt: at, issue: { number: 2, taskIndex: 1 } }, failed = { ...task, state: "failed", endedAt: at, reason: "The provider refused." };
const notes = { artifact: { id: "n1", title: "Notes" }, version: { html: "<p>What I did</p>", createdAt: at } }, noted = { notes: { artifactID: "n1", taskNumber: 4 } };
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim(), buttonsOf = (el) => el.querySelectorAll("button").map(wordsOf);
const pageOf = (issue, permissions = directs, told = []) => ({ org, issue: issueOf(issue), choices: { agents: [{ id: "a1", name: "Builder" }] }, path: place, tag: '"3"', can: (p) => permissions.includes(p), told, fail() {}, refresh: (words) => { told.push(words); } });
const press = (el, words) => el.querySelectorAll("button").find((b) => wordsOf(b) === words).click();

beforeEach(() => {
  for (const kept of [answers, statuses]) for (const path of Object.keys(kept)) delete kept[path];
  [asked.length, sent.length] = [0, 0];
  setAgents(org, [{ id: "a1", name: "Builder" }], true);
});

test("the page reads the work, its task, its notes and the message that waits", async (t) => {
  const working = driveOf("working", noted), closed = driveOf("ended");
  const cases = [
    { name: "at work", drive: working, asks: ["/orgs/acme/tasks/4", "/orgs/acme/artifacts/n1", "/orgs/acme/artifacts/n1/versions/3"], want: { drive: working, task, notes: { artifact: { id: "n1", head: 3 }, version: { html: "" } }, message: null } },
    { name: "its plan waits", drive: driveOf("needs_you", { needs: "approval", plans: [waiting] }), asks: ["/orgs/acme/tasks/4", place + "/chat/threads/t1/messages/m1"], message: { id: "m1" } },
    { name: "it has a question: its agent's last message", drive: driveOf("needs_you", { needs: "answer" }), asks: ["/orgs/acme/tasks/4", place + "/chat/threads/t1"], message: { id: "m3", author: builder } },
    { name: "a viewer who reads no task", drive: driveOf("working", { task: undefined }), asks: [], message: null },
    { name: "the work that the issue closed on", issue: { status: "delivered" }, answer: closed, asks: [place + "/drive", "/orgs/acme/tasks/4"], message: null },
    { name: "an agent that never worked on it", asks: [place + "/drive"], none: true },
    { name: "whose work was another agent's", answer: driveOf("ended", { agent: { id: "a9" } }), asks: [place + "/drive"], none: true },
    { name: "a person's issue", issue: { assignee: dana }, asks: [], none: true },
    { name: "an epic that an agent leads", issue: { kind: "epic" }, asks: [], none: true },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      Object.assign(answers, { "/orgs/acme/tasks/4": task, "/orgs/acme/artifacts/n1": { id: "n1", head: 3 }, "/orgs/acme/artifacts/n1/versions/3": { html: "" }, [place + "/chat/threads/t1/messages/m1"]: { id: "m1" },
        [place + "/chat/threads/t1"]: { messages: [{ id: "m2", author: builder }, { id: "m3", author: builder }, { id: "m4", author: builder, deletedAt: at }, { id: "m5", author: { id: "a9" }, taskNumber: 5 }, { id: "m6", author: dana }] }, ...(c.answer ? { [place + "/drive"]: c.answer } : {}) });
      const journey = await readJourney(org, issueOf(c.issue), place, c.drive);
      assert.deepEqual([...asked].sort(), [...c.asks].sort());
      if (c.none) assert.equal(journey, null);
      else if (c.want) assert.deepEqual(journey, c.want);
      else assert.deepEqual(journey.message, c.message);
    });
  }
});

test("the agent's row offers what a viewer may do about its work", async (t) => {
  const cases = [
    { name: "at work", drive: driveOf("working", { plans: [approved], spentUSD: "3.10" }), says: /Builder · Working.*Plan 1, approvedTask #4.*Spent here \$3\.10/, buttons: ["Pause", "Assign to me"] },
    { name: "to a reader", drive: driveOf("working", { plans: [approved] }), permissions: ["issues.read"], says: /Builder · Working/, buttons: [] },
    { name: "paused", drive: driveOf("working", { pausedAt: at, pausedBy: dana }), says: /Builder · Paused/, buttons: ["Resume", "Assign to me"] },
    { name: "stopped: what starts it again is under it", drive: driveOf("needs_you", { needs: "resume" }), task: failed, says: /Builder · Needs you/, buttons: ["Assign to me"] },
    { name: "stopped, and whoever assigned it is gone", drive: driveOf("needs_you", { needs: "resume", assignedBy: undefined }), task: failed, says: /Assigned by someone since gone/, buttons: [] },
    { name: "ended with the issue", issue: { status: "canceled" }, drive: driveOf("ended", { endedAt: at }), says: /Builder · Ended/, buttons: [] },
    { name: "ended, on an issue opened again", issue: { status: "todo" }, drive: driveOf("ended", { endedAt: at }), says: /Builder · Ended/, buttons: ["Assign to me"] },
  ];
  assert.equal(agentRow(pageOf({ status: "delivered" }), { drive: driveOf("ended"), task }), null, "a delivered issue says what the work took instead");
  for (const c of cases) {
    await t.test(c.name, () => {
      const row = agentRow(pageOf(c.issue, c.permissions), { drive: c.drive, task: c.task ?? task });
      assert.match(wordsOf(row), c.says);
      assert.deepEqual(buttonsOf(row), c.buttons);
    });
  }
});

test("under where the issue is stands what its agent needs, does or left", async (t) => {
  const stopped = driveOf("needs_you", { needs: "resume" }), working = driveOf("working", { plans: [approved] });
  const cases = [
    { name: "nobody has it", issue: { status: "todo", assignee: null }, journey: null, want: [/^Give ACME-2 to an agent/] },
    { name: "its task waits for its turn", journey: { drive: driveOf("planning", { task: { number: 4, state: "queued" } }), task: { ...task, state: "queued" } }, want: [] },
    { name: "its plan waits", journey: { drive: driveOf("needs_you", { needs: "approval", plans: [waiting] }), message: { html: "<p>Do it</p>" } }, want: [/^Plan 1 waits for a yes/], phone: ["Approve", "Answer or change"] },
    { name: "it writes another plan", journey: { drive: driveOf("planning", { plans: [changes] }) }, want: [/^Dana asked for changes to plan 1 .*Leave the button\.$/, "", /^Ask it something in the activity/] },
    { name: "at work: its steps show once read", journey: { drive: working }, want: ["", /^Ask it something in the activity/] },
    { name: "at work, to a viewer who reads no task", journey: { drive: working, task: null }, want: [] },
    { name: "asleep", journey: { drive: driveOf("asleep", noted), notes }, want: [/^Its notesWritten .*, by task #4Open themWhat I did$/, /^Nothing wakes it by itself/] },
    { name: "it has a question", journey: { drive: driveOf("needs_you", { needs: "answer" }), message: { html: "<p>Which one?</p>", createdAt: at } }, want: [/^Builder asks.*Which one\?.*Answer/] },
    { name: "its task failed", journey: { drive: stopped, task: failed }, want: [/^Builder’s task failedThe provider refused\.ResumeSee the task/] },
    { name: "whoever assigned it is gone", journey: { drive: { ...stopped, assignedBy: undefined }, task: failed }, want: [/^Builder can’t go on.*Assign to meSee the task/] },
    { name: "delivered", issue: { status: "delivered" }, deliveredAt: at, journey: { drive: driveOf("ended", { ...noted, endedAt: at, plans: [approved], spentUSD: "1.00" }), notes }, want: [/from the assignment to Delivered\$1\.00in one task1 planapproved by Dana$/, /^What Builder leftIts notes.*Its task, step by step.*Its checkouts and caches/] },
    { name: "closed while it worked", issue: { status: "canceled" }, journey: { drive: driveOf("ended", { ...noted, endedAt: at }), notes }, want: [/^Its notes/] },
    { name: "opened again", issue: { status: "todo" }, journey: { drive: driveOf("ended", { endedAt: at }) }, want: [/^Have Builder start again\?/] },
  ];
  for (const { name, issue, journey, deliveredAt = null, want, phone = null } of cases) {
    await t.test(name, () => {
      const { els, actions } = journeyParts(pageOf(issue), journey && { task, notes: null, message: null, ...journey }, { branches: [], deliveredAt }, {});
      assert.equal(els.length, want.length, els.map(wordsOf).join(" | "));
      want.forEach((words, i) => (words === "" ? assert.ok(els[i].hidden) : assert.match(wordsOf(els[i]), words)));
      assert.deepEqual(actions?.map(wordsOf) ?? null, phone);
    });
  }
});

test("the steps that the page follows stay from one draw to the next, until the agent does something else", () => {
  const kept = {}, page = pageOf(), at4 = { drive: driveOf("working"), task, notes: null, message: null }, parts = (journey) => journeyParts(page, journey, { branches: [], deliveredAt: null }, kept).els;
  const [steps] = parts(at4);
  assert.equal(parts(at4)[0], steps);
  assert.notEqual(parts({ ...at4, drive: driveOf("working", { task: { number: 5, state: "running" } }), task: { ...task, number: 5 } })[0], steps);
  parts({ ...at4, drive: driveOf("asleep") });
  assert.equal(kept.deeds, null);
});

test("an answer is a comment in the question's thread, and a refused one stays", async () => {
  const page = pageOf(), { els: [el] } = journeyParts(page, { drive: driveOf("needs_you", { needs: "answer" }), task, notes: null, message: { html: "<p>Which one?</p>", createdAt: at } }, { branches: [], deliveredAt: null }, {});
  app.replaceChildren(el);
  const messages = place + "/chat/threads/t1/messages", text = el.querySelector("textarea");
  text.value = "The first.";
  statuses[messages] = 503;
  el.requestSubmit();
  await settled();
  assert.deepEqual([text.value, page.told], ["The first.", []]);
  delete statuses[messages];
  answers[messages] = {};
  el.requestSubmit();
  await settled();
  assert.deepEqual([sent.at(-1), page.told], [["POST", messages, { body: "The first." }], [undefined]]);
});

test("Resume starts a stopped agent again", async () => {
  const page = pageOf(), { els: [el] } = journeyParts(page, { drive: driveOf("needs_you", { needs: "resume" }), task: failed, notes: null, message: null }, { branches: [], deliveredAt: null }, {});
  answers[place + "/drive/resume"] = {};
  press(el, "Resume");
  await settled();
  assert.deepEqual([sent, page.told.length], [[["POST", place + "/drive/resume", undefined]], 1]);
});
