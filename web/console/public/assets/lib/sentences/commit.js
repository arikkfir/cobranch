// What a commit's page says (pages/repo/commit.js): what it opens with, how far the commit got, as the stops of a Line of
// stops, its message, who is behind it, and what stands around it.

import { andList, atWhen, capitalized, fromNow, sinceWhen, whenExactly } from "../format.js";
import { latestReviews } from "../reviewerdata.js";
import { closed, summaryOf } from "./files.js";

// coAuthor is a Co-authored-by trailer: Who says whom it names, so the message leaves it out.
const coAuthor = /^co-authored-by:\s*(.*?)\s*(?:<([^>]*)>)?\s*$/i;

// nameOf is who a commit names, an author or a committer: the user behind them, or else the name that the commit gives.
export const nameOf = (person) => person.principal?.displayName ?? person.name;

// isMain says whether b, the branch that brought a commit, is main, where the commit then came straight.
export const isMain = (b) => b?.name === "main";

// branchOf is the branch that a commit came to main with, or while main doesn't hold it, the one it was pushed to first, live
// or archived; none for a commit pushed to main itself, or with a tag alone, or where the API doesn't tell which brought it.
export const branchOf = ({ landing, branch }) => (landing ? landing.branch : isMain(branch) ? undefined : branch);

// pushedTo are the names of the branches that push moved. A server of the release before, mid-upgrade, may name none.
const pushedTo = (push) => push.branches ?? [];

// isPushedToMain says whether a commit came to main by a push to main itself, which merged no branch: a merge asked of
// Cobranch pushes its merge commit to main too, through the API.
const isPushedToMain = ({ branch, push }) => push.transport !== "api" && (isMain(branch) || pushedTo(push).includes("main"));

// commitOpening is what commit c's page opens with: what c does, by its own title, then who wrote it and when, up to
// whether main holds it, which the page says after it: "and it is in main.", or "isn't", with yet while its branch may
// still merge.
export function commitOpening(c) {
  const title = c.message.split("\n")[0].trim(), isOnItsWay = branchOf(c)?.archived === false;
  return { lead: title ? closed(capitalized(summaryOf(c))) : "A commit without a message.",
    rest: nameOf(c.author) + " wrote it " + fromNow(c.author.at) + ", and it " + (c.landing ? "is in " : "isn’t in "), end: !c.landing && isOnItsWay ? " yet." : "." };
}

// spanWords are a number of seconds, as a sentence says how long something took: 40 s, 4 min, 1 h 20 min.
function spanWords(seconds) {
  if (Math.round(seconds) < 60) return Math.max(1, Math.round(seconds)) + " s";
  const minutes = Math.round(seconds / 60), hours = Math.floor(minutes / 60);
  return [hours ? hours + " h" : null, minutes % 60 || !hours ? (minutes % 60) + " min" : null].filter(Boolean).join(" ");
}

// checkedStop is how the annotations on a commit stand: those that passed, of all of them, and in how long, from the first
// that began to the last that ended.
function checkedStop({ annotations }) {
  if (!annotations.length) return { state: "next", glyph: "minus", note: "No checks" };
  const count = (status) => annotations.filter((a) => a.status === status).length, allCount = annotations.length;
  const failedCount = count("failed"), runningCount = count("in_progress"), pendingCount = count("pending"), passed = count("successful") + " of " + allCount + " passed";
  if (failedCount) return { state: "failed", note: failedCount + " of " + allCount + " failed" };
  if (runningCount) return { state: "now", note: passed + ", " + runningCount + (runningCount === 1 ? " is running" : " are running") };
  if (pendingCount) return { state: "now", glyph: "clock", note: passed + ", " + pendingCount + (pendingCount === 1 ? " is waiting" : " are waiting") };
  const times = (key) => annotations.map((a) => Date.parse(a[key])).filter((time) => !Number.isNaN(time));
  const seconds = (Math.max(...times("completedAt")) - Math.min(...times("startedAt"))) / 1000;
  return { state: "done", note: passed + (seconds >= 0 ? " in " + spanWords(seconds) : "") };
}

// namesOf names the people and the agents behind reviews, the first two and a count of the rest.
export function namesOf(reviewers) {
  const names = reviewers.map((r) => r?.displayName ?? "Someone since gone");
  return names.length > 3 ? names.slice(0, 2).join(", ") + " and " + (names.length - 2) + " others" : andList(names);
}

// reviewedStop is what each reviewer's latest review of a commit says, or, of one nobody reviewed by itself, who approved
// the head of the branch it came to main with. Changes asked for wait for someone only while its branch may still merge.
function reviewedStop({ reviews, landing, branch }) {
  const latest = latestReviews(reviews), by = (state) => latest.filter((r) => r.state === state).map((r) => r.reviewer);
  const asked = by("changes_requested"), approved = by("approved");
  if (asked.length) return { ...(landing || !branch || branch.archived ? { state: "done" } : { state: "needs-you", says: "Waits for changes" }), glyph: "eye", note: namesOf(asked) + " asked for changes" };
  if (approved.length) return { state: "done", glyph: "eye", note: namesOf(approved) + " approved it" };
  if (latest.length) return { state: "done", glyph: "eye", note: namesOf(latest.map((r) => r.reviewer)) + " commented on it" };
  if (landing?.approvals.length) return { state: "done", glyph: "eye", note: namesOf(landing.approvals.map(({ by: approver }) => approver)) + " approved " + (landing.branch ? "#" + landing.branch.number : "it") };
  return { state: "next", note: "Nobody reviewed it" };
}

// landedStop is how a commit came to main, and since when it is live, or why it didn't. isBranchMerged is whether its
// branch, archived, merged, undefined where that isn't known.
function landedStop(c, isBranchMerged, now) {
  const { landing, branch } = c;
  if (landing) {
    const how = landing.branch ? "Merged with #" + landing.branch.number : isPushedToMain(c) ? "Pushed" : "Merged";
    return { state: landing.liveSince ? "live" : "done", glyph: "git-merge", note: how + " " + atWhen(landing.at, now) + (landing.liveSince ? ", live since " + sinceWhen(landing.liveSince, now) : "") };
  }
  if (!branch || isMain(branch)) return { state: "next", note: "Not in main" };
  if (!branch.archived) return { state: "next", note: "#" + branch.number + " isn’t merged yet" };
  return { state: "next", glyph: "minus", note: "#" + branch.number + (isBranchMerged === undefined ? " is archived" : isBranchMerged ? " merged without it" : " was archived without a merge") };
}

// commitStops are the stops of commit c, from who wrote it to main, each as lineOfStops (lib/ui/data.js) takes one.
export function commitStops(c, { isBranchMerged, now = new Date() } = {}) {
  const { author, push, branch } = c, to = branch ? (isMain(branch) ? "main" : "#" + branch.number) : pushedTo(push)[0];
  return [{ word: "Written", state: "done", glyph: "git-commit-horizontal", note: "By " + nameOf(author) + ", " + atWhen(author.at, now) },
    { word: "Pushed", state: "done", glyph: "send", note: (to ? "To " + to + " " : "With no branch, ") + atWhen(push.at, now) },
    { word: "Checked", ...checkedStop(c) }, { word: "Reviewed", ...reviewedStop(c) }, { word: "In main", ...landedStop(c, isBranchMerged, now) }];
}

// wrappedLength is how long a line of a message is at least that its writer broke for its width alone.
const wrappedLength = 50;
// ownLine is a line that starts one of its own: an item of a list, a quote, a trailer, or code, by its indent.
const ownLine = /^(\s*([-*•>]|\d+[.)])\s|[A-Z][A-Za-z]*(-[A-Za-z]+)*: |\s{4}|\s*$)/;

// messageOf is commit c's message as its page shows it: its title, and its body, without the co-authors it names, each
// paragraph on one line where its writer broke it for its width, so that the page breaks it for its own.
export function messageOf({ message }) {
  const [title, ...rest] = message.split("\n"), lines = [];
  let isWrapped = false;
  for (const line of rest.filter((l) => !coAuthor.test(l))) {
    if (isWrapped && !ownLine.test(line)) lines.push(lines.pop() + " " + line.trim());
    else lines.push(line.trimEnd());
    isWrapped = line.trimEnd().length >= wrappedLength;
  }
  return { title: title.trim(), body: lines.join("\n").trim() };
}

// transports are how a push came, as Who says it.
const transports = { https: "over HTTPS", ssh: "over SSH", api: "through the API" };

// peopleOf are who is behind commit c, once each, in the order they come to it: whoever wrote it, alone or with others,
// committed it, pushed it and merged it. Each is a person as the commit names one, or the principal who acted, with what
// they did, in words, when they did the last of it, and whole, each act with its time.
export function peopleOf(c, now = new Date()) {
  const people = [];
  const isSame = (a, b) => (a.principal && b.principal ? a.principal.id === b.principal.id : !!a.email && a.email.toLowerCase() === b.email?.toLowerCase());
  const add = (person, did, at) => {
    const known = people.find((p) => isSame(p.person, person));
    if (known) known.acts.push({ did, at });
    else people.push({ person, acts: [{ did, at }] });
  };
  add(c.author, "wrote it", c.author.at);
  for (const [, name, email] of c.message.split("\n").map((line) => coAuthor.exec(line)).filter((found) => found?.[1])) {
    const known = [c.author, c.committer].find((p) => isSame(p, { name, email }));
    if (!people.some((p) => isSame(p.person, known ?? { name, email }))) add(known ?? { name, email }, "wrote it too");
  }
  if (!isSame(c.author, c.committer)) add(c.committer, "committed it", c.committer.at);
  const acted = (principal) => ({ principal, name: principal ? principal.displayName : "Someone since gone" });
  add(acted(c.push.pusher), "pushed it " + transports[c.push.transport], c.push.at);
  if (c.landing?.branch) add(acted(c.landing.by), "merged #" + c.landing.branch.number, c.landing.at);
  else if (c.landing && !isPushedToMain(c)) add(acted(c.landing.by), "merged it", c.landing.at);
  return people.map(({ person, acts }) => {
    const { at } = acts.at(-1), whole = acts.filter((a) => a.at).map((a) => capitalized(a.did) + ", " + whenExactly(a.at)).join(" · ");
    return { person, did: andList(acts.map((a) => a.did)), when: at ? sinceWhen(at, now).replace(/^yesterday .*/, "Yesterday") : null, whole };
  });
}

// cameWith is what follows #n, the number of branch b, on the line that says what a commit came with: that it merged, and
// when, or that it didn't yet, or is archived; null for a live one that may have brought the commit to main.
export function cameWith({ landing }, b, now = new Date()) {
  if (landing?.branch?.id === b.id) return "merged " + atWhen(landing.at, now);
  if (b.archived) return "archived";
  return landing && !landing.branch ? null : "not merged yet";
}
