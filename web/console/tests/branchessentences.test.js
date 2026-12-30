// Tests of what a repository's Branches say (lib/sentences/branches.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";
import { archivedCaption, archivedWords, archivesWhen, branchBrings, branchWords, branchesNow, daysChosen, noArchivedMatch, noBranchMatches, olderOnes, queueLimit, quietBranches } from "../public/assets/lib/sentences/branches.js";

const day = 24 * 60 * 60, ago = (minutes) => new Date(Date.now() - minutes * 60 * 1000).toISOString();
const each = (name, cases, said) => test(name, async (t) => {
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(said(c), c.want));
});
const textOf = (parts) => [parts].flat().map((part) => part.words ?? part).join("");

const live = { commit: "b82f0e6d1c2a", state: "live", environments: [{ target: { displayName: "production" }, state: "live", commit: "b82f0e6d1c2a" }] };
const none = { openCount: 0, blockedCount: 0, movingCount: 0 };
each("branchesNow", [
  { name: "a repository without a commit", standing: { main: { environments: [] }, branches: none }, want: "main has no commits yet. The first merge starts it." },
  { name: "one that nothing follows", standing: { main: { commit: "a", state: "undelivered", environments: [] }, branches: none }, want: "Nothing is delivered yet. No environment follows main." },
  { name: "one with nothing on its way", standing: { main: live, branches: none }, want: "main is live. b82f0e6 runs in production." },
  { name: "one in the queue", standing: { main: live, branches: { ...none, queuedCount: 1 } }, want: "main is live. b82f0e6 runs in production. One branch is next in the queue." },
  { name: "one that waits for the viewer", standing: { main: live, branches: { ...none, needsViewerCount: 1 } }, want: "main is live. b82f0e6 runs in production. One branch waits for you." },
  { name: "several of both", standing: { main: live, branches: { ...none, queuedCount: 2, needsViewerCount: 3 } }, want: "main is live. b82f0e6 runs in production. Two branches are in the queue, and three wait for you." },
], ({ standing }) => branchesNow(standing).map(textOf).join(" "));
test("branchesNow gives main's state its tone", () => assert.deepEqual(branchesNow({ main: live, branches: none })[0][1], { words: "live", tone: "success" }));

const names = ["push", "checks", "preview", "review", "queue", "live"];
const stops = (at, state, more) => Object.assign(Object.fromEntries(names.map((name) => [name, { state: name === at ? state : names.indexOf(name) < names.indexOf(at) ? "done" : "not_started" }])), { at }, more);
const noa = { displayName: "Noa Levi" };
each("branchWords", [
  { name: "one that waits for the viewer's review", branch: { status: "blocked", stops: stops("review", "waiting") }, need: "review", want: ["Blocked", "Needs your review"] },
  { name: "the candidate of the queue", branch: { status: "ready", stops: stops("queue", "running"), autoMerge: { queue: { position: 1, candidate: { number: 17 } } } }, want: ["In queue", "First in line, at test as candidate #17"] },
  { name: "one that the queue took out", branch: { status: "blocked", stops: stops("queue", "failed"), autoMergeEnded: { message: "a conflict with main" } }, want: ["Blocked", "Taken out: a conflict with main"] },
  { name: "one that merged", branch: { status: "merged", stops: stops("live", "not_started") }, want: ["Merged", "Nothing follows main here"] },
], ({ branch, need }) => {
  const { word, says } = branchWords(branch, need);
  return [word, says];
});
test("branchWords says of a blocked branch that it merges by itself, and not of one that is queued or ready", () => {
  const isSaid = (branch) => branchWords(branch).says.endsWith(". Merges by itself");
  assert.deepEqual([{ status: "blocked", autoMerge: {} }, { status: "ready", autoMerge: {} }, { status: "ready", autoMerge: { queue: { position: 2 } } }, { status: "blocked" }].map((b) => isSaid({ ...b, stops: stops("review", "waiting") })), [true, false, false, false]);
});

each("branchBrings", [
  { name: "commits", branch: { stops: { push: { commitCount: 3, pushedAt: ago(9) } } }, want: "3 commits \u00b7 9 minutes ago" },
  { name: "nothing yet", branch: { updatedAt: ago(9), stops: { push: { commitCount: 0 } } }, want: "No commits yet \u00b7 9 minutes ago" },
  { name: "nobody counted what", branch: { stops: { push: { pushedAt: ago(9) } } }, want: "Pushed 9 minutes ago" },
  { name: "all of it, merged by someone", branch: { status: "merged", stops: { push: {}, queue: { mergedBy: noa, mergedAt: ago(9) } } }, want: "Noa Levi merged it 9 minutes ago" },
  { name: "all of it, merged by nobody known", branch: { status: "merged", updatedAt: ago(9), stops: { push: {} } }, want: "Merged 9 minutes ago" },
], ({ branch }) => branchBrings(branch));

each("quietBranches", [{ name: "one", count: 1, want: "1 more branch, quiet for a week or longer" }, { name: "five", count: 5, want: "5 more branches, quiet for a week or longer" }], ({ count }) => quietBranches(count));

each("noBranchMatches", [
  { name: "of the viewer", filters: { show: "needs" }, want: "No branch waits for you." },
  { name: "of agents, in a status", filters: { show: "agents", status: "Ready" }, want: "No branch is an agent\u2019s and is Ready." },
  { name: "of all three", filters: { show: "yours", status: "Blocked", words: "api" }, want: "No branch is yours, is Blocked and has \u201capi\u201d in its name." },
], ({ filters }) => noBranchMatches({ show: "", status: "", words: "", ...filters }));

each("queueLimit", [
  { name: "a queue", requirements: { mergeQueue: { timeoutSeconds: 3600 } }, want: "The queue takes out a branch that it can\u2019t merge within 1 hour." },
  { name: "none", requirements: {}, want: "" },
], ({ requirements }) => queueLimit(requirements));

each("archivesWhen", [
  { name: "no policy known", want: "A branch is archived when its repository\u2019s rules say so, or when someone archives it." },
  { name: "a policy that archives none by itself", policy: {}, want: "A branch is archived when someone archives it." },
  { name: "at its merge", policy: { mergedAfterSeconds: 0 }, want: "A branch is archived as soon as it merges, or when someone archives it." },
  { name: "days after its merge, or after its last news", policy: { mergedAfterSeconds: 2 * day, inactiveAfterSeconds: 30 * day }, want: "A branch is archived 2 days after it merges, or after 30 days with nothing new, or when someone archives it." },
], ({ policy }) => archivesWhen(policy));

each("archivedWords", [
  { name: "merged by a person, archived by the policy", branch: { merged: true, merge: { by: noa } }, want: "Merged into main by Noa Levi \u00b7 archived" },
  { name: "merged by nobody known", branch: { merged: true, archivedBy: noa }, want: "Merged into main \u00b7 archived by Noa Levi" },
  { name: "never merged", branch: { merged: false, aheadCount: 4, archivedBy: noa }, want: "Never merged \u00b7 4 commits \u00b7 archived by Noa Levi" },
  { name: "never merged, with nothing of its own", branch: { merged: false, aheadCount: 0 }, want: "Never merged \u00b7 archived" },
], ({ branch }) => archivedWords(branch));

each("archivedCaption", [{ name: "some", count: 1200, want: (1200).toLocaleString() + " archived" }, { name: "none", count: 0, want: "Archived" }, { name: "nobody knows", want: "Archived" }], ({ count }) => archivedCaption(count));
each("olderOnes", [{ name: "one", count: 1, want: "1 older one" }, { name: "several", count: 43, want: "43 older ones" }, { name: "nobody knows", count: 0, want: "Older ones" }], ({ count }) => olderOnes(count));

const year = new Date().getFullYear(), dayOf = (month, date) => new Date(year, month - 1, date).toLocaleDateString(undefined, { month: "short", day: "numeric" });
each("daysChosen", [
  { name: "none", want: "Any time" },
  { name: "a first day", from: year + "-01-05", want: "Since " + dayOf(1, 5) },
  { name: "a last day", to: year + "-01-05", want: "Until " + dayOf(1, 5) },
  { name: "both", from: year + "-01-05", to: year + "-02-01", want: dayOf(1, 5) + " to " + dayOf(2, 1) },
  { name: "one day alone", from: year + "-01-05", to: year + "-01-05", want: dayOf(1, 5) },
], ({ from = "", to = "" }) => daysChosen(from, to));

each("noArchivedMatch", [{ name: "one", count: 1, want: "Clear the filters to see the one there is." }, { name: "several", count: 46, want: "Clear the filters to see all 46." }, { name: "nobody knows", want: "Clear the filters to see them all." }], ({ count }) => noArchivedMatch(count));
