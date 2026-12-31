// Tests of the composer of a message (lib/chat.js threadBoard), as it answers a thread on a line of a change: the agent the
// message asks, whom Ask's menu or the @ menu picks, stands over the words until the message is sent or its × clears it, and
// Send takes Ask's place meanwhile; Ask's menu gives the focus back; a message that isn't sent keeps its words, and one that
// its viewer left waits for them; and words that a page starts come after theirs. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

const { body } = document, Element = body.constructor;
Object.assign(globalThis, { window: globalThis, innerHeight: 900, location: { href: "http://console.test/", pathname: "/", search: "", hash: "" }, addEventListener() {}, removeEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0,
  requestAnimationFrame: () => 0, getComputedStyle: () => ({}), HTMLTextAreaElement: class { get value() { return this.text || ""; } set value(text) { this.text = text; } setRangeText() {} } });
Object.assign(document, { hidden: false, createTextNode: (text) => text });
Object.assign(Element.prototype, { setSelectionRange(selectionStart, selectionEnd) { Object.assign(this, { selectionStart, selectionEnd }); },
  requestSubmit() { this.dispatchEvent({ type: "submit", preventDefault() {} }); } });

Object.defineProperty(Element.prototype, "placeholder", { get() { return this.getAttribute("placeholder"); }, set(words) { this.setAttribute("placeholder", words); } });
globalThis.Event = class { constructor(type) { this.type = type; } };

const builder = { id: "a1", name: "Builder", username: "builder", description: "Writes changes" };
let posted = []; // the messages posted
let refusal = null; // what the API refuses a message with, if anything
let sending = null; // what the API waits for before it answers a message, if anything
const answer = (json, status = 200) => Promise.resolve({ status, ok: status < 400, headers: { get: () => null }, json: async () => json });
globalThis.fetch = async (url, { method, body: sent } = {}) => {
  if (method === "POST") await sending;
  if (method === "POST" && refusal) return answer({ detail: refusal }, 403);
  if (method === "POST") {
    posted.push(JSON.parse(sent));
    return answer({ id: "m" + posted.length, version: 1, createdAt: "2026-12-18T09:00:00Z", author: { id: "p1", displayName: "Noa Levi" }, body: "" });
  }
  if (url.endsWith("/members")) return answer({ members: [{ userID: "p1", displayName: "Noa Levi", username: "noa" }] });
  if (url.endsWith("/agents")) return answer({ agents: [builder, { ...builder, id: "a2", name: "Retired", retiredAt: "2026-12-01T09:00:00Z" }] });
  return answer(thread);
};
const { threadBoard } = await import("../public/assets/lib/chat.js");
const { setAgents } = await import("../public/assets/lib/state.js");
const settled = async () => { for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };

const subject = { chat: "/orgs/acme/repos/web/branches/x/chat", post: true, ask: true };
const thread = { id: "t1", version: 1, createdAt: "2026-12-18T09:00:00Z", messages: [] };
const replyIn = (v) => v.foot.querySelectorAll("button").find((button) => button.textContent === "Reply");
const composerIn = (v) => { const form = v.el.querySelector("form"); return form && { form, text: form.querySelector(".composer-text"), ask: form.querySelector(".button-ai"), send: form.querySelector(".composer-send") }; };
// boardWith draws the thread of a board whose subject is s, with what was left in drafts, and answers its view, what hears of
// a failure and what leaves the page.
function boardWith(drafts, s = subject) {
  const leaving = new AbortController(), failures = [];
  let view;
  const board = threadBoard(s, { post: s.post, moderate: false, inline: true, signal: leaving.signal, drafts, fail: (err) => failures.push(err.message), attach: (v) => { view = v; } });
  board.place(thread);
  body.replaceChildren(view.el);
  return { view, failures, leave: () => leaving.abort() };
}
// writing draws the composer that answers the thread: its text, what sends it and what picks an agent.
function writing(s = subject) {
  posted = [];
  refusal = null;
  const { view, failures } = boardWith(new Map(), s);
  replyIn(view).click();
  return { ...composerIn(view), view, failures };
}
// agentsAsked opens Ask's menu and answers its rows, each an agent.
async function agentsAsked(ask) {
  ask.click();
  await settled();
  return body.querySelectorAll(".ask-menu-row");
}
const askedNow = ({ form, text, ask, send }) => ({ asked: form.querySelector(".composer-asked")?.textContent || null, placeholder: text.placeholder, ask: !ask.hidden, send: !send.hidden });
const nobodyAsked = { asked: null, placeholder: "Reply", ask: true, send: false };

test("the agent a message asks", async () => {
  const c = writing();
  assert.deepEqual(askedNow(c), nobodyAsked);
  const rows = await agentsAsked(c.ask);
  assert.deepEqual(rows.map((row) => row.textContent), ["BuilderWrites changes"], "an agent that is retired can't be asked");
  rows[0].click();
  assert.deepEqual(askedNow(c), { asked: "Builder", placeholder: "Ask Builder", ask: false, send: true });
  c.form.querySelector(".composer-asked").querySelector("button").click();
  assert.deepEqual(askedNow(c), nobodyAsked, "its × asks nobody again");
  (await agentsAsked(c.ask))[0].click();
  c.text.value = "Fix the limit.";
  c.form.requestSubmit();
  await settled();
  assert.deepEqual(posted, [{ body: "Fix the limit.", askedAgentID: "a1" }]);
  replyIn(c.view).click();
  assert.deepEqual({ ...askedNow(composerIn(c.view)), words: composerIn(c.view).text.value }, { ...nobodyAsked, words: "" }, "the next message asks nobody");
});

test("Ask says whether its menu, over the composer and as wide, is open, and Escape gives it the focus back", async () => {
  const { form, ask } = writing();
  form.offsetWidth = 296;
  await agentsAsked(ask);
  const menu = body.querySelector(".ask-menu");
  assert.deepEqual([menu.style.width, ask.getAttribute("aria-expanded"), form.getAttribute("aria-expanded")], ["296px", "true", null]);
  menu.querySelector(".ask-menu-row").focus();
  document.activeElement.dispatchEvent({ type: "keydown", key: "Escape", bubbles: true });
  assert.deepEqual([body.querySelector(".ask-menu"), ask.getAttribute("aria-expanded"), document.activeElement === ask], [null, "false", true]);
});

test("an agent picked in the @ menu is asked, and a person isn't", async (t) => {
  setAgents({ slug: "acme" }, [builder], true);
  const cases = [
    { name: "an agent", typed: "Thanks @bu", row: "Builder@builder", want: { words: "Thanks @builder ", asked: "Builder" } },
    { name: "a person", typed: "Thanks @no", row: "Noa Levi@noa", want: { words: "Thanks @noa ", asked: null } },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const composer = writing(), { text } = composer;
      Object.assign(text, { value: c.typed, selectionStart: c.typed.length, selectionEnd: c.typed.length });
      text.focus();
      text.dispatchEvent(new Event("input"));
      await settled();
      const [row, ...others] = body.querySelectorAll(".ask-menu-row");
      assert.deepEqual([row.textContent, others.length], [c.row, 0]);
      row.click();
      await settled();
      assert.deepEqual({ words: text.value, asked: askedNow(composer).asked }, c.want);
    });
  }
});

test("the @ menu stands over the composer, and is as wide", async () => {
  setAgents({ slug: "acme" }, [builder], true);
  document.documentElement.clientWidth = 1440;
  const { form, text } = writing();
  Object.assign(form, { left: 1100, top: 700, offsetWidth: 296, offsetHeight: 120 });
  Object.assign(text, { value: "@bu", selectionStart: 3, selectionEnd: 3 });
  text.focus();
  text.dispatchEvent(new Event("input"));
  await settled();
  const { left, top, bottom, width } = body.querySelector(".ask-menu").style;
  assert.deepEqual({ left, top, bottom, width }, { left: "1100px", top: "auto", bottom: "204px", width: "296px" });
});

test("sending a message", async (t) => {
  const cases = [
    { name: "words", words: "Fix it.", want: { posted: [{ body: "Fix it." }], left: "" } },
    { name: "spaces alone", words: "  \n", want: { posted: [], left: "  \n" } },
    { name: "words the API refuses stay", words: "Fix it.", refusal: "You may not post here.", want: { posted: [], left: "Fix it." } },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const { form, text, ask } = writing();
      refusal = c.refusal || null;
      text.value = c.words;
      form.requestSubmit();
      assert.equal(ask.disabled, c.words.trim() !== "", "busy while it is sent");
      form.requestSubmit();
      await settled();
      assert.deepEqual({ posted, left: text.value }, c.want);
      assert.equal(ask.disabled, false);
    });
  }
});

test("who may write, and ask", async (t) => {
  const cases = [
    { name: "a member who may ask an agent", subject, want: ["Ask"] },
    { name: "a member who may not", subject: { ...subject, ask: false }, want: ["Send"] },
    { name: "whoever may not post", subject: { ...subject, post: false }, want: null },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const { view } = boardWith(new Map(), c.subject);
      if (!c.want) return assert.equal(replyIn(view), undefined);
      const { ask, send } = writing(c.subject);
      assert.deepEqual([ask && !ask.hidden ? "Ask" : null, send && !send.hidden ? "Send" : null].filter(Boolean), c.want);
    });
  }
});

test("what its viewer wrote and didn't send waits for them", async (t) => {
  const drafts = new Map();
  posted = [];
  // opened draws the page, with the composer open, and left leaves it and draws it again.
  const opened = () => { const page = boardWith(drafts); if (!composerIn(page.view)) replyIn(page.view).click(); return page; };
  const left = (page) => { page.leave(); return boardWith(drafts); };
  await t.test("with the agent it asks, and without taking the focus", async () => {
    const page = opened(), composer = composerIn(page.view);
    (await agentsAsked(composer.ask))[0].click();
    composer.text.value = "Start with the limit";
    document.activeElement = body;
    const back = composerIn(left(page).view);
    assert.deepEqual([back.text.value, askedNow(back).asked, document.activeElement === back.text], ["Start with the limit", "Builder", false]);
  });
  for (const [name, refused, words] of [["sent, they are gone", null, undefined], ["refused, they wait again, over what was written since", "You may not post here.", "Start with the limit\n\nThen the tests"]]) {
    await t.test("words still on their way as they leave: " + name, async (t) => {
      t.after(() => { refusal = sending = null; });
      drafts.clear();
      const page = opened(), { form, text } = composerIn(page.view);
      text.value = "Start with the limit";
      const { promise, resolve } = Promise.withResolvers();
      sending = promise;
      form.requestSubmit();
      const next = left(page);
      assert.equal(composerIn(next.view), null, "they aren't there to be sent twice");
      if (refused) {
        replyIn(next.view).click();
        composerIn(next.view).text.value = "Then the tests";
      }
      refusal = refused;
      resolve();
      await settled();
      assert.equal(composerIn(left(next).view)?.text.value, words);
    });
  }
  const ends = [
    { name: "sent", end: async ({ form }) => { form.requestSubmit(); await settled(); } },
    { name: "taken back", end: ({ text }) => text.dispatchEvent({ type: "keydown", key: "Escape" }) },
  ];
  for (const { name, end } of ends) {
    await t.test(name + ", it is gone, though it waited once", async () => {
      drafts.clear();
      const page = opened();
      composerIn(page.view).text.value = "Start with the limit";
      const back = left(page);
      await end(composerIn(back.view));
      assert.equal(composerIn(left(back).view), null);
    });
  }
});
