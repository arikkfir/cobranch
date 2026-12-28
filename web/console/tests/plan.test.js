// Tests of what became of an agent's plan, under the message that holds it (lib/plan.js): its line in each state, its
// box, Approve and Ask for changes for whoever may answer it, what each sends, and how it follows the agent's work. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

// Element is as much of a DOM element as a plan's line, its buttons and its form use.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName, className: "", innerHTML: "", textContent: "", value: "", hidden: false, disabled: false, children: [], parent: null, attributes: new Map(),
      listeners: {}, isConnected: false, style: { setProperty() {} }, dataset: {} });
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  }
  get parentElement() { return this.parent; }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  removeAttribute(k) { this.attributes.delete(k); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  append(...children) { for (const c of children) { if (c instanceof Element) c.parent = this; this.children.push(c); } }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  replaceWith(el) { this.parent.children.splice(this.parent.children.indexOf(this), 1, el); el.parent = this.parent; }
  querySelector(tag) { return this.querySelectorAll(tag)[0] || null; }
  querySelectorAll(tag) { return all(this).filter((el) => el !== this && el.tagName === tag); }
  focus() { focused = this; }
}
const all = (el) => (el instanceof Element ? [el, ...el.children.flatMap(all)] : []);
const textOf = (el) => (el instanceof Element ? el.textContent + el.children.map(textOf).join("") : String(el));
const buttons = (el) => el.querySelectorAll("button").map(textOf);
const press = (el, word) => el.querySelectorAll("button").find((b) => textOf(b) === word).listeners.click?.();

let focused = null;
globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), createElementNS: (_, tag) => new Element(tag), addEventListener() {},
  removeEventListener() {}, documentElement: new Element("html"), body: new Element("body"), hidden: false };
globalThis.window = globalThis;
globalThis.location = new URL("http://console.test/acme/issues/ACME-2");
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.requestAnimationFrame = () => 0;
// lib/codemarks.js reads and writes what a text box holds through its prototype.
globalThis.HTMLTextAreaElement = class { get value() { return this.written ?? ""; } set value(v) { this.written = v; } };
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;
const { answerLine, planAnswers } = await import("../public/assets/lib/plan.js");

const dana = { id: "u1", displayName: "Dana" };
const answered = { answeredBy: dana, answeredAt: "2026-12-27T10:00:00Z" };
const plan = (state, more) => ({ number: 1, state, messageID: "m1", threadID: "t1", ...more });
const builder = { id: "a1", displayName: "Builder" };
const driveOf = (version, ...plans) => ({ id: "d1", version, state: "needs_you", agent: builder, plans });
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

// serve answers the reads of an agent's work with drive (404 for null), holds those that wait for a change until change
// brings one, and answers each POST with what answer makes of it.
function serve(drive, answer = () => ({ status: 200, body: drive })) {
  const api = { reads: 0, posts: [], waiting: [] };
  const respond = (status, body) => ({ status, ok: status < 300, headers: { get: (name) => (name === "ETag" && body?.version ? '"' + body.version + '"' : null) }, json: async () => body });
  globalThis.fetch = (url, { method = "GET", body, signal } = {}) => {
    if (method === "POST") {
      api.posts.push([new URL(url, "http://console.test").pathname, body ? JSON.parse(body) : undefined]);
      const a = answer();
      return Promise.resolve(respond(a.status, a.body));
    }
    api.reads++;
    if (!String(url).includes("waitSeconds")) return Promise.resolve(drive ? respond(200, drive) : respond(404, { title: "Not found" }));
    return new Promise((resolve, reject) => {
      api.waiting.push((d) => resolve(respond(200, d)));
      signal.addEventListener("abort", () => reject(signal.reason));
    });
  };
  return api;
}

// shown puts message under planAnswers, for a viewer who answers plans or not, and stops it once the test ends.
async function shown(t, drive, { answers = true, message = { id: "m1", taskNumber: 4 }, answer, scroll = { down: false, kept: [] } } = {}) {
  const stop = new AbortController();
  t.after(() => stop.abort());
  const api = serve(drive, answer), failures = [], waited = [];
  const plans = planAnswers("/orgs/acme/issues/2/drive", { answers, signal: stop.signal, fail: (err, thread) => failures.push([err.message, thread.id]),
    changed: () => waited.push(plans.waiting()?.number ?? null), atBottom: () => scroll.down, keepDown: (was) => { if (was) scroll.kept.push(textOf(el)); } });
  const el = plans.under(message, { id: "t1" });
  await settled();
  return { api, el, plans, failures, waited };
}

test("a plan's line says what became of it", async (t) => {
  const cases = [
    { name: "it waits", plan: plan("waiting"), want: "Plan 1 waits for a yes", tone: "tone-warning" },
    { name: "approved", plan: plan("approved", answered), want: /^Dana approved it /, tone: "tone-success" },
    { name: "changes asked", plan: plan("changes_asked", answered), want: /^Dana asked for changes /, tone: "tone-warning" },
    { name: "approved by someone who left since", plan: plan("approved", { ...answered, answeredBy: undefined }), want: /^Someone since gone approved it /, tone: "tone-success" },
    { name: "replaced", plan: plan("replaced"), want: "A newer plan took its place", tone: "tone-neutral" },
    { name: "closed", plan: plan("closed"), want: "The agent’s work ended before anyone answered it", tone: "tone-neutral" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const line = answerLine(c.plan);
      assert[c.want instanceof RegExp ? "match" : "equal"](textOf(line), c.want);
      assert.ok(line.className.includes(c.tone), line.className);
    });
  }
});

test("under an agent's message, a plan shows what the viewer may do with it", async (t) => {
  const cases = [
    { name: "a plan that waits, for whoever may answer it", drive: driveOf(1, plan("waiting")), want: ["Approve", "Ask for changes"] },
    { name: "for whoever may not", drive: driveOf(1, plan("waiting")), answers: false, want: [] },
    { name: "whose message was deleted: nobody can read what they would approve", drive: driveOf(1, plan("waiting")),
      message: { id: "m1", taskNumber: 4, deletedAt: "2026-12-27T10:00:00Z" }, want: ["Ask for changes"] },
    { name: "answered already", drive: driveOf(1, plan("approved", answered)), want: [] },
    { name: "a message that holds no plan", drive: driveOf(1, plan("waiting", { messageID: "m9" })), hidden: true, want: [] },
    { name: "an issue on which no agent works", drive: null, hidden: true, want: [] },
  ];
  for (const { name, drive, answers, message, hidden = false, want } of cases) {
    await t.test(name, async (t) => {
      const { el } = await shown(t, drive, { answers, message });
      assert.deepEqual({ hidden: el.hidden, buttons: buttons(el) }, { hidden, buttons: want });
    });
  }
});

test("a list at its newest messages stays there once a plan's answer shows under them", async (t) => {
  for (const [down, want] of [[true, ["Plan 1 waits for a yesApproveAsk for changes"]], [false, []]]) {
    const scroll = { down, kept: [] };
    await shown(t, driveOf(1, plan("waiting")), { scroll });
    assert.deepEqual(scroll.kept, want);
  }
});

test("Approve is one press, and takes what the viewer wrote", async (t) => {
  for (const [written, want] of [["", undefined], ["  ", undefined], ["Option B.", { body: "Option B." }]]) {
    await t.test(written || "nothing", async (t) => {
      const { api, el, waited } = await shown(t, driveOf(1, plan("waiting")), { answer: () => ({ status: 200, body: driveOf(2, plan("approved", answered)) }) });
      el.querySelector("textarea").value = written;
      press(el, "Approve");
      assert.ok(el.querySelectorAll("button").every((b) => b.disabled), "no second press meanwhile");
      await settled();
      assert.deepEqual(api.posts, [["/v1/orgs/acme/issues/2/drive/plans/1/approve", want]]);
      assert.match(textOf(el), /^Dana approved it /);
      assert.deepEqual([buttons(el), el.querySelector("textarea"), waited], [[], null, [1, null]]);
    });
  }
});

test("Ask for changes takes what should change, and asks for it", async (t) => {
  const { api, el } = await shown(t, driveOf(1, plan("waiting")), { answer: () => ({ status: 200, body: driveOf(2, plan("changes_asked", answered)) }) });
  press(el, "Ask for changes");
  const text = el.querySelector("textarea");
  assert.deepEqual([focused, text.placeholder, api.posts], [text, "What should change?", []]);
  text.value = "Keep the old name.";
  press(el, "Ask for changes");
  await settled();
  assert.deepEqual(api.posts, [["/v1/orgs/acme/issues/2/drive/plans/1/request-changes", { body: "Keep the old name." }]]);
  assert.match(textOf(el), /^Dana asked for changes /);
});

test("the conversation learns which plan waits for the viewer, and puts them in its box", async (t) => {
  const cases = [
    { name: "one that waits", drive: driveOf(1, plan("waiting")), waits: 1, inThread: true, anywhere: true },
    { name: "in another thread", drive: driveOf(1, plan("waiting", { threadID: "t2" })), waits: 1, inThread: false, anywhere: true },
    { name: "for whoever may not answer it", drive: driveOf(1, plan("waiting")), answers: false },
    { name: "answered already", drive: driveOf(1, plan("approved", answered)) },
    { name: "an issue on which no agent works", drive: null },
  ];
  for (const { name, drive, answers, waits, inThread = false, anywhere = false } of cases) {
    await t.test(name, async (t) => {
      const { el, plans } = await shown(t, drive, { answers });
      assert.deepEqual([plans.waiting()?.number, plans.waiting()?.agent], [waits, waits && builder]);
      focused = null;
      assert.equal(plans.focus("t1"), inThread);
      assert.equal(focused, inThread ? el.querySelector("textarea") : null);
      assert.equal(plans.focus(), anywhere);
    });
  }
});

test("an answer the API refuses says why, and may be given again", async (t) => {
  const { el, failures } = await shown(t, driveOf(1, plan("waiting")), { answer: () => ({ status: 409, body: { detail: "Someone answered it already." } }) });
  press(el, "Approve");
  await settled();
  assert.deepEqual(failures, [["Someone answered it already.", "t1"]]);
  assert.ok(el.querySelectorAll("button").every((b) => !b.disabled));
});

test("a plan follows the agent's work, and keeps what the viewer writes meanwhile", async (t) => {
  const { api, el, plans } = await shown(t, driveOf(1, plan("waiting")));
  el.querySelector("textarea").value = "Half a thought";
  api.waiting.at(-1)(driveOf(2, plan("waiting"))); // someone paused the agent
  await settled();
  assert.equal(el.querySelector("textarea")?.value, "Half a thought");
  assert.equal(plans.under({ id: "m1", taskNumber: 4 }, { id: "t1" }), el, "the thread drawn again shows the same element");
  api.waiting.at(-1)(driveOf(3, plan("replaced"), plan("waiting", { number: 2, messageID: "m2" })));
  await settled();
  assert.equal(textOf(el), "A newer plan took its place");
  assert.deepEqual(buttons(plans.under({ id: "m2", taskNumber: 5 }, { id: "t1" })), ["Approve", "Ask for changes"]);
});

test("an issue on which no agent works is read again once an agent posts", async (t) => {
  const { api, el, plans } = await shown(t, null);
  assert.equal(api.reads, 1);
  serve(driveOf(1, plan("waiting", { messageID: "m2" })));
  const next = plans.under({ id: "m2", taskNumber: 5 }, { id: "t1" });
  await settled();
  assert.deepEqual([el.hidden, buttons(next)], [true, ["Approve", "Ask for changes"]]);
});
