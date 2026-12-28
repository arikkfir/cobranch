// Tests of an issue's conversation while a plan of its agent waits (lib/chat.js threadBoard): under which comments it
// says that they don't answer the plan, and what Reply does in the plan's thread and in another. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

// Element is as much of a DOM element as a conversation's threads, their reply boxes and a plan's box use.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName, className: "", innerHTML: "", textContent: "", value: "", hidden: false, disabled: false, isConnected: true,
      scrollTop: 0, scrollHeight: 0, clientHeight: 0, children: [], parent: null, listeners: {}, attributes: new Map(), style: { setProperty() {} }, dataset: {} });
    const names = () => this.className.split(" ").filter(Boolean);
    this.classList = { contains: (name) => names().includes(name), add: (name) => { this.className += " " + name; }, toggle() {},
      remove: (name) => { this.className = names().filter((n) => n !== name).join(" "); } };
  }
  get parentElement() { return this.parent; }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  removeAttribute(k) { this.attributes.delete(k); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  take(children) { return children.map((c) => { if (c instanceof Element) { c.remove(); c.parent = this; } return c; }); }
  append(...children) { this.children.push(...this.take(children)); }
  prepend(...children) { this.children.unshift(...this.take(children)); }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  after(...els) { this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, ...this.parent.take(els)); }
  replaceWith(el) { if (this.parent) { this.after(el); this.remove(); } }
  matches(selector) { return selector.startsWith(".") ? this.classList.contains(selector.slice(1)) : this.tagName === selector; }
  closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector) || null; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) { return all(this).filter((el) => el !== this && el.matches(selector)); }
  scrollIntoView() {}
  focus() { focused = this; }
}
const all = (el) => (el instanceof Element ? [el, ...el.children.flatMap(all)] : []);
const textOf = (el) => (el instanceof Element ? el.textContent + el.children.map(textOf).join("") : String(el ?? ""));

let focused = null;
globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), createElementNS: (_, tag) => new Element(tag), createTextNode: (text) => text,
  addEventListener() {}, removeEventListener() {}, documentElement: new Element("html"), body: new Element("body"), hidden: false };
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
const { conversation, issueSubject } = await import("../public/assets/lib/chat.js");
const { setMe } = await import("../public/assets/lib/state.js");

const dana = { id: "u1", displayName: "Dana", username: "dana" }, max = { id: "u2", displayName: "Max", username: "max" };
const builder = { id: "a1", displayName: "Builder", username: "builder" };
const message = (id, author, time, more) => ({ id, version: 1, body: "About " + id + ".", author, createdAt: "2026-12-28T" + time + "Z", ...more });
const thread = (id, ...messages) => ({ id, version: 1, createdAt: messages[0].createdAt, startedBy: messages[0].author, messages });
const planMessage = message("m1", builder, "10:00:00", { taskNumber: 7 });
const plan = { number: 1, state: "waiting", messageID: "m1", threadID: "t1", postedAt: "2026-12-28T10:00:00Z" };

// drawn is the conversation of issue 2 with threads, as Dana sees it: the issue's agent waits for its plan's answer,
// unless state says what became of it, and Dana may give it, unless may leaves out a permission that takes.
async function drawn(t, threads, { state = "waiting", may = ["issues.write", "agents.assign"] } = {}) {
  const stop = new AbortController();
  t.after(() => stop.abort());
  focused = null;
  setMe(dana);
  const answers = { "/chat": { threads, updatesCursor: "c1" }, "/drive": { id: "d1", version: 1, state: "needs_you", agent: builder, plans: [{ ...plan, state }] } };
  globalThis.fetch = (url) => {
    const { pathname, search } = new URL(url, "http://console.test"), answer = Object.keys(answers).find((path) => pathname.endsWith(path));
    if (!answer || search.includes("waitSeconds")) return new Promise(() => {}); // what follows the page's reads never comes
    return Promise.resolve({ status: 200, ok: true, headers: { get: (name) => (name === "ETag" ? '"1"' : null) }, json: async () => answers[answer] });
  };
  const can = (permission) => may.includes(permission);
  const el = await conversation({ ...issueSubject({ slug: "acme" }, 2, "ACME-2", can), ask: can("agents.assign") }, stop.signal);
  await new Promise((resolve) => setTimeout(resolve, 5));
  return el;
}
const notes = (el) => el.querySelectorAll(".chat-message-status").map(textOf);

test("a comment that answers no plan says so", async (t) => {
  const waits = [/Builder still waits: a comment doesn't answer its plan\. Answer the plan/];
  const comment = message("m2", dana, "10:05:00");
  for (const { name, threads, options, want } of [
    { name: "in the plan's thread", threads: [thread("t1", planMessage, comment)], want: waits },
    { name: "in a thread of its own", threads: [thread("t2", comment), thread("t1", planMessage)], want: waits },
    { name: "not one from before the plan", threads: [thread("t1", planMessage), thread("t2", message("m0", dana, "09:00:00"))], want: [] },
    { name: "not somebody else's", threads: [thread("t1", planMessage, message("m2", max, "10:05:00"))], want: [] },
    { name: "not once the plan is approved", threads: [thread("t1", planMessage, comment)], options: { state: "approved" }, want: [] },
    { name: "not to a viewer who may not assign agents", threads: [thread("t1", planMessage, comment)], options: { may: ["issues.write"] }, want: [] },
  ]) {
    await t.test(name, async (t) => {
      const got = notes(await drawn(t, threads, options));
      assert.equal(got.length, want.length, got.join());
      want.forEach((words, i) => assert.match(got[i], words));
    });
  }
});

test("Answer the plan leads to the plan's box", async (t) => {
  const el = await drawn(t, [thread("t2", message("m2", dana, "10:05:00")), thread("t1", planMessage)]);
  const link = el.querySelectorAll("a").find((a) => textOf(a) === "Answer the plan");
  let followed = true;
  link.listeners.click({ preventDefault: () => { followed = false; } });
  assert.equal(focused?.getAttribute("aria-label"), "Your answer to the plan");
  assert.equal(followed, false);
});

test("Reply", async (t) => {
  for (const { name, thread: id, state, box, replies } of [
    { name: "in the thread of a plan that waits is the plan's own box", thread: "t1", box: "Your answer to the plan", replies: 0 },
    { name: "in another thread opens its own", thread: "t2", box: "Reply", replies: 1 },
    { name: "in the thread of a plan with an answer opens its own", thread: "t1", state: "approved", box: "Reply", replies: 1 },
  ]) {
    await t.test(name, async (t) => {
      const el = await drawn(t, [thread("t2", message("m2", max, "10:05:00")), thread("t1", planMessage)], { state });
      const view = el.querySelectorAll(".app-thread").find((v) => textOf(v).includes(id === "t1" ? "About m1." : "About m2."));
      view.querySelectorAll("button").find((b) => textOf(b) === "Reply").listeners.click();
      assert.equal(focused?.getAttribute("aria-label"), box);
      assert.equal(el.querySelectorAll(".app-pane-reply").length, replies);
    });
  }
});
