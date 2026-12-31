// The activity of a delivery, on its page (lib/delivery.js): what lib/activity.js draws it from, and what its lines are told.

import { api } from "./api.js";
import { deliverySubject } from "./chat.js";
import { eventLine } from "./deliveryevents.js";
import { capitalized } from "./format.js";
import { drawnActivity, writersNote } from "./pageactivity.js";
import { environmentName } from "./sentences/environments.js";

// deliveryActivity is the activity of delivery d on its page, whose lines say facts too: kept, the one drawn before, while its
// viewer may do the same there. tell gives it the facts as they are now. show has the page show it, before a link to a message of
// it does, and onCount hears how many entries it holds.
export function deliveryActivity({ org, repo, path, at, can, orgCan }, d, facts, { kept = null, show, onCount }) {
  const may = { post: can("messages.post"), moderate: can("messages.moderate"), ask: orgCan("agents.assign") }, isPublic = repo.visibility === "public", marks = JSON.stringify([d.number, may, isPublic]);
  if (kept?.marks === marks) return kept;
  let told = facts;
  const subject = Object.assign(deliverySubject(org, repo, path, d.number), may, writersNote(org, repo.slug), { at, timeline: path + "/deliveries/" + d.number + "/timeline",
    types: ["message", "action"], foldedCount: Infinity, eventLine: (entry) => eventLine(at, entry, told) });
  if (isPublic) Object.assign(subject.readers, { words: "everyone, visitors too", firstWords: undefined });
  const shown = drawnActivity(subject, "activity", { marks, show, onCount });
  shown.tell = (now) => {
    if (JSON.stringify(now) === JSON.stringify(told)) return;
    told = now;
    shown.redraw();
  };
  return shown;
}

// factsOf are what the lines of a delivery's activity say beyond its events, from what its page holds.
export const factsOf = ({ d, e, roots, mergedBranch, previousNumber }) => ({
  d: { number: d.number, environmentID: d.environmentID, kind: d.kind, trigger: d.trigger, dryRun: d.dryRun, sha: d.sha, tag: d.tag, startedBy: d.startedBy && { id: d.startedBy.id }, queuedAt: d.queuedAt, startedAt: d.startedAt },
  environment: e ? environmentName(e) : capitalized(d.target), isLatest: e?.latestDelivery?.number === d.number, mergedBranch, previousNumber,
  roots: roots.map(({ name, kind, state, startedAt, dependsOn }) => ({ name, kind, state, startedAt, dependsOn })) });

// readBefore reads what came before delivery d: the branch whose merge brought its commit, and the number of the delivery that it
// waited behind, the last of its environment that ended while it waited. Either is null where there is none, or it can't be read.
export async function readBefore(path, d) {
  const isWithin = (at) => Date.parse(at) > Date.parse(d.queuedAt) && Date.parse(at) <= Date.parse(d.startedAt);
  const endedLast = (deliveries) => deliveries.filter((o) => isWithin(o.endedAt)).sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt))[0]?.number ?? null;
  const [mergedBranch, previousNumber] = await Promise.all([
    d.trigger === "push" && d.sha && !d.tag ? api("GET", path + "/commits/" + d.sha).then(({ landing }) => (landing?.commitSHA === d.sha && landing.branch) || null, () => null) : null,
    d.startedAt ? api("GET", path + "/environments/" + d.environmentID + "/deliveries?cursor=" + d.number).then(({ deliveries }) => endedLast(deliveries), () => null) : null]);
  return { mergedBranch, previousNumber };
}
