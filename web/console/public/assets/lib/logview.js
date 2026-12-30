// logview.js draws a log on the page of what wrote it, a run's step (lib/run.js) or a delivery's root
// (lib/delivery.js): the header of its card, its lines when it was read whole, and the lines a stream adds to it while it
// is still written. Its lines are numbered, or say how long after their step started each was logged.

import { ansiReader } from "./ansi.js";
import { whenExactly } from "./format.js";
import { newLines } from "./livelog.js";
import { readsEnd } from "./place.js";
import { showEnd } from "./scroll.js";
import { ghostButton } from "./ui/actions.js";
import { logBlock, logFold, logLine, relabelLine } from "./ui/code.js";
import { cardHeader } from "./ui/containers.js";
import { statusWord } from "./ui/status.js";

// logHeader is the header of a log's card: the name of what wrote it, meta, Live while it is written, and Raw, which
// opens it as text at rawURL, unless that is null, as while it has no text.
export const logHeader = (name, meta, live, rawURL) => cardHeader({ title: name, meta, actions: [live ? statusWord("info", "activity", "Live") : null,
  rawURL ? ghostButton("Raw", { size: "xs", href: rawURL, target: "_blank", rel: "noopener", title: "Open " + name + "'s log as text" }) : null] });

// streamedLog is an empty log for a stream to fill (addLogLines): its block (el), its lines' rows (rows), those read and not
// drawn yet (folded, wholeLog), how many lines it holds (count), and what reads the next ones in the colours the last left.
// Its lines are labelled with their numbers, or while timed with how long after startedAt each was logged, where they say
// their times: it keeps those (times), each one's seconds since, and whether they read as h:mm:ss (hours). added hears of
// lines that came, for whoever looks for words in it.
export const streamedLog = (timed = false) => ({ el: logBlock(), rows: [], folded: [], count: 0, read: ansiReader(), timed, startedAt: null, times: [], seconds: [], hours: false, added: null });

// wholeLog is the log of a text read whole, with times, which has a time for each line, but for a log kept before logs kept
// them. The first line's time stands in for a startedAt that isn't known. One of more than twice shownCount lines shows its
// last shownCount, under a row that shows the lines before them.
export function wholeLog(text, times = [], { startedAt, timed, shownCount = Infinity } = {}) {
  const log = streamedLog(timed), lines = log.read(text.replace(/\n$/, ""));
  keepTimes(log, times, startedAt);
  log.count = lines.length;
  const foldedCount = lines.length > 2 * shownCount ? lines.length - shownCount : 0;
  log.folded = lines.slice(0, foldedCount);
  log.rows = lines.slice(foldedCount).map((runs, i) => rowOf(log, runs, foldedCount + i));
  log.el.append(...(foldedCount ? [logFold("Show the " + foldedCount.toLocaleString() + " lines before these", () => unfoldLog(log))] : []), ...log.rows);
  return log;
}

// numberedLog is the block of a log's text, its lines numbered.
export const numberedLog = (text) => wholeLog(text).el;

// addLogLines adds the lines of batch, a stream's lines event, that log lacks to its end, and draws none of the others
// again. A reader at the page's end stays there, and one who scrolled up stays where they are.
export function addLogLines(log, batch, startedAt) {
  const { texts, times } = newLines(log.count, batch);
  if (!texts.length) return;
  const atEnd = log.el.isConnected && readsEnd();
  // A log without lines may hold a note that says so.
  if (!log.count) log.el.replaceChildren();
  keepTimes(log, times, startedAt);
  const rows = log.read(texts.join("\n")).map((runs, i) => rowOf(log, runs, log.count + i));
  log.rows = log.rows.concat(rows);
  log.count += texts.length;
  log.el.append(...rows);
  if (atEnd) showEnd();
  log.added?.();
}

// unfoldLog draws the lines of log that it leaves out, in place of the row that says so.
export function unfoldLog(log) {
  if (!log.folded.length) return;
  const rows = log.folded.map((runs, i) => rowOf(log, runs, i));
  log.folded = [];
  log.rows = rows.concat(log.rows);
  log.el.firstChild.replaceWith(...rows);
}

// showTimes has log's lines say when each was logged, or their numbers.
export function showTimes(log, timed) {
  log.timed = timed;
  relabel(log);
}
const relabel = (log) => log.rows.forEach((row, i) => relabelLine(row, labelOf(log, log.folded.length + i)));

// linesHolding are the rows of log's lines that hold words, whatever their case. It draws the lines that log leaves out only
// once one of them does.
export function linesHolding(log, words) {
  const sought = words.toLowerCase(), holds = (text) => text.toLowerCase().includes(sought);
  if (log.folded.some((runs) => holds(runs.map(({ text }) => text).join("")))) unfoldLog(log);
  return log.rows.filter((row) => holds(row.lastElementChild.textContent));
}

// keepTimes adds times to those that log keeps of its lines. The times that its lines say already all turn to h:mm:ss once
// one of these comes an hour after startedAt.
function keepTimes(log, times, startedAt) {
  log.startedAt ??= startedAt || times[0] || null;
  const seconds = secondsAfter(log.startedAt, times), turns = !log.hours && seconds.some(isPastHour);
  log.times = log.times.concat(times);
  log.seconds = log.seconds.concat(seconds);
  if (!turns) return;
  log.hours = true;
  if (log.timed) relabel(log);
}

// rowOf is the row of log's i-th line, of runs of text, and labelOf what it is labelled with: how long after its log's start
// it was logged, or its number. A log of which no line says its time has numbers alone, and in one that has some, a line
// without one says none.
const rowOf = (log, runs, i) => logLine(labelOf(log, i), runs, log.times[i] ? whenExactly(log.times[i]) : undefined);
const labelOf = (log, i) => (!log.timed || !log.seconds.length ? i + 1 : i < log.seconds.length ? clock(log.seconds[i], log.hours) : "");

// secondsAfter is how many whole seconds after startedAt each of times is: none for one before it.
const secondsAfter = (startedAt, times) => times.map((time) => Math.max(0, Math.floor((new Date(time) - new Date(startedAt)) / 1000)));

const isPastHour = (seconds) => seconds >= 3600;

// clock is a number of seconds as a line says it: m:ss, or h:mm:ss.
function clock(n, hours) {
  const two = (k) => String(k).padStart(2, "0");
  return hours ? Math.floor(n / 3600) + ":" + two(Math.floor(n / 60) % 60) + ":" + two(n % 60) : Math.floor(n / 60) + ":" + two(n % 60);
}
