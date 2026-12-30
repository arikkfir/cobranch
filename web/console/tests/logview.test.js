// Tests of lib/logview.js, which draws a log on a run's and on a delivery's page: what each line is labelled with, which lines
// show at first, and that a log a stream filled reads as it does once the page reads it whole. How it keeps its reader's place is in
// tests/followlog.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { ScrolledPage } from "./support/scrolledpage.js";

new ScrolledPage();
Object.assign(globalThis, { window: globalThis, location: { search: "" }, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} } });
const { addLogLines, logHeader, numberedLog, showTimes, streamedLog, unfoldLog, wholeLog, linesHolding } = await import("../public/assets/lib/logview.js");

// linesOf is what each line of a log's block says: its label, its text, and the classes of the text's coloured parts.
const linesOf = (el) => el.querySelectorAll(".log-line").map((line) => {
  const [label, text] = line.children;
  return [label.textContent, text.textContent, ...text.querySelectorAll("span").map((run) => run.className)];
});

const startedAt = "2026-12-28T10:00:00Z";
// after is the time so many seconds after startedAt.
const after = (seconds) => new Date(Date.parse(startedAt) + seconds * 1000).toISOString();

test("a run's log says when each line was logged", async (t) => {
  const cases = [
    { name: "since its step started", text: "a\nb\n", times: [after(5), after(65)], startedAt, want: [["0:05", "a"], ["1:05", "b"]] },
    { name: "none before it started", text: "a\n", times: [after(-3)], startedAt, want: [["0:00", "a"]] },
    { name: "since its first line, without a start", text: "a\nb\n", times: [after(5), after(65)], want: [["0:00", "a"], ["1:00", "b"]] },
    { name: "in hours, every one, once a line comes an hour in", text: "a\nb\n", times: [after(5), after(3600)], startedAt, want: [["0:00:05", "a"], ["1:00:00", "b"]] },
    { name: "and its number in a log kept before logs kept their times", text: "a\nb", startedAt, want: [["1", "a"], ["2", "b"]] },
    { name: "and nothing for a line without one", text: "a\nb\n", times: [after(5)], startedAt, want: [["0:05", "a"], ["", "b"]] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(linesOf(wholeLog(c.text, c.times, { startedAt: c.startedAt, timed: true }).el), c.want));
});

test("a delivery's log numbers its lines", () => assert.deepEqual(linesOf(numberedLog("a\n\nb\n")), [["1", "a"], ["2", ""], ["3", "b"]]));

test("a log a stream filled reads as the whole log does", async (t) => {
  // A line's red reaches the next line, which another batch brings.
  const lines = ["\x1b[31mfirst", "second\x1b[0m", "third"], times = [after(1), after(59 * 60), after(2 * 3600)];
  // Each batch names its first line's number and how many lines it brings; the second repeats one.
  const batches = [[1, 1], [1, 2], [3, 1]];
  const filled = (timed) => {
    const log = streamedLog(timed);
    for (const [fromLine, lineCount] of batches) {
      const part = (all) => all.slice(fromLine - 1, fromLine - 1 + lineCount);
      addLogLines(log, { fromLine, lines: part(lines), ...(timed ? { times: part(times) } : {}) }, startedAt);
    }
    return linesOf(log.el);
  };
  await t.test("with times", () => assert.deepEqual(filled(true), linesOf(wholeLog(lines.join("\n"), times, { startedAt, timed: true }).el)));
  await t.test("with numbers", () => assert.deepEqual(filled(false), linesOf(numberedLog(lines.join("\n")))));
});

test("a log's lines turn from their numbers to their times, and back", () => {
  const log = wholeLog("a\nb\n", [after(5), after(3600)], { startedAt });
  assert.deepEqual(linesOf(log.el), [["1", "a"], ["2", "b"]]);
  showTimes(log, true);
  assert.deepEqual(linesOf(log.el), [["0:00:05", "a"], ["1:00:00", "b"]]);
  showTimes(log, false);
  addLogLines(log, { fromLine: 3, lines: ["c"], times: [after(3601)] }, startedAt);
  assert.deepEqual(linesOf(log.el), [["1", "a"], ["2", "b"], ["3", "c"]]);
});

test("a log that shows its last lines", async (t) => {
  const text = Array.from({ length: 9 }, (_, i) => "line " + (i + 1)).join("\n") + "\n";
  const cases = [
    { name: "leaves the others out, and says how many", shownCount: 4, fold: "Show the 5 lines before these", want: ["6", "7", "8", "9"] },
    { name: "shows them all when it would leave out no more than it shows", shownCount: 5, want: ["1", "2", "3", "4", "5", "6", "7", "8", "9"] },
  ];
  for (const { name, shownCount, fold, want } of cases) {
    await t.test(name, () => {
      const log = wholeLog(text, [], { shownCount });
      assert.equal(log.el.querySelector(".log-fold")?.textContent, fold);
      assert.deepEqual(linesOf(log.el).map(([label]) => label), want);
    });
  }
  // shows are the ways to have the others drawn.
  const shows = { "the row's press": (log) => log.el.querySelector(".log-fold").click(), "a search that one of them answers": (log) => linesHolding(log, "LINE 1"), "whoever draws them": unfoldLog };
  for (const [name, show] of Object.entries(shows)) {
    await t.test(name + " draws the others in their place", () => {
      const log = wholeLog(text, [], { shownCount: 4 });
      show(log);
      assert.equal(log.el.querySelector(".log-fold"), null);
      assert.deepEqual(linesOf(log.el), Array.from({ length: 9 }, (_, i) => [String(i + 1), "line " + (i + 1)]));
      assert.equal(log.rows.length, log.count);
    });
  }
  await t.test("a search that none of them answers leaves them out", () => {
    for (const { words, want } of [{ words: "zzz", want: [] }, { words: "line 7", want: ["7"] }]) {
      const log = wholeLog(text, [], { shownCount: 4 });
      assert.deepEqual(linesHolding(log, words).map((row) => row.querySelector(".log-label").textContent), want, words);
      assert.equal(log.el.querySelector(".log-fold").textContent, "Show the 5 lines before these");
    }
  });
});

test("a log's header", async (t) => {
  const cases = [
    { name: "of a log that is written, without text yet", header: logHeader("test", "12 s", true, null), says: "Live", raw: null },
    { name: "of a log that ended", header: logHeader("test", "12 s", false, "/raw"), says: undefined, raw: "/raw" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      assert.equal(c.header.querySelector(".status-word")?.textContent, c.says);
      assert.equal(c.header.querySelector("a")?.getAttribute("href") ?? null, c.raw);
    });
  }
});
