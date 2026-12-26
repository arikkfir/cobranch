// Tests of an agent's task as a terminal: what a command's lines and another tool's card say, when the page follows the
// newest step, and that the transcript draws each step as the one or the other. Run with `node --test
// web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { callLine, callText, commandOutput, earlierCount, followsEnd } from "../public/assets/lib/terminal.js";

test("commandOutput", async (t) => {
  const cases = [
    { name: "what a command printed", result: { text: "one\n  two\n\n" }, want: { text: "one\n  two", failure: "" } },
    { name: "a command that printed nothing", result: { text: "(no output)" }, want: { text: "", failure: "" } },
    { name: "a failure with what was printed before it", result: { error: true, text: "shell failed: exit status 1\n\nFAIL\n\nmore" }, want: { text: "FAIL\n\nmore", failure: "exit status 1" } },
    { name: "a failure that printed nothing", result: { error: true, text: "shell failed: exit status 2" }, want: { text: "", failure: "exit status 2" } },
    { name: "a result without text", result: {}, want: { text: "", failure: "" } },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(commandOutput(c.result), c.want));
});

test("earlierCount", async (t) => {
  const cases = [
    { name: "a short output", lineCount: 12, want: 0 },
    { name: "one line too many shows, as its button would take a line too", lineCount: 13, want: 0 },
    { name: "a long output", lineCount: 14, want: 2 },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(earlierCount(c.lineCount), c.want));
});

test("callLine and callText", async (t) => {
  const long = "x".repeat(200);
  const cases = [
    { name: "a call that asked nothing", args: {}, line: "", cut: false, text: "" },
    { name: "a call without arguments", args: undefined, line: "", cut: false, text: "" },
    { name: "one text", args: { path: "a/b.go" }, line: "a/b.go", cut: false, text: "path: a/b.go" },
    { name: "one number", args: { from: 9 }, line: "from: 9", cut: false, text: "from: 9" },
    { name: "its first text leads", args: { from: 9, path: "a.go", names: ["b"] }, line: 'a.go · from: 9 · names: ["b"]', cut: false, text: 'from: 9\npath: a.go\nnames: ["b"]' },
    { name: "text of several lines", args: { body: "one\n\ntwo" }, line: "one two", cut: true, text: "body: one\n\ntwo" },
    { name: "a long text", args: { body: long }, line: long.slice(0, 160) + "…", cut: true, text: "body: " + long },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      assert.deepEqual(callLine(c.args), { line: c.line, cut: c.cut });
      assert.equal(callText(c.args), c.text);
    });
  }
});

test("followsEnd", async (t) => {
  const cases = [
    { name: "reaching the end follows it", following: false, move: { atEnd: true, top: 300, lastTop: 200 }, want: true },
    { name: "scrolling up stops", following: true, move: { atEnd: false, top: 100, lastTop: 200 }, want: false },
    { name: "scrolling down short of the end doesn't start", following: false, move: { atEnd: false, top: 200, lastTop: 100 }, want: false },
    { name: "a page that grows under the viewer keeps following", following: true, move: { atEnd: false, top: 200, lastTop: 200 }, want: true },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(followsEnd(c.following, c.move), c.want));
});

// Element is as much of a DOM element as lib/dom.js's h, lib/icons.js's icon and the transcript use.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName: tagName.toUpperCase(), className: "", title: "", innerHTML: "", children: [], attributes: new Map(), dataset: {}, listeners: {}, scrollCount: 0 });
    this.classList = { add: (...names) => { this.className = [this.className, ...names].join(" ").trim(); } };
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  scrollIntoView() { this.scrollCount++; }
  append(...children) {
    for (const c of children) if (typeof c !== "string") c.parent = this;
    this.children.push(...children);
  }
  replaceChildren(...children) {
    this.children = [];
    this.append(...children);
  }
  replaceWith(...others) {
    for (const o of others) o.parent = this.parent;
    this.parent.children.splice(this.parent.children.indexOf(this), 1, ...others);
  }
  get firstChild() { return this.children[0] || null; }
}

globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.window = globalThis;
globalThis.location = { href: "https://console.test/", pathname: "/", search: "", hash: "" };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
const { transcriptCard } = await import("../public/assets/lib/task.js");
const { setConfig } = await import("../public/assets/lib/state.js");
setConfig({ restURL: "https://api.test" });

// textOf is what an element says: its text and its children's, in order.
const textOf = (el) => (typeof el === "string" ? el : el.children.map(textOf).join(""));
// all are an element and every element under it.
const all = (el) => (typeof el === "string" ? [] : [el, ...el.children.flatMap(all)]);
// named are the elements under el of class name.
const named = (el, name) => all(el).filter((x) => x.className.split(" ").includes(name));

const call = (id, name, args) => ({ kind: "turn", body: { calls: [{ id, name, arguments: args }] } });
const result = (callId, text, more = {}) => ({ kind: "result", body: { callId, text, ...more } });
const numbered = (count) => Array.from({ length: count }, (_, i) => "line " + (i + 1)).join("\n");

// drawn is the transcript of a task in state with entries, as the page draws it.
async function drawn(state, entries) {
  const task = { number: 7, kind: "assigned", state, agent: { id: "ag", displayName: "Builder" }, createdAt: "2026-12-25T10:00:00Z", startedAt: "2026-12-25T10:00:00Z", spentUSD: 0 };
  const page = { entries: entries.map((e, i) => ({ seq: i + 1, createdAt: "2026-12-25T10:00:01Z", ...e })) };
  globalThis.fetch = async () => new Response(JSON.stringify(page), { status: 200, headers: { "Content-Type": "application/json" } });
  const card = transcriptCard(task, null);
  await card.read("/orgs/acme/tasks/7");
  card.redraw(task);
  return card.el;
}

test("a transcript draws commands as a terminal and other steps as cards", async (t) => {
  const cases = [
    { name: "a command and what it printed", entries: [call("a", "shell", { command: "ls" }), result("a", "go.mod\ngo.sum")], commands: [["$ ls", "go.mod", "go.sum"]], cards: 0 },
    { name: "a command that printed nothing", entries: [call("a", "shell", { command: "true" }), result("a", "(no output)")], commands: [["$ true"]], cards: 0 },
    { name: "a command that failed", entries: [call("a", "shell", { command: "go test" }), result("a", "shell failed: exit status 1\n\nFAIL", { error: true })], commands: [["$ go test", "FAIL", "Exit status 1"]], cards: 0 },
    { name: "a command that never ended", entries: [call("a", "shell", { command: "sleep 9" })], commands: [["$ sleep 9", "No answer"]], cards: 0 },
    { name: "another tool between two commands", entries: [call("a", "shell", { command: "ls" }), result("a", "x"), call("b", "read_file", { path: "x" }), result("b", "y"), call("c", "shell", { command: "pwd" }), result("c", "/w")],
      commands: [["$ ls", "x"], ["$ pwd", "/w"]], cards: 1 },
    { name: "what the agent says", entries: [{ kind: "turn", body: { text: "Reading it." } }], commands: [], cards: 1 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const el = await drawn("succeeded", c.entries);
      const lines = named(el, "task-command").map((x) => named(x, "task-line").map((line) => textOf(line.children[1])));
      assert.deepEqual(lines, c.commands);
      assert.equal(named(el, "task-card").length, c.cards);
    });
  }
  await t.test("a long output shows its last lines, and the others when asked", async () => {
    const el = await drawn("succeeded", [call("a", "shell", { command: "make" }), result("a", numbered(20))]);
    const [button] = named(el, "task-earlier");
    assert.equal(textOf(button), "Show 8 earlier lines");
    assert.equal(textOf(named(el, "task-line")[2].children[1]), "line 9");
    button.listeners.click();
    assert.equal(named(el, "task-earlier").length, 0);
    assert.deepEqual(named(el, "task-line").slice(1).map((line) => textOf(line.children[1])).join("\n"), numbered(20));
  });
});

test("a task that works opens at its newest step, and one that ended at its top", async (t) => {
  const cases = [
    { name: "running", state: "running", scrollCount: 1, cursorCount: 1 },
    { name: "succeeded", state: "succeeded", scrollCount: 0, cursorCount: 0 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const el = await drawn(c.state, [call("a", "shell", { command: "make" })]);
      assert.equal(el.scrollCount, c.scrollCount);
      assert.equal(named(el, "task-cursor").length, c.cursorCount);
    });
  }
});
