// What a repository says of itself: how it stands now, on its home and under its tabs, and what it did in the last 30
// days (docs/cobranch/designs/repository-home.mdx). Each function takes a part of what the API answers.

import { andList, capitalized, dayLabel, fromNow, percentOf, shortSHA, size } from "../format.js";
import { inFigures } from "./words.js";

// moment is when something began, as "since" says it: its time today, yesterday, then its date.
function moment(at) {
  const date = new Date(at), midnight = new Date().setHours(0, 0, 0, 0);
  if (date >= midnight) return date.toLocaleTimeString(undefined, { timeStyle: "short" });
  if (date >= new Date(midnight).setDate(new Date(midnight).getDate() - 1)) return "yesterday";
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year });
}

// placesOf names environments by their targets, up to two of them, and counts more.
const placesOf = (environments) => environments.length > 2 ? inFigures(environments.length, "environment") : andList(environments.map((e) => e.target.displayName));

// liveStanding is how main stands where environments all run their commit well. A paused one keeps what it runs, however
// far main goes on, so that comes first.
function liveStanding(environments) {
  const paused = environments.filter((e) => e.paused);
  if (paused.length) {
    const stays = paused.length === 1 ? " stays at " + shortSHA(paused[0].commit) + " until it is resumed" : " stay as they are until they are resumed";
    return { title: "Delivery is paused", note: capitalized(placesOf(paused)) + stays, tone: "neutral", glyph: "circle-pause", environment: paused[0] };
  }
  const [{ commit }] = environments, same = environments.every((e) => e.commit === commit), known = same && environments.every((e) => e.since);
  const since = known ? " since " + moment(environments.map((e) => e.since).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1)) : "";
  return { title: "main is live", note: (same ? shortSHA(commit) + " runs" : "It runs") + " in " + placesOf(environments) + since, tone: "success", glyph: "rocket", environment: environments[0] };
}

// mainStanding is where main runs, for the standing's main: a title, a note, their tone and icon, and the environment
// they are about, if any: the first of those that stand the worst.
export function mainStanding({ state, environments }) {
  const environment = environments.find((e) => e.state === state);
  if (!environment) return { title: "Nothing is delivered yet", note: "No environment follows main", tone: "neutral", glyph: "rocket" };
  if (state === "live") return liveStanding(environments);
  const place = environment.target.displayName, { delivery, commit } = environment;
  switch (state) {
    case "failed":
      return { title: "main is not live", note: "The delivery of " + shortSHA(delivery.commit) + (environments.length > 1 ? " to " + place : "") + " failed " + fromNow(delivery.endedAt), tone: "danger", glyph: "circle-x", environment };
    case "unhealthy":
      return { title: "main is unhealthy", note: shortSHA(commit) + " is in " + place + ", but not all of it runs", tone: "danger", glyph: "circle-x", environment };
    case "delivering":
      return { title: "main is on its way", note: shortSHA(delivery?.commit || commit) + " goes to " + place, tone: "info", glyph: "rocket", environment };
    default:
      return { title: "Nothing is delivered yet", note: capitalized(place) + " waits for its first commit", tone: "neutral", glyph: "rocket", environment };
  }
}

// branchesStanding is how the open branches stand, for the standing's branches: what waits for the viewer, whose tone is
// a warning, and in the queue, or else how many of them move.
export function branchesStanding({ openCount, movingCount, needsViewerCount, queuedCount }) {
  if (!openCount) return { title: "Only main", note: "No branch is open" };
  const title = inFigures(openCount, "branch", "branches"), quietCount = openCount - movingCount;
  const needs = needsViewerCount ? needsViewerCount.toLocaleString() + (needsViewerCount === 1 ? " needs you" : " need you") : "";
  const queued = queuedCount ? queuedCount.toLocaleString() + (queuedCount === 1 ? " is in the queue" : " are in the queue") : "";
  if (needs || queued) return { title, note: [needs, queued].filter(Boolean).join(", and "), tone: needs ? "warning" : undefined };
  if (!movingCount) return { title, note: "Quiet for a week or longer" };
  return { title, note: quietCount ? movingCount.toLocaleString() + " moving, " + quietCount.toLocaleString() + " quiet" : "Pushed to in the last week" };
}

// issuesStanding is how the open issues stand, for the standing's issues.
export function issuesStanding({ openCount, blockedCount }) {
  if (!openCount) return { title: "No issues open" };
  const blocked = blockedCount === 1 ? "1 is blocked" : blockedCount ? blockedCount.toLocaleString() + " are blocked" : "None is blocked";
  return { title: inFigures(openCount, "issue") + " open", note: openCount === 1 ? (blockedCount ? "It is blocked" : "It is not blocked") : blocked };
}

// The words under each tab, for what the standing says of it, or for a count of what it holds.

export const codeCaption = ({ main, branches }) => (main.commit ? "main at " + shortSHA(main.commit) : branches.openCount ? "main has no commits" : "Nothing yet");

export function branchesCaption({ main, branches: { openCount, movingCount } }) {
  if (!openCount) return main.commit ? "Only main" : "None yet";
  return [movingCount && movingCount.toLocaleString() + " moving", openCount - movingCount && (openCount - movingCount).toLocaleString() + " quiet"].filter(Boolean).join(" · ");
}

export const runsCaption = ({ runningRunCount }) => (runningRunCount ? runningRunCount.toLocaleString() + " running now" : "None running");

// What a tab says of the environments that stand in each state: of one alone, after its name, and of some of many.
const deliveryWords = { failed: ["failed", "failed"], delivering: ["updating", "updating"], undelivered: ["waits", "waiting"], live: ["is live", "live"], unhealthy: [null, "unhealthy"] };
export function deliveryCaption({ main: { state, environments } }) {
  if (!environments.length) return "None yet";
  const [one, some] = deliveryWords[state], count = environments.filter((e) => e.state === state).length;
  if (environments.length === 1) return one ? capitalized(environments[0].target.displayName) + " " + one : "Not all of it runs";
  return (count === environments.length ? "All " + count : count + " of " + environments.length) + " " + some;
}

export const issuesCaption = ({ issues }) => (issues?.openCount ? issues.openCount.toLocaleString() + " open" : "None open");
export const artifactsCaption = (count) => (count ? inFigures(count, "artifact") : "None yet");
export const agentsCaption = (count) => (count ? inFigures(count, "agent") : "None yet");

// shortDuration is how long seconds are in one unit, as a figure says it: "42 min", "3.5 h", "2 days".
function shortDuration(seconds) {
  const inUnit = (value) => (value < 10 ? Math.round(value * 10) / 10 : Math.round(value)).toLocaleString();
  if (seconds < 60) return Math.round(seconds) + " s";
  if (seconds < 90 * 60) return Math.round(seconds / 60) + " min";
  return seconds < 36 * 60 * 60 ? inUnit(seconds / 3600) + " h" : inUnit(seconds / (24 * 3600)) + " days";
}

// outcomeFigures are what the period's merges, runs and deliveries come to, each a value over its words. What didn't
// happen, or isn't known, is left out.
export function outcomeFigures({ mergedBranchCount, pushToLiveSeconds, runs, deliveries }) {
  const runCount = runs.successCount + runs.failureCount, deliveryCount = deliveries.successCount + deliveries.failureCount, failedCount = deliveries.failureCount;
  return [
    mergedBranchCount ? [mergedBranchCount.toLocaleString(), mergedBranchCount === 1 ? "branch merged" : "branches merged"] : null,
    pushToLiveSeconds === undefined ? null : [shortDuration(pushToLiveSeconds), "push to live, median"],
    runCount ? [percentOf(runs.successCount, runCount), "of " + inFigures(runCount, "run") + " passed"] : null,
    deliveryCount ? [deliveryCount.toLocaleString(), (deliveryCount === 1 ? "delivery" : "deliveries") + ", " + (failedCount || "none") + " failed"] : null,
  ].filter(Boolean);
}

// The groups that a day's commits fall into, in the order the bars stack them, each with its tone, its word, and whether
// its mark is an agent's.
const authorGroups = [["peopleCommitCount", "inverse", "people"], ["agentCommitCount", "ai", "agents", true], ["automationCommitCount", "neutral", "automation"]];

// commitBars is the period's commits as Bars draw them (lib/ui/data.js bars): their total in words, their days, and a
// group for each kind of author that wrote any; null when nobody did.
export function commitBars({ days }) {
  const groups = authorGroups.map(([count, tone, word, agent]) => ({ count, tone, agent, word, total: days.reduce((sum, day) => sum + day[count], 0) })).filter(({ total }) => total);
  if (!groups.length) return null;
  return {
    title: inFigures(groups.reduce((sum, { total }) => sum + total, 0), "commit"),
    stack: groups.map(({ tone, agent, total, word }) => ({ tone, agent, words: total.toLocaleString() + " by " + word })),
    days: days.map((day) => {
      const amounts = groups.map(({ count }) => day[count]);
      return { name: dayLabel(day.date), amounts, says: inFigures(amounts.reduce((sum, n) => sum + n, 0), "commit") };
    }),
  };
}

// quietPeriod is what takes the place of the figures of 30 days in which nothing happened.
export const quietPeriod = "Nothing was pushed, merged or delivered.";

// authorsCount says how many people and agents wrote the period's commits; empty when nobody did.
export const authorsCount = ({ people, agents }) => andList([people.count && inFigures(people.count, "person", "people"), agents.count && inFigures(agents.count, "agent")].filter(Boolean));

// gitData is how much the repository's Git data takes; empty before its first push.
export const gitData = ({ gitDataBytes }) => (gitDataBytes ? size(gitDataBytes) + " of Git data" : "");

// What the code says of itself: the statistics' facts, which are absent until the Git servers worked them out.

// tagStanding is the repository's latest tag, for the row of Now that leads to its files; null without one.
export const tagStanding = ({ facts }) => (facts?.latestTag ? { title: facts.latestTag.name, note: "The latest tag, " + fromNow(facts.latestTag.createdAt) } : null);

// shareWords is a share as a percentage. It never rounds a share that is there down to nothing, or one of several up to
// all of them.
function shareWords(share) {
  const percent = Math.round(100 * share);
  if (!percent) return "under 1%";
  return percent === 100 && share < 1 ? "over 99%" : percent + "%";
}

// languageShares are the languages that the code is written in, each with its share of the bytes and that share in
// words: four at most, the last of which is every other one where there are more.
const mostLanguages = 4;
export function languageShares({ facts }) {
  const languages = facts?.languages ?? [], byteCount = languages.reduce((sum, { bytes }) => sum + bytes, 0);
  const shown = languages.length > mostLanguages ? languages.slice(0, mostLanguages - 1) : languages;
  const otherBytes = byteCount - shown.reduce((sum, { bytes }) => sum + bytes, 0);
  return [...shown, ...(otherBytes ? [{ name: "Other", bytes: otherBytes }] : [])].map(({ name, bytes }) => ({ name, share: bytes / byteCount, words: shareWords(bytes / byteCount) }));
}

// historyLength says how many commits main holds, and since when; empty until it is known.
export function historyLength({ facts }) {
  if (!facts) return "";
  const first = new Date(facts.firstCommitAt), year = first.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
  return inFigures(facts.commitCount, "commit") + " since " + first.toLocaleDateString(undefined, { month: "long", year });
}

// licenseLines are what the license files say, a line for each file, with its path. Without such a file one line says
// so, and a text that Cobranch doesn't know isn't called none. There is no line until the files were read.
export function licenseLines({ facts }) {
  if (!facts) return [];
  if (!facts.licenses.length) return [{ words: "No license file" }];
  const byPath = Map.groupBy(facts.licenses, ({ path }) => path);
  return [...byPath].map(([path, licenses]) => {
    const names = licenses.map(({ spdxID }) => spdxID).filter(Boolean);
    if (!names.length) return { words: "License not recognized", path };
    return { words: names.length > 1 ? andList(names) + " Licenses" : /licen[sc]e/i.test(names[0]) ? names[0] : names[0] + " License", path };
  });
}
