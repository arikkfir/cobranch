// logview.js draws a log on the page of what wrote it, a run's step (lib/run.js) or a delivery's root
// (lib/delivery.js): the header of its card, its lines when it was read whole, and the lines a stream adds to it while it
// is still written. A run's lines say how long after their step started each was logged, a delivery's their numbers.

import { ansiLines, ansiReader } from "./ansi.js";
import { whenExactly } from "./format.js";
import { newLines } from "./livelog.js";
import { readsEnd } from "./place.js";
import { showEnd } from "./scroll.js";
import { ghostButton } from "./ui/actions.js";
import { logBlock, logLine, relabelLog } from "./ui/code.js";
import { cardHeader } from "./ui/containers.js";
import { statusWord } from "./ui/status.js";

// logHeader is the header of a log's card: the name of what wrote it, meta, Live while it is written, and Raw, which
// opens it as text at rawURL, unless that is null, as while it has no text.
export const logHeader = (name, meta, live, rawURL) => cardHeader({ title: name, meta, actions: [live ? statusWord("info", "activity", "Live") : null,
  rawURL ? ghostButton("Raw", { size: "xs", href: rawURL, target: "_blank", rel: "noopener", title: "Open " + name + "'s log as text" }) : null] });

// textLines are the lines of a log's text, each as the runs its ANSI codes style.
const textLines = (text) => ansiLines(text.replace(/\n$/, ""));

// numberedLog is the block of a log's text, its lines numbered.
export const numberedLog = (text) => logBlock(textLines(text).map((runs, i) => logLine(i + 1, runs)));

// timedLog is the block of a log's text, each line with how long after startedAt it was logged, of times, which has a
// time for each line: m:ss, or h:mm:ss for every line of a log that runs past an hour. The first line's time stands in
// for a startedAt that isn't known. A log kept before logs kept their times has none, and its lines say none.
export function timedLog(text, times = [], startedAt) {
  const seconds = secondsAfter(startedAt || times[0], times);
  const hours = seconds.some(isPastHour);
  return logBlock(textLines(text).map((runs, i) => (i < times.length ? timedLine(runs, times[i], seconds[i], hours) : logLine("", runs))));
}

// streamedLog is an empty log for a stream to fill (addLogLines): its block (el), how many lines it holds (count), and
// what reads the next ones in the colours the last left. For lines that say their times, it keeps the time they count
// from (startedAt), each one's seconds since, and whether they read as h:mm:ss (hours).
export const streamedLog = () => ({ el: logBlock(), count: 0, read: ansiReader(), startedAt: null, seconds: [], hours: false });

// addLogLines adds the lines of batch, a stream's lines event, that log lacks to its end, and draws none of the others
// again. A batch with times has its lines say how long after startedAt they were logged, as timedLog's do, and one
// without them their numbers. A reader at the page's end stays there, and one who scrolled up stays where they are.
export function addLogLines(log, batch, startedAt) {
  const { texts, times } = newLines(log.count, batch);
  if (!texts.length) return;
  const atEnd = log.el.isConnected && readsEnd();
  // A log without lines may hold a note that says so.
  if (!log.count) log.el.replaceChildren();
  const firstNumber = log.count + 1;
  const lineOf = times.length ? timedLines(log, times, startedAt) : (runs, i) => logLine(firstNumber + i, runs);
  log.el.append(...log.read(texts.join("\n")).map(lineOf));
  log.count += texts.length;
  if (atEnd) showEnd();
}

// timedLines answers what draws the i-th of the lines that log takes in, logged at times. The times log already says all
// turn to h:mm:ss once one of these comes an hour after startedAt.
function timedLines(log, times, startedAt) {
  log.startedAt ??= startedAt || times[0];
  const seconds = secondsAfter(log.startedAt, times);
  if (!log.hours && seconds.some(isPastHour)) {
    log.hours = true;
    relabelLog(log.el, log.seconds.map((n) => clock(n, true)));
  }
  log.seconds.push(...seconds);
  return (runs, i) => timedLine(runs, times[i], seconds[i], log.hours);
}

// timedLine is a line that says how many seconds after its log's start it was logged, at time.
const timedLine = (runs, time, seconds, hours) => logLine(clock(seconds, hours), runs, whenExactly(time));

// secondsAfter is how many whole seconds after startedAt each of times is: none for one before it.
const secondsAfter = (startedAt, times) => times.map((time) => Math.max(0, Math.floor((new Date(time) - new Date(startedAt)) / 1000)));

const isPastHour = (seconds) => seconds >= 3600;

// clock is a number of seconds as a line says it: m:ss, or h:mm:ss.
function clock(n, hours) {
  const two = (k) => String(k).padStart(2, "0");
  return hours ? Math.floor(n / 3600) + ":" + two(Math.floor(n / 60) % 60) + ":" + two(n % 60) : Math.floor(n / 60) + ":" + two(n % 60);
}
