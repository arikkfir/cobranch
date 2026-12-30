// An environment's own page (Figma "An environment"): a sentence on what it runs, the repository's environments as rows of
// stops, this one's picked, and its card: what waits or is wrong, what runs there, what it ran before, and where it runs.

import { api, apiPage } from "./api.js";
import { copyBranchName, copyTagName } from "./code.js";
import { deliveryWaitedThenRan, ended, isTornDown, took } from "./deliveries.js";
import { deliveryStopNames, deliveryStops } from "./deliverystops.js";
import { h } from "./dom.js";
import { act, rendered, startDelivery } from "./environment.js";
import { environmentParts } from "./environmentparts.js";
import { addressLink, clusterName } from "./environments.js";
import { cantStart, doingOrState, shortSHA, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { readTagged } from "./live.js";
import { candidateFor } from "./mergequeue.js";
import { keptCurrent } from "./runs.js";
import { deliveryStep, environmentAbout, environmentNotices, firstWords, noParts, replaces, rootCounts, standingWords, tornDownWhen } from "./sentences/environmentpage.js";
import { environmentCounts, environmentLead, environmentName, environmentStanding } from "./sentences/environments.js";
import { follows } from "./state.js";
import { ghostButton, link, primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { cardNote, cardPart, emptyCard, fact, factsAcross, hero, notice, settingsCard } from "./ui/containers.js";
import { historyOf, historyStep, partsOf, stopRow, stopRows } from "./ui/data.js";

// shownEnvironmentCount, shownPartCount and shownStepCount are how many environments, parts and deliveries the page shows
// until its viewer asks for more. unfolded are the environments, by ID, whose parts and whose deliveries the viewer asked
// for, which the page keeps while it draws itself again.
const shownEnvironmentCount = 6, shownPartCount = 7, shownStepCount = 5;
const unfolded = { parts: new Set(), history: new Set() };

// environmentPage is the page of environment id. It follows the repository's environments, which say how this one stands and
// once it is gone, its objects and its deliveries.
export async function environmentPage(ctx, id) {
  const { path, at, follow, orgCan, root } = ctx;
  const answer = await readTagged(path + "/environments");
  follow(path + "/environments", answer.tag);
  const environments = answer.data.environments, e = environments.find((o) => o.id === id);
  const all = { href: root + "/environments", "data-nav": "" };
  if (!e) return [emptyCard("globe", "No such environment", "This repository has no such environment, or it was torn down.", secondaryButton("All environments", all), { titleTag: "h1" })];
  ctx.nameCrumb({ label: environmentName(e) });
  const member = orgCan("org.read"), shown = shownWith(environments, e), more = environments.length - shown.length;
  const deliveryOf = once((o) => broughtBy(path, o)), rootsOf = once((number) => api("GET", path + "/deliveries/" + number + "/roots").then(({ roots }) => roots, () => null));
  const [read, ...stops] = await Promise.all([readOf(ctx, e, member, deliveryOf), ...shown.map((o) => (member ? stopsOf(o, deliveryOf, rootsOf) : null))]);
  const lead = environmentLead(e), known = [e.revision, e.latestDelivery && e.latestDelivery.sha].filter(Boolean).map(shortSHA);
  const rows = shown.map((o, i) => stopRow({ glyph: o.branch === "main" ? "globe" : o.branch ? "box" : "tag", tone: environmentStanding(o).tone, title: environmentName(o), href: at.environment(o.id), meta: whatRuns(o),
    stops: stops[i], words: standingWords(o), selected: o === e }));
  return [h("div", { class: "environment-page" }, hero(coded(lead.now, known), lead.rest && coded(lead.rest, known), { tone: lead.tone, size: "m", under: environmentCounts(environments.filter((o) => o !== e), true) }),
    h("div", { class: "environment-rows" }, stopRows("Environments", stops.some(Boolean) ? deliveryStopNames : null, rows, { pickedOnPhone: true }),
      environments.length > 1 ? ghostButton("All " + environments.length + " environments", { size: "s", class: more ? null : "environment-all-on-phone", ...all }) : null),
    await environmentPageCard(ctx, e, read, member, rootsOf))];
}

// shownWith are the environments that the page shows beside e: main's first, then in their order.
function shownWith(environments, e) {
  const ordered = environments.toSorted((a, b) => (b.branch === "main") - (a.branch === "main")), shown = ordered.slice(0, shownEnvironmentCount);
  return shown.includes(e) ? shown : [...shown.slice(0, -1), e];
}

// once is read, which asks for what a key names, asking once for each key.
function once(read) {
  const answers = new Map();
  return (key) => {
    if (!answers.has(key)) answers.set(key, read(key));
    return answers.get(key);
  };
}

// broughtBy is the delivery that says how far e is: its newest, unless that looked at what an earlier one brought and found
// nothing to do, or null without one or while it can't be read.
async function broughtBy(path, e) {
  const d = e.latestDelivery;
  if (!d || d.kind === "deliver" || d.state !== "succeeded") return d || null;
  return api("GET", path + "/environments/" + e.id + "/deliveries?kind=deliver&limit=1").then(({ deliveries }) => deliveries[0] || null, () => null);
}

// stopsOf are the stops of e's row, or null for one that nothing was delivered to, that is being deleted, or whose delivery's
// roots can't be read.
async function stopsOf(e, deliveryOf, rootsOf) {
  const d = isTornDown(e.latestDelivery) ? null : await deliveryOf(e);
  const roots = d && await rootsOf(d.number);
  return roots ? deliveryStops(d, roots, e.health) : null;
}

// whatRuns is where what e runs comes from: its branch or its tag, and the commit.
function whatRuns(e) {
  const candidate = candidateFor(e.candidate, e.branch), ref = candidate ? candidate.branch || "merge queue" : e.branch || (e.tag ? "tag " + e.tag : null);
  return [ref, e.revision ? shortSHA(e.revision) : null].filter(Boolean).join(" \u00b7 ");
}

// coded is text with the commits it names, those of known, in code type.
const coded = (text, known) => (known.length ? text.split(new RegExp("(" + known.join("|") + ")")).map((part) => (known.includes(part) ? h("code", {}, part) : part)) : text);

// readOf reads what e's card says beside e itself: its objects and its deliveries, which the page follows, its Helm releases
// for a member, how its target's deliveries went, and, while it is torn down, whether its branch still is. The page goes
// without the releases and without how the deliveries went where they can't be read.
async function readOf({ path, follow }, e, member, deliveryOf) {
  const base = path + "/environments/" + e.id, listed = base + "/deliveries?" + new URLSearchParams([["kind", "deliver"], ["kind", "teardown"]]);
  const timed = !e.dryRun && (e.branch === "main" || !e.branch) && e.latestDelivery;
  const [objects, deliveries, releases, performance, live] = await Promise.all([readTagged(base + "/objects"), apiPage(listed),
    member ? api("GET", base + "/releases").then((answer) => answer.releases, () => []) : [],
    timed ? deliveryOf(e).then((d) => d && api("GET", path + "/deliveries/" + d.number)).then((d) => d && d.performance).catch(() => null) : null,
    isTornDown(e.latestDelivery) ? branchLives(path, e) : true]);
  follow(base + "/objects", objects.tag);
  follow(listed, deliveries.tag);
  return { objects: objects.data.objects, deliveries, releases, performance, live };
}

// branchLives is whether e's branch still is, which says why e is torn down. An environment of tags has none.
async function branchLives(path, e) {
  if (!e.branch) return true;
  return api("GET", path + "/branches/" + encodeURIComponent(e.branch)).then(() => true, (err) => {
    if (err.status === 404) return false;
    throw err;
  });
}

// environmentPageCard is e's card, of what readOf read. An environment that names no namespace has nothing in a cluster: its
// card says what it delivers instead.
async function environmentPageCard(ctx, e, { objects, deliveries, releases, performance, live }, member, rootsOf) {
  const { at, can } = ctx, list = deliveries.data.deliveries, may = can("delivery.run") && !isTornDown(e.latestDelivery);
  const held = list.find((d) => d.kind === "deliver" && replaces(d)), address = addressLink(e);
  const roots = member && held ? await rootsOf(held.number) : null, parts = environmentParts(at, e, { objects, releases, held, roots: roots || [] }), delivers = rootCounts(roots || []);
  const notices = environmentNotices(e, list, live).map(({ tone, title, text, opened, started }) => notice(tone, title, text,
    opened ? secondaryButton("Open the delivery", { size: "s", href: at.delivery(e.id, opened.number), "data-nav": "" }) : started && may ? startDelivery(ctx, e, started, "Start it", "s") : null));
  return settingsCard({ title: environmentName(e), about: h("span", { class: "environment-about" }, address, h("span", {}, environmentAbout(e, performance))), actions: may ? cardActions(ctx, e, list) : [] }, notices,
    h("div", { class: "environment-columns" }, cardPart(e.namespace ? "What runs there" : "What it delivered", partsPart(at, e, parts, noParts(e, { held, roots, isMember: member }))), cardPart("What it ran before", historyPart(ctx, e, deliveries))),
    e.namespace ? cardPart("Where it runs", factsAcross(refFact(at, e), member ? fact("Cluster", clusterName(e, "This installation's cluster")) : null, fact("Namespace", e.namespace, { code: true }),
      fact("Renders", e.renders.length ? e.renders.map(rendered).join(" \u00b7 ") : "Nothing: no root renders for it", { code: e.renders.length > 0 }), fact("Torn down", tornDownWhen(e))))
      : cardPart("How it is delivered", factsAcross(refFact(at, e), delivers ? fact("Delivers", delivers) : null, fact("Torn down", tornDownWhen(e)))));
}

// cardActions are what a member may do to e: resume it while it is paused, else pause it, or deliver its commit again, which
// a delivery that waits for the member comes before.
function cardActions(ctx, e, list) {
  const candidate = candidateFor(e.candidate, e.branch), name = environmentName(e);
  const head = candidate ? "the candidate's commit" : e.branch ? "the head of " + e.branch : e.tag ? "tag " + e.tag : "its last tag";
  if (e.paused) return primaryButton("Resume", { size: "l", glyph: "play", title: "Resume " + name + ", and deliver " + head, onclick: (ev) => act(ctx, e, "resume", ev.currentTarget) });
  const deliver = list.some(({ state }) => state === "waiting") ? secondaryButton : primaryButton;
  return [secondaryButton("Pause", { size: "l", glyph: "circle-pause", title: "Take no delivery to " + name + " until it is resumed", onclick: (ev) => act(ctx, e, "pause", ev.currentTarget) }),
    deliver("Deliver again", { size: "l", glyph: "refresh-cw", title: "Deliver " + head + " to " + name + " again", onclick: (ev) => act(ctx, e, "redeliver", ev.currentTarget) })];
}

// partsPart is what runs in e, its parts, or without any none, the words that say why, and what its first delivery does.
function partsPart(at, e, parts, none) {
  const d = e.latestDelivery;
  if (!parts.length) return cardNote(!e.revision && d && !ended(d) && !cantStart(d) && d.startedAt ? [none + " ", link("Delivery #" + d.number, at.delivery(e.id, d.number), { "data-nav": "" }), " is " + doingOrState(d) + "."] : none);
  // One more takes the place that its button would.
  const shown = unfolded.parts.has(e.id) || parts.length <= shownPartCount + 1 ? parts.length : shownPartCount;
  const list = partsOf(parts.slice(0, shown)), rest = parts.slice(shown);
  const more = rest.length ? ghostButton("Show " + rest.length + " more", { size: "s", onclick: () => {
    unfolded.parts.add(e.id);
    list.append(...rest);
    more.remove();
  } }) : null;
  return [list, more];
}

// historyPart is what e ran before: its deliveries of commits and its teardowns, newest first, the first of them, with a
// button that shows those before them. The page stops following what it shows once the viewer reads on past its first page,
// which a draw would drop.
function historyPart(ctx, e, { data, next }) {
  let follower = null; // the delivery after those not shown yet that ended what they brought
  const stepOf = (d) => {
    const step = deliveryStep(d, follower);
    if (replaces(d)) follower = d;
    return historyStep({ ...step, href: ctx.at.delivery(d.environmentID, d.number), code: d.sha ? commitCode(ctx.at, d.sha) : null,
      took: d.startedAt ? keptCurrent(() => took(d.startedAt, d.endedAt), !ended(d)) : null, whole: [step.words, whenExactly(d.endedAt || d.startedAt || d.queuedAt), deliveryWaitedThenRan(d)].join(" \u00b7 ") });
  };
  const folded = [...data.deliveries]; // those read and not shown yet
  if (!folded.length) return cardNote(firstWords(e));
  const take = () => folded.splice(0, unfolded.history.has(e.id) ? folded.length : shownStepCount).map(stepOf);
  const list = historyOf("What " + environmentName(e) + " ran before", take());
  const older = ghostButton("Older deliveries", { size: "s", hidden: !folded.length && !next, onclick: async () => {
    unfolded.history.add(e.id);
    try {
      if (!folded.length) {
        follows(null);
        showBusy(older);
        const page = await apiPage(next);
        folded.push(...page.data.deliveries);
        next = page.next;
      }
      list.append(...take());
      older.hidden = !next;
    } catch (err) {
      ctx.fail(err);
    } finally {
      showReady(older);
    }
  } });
  return [list, older];
}

// commitCode is a commit's short SHA, linking to it for whoever may read it.
const commitCode = (at, sha) => (at.commit ? link(shortSHA(sha), at.commit(sha), { "data-nav": "", title: sha }) : h("code", {}, shortSHA(sha)));

// refFact is the branch or the tag that e runs, with its copy button; for a merge queue candidate's, the queued branch, or the
// merge queue for a visitor, who may not read which it tests. It is null for one of tags before its first.
function refFact(at, e) {
  const candidate = candidateFor(e.candidate, e.branch), branch = candidate ? candidate.branch : e.branch;
  if (branch) return fact("Branch", [icon("git-branch"), " ", link(branch, at.branchPage(branch, "environment"), { "data-nav": "" }), candidate ? null : copyBranchName(branch)], { code: true });
  if (candidate) return fact("Branch", "Merge queue");
  return e.tag ? fact("Tag", [icon("tag"), " ", link(e.tag, at.history(e.tag), { "data-nav": "" }), copyTagName(e.tag)], { code: true }) : null;
}
