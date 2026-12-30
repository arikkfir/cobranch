// Tests of the one reader of an organization's agents (lib/agents.js): when it asks the API, what it answers, which
// agents it leaves the other modules (lib/state.js), and that the island's Agents and the breadcrumbs take theirs from
// it (pages/org/agents.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, location: new URL("https://cobranch.test/acme"), addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
  localStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0 });

const acme = { slug: "acme" }, orchard = { slug: "orchard" };
// reads are the reads of the API, in order: each its path, and answer(names), refuse() and respond(status, body), which settle it.
let reads = [];
globalThis.fetch = (url) => new Promise((resolve) => {
  const respond = (status, body) => resolve({ status, ok: status === 200, statusText: "", headers: { get: () => '"' + reads.length + '"' }, json: async () => body });
  reads.push({ path: url.replace(/^\/v1/, ""), respond, answer: (...names) => respond(200, { agents: names.map((name) => ({ id: name, name })) }), refuse: () => respond(500, { title: "Broken" }) });
});
const { readAgents } = await import("../public/assets/lib/agents.js");
const state = await import("../public/assets/lib/state.js");
const { crumbs, nav } = await import("../public/assets/pages/org/agents.js");
const kept = () => [...state.agents.keys()];

// begin starts a test on a page of org, whose agents nobody read that day: each test has a day of its own.
let day = 0;
function begin(t, org) {
  t.mock.timers.enable({ apis: ["Date"], now: ++day * 86400000 });
  state.setAgents(org, [], true);
  reads = [];
}

test("readAgents asks the API unless it asked for the same agents less than a minute ago", async (t) => {
  const cases = [
    { name: "nothing asks twice within a minute", next: acme, afterMillis: 59999, wantReads: ["/orgs/acme/agents"] },
    { name: "a minute later it asks again", next: acme, afterMillis: 60000, wantReads: ["/orgs/acme/agents", "/orgs/acme/agents"] },
    { name: "again asks at once", next: acme, afterMillis: 0, again: true, wantReads: ["/orgs/acme/agents", "/orgs/acme/agents"] },
    { name: "another organization's are its own", next: orchard, afterMillis: 0, wantReads: ["/orgs/acme/agents", "/orgs/orchard/agents"] },
  ];
  for (const { name, next, afterMillis, again, wantReads } of cases) {
    await t.test(name, async (t) => {
      begin(t, acme);
      const first = readAgents(acme);
      reads[0].answer("builder");
      assert.deepEqual(await first, { agents: [{ id: "builder", name: "builder" }], follow: ["/orgs/acme/agents", '"1"'] });
      t.mock.timers.tick(afterMillis);
      const second = readAgents(next, again);
      reads[1]?.answer("critic");
      assert.deepEqual((await second).agents.map((a) => a.id), [reads[1] ? "critic" : "builder"]);
      assert.deepEqual(reads.map((r) => r.path), wantReads);
    });
  }
});

test("who asks while a read is in flight takes its answer", async (t) => {
  begin(t, acme);
  const both = Promise.all([readAgents(acme), readAgents(acme)]);
  reads[0].answer("builder");
  assert.deepEqual((await both).map((r) => r.agents.length), [1, 1]);
  assert.equal(reads.length, 1);
});

test("a read that fails says so to who asked, and answers nobody after", async (t) => {
  begin(t, acme);
  const refused = readAgents(acme);
  reads[0].refuse();
  await assert.rejects(refused, { status: 500 });
  const next = readAgents(acme);
  reads[1].answer("builder");
  assert.equal((await next).agents.length, 1);
});

test("the agents the other modules know", async (t) => {
  const cases = [
    { name: "are those read last, for the organization shown", shown: acme, read: async () => { const read = readAgents(acme); reads[0].answer("builder"); await read; }, want: ["builder"] },
    { name: "stay the organization's shown, whoever reads another's", shown: orchard, read: async () => { const read = readAgents(acme); reads[0].answer("builder"); await read; }, want: [] },
    { name: "are the newest read's, though an older one answers later", shown: acme, want: ["critic"], read: async () => {
      const older = readAgents(acme), newer = readAgents(acme, true);
      reads[1].answer("critic");
      await newer;
      reads[0].answer("builder");
      await older;
    } },
  ];
  for (const { name, shown, read, want } of cases) {
    await t.test(name, async (t) => {
      begin(t, shown);
      await read();
      assert.deepEqual(kept(), want);
    });
  }
});

test("the island's Agents reads the agents anew, with who is at work", async (t) => {
  const tasksPath = "/orgs/acme/tasks?state=queued&state=running&state=waiting&limit=100";
  const task = (number, agentID, shown = {}) => ({ number, state: "running", stepCount: 1, inputTokens: 10, title: "Fix it", agent: { id: agentID }, ...shown });
  const cases = [
    { name: "each with the task it works on, following the tasks", tasks: [task(9, "critic")], want: { builder: undefined, critic: 9 }, wantBusy: { builder: false, critic: true }, wantFollow: tasksPath },
    { name: "one whose task hasn't begun works on none, and is busy", tasks: [task(9, "critic", { inputTokens: 0 }), task(8, "builder", { state: "queued" })], want: { builder: undefined, critic: undefined }, wantBusy: { builder: true, critic: true }, wantFollow: tasksPath },
    { name: "one whose task waits for an answer", tasks: [task(9, "critic", { state: "waiting" })], want: { builder: undefined, critic: 9 }, wantBusy: { builder: false, critic: true }, wantFollow: tasksPath },
    { name: "with more tasks than the API lists, nobody is known to be free", tasks: Array.from({ length: 100 }, (_, i) => task(i + 1, "critic")), want: { builder: undefined, critic: 100 }, wantBusy: { builder: undefined, critic: true }, wantFollow: tasksPath },
    { name: "following the agents where the tasks can't be read", want: { builder: undefined, critic: undefined }, wantBusy: { builder: undefined, critic: undefined }, wantFollow: "/orgs/acme/agents" },
  ];
  for (const { name, tasks, want, wantBusy, wantFollow } of cases) {
    await t.test(name, async (t) => {
      begin(t, acme);
      const pageRead = readAgents(acme, true);
      reads[0].answer("builder");
      await pageRead;
      const items = nav.items({ org: acme, visited: [] });
      for (const read of reads.slice(1)) {
        if (read.path === "/orgs/acme/agents") read.respond(200, { agents: [{ id: "builder", name: "builder", model: "opus" }, { id: "critic", name: "critic", repositoryID: "r1" }, { id: "gone", name: "gone", retiredAt: "2026-12-01T00:00:00Z" }] });
        else if (read.path === tasksPath && tasks) read.respond(200, { tasks });
        else read.refuse();
      }
      const { items: agents, follow, whole } = await items;
      assert.deepEqual(Object.fromEntries(agents.map((a) => [a.name, a.taskNumber])), want);
      assert.deepEqual(Object.fromEntries(agents.map((a) => [a.name, a.isBusy])), wantBusy);
      assert.deepEqual(agents.map((a) => [a.hasModel, a.repositoryID]), [[true, undefined], [false, "r1"]]);
      assert.deepEqual([follow[0], whole], [wantFollow, true]);
    });
  }
});

test("the breadcrumbs name an agent as the organization's agents do", async (t) => {
  const id = "0197a1f2-0000-7000-8000-00000000000a", root = "/acme";
  const cases = [
    { name: "one they hold", list: [{ id, name: "Builder" }], rest: [], want: ["Agents → /acme/agents", "Builder → /acme/agents/" + id] },
    { name: "whose task is shown", list: [{ id, name: "Builder" }], rest: ["tasks", "9"], want: ["Agents → /acme/agents", "Builder → /acme/agents/" + id, "Task #9"] },
    { name: "one they don't hold", list: [], rest: [], want: ["Agents → /acme/agents", "Agent → /acme/agents/" + id] },
  ];
  for (const { name, list, rest, want } of cases) {
    await t.test(name, () => {
      state.setAgents(acme, list, true);
      assert.deepEqual(crumbs({ org: acme, root, sub: id.toUpperCase(), rest }).map((c) => c.label + (c.href ? " → " + c.href : "")), want);
    });
  }
});
