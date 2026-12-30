import { plainText } from "./ansi.js";
import { h } from "./dom.js";
import { link } from "./ui/actions.js";

export const when = (at) => new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" });
export const whenExactly = (at) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
// clock is the time of day a moment was at, for a list of one day's.
export const clock = (at) => new Date(at).toLocaleTimeString(undefined, { timeStyle: "short" });
// calendarDay is a date of the browser's calendar as the API writes days, such as 2026-11-05, and dayLabel names one of
// those days as a chart does: Today when it is, else such as 5 Nov.
export const calendarDay = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
export function dayLabel(date) {
  if (date === calendarDay(new Date())) return "Today";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
export const shortSHA = (sha) => sha.slice(0, 7);
// commitLink is a commit's short SHA in running text, linking the commit's page through at.commit. It keeps the
// text's own type. Without at.commit, for a viewer who may not read the commit, it is the SHA alone.
export const commitLink = (at, sha) => at && at.commit
  ? link(shortSHA(sha), at.commit(sha), { inSentence: true, "data-nav": "", title: sha }) : shortSHA(sha);
export const subject = (message) => message.split("\n")[0] || "(no message)";
// who is a commit's author or committer by the name the commit gives, with the user behind them when they differ.
export const who = (person) => person.principal && person.principal.displayName !== person.name
  ? [person.name, " ", h("span", { class: "chip", title: "The user who holds " + person.email }, person.principal.displayName)] : person.name;

// size is a file's size as people read it.
export function size(bytes) {
  if (bytes < 1024) return bytes + " B";
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let n = bytes / 1024, u = 0;
  while (n >= 1024 && u < units.length - 1) { n /= 1024; u++; }
  return n.toFixed(n < 10 ? 1 : 0) + " " + units[u];
}
export const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
// andList joins names as a sentence lists them: "A", "A and B", "A, B and C". Clauses take a comma before their
// last too, with ", and " as last.
export const andList = (names, last = " and ") => names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + last + names[names.length - 1];
// andParts joins names as andList does, each a part of its own: a word, or a node such as a link.
export const andParts = (names) => names.flatMap((name, i) => (i ? [i === names.length - 1 ? " and " : ", ", name] : [name]));
// money is an amount of US dollars, as the API writes it, such as 1234.5, as a sum of money: $1,234.50.
export const money = (amount) => Number(amount).toLocaleString("en", { style: "currency", currency: "USD" });
// separated is parts that are there, each text or nodes (a Principal among words), with a dot between each two.
export const separated = (parts) => parts.filter((p) => p && (!Array.isArray(p) || p.length)).flatMap((p, i) => i ? [" · ", p] : [p]);

export const capitalized = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// since is how long ago a moment was, as a table's column says it: just now, 14 min ago, 2 h ago, yesterday, 3 days
// ago, 2 weeks ago, then its date.
export function since(at) {
  const minutes = Math.floor((Date.now() - new Date(at).getTime()) / 60000);
  const days = Math.floor(minutes / (24 * 60));
  if (minutes < 1) return "just now";
  if (minutes < 60) return minutes + " min ago";
  if (days < 1) return Math.floor(minutes / 60) + " h ago";
  if (days < 2) return "yesterday";
  if (days < 14) return days + " days ago";
  return days < 60 ? Math.floor(days / 7) + " weeks ago" : when(at);
}

// age is how old something is, as an Age column says it: just now, 14 min, 2 h, yesterday, then its date, as
// dated writes it.
export function age(at, dated = when) {
  const minutes = Math.floor((Date.now() - new Date(at).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return minutes + " min";
  if (minutes < 24 * 60) return Math.floor(minutes / 60) + " h";
  return minutes < 48 * 60 ? "yesterday" : dated(at);
}

// ago is how long ago a moment was, as a conversation says it: just now, 14 min ago, 2 h ago, yesterday, then its
// date, as dated writes it.
export const ago = (at, dated = when) => { const a = age(at, dated); return /\d (min|h)$/.test(a) ? a + " ago" : a; };

// fromNow is how long ago a moment was, as a sentence says it: just now, 14 minutes ago, 2 hours ago, yesterday, 3
// days ago, 2 weeks ago, then on its date.
export function fromNow(at) {
  const minutes = Math.floor((Date.now() - new Date(at).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return plural(minutes, "minute") + " ago";
  if (minutes < 24 * 60) return plural(Math.floor(minutes / 60), "hour") + " ago";
  if (minutes < 48 * 60) return "yesterday";
  if (minutes < 7 * 24 * 60) return Math.floor(minutes / (24 * 60)) + " days ago";
  return minutes < 30 * 24 * 60 ? plural(Math.floor(minutes / (7 * 24 * 60)), "week") + " ago" : "on " + when(at);
}

// isDay is whether a moment is on the day dayCount days from today, and monthDay is its date, such as Dec 26, with its year
// in another one.
const isDay = (at, dayCount, now) => new Date(at).toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayCount).toDateString();
export const monthDay = (at, now = new Date()) => new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(new Date(at).getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });

// dayName is a moment's day, as the heading over what happened on it says it: Today, Yesterday, or its date.
export const dayName = (at, now = new Date()) => (isDay(at, 0, now) ? "Today" : isDay(at, -1, now) ? "Yesterday" : monthDay(at, now));

// sinceWhen is a moment as a sentence says since when: 14:20 today, yesterday at 14:20, then Dec 26, and its year in
// another one. sinceDay says yesterday alone, where the time says nothing more.
export const sinceWhen = (at, now = new Date()) => (isDay(at, 0, now) ? clock(at) : isDay(at, -1, now) ? "yesterday at " + clock(at) : monthDay(at, now));
export const sinceDay = (at, now = new Date()) => (isDay(at, -1, now) ? "yesterday" : sinceWhen(at, now));
// atWhen is a moment as a sentence says when something happened: at 14:20 today, yesterday at 14:20, then on Dec 26. onDay
// says yesterday alone, as sinceDay does. nextTime is when something to come is: now once its time came, at 17:10, or at
// 03:10 tomorrow.
const preposition = (at, now) => (isDay(at, 0, now) ? "at " : isDay(at, -1, now) ? "" : "on ");
export const atWhen = (at, now = new Date()) => preposition(at, now) + sinceWhen(at, now);
export const onDay = (at, now = new Date()) => preposition(at, now) + sinceDay(at, now);
export const nextTime = (at, now = new Date()) => (new Date(at) <= now ? "now" : isDay(at, 1, now) ? "at " + clock(at) + " tomorrow" : onDay(at, now));

// cantStart is whether what x names, a run, a delivery, a delivery's root or an agent's task, has failed to start for
// ten minutes, or its pod has waited for the cluster that long: its start problem is stalled. Before that it says why it waits where
// its page says why it is queued, and no more.
export const cantStart = (x) => Boolean(x && x.startProblem && x.startProblem.stalled);

// shownTask is an agent's task t as the Console shows it: Queued until its agent takes its first step, though the API
// says it runs as soon as Cobranch has the cluster start its pod, which can take minutes. An agent took one once its
// transcript holds any, stepCount of them, or its model read anything. The API doesn't say what the model of another's
// private task read, nor its title, so that one shows as it stands.
export const shownTask = (t, stepCount = 0) => t.state === "running" && !stepCount && !t.inputTokens && t.title ? { ...t, state: "queued", startedAt: undefined } : t;

// roughly is a number of seconds as an estimate says it, in units' seconds, minutes and hours: to ten seconds under a
// minute, then to the minute, and to the hour from an hour and a half.
const roughly = (seconds, [second, minute, hour]) => (seconds < 55 ? Math.max(10, Math.round(seconds / 10) * 10) + second
  : seconds < 5400 ? Math.round(seconds / 60) + minute : Math.round(seconds / 3600) + hour);

// secondsLeft is how long what was queued at queuedAt, and began at beganAt if it did, has until it ends, if it goes
// as estimate says its job or target usually does: what is left of the usual wait, then the usual run. It is less
// than zero once it ran longer than usual, and null without an estimate.
export function secondsLeft(estimate, queuedAt, beganAt, now = Date.now()) {
  if (!estimate || estimate.runSeconds == null) return null;
  if (beganAt) return estimate.runSeconds - (now - Date.parse(beganAt)) / 1000;
  return Math.max(0, (estimate.waitSeconds || 0) - (now - Date.parse(queuedAt)) / 1000) + estimate.runSeconds;
}

// spelledUnits are the units of a time that a sentence says: 2 min 14 s.
export const spelledUnits = [" s", " min", " h"];

// timeLeft says secondsLeft in units: "about 3m left", and "over its usual 4m" once it ran longer than usual. It is
// null without an estimate.
export function timeLeft(estimate, queuedAt, beganAt, units, now = Date.now()) {
  const seconds = secondsLeft(estimate, queuedAt, beganAt, now);
  if (seconds === null) return null;
  return seconds >= 0 ? "about " + roughly(seconds, units) + " left" : "over its usual " + roughly(estimate.runSeconds, units);
}

// percentOf is how many of wholeCount partCount are, in whole percents. One that rounds up to all of them, while some
// are missing, says 99%.
export const percentOf = (partCount, wholeCount) => Math.min(Math.round(100 * partCount / wholeCount), partCount < wholeCount ? 99 : 100) + "%";

// successRates says how often a job's runs, or a target's deliveries, succeeded over each span of performance, of
// those that succeeded or failed: "Success rate: 96% of 50 runs in 7 days · 94% of 191 in 30 days · 91% of 563 in 90
// days". one and many name what it counts. It is null when none ended in any span.
export function successRates(performance, [one, many]) {
  const spans = (performance || []).map((p) => ({ days: p.days, endedCount: p.successCount + p.failureCount, successCount: p.successCount }));
  if (!spans.some((p) => p.endedCount)) return null;
  const counted = (p, i) => (!p.endedCount ? (i ? "none" : "no " + many) : percentOf(p.successCount, p.endedCount) + " of " + p.endedCount + (i ? "" : " " + (p.endedCount === 1 ? one : many)));
  return "Success rate: " + spans.map((p, i) => counted(p, i) + " in " + p.days + " days").join(" · ");
}

// doing is what delivery d's roots are doing while it renders, where it says so: publishing files, copying images.
export const doing = (d) => (d.state === "rendering" && d.reason ? plainText(d.reason) : "");

// doingOrState is what a running delivery's rows say of it: what its roots are doing, or its state.
export const doingOrState = (d) => doing(d) || d.state;

// cantStartText is what a warning notice says of a start problem p, at now, and startProblemText why, under words that
// already say that it can't start: the step that failed, in Cobranch's words, how often it was tried since when, and when
// it is tried next; or, of a pod the cluster hasn't started, which nothing tries again (no attempts), since when it waits
// and when it fails if it still does.
export const cantStartText = (p, now) => "Can't start yet: " + startProblemText(p, now);
export function startProblemText(p, now = Date.now()) {
  const since = new Date(p.since);
  const sameDay = since.toDateString() === new Date(now).toDateString();
  const from = sameDay ? since.toLocaleTimeString(undefined, { timeStyle: "short" }) : whenExactly(p.since);
  const minutes = Math.ceil((new Date(p.retryAt).getTime() - now) / 60000);
  if (!p.attemptCount) {
    const end = minutes < 1 ? "now" : minutes === 1 ? "in a minute" : minutes < 120 ? "in " + minutes + " minutes" : "in " + Math.floor(minutes / 60) + " hours";
    return p.reason + ". Its pod has waited since " + from + ", and it fails " + end + " if its pod still waits.";
  }
  const next = minutes < 1 ? "now" : minutes === 1 ? "in a minute" : minutes < 60 ? "in " + minutes + " minutes" : "in an hour";
  return p.reason + ". It was tried " + plural(p.attemptCount, "time") + " since " + from + ", and is tried again " + next + ".";
}
