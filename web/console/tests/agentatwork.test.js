// Tests of the agent that works on an issue as the issue's page and the side panel show it (lib/agentatwork.js): the notice that
// says where it stands, what leads there, and Pause and Resume. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, sent, settled, statuses } from "./support/shell.js";

globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
const { agentNotice } = await import("../public/assets/lib/agentatwork.js");

const agent = { id: "a1", displayName: "Builder" }, dana = { id: "u1", displayName: "Dana" };
const at = "2026-12-27T10:00:00Z";
const waiting = { number: 2, state: "waiting", messageID: "m2" };
const driveOf = (more) => ({ id: "d1", agent, assignedBy: dana, state: "planning", task: { number: 4, state: "running" }, threadID: "t1", plans: [], createdAt: at, version: 1, ...more });
const directs = ["issues.write", "messages.post", "agents.assign"];
const place = "/orgs/acme/issues/2";
const buttonNamed = (el, words) => el.querySelectorAll("button").find((x) => x.textContent === words);

// pageOf is an issue's page for a viewer who holds permissions.
function pageOf(permissions) {
  const page = { org: { id: "o1", slug: "acme" }, can: (p) => permissions.includes(p), path: place, refreshed: 0, failures: [], refresh: () => { page.refreshed++; }, fail: (err) => page.failures.push(err.message) };
  return page;
}

test("Pause and Resume ask the API, and the page shows what came of it", async (t) => {
  const cases = [
    { name: "Pause", drive: driveOf(), path: place + "/drive/pause" },
    { name: "Resume", drive: driveOf({ pausedAt: at, pausedBy: dana }), path: place + "/drive/resume" },
    { name: "Pause", drive: driveOf(), path: place + "/drive/pause", status: 409 },
  ];
  for (const c of cases) {
    await t.test(c.name + (c.status ? ", refused" : ""), async () => {
      const page = pageOf(directs), button = buttonNamed(agentNotice(page, c.drive), c.name);
      sent.length = 0;
      delete statuses[c.path];
      if (c.status) statuses[c.path] = c.status;
      else answers[c.path] = {};
      button.click();
      assert.ok(button.disabled, "no second press meanwhile");
      await settled();
      assert.deepEqual(sent, [["POST", c.path, undefined]]);
      assert.deepEqual([page.refreshed, page.failures.length, button.disabled], c.status ? [0, 1, false] : [1, 0, true]);
    });
  }
});

test("what the agent needs opens from the notice", async (t) => {
  const needs = (what, more) => driveOf({ state: "needs_you", needs: what, ...more });
  const opened = []; // the addresses the page took
  history.replaceState = (_, __, address) => opened.push(address);
  history.state = null;
  globalThis.location = new URL("https://cobranch.test/acme/issues/ACME-2?view=mine");
  const cases = [
    { name: "its plan", drive: needs("approval", { plans: [waiting] }), action: "Read the plan", opens: "#message-m2" },
    { name: "its question", drive: needs("answer"), action: "Read the question", opens: "#thread-t1" },
    { name: "a task that stopped", drive: needs("resume"), action: "See the task", href: "/acme/agents/a1/tasks/4" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const notice = agentNotice(pageOf(directs), c.drive);
      if (c.href) return assert.equal(notice.querySelectorAll("a").find((x) => x.textContent === c.action).getAttribute("href"), c.href);
      opened.length = 0;
      buttonNamed(notice, c.action).click();
      assert.deepEqual(opened, ["/acme/issues/ACME-2?view=mine" + c.opens]);
    });
  }
});

test("the notice says where the agent stands, and what leads there", async (t) => {
  const needs = (what, more) => driveOf({ state: "needs_you", needs: what, ...more });
  const approved = [{ ...waiting, state: "approved" }];
  const cases = [
    { name: "it plans", drive: driveOf(), title: "Builder is planning", says: "Nothing starts until its plan gets a yes.", tone: "ai", actions: ["Pause"] },
    { name: "it plans again", drive: driveOf({ plans: [{ ...waiting, state: "changes_asked" }] }), title: "Builder is planning", says: "It writes another plan, with the changes asked for to plan 2.", tone: "ai", actions: ["Pause"] },
    { name: "it works", drive: driveOf({ state: "working", plans: approved }), title: "Builder is working", says: "Task #4 does what plan 2 says.", tone: "ai", actions: ["Pause"] },
    { name: "it works without a plan", drive: driveOf({ state: "working" }), title: "Builder is working", says: "Task #4 works on the issue.", tone: "ai", actions: ["Pause"] },
    { name: "its plan waits", drive: needs("approval", { plans: [waiting] }), title: "Builder needs you", says: "Nothing starts until its plan gets a yes.", tone: "warning", actions: ["Read the plan", "Pause"] },
    { name: "its question waits", drive: needs("answer"), title: "Builder needs you", says: "It asked a question, and waits for the answer.", tone: "warning", actions: ["Read the question", "Pause"] },
    { name: "its task stopped", drive: needs("resume"), title: "Builder needs you", says: "Its task ended before the work was done. Resume starts another.", tone: "warning", actions: ["See the task", "Resume"] },
    { name: "its plan waits, for a viewer who may not answer", drive: needs("approval", { plans: [waiting] }), permissions: ["issues.write"], title: "Builder waits for a person", says: "Nothing starts", tone: "warning", actions: ["Read the plan"] },
    { name: "its question waits, for a viewer who posts on the issue and doesn't write on it", drive: needs("answer"), permissions: ["messages.post", "agents.assign"], title: "Builder needs you", says: "It asked a question", tone: "warning", actions: ["Read the question"] },
    { name: "its question waits, for a viewer who writes on the issue and doesn't post on it", drive: needs("answer"), permissions: ["issues.write", "agents.assign"], title: "Builder waits for a person", says: "It asked a question", tone: "warning", actions: ["Read the question", "Pause"] },
    { name: "it is asleep", drive: driveOf({ state: "asleep" }), title: "Builder is asleep", says: "Nothing wakes it by itself. To have it do more, ask it in the activity.", tone: "neutral", actions: ["Pause"] },
    { name: "it is paused", drive: driveOf({ state: "working", pausedAt: at, pausedBy: dana }), title: "Builder is paused", says: "Dana paused it ", tone: "neutral", actions: ["Resume"] },
    { name: "someone since gone paused it", drive: driveOf({ pausedAt: at }), permissions: [], title: "Builder is paused", says: "Someone since gone paused it ", tone: "neutral", actions: [] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const notice = agentNotice(pageOf(c.permissions || directs), c.drive);
      assert.ok(notice.textContent.includes(c.title + c.says), notice.textContent);
      assert.ok(notice.className.split(" ").includes("notice-" + c.tone), notice.className);
      assert.deepEqual(notice.querySelectorAll(".button").map((x) => x.textContent), c.actions);
      assert.equal(!!notice.querySelector(".notice-beneath"), c.actions.length > 0, "a place for buttons");
    });
  }
  assert.equal(agentNotice(pageOf(directs), null), null, "no agent works on the issue");
});
