// Tests of what became of an agent's plan, under the message that holds it (lib/plan.js): its line in each state, its
// Approve and Answer or ask for changes for whoever may answer it, what each sends, and how it follows the agent's work. Run with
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
  setAttribute(k, v) { this.attributes.set(k, String(v)); if (k === "value") this.value = String(v); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  removeAttribute(k) { this.attributes.delete(k); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  append(...children) { for (const c of children) { if (c instanceof Element) c.parent = this; this.children.push(c); } }
  prepend(...children) { this.replaceChildren(...children, ...this.children); }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  replaceWith(el) { this.parent.children.splice(this.parent.children.indexOf(this), 1, el); el.parent = this.parent; }
  remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); }
  querySelector(tag) { return this.querySelectorAll(tag)[0] || null; }
  querySelectorAll(tag) { return all(this).filter((el) => el !== this && el.tagName === tag); }
  focus() { focused = this; }
  scrollIntoView() {}
}
const all = (el) => (el instanceof Element ? [el, ...el.children.flatMap(all)] : []);
const textOf = (el) => (el instanceof Element ? el.textContent + el.children.map(textOf).join("") : String(el));
const buttons = (el) => el.querySelectorAll("button").map(textOf);
const button = (el, word) => el.querySelectorAll("button").find((b) => textOf(b) === word);
const press = (el, word) => { const pressed = button(el, word); pressed.listeners.click?.({ currentTarget: pressed }); };
// answer opens the form of an answer to the plan in el, writes words in it, and sends them with the button that says how.
const answer = (el, words, how) => {
  press(el, "Answer or ask for changes");
  el.querySelector("textarea").value = words;
  el.querySelector("form").listeners.submit({ submitter: button(el, how), preventDefault() {} });
};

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
const { planAnswers, planNotice } = await import("../public/assets/lib/plan.js");

const dana = { id: "u1", displayName: "Dana" };
const answered = { answeredBy: dana, answeredAt: "2026-12-27T10:00:00Z" };
const plan = (state, more) => ({ number: 1, state, messageID: "m1", ...more });
const driveOf = (version, ...plans) => ({ id: "d1", version, state: "needs_you", plans });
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
  const api = serve(drive, answer), failures = [], kept = [], changes = [];
  const plans = planAnswers("/orgs/acme/issues/2/drive", { answers, signal: stop.signal, changed: () => changes.push(plans.waiting()?.number ?? null), fail: (err, thread) => failures.push([err.message, thread.id]),
    keepWords: (words, thread) => kept.push([words, thread.id]), atBottom: () => scroll.down, keepDown: (was) => { if (was) scroll.kept.push(textOf(el)); } });
  const el = plans.under(message, { id: "t1" });
  await settled();
  return { api, el, plans, failures, kept, changes };
}

test("a plan's notice says what became of it", async (t) => {
  const cases = [
    { name: "it waits", plan: plan("waiting"), want: "Plan 1 waits for a yes", tone: "warning" },
    { name: "approved", plan: plan("approved", answered), want: /^Dana approved it /, tone: "success" },
    { name: "changes asked", plan: plan("changes_asked", answered), want: /^Dana asked for changes /, tone: "neutral" },
    { name: "approved by someone who left since", plan: plan("approved", { ...answered, answeredBy: undefined }), want: /^Someone since gone approved it /, tone: "success" },
    { name: "approved, of an agent that someone paused", plan: plan("approved", answered), more: { agent: { displayName: "Builder" }, isHeld: true }, want: /^Dana approved it .*Its work starts once someone resumes Builder\.$/, tone: "success" },
    { name: "it waits, and its message is gone", plan: plan("waiting"), more: { isDeleted: true }, want: "Plan 1 waits, and nobody can read it", tone: "warning" },
    { name: "replaced", plan: plan("replaced"), want: "A newer plan took its place", tone: "neutral" },
    { name: "closed", plan: plan("closed"), want: "The agent’s work ended before anyone answered it", tone: "neutral" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const notice = planNotice(c.plan, c.more);
      assert[c.want instanceof RegExp ? "match" : "equal"](textOf(notice), c.want);
      assert.equal(notice.className, "notice notice-" + c.tone);
    });
  }
});

test("under an agent's message, a plan shows what the viewer may do with it", async (t) => {
  const cases = [
    { name: "a plan that waits, for whoever may answer it", drive: driveOf(1, plan("waiting")), want: ["Approve", "Answer or ask for changes"] },
    { name: "for whoever may not", drive: driveOf(1, plan("waiting")), answers: false, want: [] },
    { name: "whose message was deleted: nobody can read what they would approve", drive: driveOf(1, plan("waiting")),
      message: { id: "m1", taskNumber: 4, deletedAt: "2026-12-27T10:00:00Z" }, want: ["Ask for another plan"] },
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
  for (const [down, want] of [[true, ["Plan 1 waits for a yesApproveAnswer or ask for changes"]], [false, []]]) {
    const scroll = { down, kept: [] };
    await shown(t, driveOf(1, plan("waiting")), { scroll });
    assert.deepEqual(scroll.kept, want);
  }
});

test("Approve is one press, and shows who said yes", async (t) => {
  const { api, el } = await shown(t, driveOf(1, plan("waiting")), { answer: () => ({ status: 200, body: driveOf(2, plan("approved", answered)) }) });
  press(el, "Approve");
  assert.ok(el.querySelectorAll("button").every((b) => b.disabled), "no second press meanwhile");
  await settled();
  assert.deepEqual(api.posts, [["/v1/orgs/acme/issues/2/drive/plans/1/approve", undefined]]);
  assert.match(textOf(el), /^Dana approved it /);
  assert.deepEqual(buttons(el), []);
});

test("what the viewer writes goes with a yes, or asks for changes, and Cancel leaves it", async (t) => {
  for (const { how, path, state, says } of [
    { how: "Approve with answers", path: "approve", state: "approved", says: /^Dana approved it / },
    { how: "Ask for changes", path: "request-changes", state: "changes_asked", says: /^Dana asked for changes / },
  ]) {
    await t.test(how, async (t) => {
      const { api, el } = await shown(t, driveOf(1, plan("waiting")), { answer: () => ({ status: 200, body: driveOf(2, plan(state, answered)) }) });
      press(el, "Answer or ask for changes");
      assert.equal(focused, el.querySelector("textarea"));
      assert.deepEqual(buttons(el), ["Approve with answers", "Ask for changes", "Cancel"]);
      press(el, "Cancel");
      assert.deepEqual([buttons(el), api.posts], [["Approve", "Answer or ask for changes"], []]);
      answer(el, "Option A.", how);
      assert.ok(el.querySelectorAll("button").every((b) => b.disabled), "no second press meanwhile");
      await settled();
      assert.deepEqual(api.posts, [["/v1/orgs/acme/issues/2/drive/plans/1/" + path, { body: "Option A." }]]);
      assert.match(textOf(el), says);
    });
  }
});

test("a plan whose message was deleted takes only what another should hold", async (t) => {
  const { api, el } = await shown(t, driveOf(1, plan("waiting")), { message: { id: "m1", taskNumber: 4, deletedAt: answered.answeredAt } });
  press(el, "Ask for another plan");
  assert.deepEqual(buttons(el), ["Ask for another plan", "Cancel"]);
  el.querySelector("form").listeners.submit({ submitter: button(el, "Ask for another plan"), preventDefault() {} });
  await settled();
  assert.equal(api.posts[0][0], "/v1/orgs/acme/issues/2/drive/plans/1/request-changes");
});

test("the conversation hears which plan waits for the viewer, and opens the form of their answer", async (t) => {
  const { api, el, plans, changes } = await shown(t, driveOf(1, plan("waiting", { threadID: "t1" })), { answer: () => ({ status: 200, body: driveOf(2, plan("approved", answered)) }) });
  assert.deepEqual([changes, plans.open("t2"), focused?.isConnected ?? false], [[1], false, false]);
  assert.equal(plans.open("t1"), true);
  el.querySelector("textarea").value = "Half a thought";
  assert.equal(plans.open(), true);
  assert.deepEqual([focused, focused.value], [el.querySelector("textarea"), "Half a thought"], "what they wrote stays");
  el.querySelector("form").listeners.submit({ submitter: button(el, "Approve with answers"), preventDefault() {} });
  assert.equal(plans.waiting(), null, "their answer is on its way");
  await settled();
  assert.deepEqual([changes, plans.waiting(), plans.open(), api.posts.length], [[1, null], null, false, 1]);
});

test("an answer the API refuses says why, and may be given again", async (t) => {
  const { el, failures } = await shown(t, driveOf(1, plan("waiting")), { answer: () => ({ status: 409, body: { detail: "Someone answered it already." } }) });
  press(el, "Approve");
  await settled();
  assert.deepEqual(failures, [["Someone answered it already.", "t1"]]);
  assert.ok(el.querySelectorAll("button").every((b) => !b.disabled));
});

test("a plan that somebody else answered first shows their answer, and one that only the agent's work changed under is sent again", async (t) => {
  for (const [code, reply, posts] of [["plan.answered", { status: 409, body: { code: "plan.answered" } }, 1], ["drive.changed", { status: 200, body: driveOf(3, plan("approved", answered)) }, 2]]) {
    let calls = 0;
    const { api, el, failures } = await shown(t, driveOf(1, plan("waiting")), { answer: () => (calls++ ? reply : { status: 409, body: { code } }) });
    if (code === "plan.answered") globalThis.fetch = ((inner) => (url, o = {}) => (o.method === "POST" ? inner(url, o) : Promise.resolve({ status: 200, ok: true, headers: { get: () => '"2"' }, json: async () => driveOf(2, plan("approved", answered)) })))(globalThis.fetch);
    press(el, "Approve");
    await settled();
    assert.match(textOf(el), /^Dana approved it /);
    assert.deepEqual([api.posts.length, failures], [posts, []]);
  }
});

test("a plan follows the agent's work, and keeps what the viewer writes meanwhile", async (t) => {
  const { api, el, plans, kept } = await shown(t, driveOf(1, plan("waiting")));
  press(el, "Answer or ask for changes");
  el.querySelector("textarea").value = "Half a thought";
  api.waiting.at(-1)(driveOf(2, plan("waiting"))); // someone paused the agent
  await settled();
  assert.equal(el.querySelector("textarea")?.value, "Half a thought");
  assert.equal(plans.under({ id: "m1", taskNumber: 4 }, { id: "t1" }), el, "the thread drawn again shows the same element");
  api.waiting.at(-1)(driveOf(3, plan("replaced"), plan("waiting", { number: 2, messageID: "m2" })));
  await settled();
  assert.equal(textOf(el), "A newer plan took its placeWhat you wrote waits in your reply");
  assert.deepEqual(kept, [["Half a thought", "t1"]]);
  assert.deepEqual(buttons(plans.under({ id: "m2", taskNumber: 5 }, { id: "t1" })), ["Approve", "Answer or ask for changes"]);
});

test("an issue on which no agent works is read again once an agent posts", async (t) => {
  const { api, el, plans } = await shown(t, null);
  assert.equal(api.reads, 1);
  serve(driveOf(1, plan("waiting", { messageID: "m2" })));
  const next = plans.under({ id: "m2", taskNumber: 5 }, { id: "t1" });
  await settled();
  assert.deepEqual([el.hidden, buttons(next)], [true, ["Approve", "Answer or ask for changes"]]);
});
