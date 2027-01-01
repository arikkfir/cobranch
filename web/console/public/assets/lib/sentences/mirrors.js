// What the Mirrors of a repository's settings say (pages/repo/settings/mirrors.js): how a mirror stands and why, in a line,
// what its syncs did and found, and what the first one overwrites. A mirror, a sync of it and its plan are as the API answers
// them.

import { andList, capitalized, onDay, plural, shortSHA, sinceDay } from "../format.js";
import { unstopped } from "./words.js";

// remoteName is a mirror's remote at url as the Console names it: without its scheme, the user it signs in as and, on
// GitHub, the .git at its end.
export const remoteName = (url) => url.replace(/^[a-z]+:\/\/([^@/]*@)?/, "").replace(/^(github\.com\/.*)\.git$/, "$1");

// waitsForCheck is whether a mirror syncs nothing until its repository's newest publication check is clean: an active, public
// one whose check isn't. A paused one, or one going away, waits for more than the check.
export const waitsForCheck = (m) => m.state === "active" && !m.publicationCleared;
// lacksSecret is whether an active mirror can't sync because it may not read the secret that it signs in with, or has none.
export const lacksSecret = (m) => m.state === "active" && !waitsForCheck(m) && !m.credentialGranted;
// isOpen is whether others may write to the remote of an active mirror whose host was to refuse them.
const isOpen = (m) => m.protection === "broken";

// standings are the ways a mirror stands, as statusWord takes them, by the API's word for them.
const standings = {
  deleting: ["neutral", "loader-circle", "Going away"], paused: ["neutral", "circle-pause", "Paused"], pending: ["info", "clock", "Waits to sync"], syncing: ["info", "loader-circle", "Syncing"],
  in_sync: ["success", "circle-check", "In step"], failed: ["danger", "circle-x", "Failed"],
};

// mirrorStanding is how mirror m stands, as statusWord takes it, for a viewer who manages mirrors or not.
export function mirrorStanding(m, manages) {
  if (m.state === "waiting") return ["warning", "circle-pause", manages ? "Waits for you" : "Waits for a review"];
  if (m.state !== "active") return standings[m.state];
  if (waitsForCheck(m)) return ["info", "shield-check", "Waits for a check"];
  if (lacksSecret(m)) return standings.failed;
  return m.sync !== "failed" && isOpen(m) ? ["danger", "circle-x", "No longer read-only"] : standings[m.sync];
}

const joined = (...parts) => capitalized(parts.filter(Boolean).join(" · "));
const lastInStep = (m) => (m.syncedAt ? "last in step " + onDay(m.syncedAt) : "never in step yet");
// others says what becomes of what someone else writes to the remote of m: in full where that is all there is to say of it.
function others(m, inFull) {
  if (m.protection === "enforced") return "GitHub refuses everyone’s pushes but Cobranch’s";
  if (m.onDrift === "pause") return "pauses once someone else writes there";
  return inFull ? "others may write there, and Cobranch puts it back" : "puts back what others write";
}

// secretWords says why m can't read the secret that it signs in with, called secretName where the viewer knows it, and what
// to do about it: canGrant is whether they may let the mirror read it, and orgName the organization whose roles say who may.
function secretWords(m, { secretName, canGrant, orgName }) {
  if (!m.secretID) return "Its secret was deleted: delete the mirror too, and add it again with another";
  return "It may not read its secret: " + (canGrant ? "let the mirror read " + (secretName ?? "it") : "someone who manages roles at " + orgName + " lets it");
}

// mirrorLine says all that of m beside how it stands: what it waits for, why it doesn't sync, or when it last held what the
// repository holds, and what becomes of what others write there. viewer says whether whoever reads it manages mirrors, and
// what secretWords takes.
export function mirrorLine(m, viewer) {
  if (m.state === "waiting") return joined(m.syncedAt ? "someone else wrote there" + (viewer.manages ? ": see what a sync puts back" : "") : "its first sync overwrites what is there" + (viewer.manages ? ": see what it changes" : ""), m.syncedAt ? lastInStep(m) : null);
  if (m.state === "deleting") return "Cobranch takes its rulesets off GitHub first";
  if (waitsForCheck(m)) return "Public: it syncs once a check of the repository is clean";
  if (lacksSecret(m)) return secretWords(m, viewer);
  const inStep = m.syncedAt && m.sync === "in_sync" ? "in step since " + sinceDay(m.syncedAt) : lastInStep(m), read = m.visibility === "public" ? "anyone reads it" : null, actions = m.actionsEnabled ? "GitHub Actions are on" : null;
  if (m.state === "paused") return joined(lastInStep(m), read, others(m));
  if (m.sync === "failed") return joined(unstopped(m.syncReason ?? "Its last sync failed"), lastInStep(m));
  if (isOpen(m)) return joined(unstopped(m.protectionReason ?? "Its host no longer keeps it read-only"), inStep);
  if (m.sync === "pending") return m.syncedAt ? joined("a sync is on its way", lastInStep(m)) : "Its first sync is on its way";
  if (m.sync === "syncing") return joined(lastInStep(m), read, others(m));
  return joined(inStep, read, actions, m.host === "github" ? null : "signs in as " + m.username, others(m, true));
}

// triggers say what made a mirror due a sync, by the API's word for it.
const triggers = { push: "A push", reconcile: "The scheduled check", request: "Sync now", change: "A change to the mirror" };
// syncTitle says what made the past sync s due, and when it ended, and syncStanding how, as statusWord takes it.
export const syncTitle = (s) => (triggers[s.trigger] ?? s.trigger) + ", " + onDay(s.finishedAt);
export const syncStanding = (s) => ({ synced: ["success", "circle-check", "Synced"], failed: ["danger", "circle-x", "Failed"], waiting: ["warning", "circle-pause", "Waited"] })[s.result];

// changedWords says what a sync did to the remote's refs: "created 14 refs, moved 1, deleted 2".
const changedWords = (s) => [[s.createdCount, "created"], [s.movedCount, "moved"], [s.deletedCount, "deleted"]].filter(([count]) => count).map(([count, verb], i) => verb + " " + (i ? count : plural(count, "ref"))).join(", ");
// foundWords says what became of a ref d that someone else wrote: what the sync found there and, once put back, what it is now.
function foundWords(d, isBack) {
  const found = d.expectedSHA ? (d.foundSHA ? "was at " + shortSHA(d.foundSHA) : "was deleted") : "was new";
  return d.ref + " " + found + (isBack ? ", and is " + (d.expectedSHA ? "at " + shortSHA(d.expectedSHA) : "gone") + " again" : d.expectedSHA && d.foundSHA ? " instead of " + shortSHA(d.expectedSHA) : "");
}

// syncLines says what the past sync s did, or why it failed or waited, and what it found that someone else wrote, a line
// each: the first for all, then, of more than one ref, one for each.
export function syncLines(s) {
  const isBack = s.result === "synced", count = s.drift.length;
  const written = count ? (isBack ? "put back " : "found ") + (count === 1 ? "a ref" : count + " refs") + " someone else wrote" : "";
  // What a sync put back is among what it changed.
  const changed = s.createdCount + s.movedCount + s.deletedCount > count ? changedWords(s) : "";
  const why = s.result === "failed" ? s.reason : s.result === "waiting" && !count ? "its first sync waited for a review of what it overwrites" : "";
  const said = [why, changed, count === 1 ? written + ": " + foundWords(s.drift[0], isBack) : written].filter(Boolean).map((words) => capitalized(unstopped(words)) + ".").join(" ");
  return count > 1 ? [said, ...s.drift.map((d) => foundWords(d, isBack))] : [said];
}

// changes are what a plan does to a ref, in the order that they are shown in: what it overwrites and deletes comes first.
// Each has its standing, as statusWord takes it, and words, what they say of the ref's commits.
const changes = {
  move: { standing: ["warning", "refresh-cw", "Overwritten"], words: (c) => shortSHA(c.fromSHA) + " becomes " + shortSHA(c.toSHA) },
  delete: { standing: ["danger", "trash-2", "Deleted"], words: (c) => "It is at " + shortSHA(c.fromSHA) },
  create: { standing: ["neutral", "plus", "Created"], words: (c) => "At " + shortSHA(c.toSHA) },
};
const shownCount = 12;

// planWords are the changes of a plan as its dialog shows them: shown, the first of them, each its ref, words and standing,
// and rest, what the others are, or null for none.
export function planWords(plan) {
  const order = Object.keys(changes), sorted = plan.changes.toSorted((a, b) => order.indexOf(a.action) - order.indexOf(b.action)), left = sorted.slice(shownCount);
  const counts = order.map((action) => [left.filter((c) => c.action === action).length, changes[action].standing[2].toLowerCase()]).filter(([count]) => count);
  return { shown: sorted.slice(0, shownCount).map((c) => ({ ref: c.ref, words: changes[c.action].words(c), standing: changes[c.action].standing })),
    rest: left.length ? "And " + plural(left.length, "more ref") + ", " + (counts.length === 1 ? (left.length === 1 ? "" : "all ") + counts[0][1] : andList(counts.map(([count, word]) => count + " " + word))) + "." : null };
}
