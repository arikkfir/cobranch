// Tests of the card of a log that someone reads (lib/logreader.js): what it says of the log, how it finds words in it, and
// what its lines are labelled with. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";

const { logReader, showsTimes } = await import("../public/assets/lib/logreader.js");
const { addLogLines, streamedLog, wholeLog } = await import("../public/assets/lib/logview.js");

const startedAt = "2026-12-21T09:00:00Z";
const timed = (lines) => wholeLog(lines.join("\n"), lines.map((_, i) => new Date(Date.parse(startedAt) + i * 1000).toISOString()), { startedAt });
// reader is the card of a log of lines, or of log, under an address of its own.
let count = 0;
function reader(lines, { log = timed(lines), rawURL = "/raw/" + ++count } = {}) {
  const { el, say } = logReader({ name: "test", log, rawURL });
  say({ meta: "Ran for 5 s", live: false, note: "It logged nothing." });
  const input = el.querySelector("input");
  return { el, say, log, rawURL,
    type: (words) => { input.value = words; input.dispatchEvent({ type: "input" }); },
    press: (key, shiftKey = false) => input.dispatchEvent({ type: "keydown", key, shiftKey, preventDefault() {} }),
    // stands is how many lines are said to be found, which show as found, and which its reader is at.
    stands: () => [el.querySelector(".log-find-count").textContent, el.querySelectorAll(".log-line-found").map((line) => line.querySelector(".log-text").textContent), el.querySelector(".log-line[aria-current=true]")?.querySelector(".log-text").textContent],
  };
}
const shownTools = (el) => el.querySelector(".log-card-tools").children.filter((tool) => !tool.hidden).map((tool) => (tool.className.includes("log-find") ? "Find" : tool.textContent));

test("a log's card says how what wrote it went, and offers what its log has", async (t) => {
  const cases = [
    { name: "a log", lines: ["a", "b"], tools: ["Find", "Times", "Whole log"], text: ["a", "b"] },
    { name: "a log kept without times", log: wholeLog("a\nb"), tools: ["Find", "Whole log"], text: ["a", "b"] },
    { name: "no log", log: null, tools: [], note: "It logged nothing." },
  ];
  for (const { name, lines, log, tools, text = [], note } of cases) {
    await t.test(name, () => {
      const { el } = reader(lines, log === undefined ? {} : { log });
      assert.deepEqual([el.querySelector("h2").textContent, el.querySelector(".log-card-words").textContent], ["test", "Ran for 5 s"]);
      assert.deepEqual([shownTools(el), el.querySelectorAll(".log-text").map((one) => one.textContent), el.querySelector(".log-note")?.textContent], [tools, text, note]);
    });
  }
  await t.test("one that is still written", () => {
    const { el, say, log } = reader(null, { log: streamedLog() });
    say({ meta: "Running for 2 s", live: true, note: "Nothing logged yet." });
    assert.deepEqual([shownTools(el), el.querySelector(".log-note").textContent], [["Live"], "Nothing logged yet."]);
    addLogLines(log, { fromLine: 1, lines: ["a"], times: [startedAt] }, startedAt);
    say({ meta: "Running for 3 s", live: true, note: "Nothing logged yet." });
    assert.deepEqual([shownTools(el), el.querySelector(".log-note")], [["Live", "Find", "Times", "Whole log"], null]);
  });
});

test("words are found in a log", async (t) => {
  await t.test("one after another, round and back", () => {
    const { type, press, stands } = reader(["ok a", "FAIL b", "ok c", "fail d", "Fail e"]);
    type("fail");
    assert.deepEqual(stands(), ["1 of 3", ["FAIL b", "fail d", "Fail e"], "FAIL b"]);
    press("Enter");
    assert.deepEqual([stands()[0], stands()[2]], ["2 of 3", "fail d"]);
    press("Enter");
    press("Enter");
    assert.deepEqual([stands()[0], stands()[2]], ["1 of 3", "FAIL b"], "past the last comes the first");
    press("Enter", true);
    assert.deepEqual([stands()[0], stands()[2]], ["3 of 3", "Fail e"], "and back from the first, the last");
    type("panic");
    assert.deepEqual(stands(), ["None", [], undefined]);
    type("");
    assert.deepEqual(stands(), ["", [], undefined]);
  });
  await t.test("the arrows show once there is more than one, and go between them", () => {
    const { el, type, stands } = reader(["one", "two", "two"]), arrows = el.querySelectorAll(".log-find > .icon-button");
    type("one");
    assert.deepEqual(arrows.map((arrow) => Boolean(arrow.hidden)), [true, true]);
    type("two");
    assert.deepEqual(arrows.map((arrow) => Boolean(arrow.hidden)), [false, false]);
    arrows[1].dispatchEvent({ type: "click" });
    assert.equal(stands()[0], "2 of 2");
    arrows[0].dispatchEvent({ type: "click" });
    assert.equal(stands()[0], "1 of 2");
  });
  await t.test("those that come later too, and its reader stays where they are", () => {
    const { type, press, stands, log } = reader(["a", "a"]);
    type("a");
    press("Enter");
    addLogLines(log, { fromLine: 3, lines: ["b", "a"], times: [startedAt, startedAt] }, startedAt);
    assert.deepEqual([stands()[0], stands()[1].length], ["2 of 3", 3]);
  });
  await t.test("again once its page is drawn again, and not in another log", () => {
    const { type, rawURL } = reader(["a", "b"]);
    type("b");
    assert.equal(reader(["a", "b", "b"], { rawURL }).stands()[0], "1 of 2");
    assert.equal(reader(["b"]).stands()[0], "");
  });
});

test("a log's lines are numbered, or say when each was logged, as this browser chose last", () => {
  const { el } = reader(["a", "b"]), labels = (card) => card.querySelectorAll(".log-label").map((label) => label.textContent);
  const times = el.querySelectorAll(".log-card-tools > .button").find((one) => one.textContent === "Times");
  assert.deepEqual([labels(el), times.getAttribute("aria-pressed")], [["1", "2"], "false"]);
  times.dispatchEvent({ type: "click" });
  assert.deepEqual([labels(el), times.getAttribute("aria-pressed"), showsTimes.on()], [["0:00", "0:01"], "true", true]);
  assert.deepEqual(labels(reader(["c"]).el), ["0:00"], "the next log too");
  times.dispatchEvent({ type: "click" });
  assert.deepEqual([labels(el), showsTimes.on()], [["1", "2"], false]);
});
