// A log that someone reads, such as a run's step's (lib/run.js), in its Log card: the name of what wrote it and how that
// went, over the log (lib/logview.js), with what finds words in it, what has its lines say when each was logged, and what
// opens all of it as text.

import { keptChoice } from "./choice.js";
import { h } from "./dom.js";
import { linesHolding, showTimes } from "./logview.js";
import { reveal } from "./scroll.js";
import { ghostButton, iconButton } from "./ui/actions.js";
import { findLine, logBlock, logCard, logFind, logNote } from "./ui/code.js";
import { statusWord } from "./ui/status.js";

// showsTimes is this browser's choice of what the lines of logs are labelled with: their times, or their numbers.
export const showsTimes = keptChoice("cobranch.log.labels", "times", "numbers");

// lastSought is what was last looked for in a log, and in which one, by its rawURL: its card finds it again when its page is
// drawn again, as once the run that wrote it ends.
let lastSought = { rawURL: null, words: "" };

// logReader is the card of log, which name wrote, or of no log. rawURL opens it as text. It answers the card (el) and say, which
// says how what wrote it went (meta), whether it is still written (live) and, while the log has no line, why (note): as
// the card is drawn, and again as that changes. What its reader looks for stays, and new lines are looked through too.
export function logReader({ name, log, rawURL }) {
  const meta = h("span"), live = statusWord("info", "activity", "Live"), body = h("div");
  if (log && log.timed !== showsTimes.on()) showTimes(log, showsTimes.on());
  const find = finder(log, rawURL);
  const times = ghostButton("Times", { size: "s", title: "Say how long after the step started each line was logged", "aria-pressed": String(showsTimes.on()), onclick: () => {
    showsTimes.set(!showsTimes.on());
    times.setAttribute("aria-pressed", String(showsTimes.on()));
    showTimes(log, showsTimes.on());
  } });
  const whole = ghostButton("Whole log", { size: "s", glyph: "external-link", href: rawURL, target: "_blank", rel: "noopener", title: "Open " + name + "'s log as text" });
  const say = (now) => {
    const lineCount = log ? log.count : 0;
    meta.textContent = now.meta;
    live.hidden = !now.live;
    for (const el of [find, whole]) el.hidden = !lineCount;
    times.hidden = !(log && log.times.length);
    if (lineCount) { if (log.el.parentElement !== body) body.replaceChildren(log.el); } else body.replaceChildren(logBlock(logNote(now.note)));
  };
  return { el: logCard(name, meta, [live, find, times, whole], body), say };
}

// finder is what finds words in log, which rawURL opens, and says how many of its lines hold them: Enter and the arrows go
// from one to the next, and Shift and Enter back.
function finder(log, rawURL) {
  let words = log && lastSought.rawURL === rawURL ? lastSought.words : "", rows = [], at = 0;
  const count = h("span");
  // look finds the lines that hold words now, and shows the i-th of them as the one that its reader is at, past the last the
  // first.
  const look = (i) => {
    rows.forEach((row) => findLine(row, false));
    rows = words ? linesHolding(log, words) : [];
    at = rows.length ? (i + rows.length) % rows.length : 0;
    rows.forEach((row, n) => findLine(row, true, n === at));
    count.textContent = !words ? "" : rows.length ? at + 1 + " of " + rows.length : "None";
    for (const arrow of arrows) arrow.hidden = rows.length < 2;
  };
  const go = (i) => {
    look(i);
    if (rows.length) reveal(rows[at], "center");
  };
  const arrows = [iconButton("chevron-up", "The line found before", { hidden: true, onclick: () => go(at - 1) }), iconButton("chevron-down", "The next line found", { hidden: true, onclick: () => go(at + 1) })];
  const find = logFind(count, arrows, (typed) => {
    if (typed === words) return;
    words = typed;
    lastSought = { rawURL, words };
    go(0);
  }, { value: words, onkeydown: (e) => {
    if (e.key !== "Enter" || !words) return;
    e.preventDefault();
    go(at + (e.shiftKey ? -1 : 1));
  } });
  if (log) log.added = () => { if (words) look(at); };
  if (words) look(0);
  return find;
}
