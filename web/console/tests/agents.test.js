// Tests of the one reader of an organization's agents (lib/agents.js): when it asks the API, what it answers, which
// agents it leaves the other modules (lib/state.js), and that the sidebar's Agents and the breadcrumbs take theirs from
// it (pages/org/agents.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, location: new URL("https://cobranch.test/acme"), addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
  localStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0 });

const acme = { slug: "acme" }, orchard = { slug: "orchard" };
// reads are the reads of the API, in order: each its path, and answer(names) and refuse(), which settle it.
let reads = [];
globalThis.fetch = (url) => new Promise((resolve) => {
  const respond = (status, body) => resolve({ status, ok: status === 200, statusText: "", headers: { get: () => '"' + reads.length + '"' }, json: async () => body });
  reads.push({ path: url.replace(/^\/v1/, ""), answer: (...names) => respond(200, { agents: names.map((name) => ({ id: name, name })) }), refuse: () => respond(500, { title: "Broken" }) });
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

test("the sidebar's Agents", async (t) => {
  const tasks = "/orgs/acme/tasks?state=running&limit=100";
  const cases = [
    { name: "takes the agents that the page it stands beside just read", again: false, wantReads: ["/orgs/acme/agents", tasks] },
    { name: "reads them again once they changed", again: true, wantReads: ["/orgs/acme/agents", "/orgs/acme/agents", tasks] },
  ];
  for (const { name, again, wantReads } of cases) {
    await t.test(name, async (t) => {
      begin(t, acme);
      const pageRead = readAgents(acme, true);
      reads[0].answer("builder");
      await pageRead;
      const items = nav.items({ org: acme, visited: [], again });
      reads.slice(1).forEach((r) => (r.path === tasks ? r.refuse() : r.answer("builder", "critic")));
      const { items: agents, follow } = await items;
      assert.deepEqual(reads.map((r) => r.path), wantReads);
      assert.deepEqual(agents.map((a) => a.label), again ? ["builder", "critic"] : ["builder"]);
      assert.deepEqual(follow.map(([path]) => path), ["/orgs/acme/agents"]);
    });
  }
});

test("the breadcrumbs name an agent as the organization's agents do", async (t) => {
  const id = "0197a1f2-0000-7000-8000-00000000000a", root = "/acme";
  const cases = [
    { name: "one they hold", list: [{ id, name: "Builder" }], rest: [], want: ["Agents → /acme/agents", "Builder → /acme/agents/" + id] },
    { name: "whose task is shown", list: [{ id, name: "Builder" }], rest: ["tasks", "9"], want: ["Agents → /acme/agents", "Builder → /acme/agents/" + id, "#9"] },
    { name: "one they don't hold", list: [], rest: [], want: ["Agents → /acme/agents", "Agent → /acme/agents/" + id] },
  ];
  for (const { name, list, rest, want } of cases) {
    await t.test(name, () => {
      state.setAgents(acme, list, true);
      assert.deepEqual(crumbs({ org: acme, root, sub: id.toUpperCase(), rest }).map((c) => c.label + (c.href ? " → " + c.href : "")), want);
    });
  }
});
