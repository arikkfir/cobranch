// What the Console says of a repository's environments: what each is called, how it stands and why, and how they stand
// together.

import { plainText } from "../ansi.js";
import { isTornDown, running, tries, wouldChange } from "../deliveries.js";
import { waitReason } from "../deliverywaits.js";
import { healths } from "../facts.js";
import { cantStart, capitalized, doingOrState, plural, shortSHA, sinceWhen } from "../format.js";
import { candidateFor, candidateWords } from "../mergequeue.js";
import { countOf, inWords } from "./words.js";

const isMains = (e) => e.branch === "main" || !e.branch;

// environmentName is what an environment is called: Production, for one of main or of tags, Preview of #421 for one of
// another branch, and Preview of candidate #17 for the merge queue's.
export function environmentName(e) {
  const target = capitalized(e.target.displayName);
  const candidate = candidateFor(e.candidate, e.branch);
  if (candidate) return target + " of " + candidateWords(candidate);
  return isMains(e) || !e.branchNumber ? target : target + " of #" + e.branchNumber;
}

const standings = {
  deleting: { word: "Deleting", icon: "loader-circle", tone: "info" },
  cantStart: { word: "Can't start", icon: "triangle-alert", tone: "warning" },
  syncing: { word: "Syncing", icon: "loader-circle", tone: "info" },
  failed: { word: "Failed", icon: "circle-x", tone: "danger" },
  paused: { word: "Paused", icon: "circle-pause", tone: "warning" },
  waiting: { word: "Waiting", icon: "circle-pause", tone: "neutral" },
  queued: { word: "Queued", icon: "circle-dashed", tone: "neutral" },
  empty: { word: "Not delivered", icon: "circle-dashed", tone: "neutral" },
  drifted: { word: "Drifted", icon: "triangle-alert", tone: "warning" },
  degraded: { word: "Degraded", icon: "circle-x", tone: "danger" },
  missing: { word: "Missing", icon: "circle-slash", tone: "warning" },
  starting: { word: "Starting", icon: "loader-circle", tone: "info" },
  synced: { word: "Synced", icon: "circle-check", tone: "success" },
};

// standingName names the one of standings that says most of e now: what its newest delivery does or waits for, before
// where its reconciliation stands, before the health of what runs there.
export function standingName(e) {
  const d = e.latestDelivery;
  if (isTornDown(d)) return "deleting";
  if (cantStart(d)) return "cantStart";
  if (d && running(d)) return "syncing";
  if (e.state === "error") return "failed";
  if (e.paused) return "paused";
  if (d && ["waiting", "queued"].includes(d.state)) return d.state;
  if (e.state === "drift" && d && d.state === "failed") return "failed";
  if (!e.revision) return "empty";
  if (e.state === "drift") return "drifted";
  return { degraded: "degraded", missing: "missing", progressing: "starting" }[e.health] || "synced";
}

// environmentStanding is how e stands in one word, with its icon and its tone, and in full, as the word's tooltip says
// it: where its reconciliation stands, and the health of what runs there.
export function environmentStanding(e) {
  const standing = standings[standingName(e)];
  const state = { drift: standings.drifted, error: standings.failed, paused: standings.paused }[e.state] || standings.synced;
  const health = [standings.degraded, standings.missing, standings.starting].includes(standing) || !e.health || e.health === "unknown" ? null : healths[e.health][2];
  const full = capitalized([...new Set([standing.word, ...(e.revision ? [state.word, health] : [])])].filter(Boolean).join(", ").toLowerCase());
  return { ...standing, icon: standing === standings.synced && e.branch === "main" && !e.dryRun ? "rocket" : standing.icon, full };
}

// unstopped is a sentence without its stop, for one that another follows or that stands alone.
export const unstopped = (text) => text.replace(/[.\s]+$/, "");

// whyFailed is why e's newest delivery failed, for a viewer who may read it, and when it is tried again, or that nothing
// tries it any more.
function whyFailed(e) {
  const reason = unstopped(plainText(e.failureReason || (e.latestDelivery && e.latestDelivery.reason) || ""));
  const minuteCount = tries(e);
  const next = e.state === "error" ? "Gave up retrying" : minuteCount === null ? null : "Tries again " + (minuteCount < 1 ? "now" : "in " + plural(minuteCount, "minute"));
  return [capitalized(reason), next].filter(Boolean).join(". ") || null;
}

// environmentWords is what e's row says beside its state: why it failed or can't start, what it waits for or does, or
// what a dry run found. It is null for one with nothing to add.
export function environmentWords(e) {
  const d = e.latestDelivery;
  switch (standingName(e)) {
    case "deleting": return "Deletes everything it holds";
    case "cantStart": return capitalized(unstopped(plainText(d.startProblem.reason)));
    case "syncing": return capitalized(doingOrState(d)) + (d.sha ? " " + shortSHA(d.sha) : "") + (d.kind === "resync" ? " again" : "");
    case "failed": return whyFailed(e);
    case "paused": return e.sync === "out_of_sync" ? "A push waits until it resumes" : null;
    case "waiting": return capitalized(unstopped(plainText(d.reason || ""))) || "Waits for a member to start it";
    case "queued": return capitalized(unstopped(waitReason(d))) || (d.sha ? "Queued for " + shortSHA(d.sha) : null);
    case "drifted": return "It differs from what " + (candidateFor(e.candidate, e.branch) ? "its commit" : e.branch || e.tag) + " renders";
    default: return !d ? null : d.state === "cancelled" ? "Cancelled" + (d.reason ? ": " + unstopped(plainText(d.reason)) : "") : d.dryRun && d.reason ? capitalized(wouldChange(d)) : null;
  }
}

// liveSince is since when e runs its commit, " since 14:20", where its newest delivery says so: a push's, as any other may
// be a look at that commit or bring it once more.
export const liveSince = (e) => (e.latestDelivery && e.latestDelivery.state === "succeeded" && e.latestDelivery.kind === "deliver" && e.latestDelivery.trigger === "push"
  ? " since " + sinceWhen(e.latestDelivery.endedAt) : "");

// clauses are how a sentence that says what an environment runs goes on, by its standing: sha is the commit that its newest
// delivery takes, null for the one that it runs already.
const clauses = {
  deleting: () => "and it is being deleted",
  cantStart: () => "but its next delivery can't start",
  syncing: (sha) => "and " + (sha || "its next delivery") + " is on its way",
  failed: (sha) => (sha ? "but " + sha + " failed to deliver" : "but its last delivery failed"),
  paused: () => "and its deliveries are paused",
  waiting: (sha) => "and " + (sha || "its next delivery") + " waits for a member",
  queued: (sha) => "and " + (sha || "its next delivery") + " waits its turn",
  drifted: () => "but it has drifted",
  degraded: () => "but it is degraded",
  missing: () => "but part of it is missing",
  starting: () => "and it is starting",
  synced: () => null,
};
// firstDelivery is what a sentence says of an environment that nothing was delivered to yet: what it is about, after the
// environment's name, then how that stands.
const firstDelivery = { deleting: ["", "is being deleted"], syncing: ["", "gets its first delivery"], failed: ["'s first delivery", "failed"], cantStart: ["'s first delivery", "can't start"], paused: ["", "is paused before its first delivery"] };
// untouched are the standings of an environment whose deliveries went well, of which one in dry mode says that they apply
// nothing.
const untouched = ["synced", "starting", "degraded", "missing"];

// environmentLead is what one environment runs, since when, and how it is, in the two parts of its page's title: now, what is
// true, then rest, how it stands, in tone, which a quiet standing has none of. rest is null where there is no more to say. An
// environment in dry mode compares its commit and applies nothing.
export function environmentLead(e) {
  const name = environmentName(e), standing = standingName(e), d = e.latestDelivery;
  const tone = standing === "waiting" ? "warning" : standings[standing].tone === "neutral" ? null : standings[standing].tone;
  if (!e.revision) {
    const [about, how] = firstDelivery[standing] || ["", "waits for its first delivery"];
    return { now: name + about, rest: how + ".", tone: tone || "info" };
  }
  const next = d && d.sha && d.sha !== e.revision ? shortSHA(d.sha) : null;
  const rest = e.dryRun && untouched.includes(standing) ? "and applies nothing" : standing === "synced" && e.health === "healthy" ? "and it is healthy" : clauses[standing](next);
  const now = name + (e.dryRun ? " compares " + shortSHA(e.revision) : " runs " + shortSHA(e.revision) + liveSince(e));
  return rest ? { now: now + ",", rest: rest + ".", tone: rest === "and applies nothing" ? "info" : tone } : { now: now + ".", rest: null, tone: null };
}

// environmentRuns says environmentLead in one sentence: "Production runs e41b6a2 since 14:20, and it is healthy."
export function environmentRuns(e) {
  const { now, rest } = environmentLead(e);
  return rest ? now + " " + rest : now;
}

// groups are how environments stand when a sentence counts them, in the order it says them, each with its verb for one
// and for many.
const groups = [["up", "is up", "are up"], ["starting", "is starting", "are starting"], ["failed", "failed", "failed"], ["unhealthy", "is unhealthy", "are unhealthy"], ["deleting", "is being deleted", "are being deleted"]];
function groupOf(e) {
  const standing = standingName(e);
  if (standing === "deleting") return "deleting";
  if (["failed", "cantStart"].includes(standing)) return "failed";
  if (["degraded", "missing"].includes(standing)) return "unhealthy";
  return !e.revision || standing === "starting" ? "starting" : "up";
}

// environmentCounts says how several environments stand together: "Two previews are up, and one is starting." They are
// previews where none is main's or of tags. It is null for none.
export function environmentCounts(envs, other) {
  if (!envs.length) return null;
  const noun = envs.some(isMains) ? (other ? "other " : "") + "environment" : "preview";
  const parts = groups.map(([name, one, many]) => [envs.filter((e) => groupOf(e) === name).length, one, many]).filter(([count]) => count)
    .map(([count, one, many], i) => (i ? inWords(count) : countOf(count, noun)) + " " + (count === 1 ? one : many));
  return capitalized(parts.length < 3 ? parts.join(", and ") : parts.slice(0, -1).join(", ") + ", and " + parts.at(-1)) + ".";
}

// repositoryDelivery is what a repository's Delivery opens with: what the first of main's environments runs, or of its
// tags', else how the previews stand; then how the others do. envs are in the order that the page lists them.
export function repositoryDelivery(envs) {
  if (!envs.length) return ["Nothing is delivered yet.", "Each target makes an environment for every branch it matches, on that branch's first push, or one for its tags, with the first that matches."];
  const first = envs.find((e) => e.branch === "main" && !e.dryRun) || envs.find(isMains);
  if (!first) return [environmentCounts(envs, false)];
  return [environmentRuns(first), environmentCounts(envs.filter((e) => e !== first), true)].filter(Boolean);
}

// targetDelivers is what a target delivers: its branches, or its tags and the branch that must reach their commits.
export const targetDelivers = (t) => (t.tags.length ? "tags " + t.tags.join(", ") + (t.reachableFrom ? " on " + t.reachableFrom : "") : t.branches.join(", "));

// noTargets is what a repository's Delivery says when main declares no target.
export const noTargets = ["No targets yet", "Declare one under delivery in /cobranch.yaml on main: the branches or tags it delivers, a cluster and a namespace. Every branch it matches then gets an environment, and a target of tags one with its first tag."];
