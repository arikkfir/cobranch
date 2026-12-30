// Tests of writing in a conversation (lib/chat.js, lib/conversationhost.js): the agent a message asks, whom Ask's menu or the @ menu
// picks, stands over the words until the message is sent or its × clears it, and Send takes Ask's place meanwhile; Ask's
// menu gives the focus back; a message that isn't sent keeps its words; and a page starts one in its
// conversation's composer. Run with `node --test web/console/tests/`.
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
let threads = []; // the conversation's threads
const answer = (json, status = 200) => Promise.resolve({ status, ok: status < 400, headers: { get: () => null }, json: async () => json });
globalThis.fetch = async (url, { method, body: sent } = {}) => {
  if (method === "POST") await sending;
  if (method === "POST" && refusal) return answer({ detail: refusal }, 403);
  if (method === "POST") {
    posted.push(JSON.parse(sent));
    return answer({ id: "t" + posted.length, version: 1, createdAt: "2026-12-18T09:00:00Z", messages: [] });
  }
  if (url.endsWith("/members")) return answer({ members: [{ userID: "p1", displayName: "Noa Levi", username: "noa" }] });
  if (url.endsWith("/agents")) return answer({ agents: [builder, { ...builder, id: "a2", name: "Retired", retiredAt: "2026-12-01T09:00:00Z" }] });
  return url.includes("/updates") ? new Promise(() => {}) : answer({ threads, updatesCursor: "c1" });
};
const { conversation } = await import("../public/assets/lib/chat.js");
const { compose, converse, conversationElement, setOpen } = await import("../public/assets/lib/conversationhost.js");
const { setAgents } = await import("../public/assets/lib/state.js");
const settled = async () => { for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };

const subject = { key: "issue:acme/3", chat: "/orgs/acme/issues/3/chat", post: true, ask: true, placeholder: "Comment on the issue", readers: { thing: "this issue", words: "everyone who reads it" } };
// writing draws the composer of a conversation whose subject is s: its text, what sends it and what picks an agent.
async function writing(s = subject) {
  posted = [];
  refusal = null;
  const el = await conversation(s, new AbortController().signal);
  body.replaceChildren(el);
  const text = el.querySelector(".composer-text");
  return { el, text, form: el.querySelector("form"), ask: el.querySelector(".button-ai"), send: el.querySelector(".composer-send") };
}
// agentsAsked opens Ask's menu and answers its rows, each an agent.
async function agentsAsked(ask) {
  ask.click();
  await settled();
  return body.querySelectorAll(".ask-menu-row");
}
const askedNow = ({ form, text, ask, send }) => ({ asked: form.querySelector(".composer-asked")?.textContent || null, placeholder: text.placeholder, ask: !ask.hidden, send: !send.hidden });
const nobodyAsked = { asked: null, placeholder: "Comment on the issue, or @mention an agent", ask: true, send: false };

test("the agent a message asks", async () => {
  const c = await writing();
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
  assert.deepEqual({ ...askedNow(c), words: c.text.value }, { ...nobodyAsked, words: "" }, "the next message asks nobody");
});

test("Ask says whether its menu, over the composer and as wide, is open, and Escape gives it the focus back", async () => {
  const { form, ask } = await writing();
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
      const composer = await writing(), { text } = composer;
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
  const { form, text } = await writing();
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
      const { form, text, ask } = await writing();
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
    { name: "a member in an agent's conversation, where every thread asks it", subject: { ...subject, asks: builder }, want: ["Send"] },
    { name: "a member who may not ask the agent of its conversation", subject: { ...subject, ask: false, asks: builder }, want: [] },
    { name: "a visitor", subject: { ...subject, post: false, note: "Only members write here." }, want: [], wantNote: "Only members write here." },
    { name: "anyone once its branch was archived", subject: { ...subject, gone: true, title: "x" }, want: [] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const { el, ask, send } = await writing(c.subject);
      assert.deepEqual([ask && !ask.hidden ? "Ask" : null, send && !send.hidden ? "Send" : null].filter(Boolean), c.want);
      assert.equal(el.querySelector(".composer-note")?.textContent, c.wantNote);
    });
  }
});

test("a page starts a message in its conversation, for its viewer to finish", async () => {
  body.replaceChildren(conversationElement());
  converse(subject);
  setOpen(true);
  await settled();
  compose("Write a report about ", true);
  await settled();
  const text = conversationElement().querySelector(".composer-text");
  assert.equal(text.value, "Write a report about ");
  assert.deepEqual([text.selectionStart, text.selectionEnd], [21, 21], "the caret after the words");
  const rows = body.querySelectorAll(".ask-menu-row");
  assert.deepEqual([rows.map((row) => row.textContent), document.activeElement === rows[0]], [["BuilderWrites changes"], true], "the agents to ask open, with the focus");
  rows[0].click();
  assert.equal(document.activeElement === text, true, "the words have it once an agent is picked");
});

test("words a page started stay with its own conversation", async () => {
  body.replaceChildren(conversationElement());
  converse({ ...subject, key: "issue:acme/8" });
  compose("Write a report about ", true);
  converse({ ...subject, key: "issue:acme/9" });
  await settled();
  assert.equal(conversationElement().querySelector(".composer-text").value, "", "the next page's composer is empty");
  assert.equal(body.querySelectorAll(".ask-menu-row").length, 0, "and no menu of agents opens");
});

test("what its viewer wrote and didn't send waits for them", async (t) => {
  threads = [{ id: "t1", version: 1, createdAt: "2026-12-18T09:00:00Z", messages: [] }];
  t.after(() => { threads = []; });
  body.replaceChildren(conversationElement());
  const host = conversationElement();
  const composer = () => { const form = [...host.querySelectorAll(".composer")].at(-1); return { form, text: form.querySelector(".composer-text"), ask: form.querySelector(".button-ai"), send: form.querySelector(".composer-send") }; };
  const reply = () => host.querySelector(".thread .composer-text");
  const openReply = () => host.querySelectorAll(".thread button").find((button) => button.textContent === "Reply").click();
  const reopened = async () => { setOpen(false); setOpen(true); await settled(); };
  const moved = async () => { converse({ ...subject, key: "issue:acme/4" }); await settled(); assert.equal(composer().text.value, "", "another conversation has none of it"); converse({ ...subject }); await settled(); };
  // drawnFresh draws the subject's conversation with nothing written in it.
  const drawnFresh = async () => { converse(subject); await reopened(); composer().text.value = ""; if (composer().ask.hidden) composer().form.querySelector(".composer-asked button").click(); };
  for (const [name, leave] of [["while the conversation is closed", reopened], ["while they are on another page", moved],
    ["while it closes again before it is read", () => { setOpen(false); setOpen(true); return reopened(); }]]) {
    await t.test(name, async () => {
      await drawnFresh();
      (await agentsAsked(composer().ask))[0].click();
      composer().text.value = "Start with the limit";
      openReply();
      reply().value = "And the tests";
      await leave();
      assert.deepEqual([composer().text.value, askedNow(composer()).asked, reply()?.value], ["Start with the limit", "Builder", "And the tests"]);
      assert.equal([composer().text, reply()].includes(document.activeElement), false, "neither takes the focus");
    });
  }
  for (const [name, refused, left] of [["sent, they are gone", null, ""], ["refused, they wait again, over what was written since", "You may not post here.", "Start with the limit\n\nThen the tests"]]) {
    await t.test("words still on their way as they leave: " + name, async (t) => {
      t.after(() => { refusal = sending = null; });
      await drawnFresh();
      composer().text.value = "Start with the limit";
      await reopened();
      const { promise, resolve } = Promise.withResolvers();
      sending = promise;
      composer().form.requestSubmit();
      await reopened();
      assert.equal(composer().text.value, "", "they aren't there to be sent twice");
      if (refused) composer().text.value = "Then the tests";
      refusal = refused;
      resolve();
      await settled();
      await reopened();
      assert.equal(composer().text.value, left);
    });
  }
  await t.test("in a resolved thread, a reply has its height once the thread is unfolded", async (t) => {
    t.after(() => { threads[0].resolvedAt = undefined; });
    await drawnFresh();
    openReply();
    reply().value = "And the tests";
    threads[0].resolvedAt = "2026-12-19T09:00:00Z";
    await reopened();
    assert.deepEqual([reply().value, reply().closest("form").hidden], ["And the tests", true]);
    reply().scrollHeight = 60; // which a text folded away doesn't have
    host.querySelector(".thread-fold button").click();
    assert.equal(reply().style.height, "60px");
    reply().dispatchEvent({ type: "keydown", key: "Escape" });
  });
  await t.test("before what a page starts for them, which it writes once", async () => {
    await drawnFresh();
    composer().text.value = "Start with the limit";
    await reopened();
    compose("Write a report about ");
    compose("Write a report about ");
    assert.equal(composer().text.value, "Start with the limit\n\nWrite a report about ");
  });
  const ends = [
    { name: "sent", end: async () => { reply().closest("form").requestSubmit(); composer().form.requestSubmit(); await settled(); } },
    { name: "sent as they leave", end: () => { reply().closest("form").requestSubmit(); composer().form.requestSubmit(); setOpen(false); return settled(); } },
    { name: "taken back", end: () => { reply().dispatchEvent({ type: "keydown", key: "Escape" }); composer().text.value = ""; } },
  ];
  for (const { name, end } of ends) {
    await t.test(name + ", it is gone, though it waited once", async () => {
      await drawnFresh();
      composer().text.value = "Start with the limit";
      if (!reply()) openReply();
      reply().value = "And the tests";
      await reopened();
      await end();
      await reopened();
      assert.deepEqual([composer().text.value, reply()], ["", null]);
    });
  }
});
