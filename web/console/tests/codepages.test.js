// Tests of what the Console's pages give the builders of the family Code (lib/ui/code.js): a file's page its blame, the
// lines its reader picks and the files that Go to file finds (lib/code.js), a change its comment buttons (lib/diff.js), a run its log's times
// (lib/run.js), a task its tools' calls (lib/transcript.js), and a message the ground of its diagrams (lib/chat.js). Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { ScrolledPage } from "./support/scrolledpage.js";

new ScrolledPage();
document.createTextNode = (text) => text;
globalThis.window = globalThis;
globalThis.location = { href: "https://console.test/acme/web/blob/main/a.go", pathname: "/acme/web/blob/main/a.go", origin: "https://console.test", search: "", hash: "" };
let anchor = ""; // what the page's address was last given
globalThis.history = { replaceState: (state, title, url) => { anchor = url; }, pushState: (state, title, url) => { anchor = url; } };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: (key) => (key === "cobranch.diff.layout" ? layout : null), setItem() {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.ResizeObserver = class { observe() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;
globalThis.HTMLTextAreaElement = class { get value() { return ""; } set value(text) {} };
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;

let layout = "unified"; // how the browser keeps a change's lines laid out
const answers = {}; // what the fake REST API answers, by the end of a path
globalThis.fetch = (url) => {
  const { pathname } = new URL(url, "https://console.test"), found = Object.keys(answers).find((path) => pathname.endsWith(path));
  return found ? Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, json: async () => answers[found] }) : new Promise(() => {});
};
const { h } = await import("../public/assets/lib/dom.js");
const { repositoryFiles } = await import("../public/assets/lib/code.js");
const { diffView } = await import("../public/assets/lib/diff.js");
const { addLines } = await import("../public/assets/lib/run.js");
const { transcriptCard } = await import("../public/assets/lib/transcript.js");
const { threadBoard } = await import("../public/assets/lib/chat.js");

// settled lets what the page asked its API arrive.
const settled = async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate); };
const at = { blob: (ref, path) => `/acme/web/blob/${ref}/${path}`, tree: (ref, path) => `/acme/web/tree/${ref}/${path}`, raw: () => "/raw", history: () => "/history",
  commit: (sha) => "/acme/web/commit/" + sha, branchPage: (name) => "/acme/web/branches/" + name, branchIcon: () => h("span", { class: "icon" }) };

// filePage is the page of a file of five lines at a commit, as code.js draws it.
async function filePage() {
  Object.assign(answers, { "/branches": { branches: [{ name: "main" }] }, "/tags": { tags: [] },
    "/blob": { kind: "blob", name: "a.go", path: "a.go", commitSHA: "c0", text: "a\nb\nc\nd\ne\n", size: 10, mode: "100644" },
    "/blame": { commits: [{ sha: "c1", message: "Say why\n\nBody", branch: { name: "kfirs-1-why" }, author: { name: "Noa", at: "2026-12-20T09:00:00Z" } }, { sha: "c2", message: "Start", author: { name: "Omer", at: "2026-12-10T09:00:00Z" } }],
      ranges: [{ sha: "c1", start: 1, lines: 3 }, { sha: "c2", start: 4, lines: 1 }, { sha: "c3f00d5c3f00d5", start: 5, lines: 1 }] } });
  const parts = await repositoryFiles("acme", { slug: "web", name: "Web" }, "/orgs/acme/repos/web", at, true, ["c0", "a.go"], () => false, () => {}, false);
  const card = parts.find((part) => part.className === "file-card");
  return { toolbar: parts[0], card, rows: card.querySelectorAll(".code-line"), blame: card.querySelectorAll("button").find((button) => button.textContent.startsWith("Blame")) };
}

test("a file's blame", async () => {
  const { rows, blame } = await filePage();
  blame.dispatchEvent({ type: "click" });
  await settled();
  const cells = rows.map((row) => row.firstChild);
  const saysOf = (cell) => [cell.className, cell.querySelector(".blame-title")?.textContent ?? "", cell.querySelector(".blame-branch")?.textContent.trim() ?? ""];
  assert.deepEqual(cells.map(saysOf), [
    ["blame blame-first", "Say why", ""], // a run's first line has its commit
    ["blame", "", "kfirs-1-why"], // its second the branch that brought it
    ["blame", "", ""],
    ["blame blame-first", "Start", ""],
    ["blame blame-first", "c3f00d5", ""], // a commit no push recorded has its short name
  ]);
  assert.deepEqual(cells.map((cell) => cell.querySelector(".blame-age").getAttribute("style")), ["1.00", "1.00", "1.00", "0.15", "0.15"].map((strength) => "opacity: " + strength));
  blame.dispatchEvent({ type: "click" });
  await settled();
  assert.deepEqual(rows.flatMap((row) => row.querySelectorAll(".blame")), []);
});

test("picking lines of a file", async (t) => {
  // Each case presses the numbers of lines in turn, with or without Shift.
  const cases = [
    { name: "one line", pressed: [[2, false]], picked: [2], address: "#L2" },
    { name: "Shift takes the lines from the one before", pressed: [[2, false], [4, true]], picked: [2, 3, 4], address: "#L2-L4" },
    { name: "Shift takes them backwards too, from the same line", pressed: [[3, false], [5, true], [1, true]], picked: [1, 2, 3], address: "#L1-L3" },
    { name: "a press without Shift starts again", pressed: [[2, false], [4, true], [5, false]], picked: [5], address: "#L5" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const { rows } = await filePage();
      for (const [n, shiftKey] of c.pressed) rows[0].parentElement.dispatchEvent({ type: "click", target: rows[n - 1].firstChild, shiftKey });
      assert.deepEqual(rows.flatMap((row, i) => (row.className.includes("code-line-picked") ? [i + 1] : [])), c.picked);
      assert.equal(anchor, c.address);
    });
  }
});

test("Go to file", async (t) => {
  answers["/paths"] = { paths: ["docs/a.md", "docs/branch.md", "web/tokens.css"], truncated: false };
  // typing is the box with words typed in it, and list what it lists under it, if anything.
  const list = () => document.body.querySelector(".menu-files");
  async function typing(words) {
    const box = (await filePage()).toolbar.querySelector(".goto input");
    document.body.replaceChildren(box.parentElement);
    Object.assign(box.parentElement, { left: 900, top: 100, offsetWidth: 240, offsetHeight: 32 });
    box.value = words;
    box.dispatchEvent({ type: "input" });
    await settled();
    return box;
  }
  const rows = () => list().querySelectorAll(".menu-item");
  const typedOf = (row) => row.querySelectorAll(".menu-item-typed").map((part) => part.textContent);

  await t.test("lists the files that hold the letters typed, the best first, and marks the letters", async () => {
    await typing("ocs");
    assert.deepEqual(rows().map((row) => [row.querySelector(".menu-item-path").textContent, typedOf(row), row.getAttribute("href"), row.getAttribute("aria-selected")]), [
      ["docs/a.md", ["ocs"], "/acme/web/blob/c0/docs/a.md", "true"],
      ["docs/branch.md", ["ocs"], "/acme/web/blob/c0/docs/branch.md", "false"],
      ["web/tokens.css", ["o", "cs"], "/acme/web/blob/c0/web/tokens.css", "false"],
    ]);
  });
  await t.test("lists them under its box, their ends in line", async () => {
    Object.assign(document.documentElement, { clientWidth: 1440 });
    globalThis.innerHeight = 900;
    const box = await typing("md");
    list().offsetWidth = 480;
    box.dispatchEvent({ type: "input" });
    await settled();
    assert.deepEqual([list().style.left, list().style.top], ["660px", "136px"]);
  });
  const press = (box, key) => box.dispatchEvent({ type: "keydown", key, preventDefault() {} });
  const ways = [
    { name: "Enter goes to the file that the arrows reached", act: (box) => { press(box, "ArrowDown"); press(box, "Enter"); }, address: "/acme/web/blob/c0/docs/branch.md" },
    { name: "a press on a file goes to it", act: () => rows()[1].click(), address: "/acme/web/blob/c0/docs/branch.md" },
    { name: "Escape leaves the page", act: (box) => press(box, "Escape"), address: "" },
    { name: "a press elsewhere does too", act: () => document.body.dispatchEvent({ type: "pointerdown", bubbles: true }), address: "" },
    { name: "and so does an empty box", act: (box) => { box.value = " "; box.dispatchEvent({ type: "input" }); }, address: "" },
  ];
  for (const { name, act, address } of ways) {
    await t.test(name + ", and closes the list", async () => {
      const box = await typing("md");
      anchor = "";
      assert.deepEqual([rows().length, box.getAttribute("aria-expanded")], [2, "true"]);
      act(box);
      assert.deepEqual([list(), box.getAttribute("aria-expanded"), anchor], [null, "false", address]);
    });
  }
});

test("the comment buttons of a change", async (t) => {
  const lines = [{ kind: "context", oldLine: 1, newLine: 1, text: "a" }, { kind: "removed", oldLine: 2, text: "b" }, { kind: "added", newLine: 2, text: "c" }];
  // Each case names what the button of each line says, in the order they show: with the change laid out Split, a line
  // that didn't change takes comments on its right.
  const cases = [
    { name: "in one column", layout: "unified", drafting: true, rows: ".diff-line", want: ["1 of a.go", "2 of a.go", "2 of a.go"] },
    { name: "in two, on the side whose line it is", layout: "split", drafting: true, rows: ".diff-half", want: [null, "1 of a.go", "2 of a.go", "2 of a.go"] },
    { name: "none for a viewer who doesn't review", layout: "unified", drafting: false, rows: ".diff-line", want: [null, null, null] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      ({ layout } = c);
      answers["/diff"] = { base: "b0", head: "h1", additions: 1, deletions: 1, filesLeftOut: 0, files: [{ path: "a.go", status: "modified", additions: 1, deletions: 1, object: "a1", hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines }] }] };
      const drafting = { comments: [], changed() {}, listen() {} };
      const [parts] = await diffView("/orgs/acme/repos/web/diff?base=b0&head=h1", at, c.drafting ? drafting : null, null, null, null, null);
      const buttons = parts.querySelectorAll(c.rows).map((row) => row.querySelector(".diff-comment"));
      assert.deepEqual(buttons.map((button) => button?.getAttribute("aria-label") ?? null), c.want.map((line) => line && "Comment on line " + line));
      if (c.drafting) {
        buttons.find(Boolean).dispatchEvent({ type: "click", stopPropagation() {} });
        assert.equal(parts.querySelectorAll(".diff-thread-writing").length, 1);
      }
    });
  }
});

test("a log's times all read as hours once a line comes an hour after its step started", () => {
  const view = { live: new Map(), steps: [{ name: "main", startedAt: "2026-12-28T10:00:00Z" }] };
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
  // drawnOf is the transcript of entries, as task.js reads and draws it.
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
