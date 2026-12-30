// What the commits of a repository say (pages/repo/commits.js): what the page opens with, a stop of main's line of merges and
// since when it is live, and a commit's row. A part of a sentence is words, or { code }, the name of a branch, a tag or a
// commit.

import { capitalized, fromNow, plural, shortSHA, sinceWhen, whenExactly } from "../format.js";
import { nameOf, namesOf } from "./commit.js";
import { closed, summaryOf } from "./files.js";
import { inFigures, inWords, opening } from "./words.js";

const day = 24 * 60 * 60 * 1000;

const isSameDay = (at, now) => new Date(at).toDateString() === now.toDateString();
// daysSince is how many days of the calendar a moment is before now.
const daysSince = (at, now) => Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / day);

// dayAndTime is a moment as a stop says when it came: today 16:44, yesterday 18:03, then Dec 23, and its year in another one.
const dayAndTime = (at, now) => (isSameDay(at, now) ? "today " : "") + sinceWhen(at, now).replace("yesterday at", "yesterday");

// dayName is a moment's day, as the heading over its commits says it: Today, Yesterday, or its date.
export function dayName(at, now = new Date()) {
  const dayCount = daysSince(at, now), then = new Date(at);
  if (dayCount === 0) return "Today";
  if (dayCount === 1) return "Yesterday";
  return then.toLocaleDateString(undefined, then.getFullYear() === now.getFullYear() ? { month: "short", day: "numeric" } : { dateStyle: "medium" });
}

const actorName = (actor) => actor?.displayName ?? "Someone since gone";

// isLanding says whether commit c is the one that main came to as its branch landed.
export const isLanding = ({ sha, landing }) => landing?.commitSHA === sha;

// isStop says whether commit c, on main's line, is a stop of it. One that a push brought beside others is no stop, but part of
// the last one's, unless it merged a branch.
export const isStop = (c) => !c.landing || isLanding(c) || c.parents.length > 1;

// landedTitle is what the branch that merge c brought was for: its first issue, or else its name.
const landedTitle = ({ landing: { branch } }) => (branch.issues?.length ? { words: branch.issues[0].title } : { words: branch.name, isCode: true });
const ownTitle = (c) => ({ words: capitalized(summaryOf(c)) });

// stopOf is what a stop of main's line says of commit c: its title, { words, isCode }, who brought it, with what and when,
// and broughtCount, how many commits came with it beside itself.
export function stopOf(c, now = new Date()) {
  const { landing, parents } = c, isMerge = parents.length > 1;
  if (!landing) return { title: ownTitle(c), words: nameOf(c.author) + " committed it " + dayAndTime(c.committer.at, now), broughtCount: 0 };
  const { by, branch, approvals, commitCount } = landing, when = dayAndTime(landing.at, now);
  if (branch) {
    const approved = approvals.length ? ", approved by " + namesOf(approvals.map((a) => a.by)) : "";
    return { title: landedTitle(c), words: [actorName(by) + approved, inFigures(commitCount, "commit"), "merged " + when].join(" · "), broughtCount: commitCount };
  }
  if (isMerge) return { title: ownTitle(c), words: [actorName(by), inFigures(commitCount, "commit"), "merged " + when].join(" · "), broughtCount: commitCount };
  return { title: ownTitle(c), words: actorName(by) + " pushed " + (commitCount > 1 ? inFigures(commitCount, "commit") : "it") + " to main " + when, broughtCount: commitCount > 1 ? commitCount : 0 };
}

// liveOf is, for each of the stops, the newest first, since when it is live, as { words, isLive, whole }, or null where nobody
// recorded that. Of those that went live together the newest holds what is live, until the next ones do.
export function liveOf(stops, now = new Date()) {
  const isKnown = stops.some((c) => c.landing?.liveSince), named = ({ sha, landing }) => (landing.branch ? "#" + landing.branch.number : shortSHA(sha));
  let head = null;
  return stops.map((c) => {
    const since = c.landing?.liveSince;
    if (!since) return isKnown && !head ? { words: "Not live yet" } : null;
    const newer = head, until = newer?.landing.liveSince;
    if (until === since) return { words: "Went live with " + named(newer), whole: "Live since " + whenExactly(since) };
    head = c;
    if (!newer) return { words: "Live since " + sinceWhen(since, now), isLive: true, whole: "Live since " + whenExactly(since) };
    return { words: isSameDay(since, now) ? "Was live " + sinceWhen(since, now) + " to " + sinceWhen(until, now) : "Was live", whole: "Live from " + whenExactly(since) + " to " + whenExactly(until) };
  });
}

// byWhom says how many of merges agents landed, and how many people, or nothing where someone else did, or nobody knows who.
function byWhom(merges) {
  const count = (kind) => merges.filter(({ landing }) => landing.by?.kind === kind).length, agentCount = count("agent"), personCount = count("user");
  if (agentCount + personCount < merges.length) return "";
  if (!agentCount || !personCount) return "All by " + (agentCount ? "agents" : "people") + ".";
  return capitalized(inWords(agentCount)) + " by " + (agentCount === 1 ? "an agent" : "agents") + ", " + inWords(personCount) + " by " + (personCount === 1 ? "a person" : "people") + ".";
}

// mainOpening is what the commits of main open with, from stops, the newest of them: how many branches landed in the last
// seven days, by whom, and whether the newest is live; or when the last one did. hasMore says that there are older ones. It is
// null where no branch landed among them.
export function mainOpening(stops, hasMore, now = new Date()) {
  const merges = stops.filter((c) => c.landing?.branch), recent = merges.filter(({ landing }) => daysSince(landing.at, now) < 7);
  if (!merges.length) return null;
  const isLive = Boolean(merges[0].landing.liveSince), isKnown = merges.some(({ landing }) => landing.liveSince);
  const live = (it) => (isKnown ? it + (isLive ? " is live." : " isn’t live yet.") : "");
  const said = (...sentences) => sentences.filter(Boolean).join(" ");
  if (recent.length < 2) return { lead: ["The last branch landed " + closed(fromNow(merges[0].landing.at))], rest: said(actorName(merges[0].landing.by) + " merged it.", live("It")) };
  const { at } = recent.at(-1).landing, dayCount = daysSince(at, now), isWhole = !hasMore || recent.length < merges.length;
  const since = dayCount === 0 ? "today" : dayCount === 1 ? "since yesterday" : "since " + new Date(at).toLocaleDateString("en", { weekday: "long" });
  return { lead: [(isWhole ? opening(recent.length, "branch", "branches") : "The last " + inFigures(recent.length, "branch", "branches")) + " landed " + since + "."], rest: said(byWhom(recent), live("The newest")) };
}

// lastWords says who made last, the newest of some commits, and when.
function lastWords(last) {
  if (!last) return "";
  const when = closed(fromNow(last.committer.at));
  if (last.parents.length < 2) return nameOf(last.author) + " committed last, " + when;
  return (isLanding(last) ? actorName(last.landing.by) : nameOf(last.author)) + " merged the last one " + when;
}

// refOpening is what the commits of ref open with, a branch, a tag or, with isCommit, a commit, whose newest is last of
// totalCount: how far a branch is ahead of main, by aheadCount, where that is known, or how many commits there are.
export function refOpening(ref, { isCommit = false, aheadCount, totalCount, last }) {
  const rest = lastWords(last), name = { code: isCommit ? shortSHA(ref) : ref };
  if (isCommit) return { lead: [inFigures(totalCount, "commit") + (totalCount === 1 ? " leads to " : " lead to "), name, "."], rest };
  if (aheadCount === undefined) return { lead: [name, " holds " + inFigures(totalCount, "commit") + "."], rest };
  return { lead: [name, aheadCount ? " is " + inFigures(aheadCount, "commit") + " ahead of " : " holds nothing beyond ", { code: "main" }, "."], rest };
}

// pathOpening is what the commits that changed a file or a directory open with, whose newest is last of totalCount.
export function pathOpening(path, { totalCount, last }) {
  const name = path.split("/").at(-1);
  return { lead: [opening(totalCount, "commit") + " changed " + name + "."], rest: nameOf(last.author) + " made the last change " + closed(fromNow(last.committer.at)) };
}

// rowOf is what commit c's row says: its title, { words, isCode, whole }, and what its author did, and when.
export function rowOf(c, now = new Date()) {
  const [whole] = c.message.split("\n"), { landing, parents } = c;
  if (isLanding(c) && landing.branch && parents.length > 1) return { title: { ...landedTitle(c), whole }, words: "merged #" + landing.branch.number + " " + dayAndTime(landing.at, now) };
  return { title: { ...ownTitle(c), whole }, words: (parents.length > 1 ? "merged " : "committed ") + (isSameDay(c.committer.at, now) ? fromNow(c.committer.at) : dayAndTime(c.committer.at, now)) + (parents.length > 2 ? " · " + plural(parents.length, "parent") : "") };
}

// headingOf is what stands over the commits that show, title and note, each words or { code }: with query, those whose message
// says it, or else what lists them: merges, the stops of main's line, isOnlyMerges where a push brought none of them; every,
// first or path. totalCount is how many there are, where that is known.
export function headingOf(list, { ref, query, totalCount, isOnlyMerges = false }) {
  const counted = totalCount === undefined ? "" : inFigures(totalCount, "commit"), main = { code: "main" };
  if (query) return { title: ["Commits that say “" + query + "”"], note: [totalCount ? counted + (totalCount === 1 ? " matches" : " match") : ""] };
  if (list === "merges") return { title: ["The line of ", main], note: [isOnlyMerges ? "It moves only by merges, so every stop is a branch that landed. Open one for its commits." : "Every stop is a branch that landed, or a push straight to main. Open one for its commits."] };
  if (list === "path") return { title: ["Its commits"], note: ["From every branch that ", { code: ref }, " took in, the newest first"] };
  return { title: ref === "main" ? ["Every commit of ", main] : ["Its commits"], note: [counted + (counted && list === "first" ? ", along its first parents" : "")] };
}

// broughtWords says how many of a stop's allCount commits show under it, the last ones, where that isn't all of them.
export const broughtWords = (shownCount, allCount) => (shownCount ? "The last " + shownCount + " of its " : "It brought ") + inFigures(allCount, "commit") + ".";

// emptyWords is why no commit shows, as an Empty state says it: its icon's name, its title and its text, each words or
// { code }. With query, no message says it; without file, a path, no push recorded a commit of ref.
export function emptyWords({ ref, file, query }) {
  const name = { code: ref };
  if (query) return { glyph: "search", title: "No commit matches “" + query + "”", text: ["Nothing on ", name, " says that in its message. Try fewer words, or clear the filter."] };
  if (file) return { glyph: "folder", title: "No commit changed " + file, text: ["Nothing on ", name, " touched this path. Pick another branch or tag, or a directory above it."] };
  return { glyph: "git-commit-horizontal", title: "No commits yet", text: [name, " is at no commit a push recorded."] };
}

// unreadableWords is why commits can't be read, as emptyWords says it, by the code of what the API answered, or null where
// something else went wrong.
export function unreadableWords(code, { ref, file }) {
  if (code === "git.unavailable") return { glyph: "server", title: "No Git server", text: ["This installation runs none, and the commits of " + (file ? "a path" : "a tag") + " can’t be read without one. Pick a branch or a commit."] };
  if (["ref.not_found", "ref.invalid", "branch.not_found"].includes(code)) return { glyph: "git-branch", title: "No such branch, tag or commit", text: ["This repository has nothing named ", { code: ref }, ". It may have been archived when it merged."] };
  return code === "q.invalid" ? { glyph: "search", title: "Can’t filter by that", text: ["A filter is up to 200 characters on one line."] } : null;
}
