// Tests of the agent that works on an issue as the issue shows it (lib/agentatwork.js): its card, with Pause and Resume,
// the notice that says it waits for a person, and the side panel's, which says where it stands. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

// Element is as much of a DOM element as the card and the notice use.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName, className: "", innerHTML: "", textContent: "", hidden: false, disabled: false, children: [], attributes: new Map(), listeners: {}, dataset: {},
      style: { setProperty() {} } });
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  removeAttribute(k) { this.attributes.delete(k); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  replaceWith() {}
}
const all = (el) => (el instanceof Element ? [el, ...el.children.flatMap(all)] : []);
const textOf = (el) => (el instanceof Element ? el.textContent + el.children.map(textOf).join("") : String(el));
const buttonNamed = (el, word) => all(el).find((x) => x.tagName === "button" && textOf(x) === word);
const linkNamed = (el, word) => all(el).find((x) => x.tagName === "a" && textOf(x) === word);

globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), createElementNS: (_, tag) => new Element(tag), addEventListener() {},
  querySelector: () => null, querySelectorAll: () => [], documentElement: new Element("html"), body: new Element("body") };
globalThis.window = globalThis;
globalThis.location = new URL("http://console.test/acme/issues/ACME-2?view=mine");
const opened = []; // the addresses the page took
globalThis.history = { state: null, replaceState: (_, __, address) => opened.push(address) };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;
const { agentAtWork, agentNotice, needsYouNotice } = await import("../public/assets/lib/agentatwork.js");

const agent = { id: "a1", displayName: "Builder", isAgent: true }, dana = { id: "u1", displayName: "Dana" };
const at = "2026-12-27T10:00:00Z";
const waiting = { number: 2, state: "waiting", messageID: "m2" };
const driveOf = (more) => ({ id: "d1", agent, assignedBy: dana, state: "planning", task: { number: 4, state: "running" }, threadID: "t1", plans: [], createdAt: at, version: 1, ...more });
const directs = ["issues.write", "agents.assign"];
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

// pageOf is an issue's page for a viewer who holds permissions, whose calls answer with status.
function pageOf(permissions, status = 200) {
  const page = { org: { id: "o1", slug: "acme" }, can: (p) => permissions.includes(p), path: "/orgs/acme/issues/2", calls: [], refreshed: 0, failures: [],
    refresh: () => { page.refreshed++; }, fail: (err) => page.failures.push(err.message) };
  globalThis.fetch = async (url, { method = "GET" } = {}) => {
    page.calls.push([method, new URL(url, "http://console.test").pathname]);
    return { status, ok: status < 300, headers: { get: () => null }, json: async () => ({ detail: "The work ended." }) };
  };
  return page;
}

test("the agent's card says where it stands", async (t) => {
  const cases = [
    { name: "writing its plan", drive: driveOf(), want: { State: "Planning", Plan: "Being written", Task: "#4" }, button: "Pause" },
    { name: "its plan waits", drive: driveOf({ state: "needs_you", needs: "approval", plans: [{ number: 1, state: "changes_asked" }, waiting] }),
      want: { State: "Needs you", Plan: "Version 2, waits for a yes", Task: "#4" }, button: "Pause" },
    { name: "changes asked", drive: driveOf({ plans: [{ ...waiting, state: "changes_asked" }] }), want: { State: "Planning", Plan: "Version 2, changes asked", Task: "#4" }, button: "Pause" },
    { name: "at work", drive: driveOf({ state: "working", plans: [{ ...waiting, state: "approved" }] }), want: { State: "Working", Plan: "Version 2, approved", Task: "#4" }, button: "Pause" },
    { name: "its first task stopped", drive: driveOf({ state: "needs_you", needs: "resume" }), want: { State: "Needs you", Plan: "None yet", Task: "#4" }, button: "Resume" },
    { name: "paused before its first task", drive: driveOf({ task: undefined, pausedAt: at, pausedBy: dana }), want: { State: "Paused", Plan: "None yet", Paused: / by Dana$/ }, button: "Resume" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const card = agentAtWork(pageOf(directs), c.drive);
      const facts = Object.fromEntries(all(card).filter((x) => x.className === "fact").map((row) => row.children.map(textOf)));
      const { Assigned: assigned, ...rest } = facts;
      assert.match(assigned, / by Dana$/);
      assert.deepEqual(Object.keys(rest), Object.keys(c.want));
      for (const [label, want] of Object.entries(c.want)) assert[want instanceof RegExp ? "match" : "equal"](rest[label], want, label);
      assert.deepEqual(all(card).filter((x) => x.tagName === "button").map(textOf), [c.button]);
    });
  }
  assert.equal(agentAtWork(pageOf(directs), null), null, "no agent works on the issue");
  assert.equal(buttonNamed(agentAtWork(pageOf(["issues.write"]), driveOf()), "Pause"), undefined, "a viewer who may not assign agents");
});

test("the agent's avatar shows what it does", () => {
  const cases = [
    { name: "it plans", drive: driveOf(), want: "avatar-agent-working" },
    { name: "it works", drive: driveOf({ state: "working" }), want: "avatar-agent-working" },
    { name: "it waits for a person", drive: driveOf({ state: "needs_you", needs: "approval" }), want: "avatar-agent-present" },
    { name: "it is asleep", drive: driveOf({ state: "asleep" }), want: "avatar-agent-free" },
    { name: "it is paused while it works", drive: driveOf({ state: "working", pausedAt: at }), want: "avatar-agent-free" },
  ];
  for (const c of cases) assert.ok(all(agentAtWork(pageOf(directs), c.drive)).some((x) => x.className.split(" ").includes(c.want)), c.name);
});

test("Pause and Resume ask the API, and the page shows what came of it", async (t) => {
  const cases = [
    { name: "Pause", drive: driveOf(), want: "/v1/orgs/acme/issues/2/drive/pause" },
    { name: "Resume", drive: driveOf({ pausedAt: at, pausedBy: dana }), want: "/v1/orgs/acme/issues/2/drive/resume" },
    { name: "Pause", drive: driveOf(), want: "/v1/orgs/acme/issues/2/drive/pause", status: 409 },
  ];
  for (const c of cases) {
    await t.test(c.name + (c.status ? ", refused" : ""), async () => {
      const page = pageOf(directs, c.status);
      const button = buttonNamed(agentAtWork(page, c.drive), c.name);
      button.listeners.click();
      assert.ok(button.disabled, "no second press meanwhile");
      await settled();
      assert.deepEqual(page.calls, [["POST", c.want]]);
      assert.deepEqual([page.refreshed, page.failures, button.disabled], c.status ? [0, ["The work ended."], false] : [1, [], true]);
    });
  }
});

test("the notice says what the agent waits for, to whoever may answer it", async (t) => {
  const needs = (what, more) => driveOf({ state: "needs_you", needs: what, ...more });
  const cases = [
    { name: "its plan", drive: needs("approval", { plans: [waiting] }), says: "Nothing starts until its plan gets a yes.", action: "Read the plan", opens: "#message-m2" },
    { name: "its question", drive: needs("answer"), says: "It asked a question, and waits for the answer.", action: "Read the question", opens: "#thread-t1" },
    { name: "a task that stopped", drive: needs("resume"), says: "Its task ended before the work was done. Resume starts another.", action: "See the task", href: "/acme/agents/a1/tasks/4" },
    { name: "nothing, while it works", drive: driveOf({ state: "working" }) },
    { name: "nothing, once paused", drive: needs("approval", { plans: [waiting], pausedAt: at }) },
    { name: "nothing of a viewer who may not assign agents", drive: needs("approval", { plans: [waiting] }), permissions: ["issues.write"] },
    { name: "nothing, without an agent", drive: null },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const notice = needsYouNotice(pageOf(c.permissions || directs), c.drive);
      if (!c.says) return assert.equal(notice, null);
      assert.ok(textOf(notice).includes("Builder needs you") && textOf(notice).includes(c.says), textOf(notice));
      if (c.href) return assert.equal(linkNamed(notice, c.action).getAttribute("href"), c.href);
      opened.length = 0;
      buttonNamed(notice, c.action).listeners.click();
      assert.deepEqual(opened, ["/acme/issues/ACME-2?view=mine" + c.opens]);
    });
  }
});

test("the side panel's notice says where the agent stands, and what leads there", async (t) => {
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
    { name: "it is asleep", drive: driveOf({ state: "asleep" }), title: "Builder is asleep", says: "It wakes for what happens on the issue’s branches.", tone: "neutral", actions: ["Pause"] },
    { name: "it is paused", drive: driveOf({ state: "working", pausedAt: at, pausedBy: dana }), title: "Builder is paused", says: "Dana paused it ", tone: "neutral", actions: ["Resume"] },
    { name: "someone since gone paused it", drive: driveOf({ pausedAt: at }), permissions: [], title: "Builder is paused", says: "Someone since gone paused it ", tone: "neutral", actions: [] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const notice = agentNotice(pageOf(c.permissions || directs), c.drive);
      assert.ok(textOf(notice).includes(c.title + c.says), textOf(notice));
      assert.ok(notice.className.split(" ").includes("notice-" + c.tone), notice.className);
      assert.deepEqual(all(notice).filter((x) => x.className.split(" ").includes("button")).map(textOf), c.actions);
      assert.equal(all(notice).some((x) => x.className === "notice-beneath"), c.actions.length > 0, "a place for buttons");
    });
  }
  assert.equal(agentNotice(pageOf(directs), null), null, "no agent works on the issue");
});
