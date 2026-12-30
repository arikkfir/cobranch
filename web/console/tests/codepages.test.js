// Tests of what the Console's pages give the builders of the family Code (lib/ui/code.js): a run its log's times
// (lib/run.js), a task its tools' calls (lib/transcript.js), and a message the ground of its diagrams (lib/chat.js). A
// file's page and a file's change have tests of their own (filepage.test.js, filechange.test.js). Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { ScrolledPage } from "./support/scrolledpage.js";

new ScrolledPage();
document.createTextNode = (text) => text;
globalThis.window = globalThis;
globalThis.location = { href: "https://console.test/acme/web/blob/main/a.go", pathname: "/acme/web/blob/main/a.go", origin: "https://console.test", search: "", hash: "" };
globalThis.history = { replaceState() {}, pushState() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.ResizeObserver = class { observe() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;
globalThis.HTMLTextAreaElement = class { get value() { return ""; } set value(text) {} };
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;

const answers = {}; // what the fake REST API answers, by the end of a path
globalThis.fetch = (url) => {
  const { pathname } = new URL(url, "https://console.test"), found = Object.keys(answers).find((path) => pathname.endsWith(path));
  return found ? Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, json: async () => answers[found] }) : new Promise(() => {});
};
const { h } = await import("../public/assets/lib/dom.js");
const { addLines } = await import("../public/assets/lib/run.js");
const { showsTimes } = await import("../public/assets/lib/logreader.js");
const { transcriptCard } = await import("../public/assets/lib/transcript.js");
const { threadBoard } = await import("../public/assets/lib/chat.js");

// settled lets what the page asked its API arrive.
const settled = async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate); };
const at = { blob: (ref, path) => `/acme/web/blob/${ref}/${path}`, tree: (ref, path) => `/acme/web/tree/${ref}/${path}`, raw: () => "/raw", history: () => "/history",
  commit: (sha) => "/acme/web/commit/" + sha, branchPage: (name) => "/acme/web/branches/" + name, branchIcon: () => h("span", { class: "icon" }) };

test("a log's times all read as hours once a line comes an hour after its step started", () => {
  showsTimes.set(true);
  const view = { r: { state: "running", definition: { kind: "script" } }, live: new Map(), steps: [{ name: "main", startedAt: "2026-12-28T10:00:00Z" }] };
  const labels = () => view.live.get("main").el.querySelectorAll(".log-label").map((label) => label.textContent);
  addLines(view, { container: "main", fromLine: 1, lines: ["a", "b"], times: ["2026-12-28T10:00:05Z", "2026-12-28T10:59:59Z"] });
  assert.deepEqual(labels(), ["0:05", "59:59"]);
  addLines(view, { container: "main", fromLine: 3, lines: ["c"], times: ["2026-12-28T11:00:00Z"] });
  assert.deepEqual(labels(), ["0:00:05", "0:59:59", "1:00:00"]);
});

// parsing has the browser's parser answer elements, whatever the HTML it is given.
const parsing = (...elements) => {
  globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 };
  globalThis.DOMParser = class { parseFromString() { return { body: { childNodes: elements.map((el) => Object.assign(el, { nodeType: 1 })) } }; } };
};
const mermaidBlock = () => h("pre", {}, h("code", { class: "language-mermaid" }, "flowchart LR"));
// isOnCanvas says whether the document of el's only frame is drawn for the canvas.
const isOnCanvas = (el) => /<body class="[^"]*\bdocument-on-canvas\b/.test(el.querySelector("iframe").getAttribute("srcdoc"));

test("a thread's diagram is drawn for the ground the thread stands on", async (t) => {
  for (const { name, inline, want } of [{ name: "the surface, in the conversation", inline: false, want: false }, { name: "the canvas, on a change's lines", inline: true, want: true }]) {
    await t.test(name, () => {
      parsing(mermaidBlock());
      const threads = h("div");
      threadBoard({ chat: "/orgs/acme/repos/web/branches/x/chat", at }, { inline, signal: new AbortController().signal, fail() {}, attach: (view) => threads.append(view.el) })
        .place({ id: "t1", version: 1, createdAt: "2026-12-28T10:00:00Z", messages: [{ id: "m1", version: 1, body: "See", html: "<pre>", author: { id: "p1", kind: "person", displayName: "Noa", username: "noa" }, createdAt: "2026-12-28T10:00:00Z" }] });
      assert.equal(isOnCanvas(threads), want);
    });
  }
});

test("a task's transcript", async (t) => {
  const task = { number: 7, kind: "conversation", state: "succeeded", agent: { id: "a1", kind: "agent", displayName: "Builder", slug: "builder" }, createdAt: "2026-12-28T10:00:00Z", startedAt: "2026-12-28T10:00:00Z", endedAt: "2026-12-28T10:05:00Z", spentUSD: 0 };
  // drawnOf is the transcript of entries, as lib/transcript.js reads and draws it.
  const drawnOf = async (...entries) => {
    answers["/transcript"] = { entries: entries.map((entry, i) => ({ seq: i + 1, createdAt: "2026-12-28T10:01:00Z", ...entry })) };
    const card = transcriptCard(task, null);
    await card.read("/orgs/acme/agents/a1/tasks/7");
    card.redraw(task);
    return card.el;
  };
  const called = { kind: "turn", body: { calls: [{ id: "c1", name: "get_branch", arguments: { number: 7 } }] } };
  const cases = [
    { name: "a call that failed says so, in the tone of danger", result: { callId: "c1", error: true, text: "No branch 7." }, wentClass: "terminal-call-went terminal-call-failed", went: "failed" },
    { name: "one that answered says how many lines came", result: { callId: "c1", text: "a\nb" }, wentClass: "terminal-call-went", went: "2 lines" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const went = (await drawnOf(called, { kind: "result", body: c.result })).querySelector(".terminal-call-went");
      assert.deepEqual([went.className, went.textContent], [c.wentClass, c.went]);
    });
  }
  await t.test("what the agent says stands on the canvas, and so do its diagrams", async () => {
    parsing(mermaidBlock());
    assert.equal(isOnCanvas(await drawnOf({ kind: "turn", body: { text: "See" }, html: "<pre>" })), true);
  });
});
