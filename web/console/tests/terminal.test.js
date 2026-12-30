// Tests of an agent's task as a terminal: what a command's lines and another tool's card say, how much of a thought shows,
// when the page follows the newest step, and that the transcript draws each step as what it is. Run with `node --test
// web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { calledTool, callLine, callText, commandOutput, earlierCount, followsEnd, thoughtsLead } from "../public/assets/lib/terminal.js";
import { ScrolledPage } from "./support/scrolledpage.js";

test("commandOutput", async (t) => {
  const cases = [
    { name: "what a command printed", result: { text: "one\n  two\n\n" }, want: { text: "one\n  two", failure: "" } },
    { name: "a command that printed nothing", result: { text: "(no output)" }, want: { text: "", failure: "" } },
    { name: "a failure with what was printed before it", result: { error: true, text: "shell failed: the command exited with status 1\n\nFAIL\n\nmore" }, want: { text: "FAIL\n\nmore", failure: "the command exited with status 1" } },
    { name: "a failure that printed nothing", result: { error: true, text: "shell failed: the command exited with status 2" }, want: { text: "", failure: "the command exited with status 2" } },
    { name: "a command that ran out of time", result: { error: true, text: "shell failed: the command ran out of its 2m0s\n\nWaiting" }, want: { text: "Waiting", failure: "the command ran out of its 2m0s" } },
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

test("thoughtsLead", async (t) => {
  const words = (count) => Array.from({ length: count }, () => "word").join(" ");
  const cases = [
    { name: "short thoughts", text: "Say hello.", lead: "Say hello.", hiddenWordCount: 0 },
    { name: "thoughts a little longer than their first part", text: words(80), lead: words(80), hiddenWordCount: 0 },
    { name: "long thoughts end at a word", text: words(100), lead: words(64) + " …", hiddenWordCount: 36 },
    { name: "a word that the first part would cut", text: "a " + words(100), lead: "a " + words(63) + " …", hiddenWordCount: 37 },
    { name: "thoughts of many lines", text: "one\n".repeat(60).trim(), lead: "one\n".repeat(6).trim() + " …", hiddenWordCount: 54 },
    { name: "text without spaces", text: "x".repeat(900), lead: "x".repeat(320) + " …", hiddenWordCount: 1 },
    { name: "an emoji that the first part would split", text: "a" + "😀".repeat(200), lead: "a" + "😀".repeat(159) + " …", hiddenWordCount: 1 },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(thoughtsLead(c.text), { lead: c.lead, hiddenWordCount: c.hiddenWordCount }));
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

test("calledTool", async (t) => {
  const cases = [
    { name: "a tool of the agent's own", call: { name: "read", arguments: { path: "a.go" } }, want: { name: "read", args: { path: "a.go" } } },
    { name: "Cobranch's, through the one that calls them", call: { name: "cobranch", arguments: { tool: "get_run", input: `{"repo":"web","number":7}` } }, want: { name: "get_run", args: { repo: "web", number: 7 } } },
    { name: "one whose input is an object already", call: { name: "cobranch", arguments: { tool: "get_run", input: { number: 7 } } }, want: { name: "get_run", args: { number: 7 } } },
    { name: "one that asks nothing", call: { name: "cobranch", arguments: { tool: "whoami", input: "" } }, want: { name: "whoami", args: {} } },
    { name: "one whose input is no JSON", call: { name: "cobranch", arguments: { tool: "get_run", input: `{"number":7` } }, want: { name: "get_run", args: { input: `{"number":7` } } },
    { name: "one whose input is no object", call: { name: "cobranch", arguments: { tool: "get_run", input: "[7]" } }, want: { name: "get_run", args: { input: "[7]" } } },
    { name: "that one, which names no tool", call: { name: "cobranch", arguments: { input: {} } }, want: { name: "cobranch", args: { input: {} } } },
    { name: "a call without a name", call: {}, want: { name: "", args: undefined } },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(calledTool(c.call), c.want));
});

test("followsEnd", async (t) => {
  const cases = [
    { name: "scrolling down to the end follows it", following: false, move: { endInView: true, top: 300, lastTop: 200 }, want: true },
    { name: "scrolling down short of the end doesn't", following: false, move: { endInView: false, top: 200, lastTop: 100 }, want: false },
    { name: "scrolling up stops", following: true, move: { endInView: false, atPageEnd: false, top: 100, lastTop: 200 }, want: false },
    { name: "scrolling up stops while the end still shows", following: true, move: { endInView: true, atPageEnd: false, top: 100, lastTop: 200 }, want: false },
    { name: "a page that grew shorter under its end keeps following", following: true, move: { endInView: true, atPageEnd: true, top: 100, lastTop: 200 }, want: true },
    { name: "a page that didn't move keeps following", following: true, move: { endInView: false, top: 200, lastTop: 200 }, want: true },
    { name: "a page that didn't move doesn't start", following: false, move: { endInView: true, top: 200, lastTop: 200 }, want: false },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(followsEnd(c.following, c.move), c.want));
});

// Element is as much of a DOM element as lib/dom.js's h, lib/icons.js's icon and the transcript use.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName: tagName.toUpperCase(), className: "", title: "", innerHTML: "", children: [], attributes: new Map(), dataset: {}, listeners: {}, isConnected: true, scrollCount: 0 });
    this.classList = { add: (...names) => { this.className = [this.className, ...names].join(" ").trim(); } };
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  getBoundingClientRect() { return { top: -page.scrollTop, bottom: page.cardHeight - page.scrollTop }; }
  scrollIntoView() {
    this.scrollCount++;
    page.scrollTo({ top: page.cardHeight - window.innerHeight });
  }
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

// page is the page shown, which shows 600 px of itself: a transcript cardHeight tall at its top and 300 px of other cards
// under it, as on a narrow window. grow makes the transcript taller, and open shows a page anew, which nothing follows
// yet: one that its reader comes back to, when place says where they left it.
let page;
const scrollListeners = new Set(); // what the document tells that the page scrolled
const grow = (height) => {
  page.cardHeight += height;
  page.scrollHeight += height;
};
const open = (cardHeight, place = null) => {
  scrollListeners.clear();
  history.state = place && { place };
  arrive();
  page = Object.assign(new ScrolledPage({ height: 300 }), { cardHeight: 0 });
  grow(cardHeight);
};

globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), querySelector: () => null, querySelectorAll: () => [],
  addEventListener: (type, listener) => { if (type === "scroll") scrollListeners.add(listener); },
  removeEventListener: (type, listener) => { if (type === "scroll") scrollListeners.delete(listener); },
  dispatchEvent: () => [...scrollListeners].forEach((listener) => listener()) };
globalThis.window = globalThis;
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.location = { href: "https://console.test/", pathname: "/", search: "", hash: "" };
globalThis.history = { state: null };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
const { arrive } = await import("../public/assets/lib/place.js");
const { transcriptCard } = await import("../public/assets/lib/transcript.js");
const { setConfig } = await import("../public/assets/lib/state.js");
setConfig({ restURL: "https://api.test" });
open(0);

// textOf is what an element says: its text and its children's, in order.
const textOf = (el) => (typeof el === "string" ? el : el.children.map(textOf).join(""));
// all are an element and every element under it.
const all = (el) => (typeof el === "string" ? [] : [el, ...el.children.flatMap(all)]);
// named are the elements under el of class name.
const named = (el, name) => all(el).filter((x) => x.className.split(" ").includes(name));

const call = (id, name, args) => ({ kind: "turn", body: { calls: [{ id, name, arguments: args }] } });
const result = (callId, text, more = {}) => ({ kind: "result", body: { callId, text, ...more } });
const numbered = (count) => Array.from({ length: count }, (_, i) => "line " + (i + 1)).join("\n");

// drawnCard is the transcript's card of a task in state with entries, as the page draws it, and the task.
async function drawnCard(state, entries) {
  const task = { number: 7, kind: "assigned", state, agent: { id: "ag", displayName: "Builder" }, createdAt: "2026-12-25T10:00:00Z", startedAt: "2026-12-25T10:00:00Z", spentUSD: 0 };
  const answer = { entries: entries.map((e, i) => ({ seq: i + 1, createdAt: "2026-12-25T10:00:01Z", ...e })) };
  globalThis.fetch = async () => new Response(JSON.stringify(answer), { status: 200, headers: { "Content-Type": "application/json" } });
  const card = transcriptCard(task, null);
  await card.read("/orgs/acme/tasks/7");
  card.redraw(task);
  return { card, task };
}
// drawn is that card's element.
const drawn = async (state, entries) => (await drawnCard(state, entries)).card.el;

test("a transcript draws commands as a terminal and other steps as cards", async (t) => {
  const cases = [
    { name: "a command and what it printed", entries: [call("a", "shell", { command: "ls" }), result("a", "go.mod\ngo.sum")], commands: [["$ ls", "go.mod", "go.sum"]], cards: 0 },
    { name: "a command that printed nothing", entries: [call("a", "shell", { command: "true" }), result("a", "(no output)")], commands: [["$ true"]], cards: 0 },
    { name: "a command that failed", entries: [call("a", "shell", { command: "go test" }), result("a", "shell failed: the command exited with status 1\n\nFAIL", { error: true })], commands: [["$ go test", "FAIL", "The command exited with status 1"]], cards: 0 },
    { name: "a command that never ended", entries: [call("a", "shell", { command: "sleep 9" })], commands: [["$ sleep 9", "No answer"]], cards: 0 },
    { name: "another tool between two commands", entries: [call("a", "shell", { command: "ls" }), result("a", "x"), call("b", "read_file", { path: "x" }), result("b", "y"), call("c", "shell", { command: "pwd" }), result("c", "/w")],
      commands: [["$ ls", "x"], ["$ pwd", "/w"]], cards: 1 },
    { name: "what the agent says", entries: [{ kind: "turn", body: { text: "Reading it." } }], commands: [], cards: 1 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const el = await drawn("succeeded", c.entries);
      const lines = named(el, "terminal-command").map((x) => named(x, "terminal-row").map((line) => textOf(line.children[1])));
      assert.deepEqual(lines, c.commands);
      assert.equal([...named(el, "terminal-said"), ...named(el, "terminal-call")].length, c.cards);
    });
  }
  await t.test("a long output shows its last lines, and the others when asked", async () => {
    const el = await drawn("succeeded", [call("a", "shell", { command: "make" }), result("a", numbered(20))]);
    const [button] = named(el, "terminal-more");
    assert.equal(textOf(button), "Show 8 earlier lines");
    assert.equal(textOf(named(el, "terminal-row")[2].children[1]), "line 9");
    button.listeners.click();
    assert.equal(named(el, "terminal-more").length, 0);
    assert.deepEqual(named(el, "terminal-row").slice(1).map((line) => textOf(line.children[1])).join("\n"), numbered(20));
  });
});

test("another tool's call says what it asked and how it went, and opens to the rest", async (t) => {
  // parts are what a call's line says, after its time, and what each part that it opens to says.
  const parts = ([el]) => [...["name", "asked", "went"].map((part) => textOf(named(el, "terminal-call-" + part)[0])), ...named(el, "terminal-answer").map(textOf)];
  // Cobranch's tools take what they are asked as the text of a JSON object.
  const cobranch = (tool, input) => call("a", "cobranch", { tool, input: JSON.stringify(input) }), edit = call("a", "edit", { path: "a.go", oldString: "a\nb", newString: "a\nc\nd" });
  const cases = [
    { name: "a file it read", entries: [call("a", "read", { path: "a.go" }), result("a", "one\ntwo")], want: ["read", "a.go", "2 lines", "one\ntwo"] },
    { name: "one that isn't back", entries: [call("a", "read", { path: "a.go" })], want: ["read", "a.go", "no answer"] },
    { name: "a call that failed", entries: [call("a", "read", { path: "a.go" }), result("a", "None", { error: true })], want: ["read", "a.go", "failed", "None"] },
    { name: "one without a name", entries: [call("a", undefined, {}), result("a", "")], want: ["?", "", "no output", "No output."] },
    { name: "Cobranch's tool, by its own name", entries: [cobranch("get_run", { repo: "web", number: 7 }), result("a", "{}")], want: ["get_run", "web \u00b7 number: 7", "1 line", "{}"] },
    { name: "Cobranch's tool, whose input was cut", entries: [call("a", "cobranch", { tool: "get_run", input: "{\"number\":7" }), result("a", "None", { error: true })], want: ["get_run", "{\"number\":7", "failed", "None"] },
    { name: "an edit, as the lines it changes", entries: [edit, result("a", "Edited")], want: ["edit", "a.go", "+2 \u22121", "  a\u2212 b+ c\n+ d", "Edited"] },
    { name: "an edit that only takes lines away", entries: [call("a", "edit", { path: "a.go", oldString: "a\nb\nc", newString: "b" }), result("a", "Edited")], want: ["edit", "a.go", "\u22122", "\u2212 a  b\u2212 c", "Edited"] },
    { name: "a file it writes", entries: [call("a", "write", { path: "a.go", content: "a\n" }), result("a", "Wrote")], want: ["write", "a.go", "+1", "+ a", "Wrote"] },
    { name: "an edit that failed", entries: [edit, result("a", "Not found", { error: true })], want: ["edit", "a.go", "failed", "  a\u2212 b+ c\n+ d", "Not found"] },
    { name: "an agent's notes, as words", entries: [cobranch("write_issue_notes", { number: 65, body: "## Did\n\n**All** of `it`.\n" }), result("a", "{}")], want: ["write_issue_notes", "number: 65", "2 lines", "DidAll of it.", "{}"] },
  ];
  for (const c of cases) await t.test(c.name, async () => assert.deepEqual(parts(named(await drawn("succeeded", c.entries), "terminal-call")), c.want));
});

test("a transcript draws what the model thought before what it did", async (t) => {
  const long = Array.from({ length: 100 }, () => "word").join(" ");
  const thinking = (thoughts, more = {}) => ({ kind: "turn", body: { thoughts, text: "Reading it.", calls: [{ id: "a", name: "shell", arguments: { command: "ls" } }], ...more } });
  // stepsOf are a card's steps in order, each by what it is, how far in it stands and what it says after its time.
  const stepsOf = (el) => named(el, "terminal")[0].children.map((x) => x.className.replace("terminal-step terminal-", "") + ": " + textOf(x).replace(/^\d+:\d\d/, ""));
  await t.test("its thoughts, its text and its calls, in order", async () => {
    assert.deepEqual(stepsOf(await drawn("succeeded", [thinking("It is **small**.\n\nRead it."), result("a", "x")])),
      ["thought: It is **small**.\n\nRead it.", "said: Reading it.", "command: $ lsx"]);
  });
  await t.test("no thoughts, no line", async () => {
    for (const thoughts of ["", undefined, { text: "Read it." }]) {
      assert.equal(named(await drawn("succeeded", [thinking(thoughts)]), "terminal-thought").length, 0);
    }
  });
  await t.test("long thoughts show their first part, and the rest when asked", async () => {
    const { card, task } = await drawnCard("running", [thinking(long)]);
    assert.match(textOf(named(card.el, "terminal-thought")[0]), /word …Show 36 more words$/);
    named(card.el, "terminal-more")[0].listeners.click();
    assert.equal(textOf(named(card.el, "terminal-thoughts-text")[0]), long);
    assert.equal(named(card.el, "terminal-more").length, 0);
    // The task starts again later, so every step draws again.
    card.redraw({ ...task, startedAt: "2026-12-25T09:59:00Z" });
    assert.equal(textOf(named(card.el, "terminal-thoughts-text")[0]), long);
  });
  await t.test("thoughts longer than the transcript keeps say so once they all show", async () => {
    assert.match(textOf(named(await drawn("succeeded", [thinking("Say hello.", { thoughtsSize: 91204 })]), "terminal-thought")[0]), /Say hello\.Cut to its first 10 bytes, of 91,204 bytes\.$/);
  });
  await t.test("a subagent's steps stand under its name", async () => {
    const el = await drawn("succeeded", [thinking("Mine."), result("a", "x"), thinking("Its own.", { subagent: "Look around" }), result("a", "y", { subagent: "Look around" }), { kind: "turn", body: { thoughts: "Mine again." } }]);
    assert.deepEqual(stepsOf(el), ["thought: Mine.", "said: Reading it.", "command: $ lsx", "subagent: Look aroundsubagent",
      "thought terminal-inner: Its own.", "said terminal-inner: Reading it.", "command terminal-inner: $ lsy", "thought: Mine again."]);
  });
});

test("a task that works opens at its newest step, and one that ended at its top", async (t) => {
  const cases = [
    { name: "running", state: "running", scrollCount: 1, cursorCount: 1 },
    { name: "running, where its reader left it at its end", state: "running", place: { scrollTop: 700, atEnd: true }, scrollCount: 1, cursorCount: 1 },
    { name: "running, but back where its reader left it above its end", state: "running", place: { scrollTop: 700, atEnd: false }, scrollCount: 0, cursorCount: 1 },
    { name: "succeeded", state: "succeeded", scrollCount: 0, cursorCount: 0 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      open(1000, c.place);
      const el = await drawn(c.state, [call("a", "shell", { command: "make" })]);
      assert.equal(el.scrollCount, c.scrollCount);
      assert.equal(named(el, "terminal-cursor").length, c.cursorCount);
    });
  }
});

test("a working task's page follows its newest step until the viewer scrolls up", async (t) => {
  const cases = [
    { name: "left alone", cardHeight: 1000, scroll: [], want: 500 },
    { name: "scrolled up", cardHeight: 1000, scroll: [200], want: 200 },
    { name: "scrolled up and back to the end", cardHeight: 1000, scroll: [200, 400], want: 500 },
    { name: "scrolled up with the end still in view", cardHeight: 590, scroll: [100, 50], want: 50 },
    { name: "scrolled down to what is under the transcript", cardHeight: 1000, scroll: [650], want: 650 },
    { name: "going back to a place it is still too short for", cardHeight: 1000, place: { scrollTop: 900, atEnd: false }, scroll: [400], want: 400 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      open(c.cardHeight, c.place);
      const { card, task } = await drawnCard("running", [call("a", "shell", { command: "make" })]);
      for (const top of c.scroll) page.scrollTo({ top });
      // A step comes, 100 px tall.
      grow(100);
      card.redraw(task);
      assert.equal(page.scrollTop, c.want);
    });
  }
  await t.test("a card that left the page lets go of it", async () => {
    open(1000);
    const { card, task } = await drawnCard("running", [call("a", "shell", { command: "make" })]);
    assert.equal(scrollListeners.size, 1);
    card.el.isConnected = false;
    page.scrollTo({ top: 0 });
    assert.equal(scrollListeners.size, 0);
    // A run's page puts its card back after it showed the run's definition.
    card.el.isConnected = true;
    card.redraw(task);
    assert.equal(scrollListeners.size, 1);
  });
});
