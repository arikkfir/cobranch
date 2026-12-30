import { plainText } from "./ansi.js";
import { api, apiPage } from "./api.js";
import { andLeft, deliveryGlyphs, deliveryWaitedThenRan, dryRunWord, ended, running, sha, standing, tries, wouldChange } from "./deliveries.js";
import { queuedNote } from "./deliverywaits.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { clusterName, environmentBranch, environmentWords, refIcon } from "./environments.js";
import { healthWord, notesLog, releaseWord } from "./facts.js";
import { age, cantStart, capitalized, commitLink, doing, doingOrState, fromNow, plural, shortSHA, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { readTagged } from "./live.js";
import { candidateFor, candidateName } from "./mergequeue.js";
import { chartOf } from "./releases.js";
import { render } from "./router.js";
import { follows } from "./state.js";
import { ghostButton, link, primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, cardNote, cardSection, emptyCard, fact, factsOf, listOf, listRow, rowAside } from "./ui/containers.js";
import { actionsCell, actionsColumn, cell, cellNothing, codeCell, mutedCell, table, tableBody, tableRow } from "./ui/data.js";
import { menuItem, moreButton } from "./ui/overlay.js";
import { statusIcon, statusWord } from "./ui/status.js";

// An environment as the Figma file's Branch · Environment screens and its own page draw it: its health and how it stands
// as Status words, its Facts, its objects in a table, and its deliveries, resyncs left out.

// retrying is what e's status line adds after a failed delivery: when the controller tries again, or that it gave up.
function retrying(e) {
  if (e.state === "error") return " · gave up retrying";
  const minuteCount = tries(e);
  if (minuteCount === null) return "";
  return " · tries again " + (minuteCount < 1 ? "now" : "in " + plural(minuteCount, "minute"));
}

// numbered is how a delivery stands, as an environment's status line says it: its number, then its standing.
function numbered(at, d) {
  const [text, danger] = standing(at, d);
  return [["#" + d.number + " ", text], danger];
}

// statusText is what e's status line says after its revision: its newest delivery, or what it waits for, then the
// last that delivered it, with how long that took; and for a paused environment behind its branch, that the push
// waits. head is its branch's head, when known. It says it in parts, whose commits link their pages through at.commit.
function statusText(at, e, list, head) {
  const newest = list[0];
  const pending = list.find((d) => !ended(d));
  const last = list.find((d) => d.state === "succeeded" && d.kind === "deliver");
  let text, danger = false;
  // A resync is not in list, so a failed one, of found drift or a look at Terraform roots, comes from e's newest of
  // any kind.
  const latest = e.latestDelivery;
  const failed = latest && latest.state === "failed" && (!newest || latest.number >= newest.number) ? latest : null;
  if (failed) {
    [text, danger] = numbered(at, failed);
    text = [text, retrying(e)];
  } else if (newest && newest.state === "cancelled") [text, danger] = numbered(at, newest);
  else if (pending) {
    [text] = numbered(at, pending);
    const busy = pending.state === "queued" && list.find((d) => d !== pending && running(d));
    if (busy) text = [text, ", waiting for #" + busy.number + " to finish " + busy.state];
  } else if (last) {
    text = "#" + last.number + (last.dryRun ? " dry run " : " delivered ") + fromNow(last.endedAt) + " · " + deliveryWaitedThenRan(last) +
      (last.dryRun ? ": " + wouldChange(last) : "");
  }
  else text = "Nothing delivered yet";
  if (e.paused && e.sync === "out_of_sync" && !pending) {
    text = [text, " · ", head && head !== e.revision ? [commitLink(at, head), " was pushed since and waits"] : "a push since waits", " until the environment resumes"];
  }
  return [text, danger];
}

// statusLines are e's status: its health and how it stands, the commit it holds and what its deliveries say, then its
// URL; while a teardown runs, that alone. Its objects are those of the last apply until the teardown ends, so the line
// counts none as remaining.
function statusLines(at, e, list, head) {
  const teardown = list[0] && list[0].kind === "teardown" && !ended(list[0]) ? list[0] : null;
  const url = e.url ? h("p", { class: "environment-line" }, icon("globe"), link(e.url, e.url, { class: "environment-url", target: "_blank", rel: "noopener" })) : null;
  if (teardown) {
    return [h("p", { class: "environment-line" }, statusWord("info", "loader-circle", "Deleting"), h("span", { class: "environment-text" }, "Teardown #" + teardown.number +
      " deletes what the environment holds · " + (teardown.startedAt ? "started " + fromNow(teardown.startedAt) : "queued " + fromNow(teardown.queuedAt))))];
  }
  const [text, danger] = statusText(at, e, list, head);
  return [h("p", { class: "environment-line" }, healthWord(e.health), environmentWords(e, list.find((d) => !ended(d))), e.revision ? ["at", sha(at, e.revision)] : null,
    h("span", { class: "environment-text" + (danger ? " tone-danger" : "") }, e.revision ? "· " : "", text)), url];
}

// why is why an environment is torn down: its branch is gone, or, while the branch lives, main's targets no longer give
// it one. An environment of tags is torn down when main drops it or its tags.
const why = (e, live) => (!e.branch ? "main dropped it or its tags" : live ? "main stopped matching the branch" : "the branch was archived");

// tornDown says when e is torn down: once its branch is gone, or main's targets no longer give it one, and while a
// teardown runs, why it does. live is whether its branch still is.
function tornDown(e, list, live) {
  const teardown = list[0] && list[0].kind === "teardown" && !ended(list[0]) ? list[0] : null;
  if (teardown) return "Now: " + why(e, live) + " " + fromNow(teardown.queuedAt);
  if (!e.branch) return "When main drops it or its tags";
  return e.branch === "main" ? "When main stops matching it" : "When the branch is archived, or when main stops matching it";
}

// rendered names what a root renders: its kind, then its directory, or a chart of a chart repository or a registry
// as a delivery's log names it.
const rendered = (r) => r.kind + " " + (!r.chart ? r.path : r.chart.name + " " + r.chart.version + (r.chart.repository ? " of " + r.chart.repository : ""));

// facts are e's cluster, but to a visitor, its namespace, what its branch's head renders, when it is torn down, and,
// in dry mode, that its deliveries apply nothing.
const facts = (e, list, live, visitor) => factsOf(
  visitor ? null : fact("Cluster", clusterName(e, "This installation’s cluster")),
  fact("Namespace", e.namespace, { code: true }),
  fact("Renders", e.renders.length ? e.renders.map(rendered).join(" · ") : h("span", { class: "environment-quiet" }, "Nothing: no root renders for it"), { code: e.renders.length > 0 }),
  fact("Torn down", tornDown(e, list, live)),
  e.dryRun ? fact("Mode", "Dry run: deliveries plan and compare, and apply nothing") : null);

// objectsTable is what e holds, as its last apply recorded it, each with its kind, health, how much of it is ready and
// its age.
function objectsTable(objects) {
  if (!objects.length) return [cardSection("Objects"), cardNote("Nothing applied yet.")];
  const latestDelivery = Math.max(...objects.map((o) => o.delivery || 0));
  const row = (o) => tableRow([
    codeCell(o.name, { cut: true, title: (o.namespace ? o.namespace + "/" : "") + o.name }),
    mutedCell(o.kind),
    cell([healthWord(o.health), o.message ? h("p", { class: "environment-message" + (o.health === "degraded" ? " tone-danger" : "") }, o.message) : null]),
    cell(o.readiness || cellNothing()),
    mutedCell(o.createdAt ? age(o.createdAt) : cellNothing(), { title: o.createdAt ? whenExactly(o.createdAt) : null })]);
  return [cardSection("Objects", objects.length + " applied" + (latestDelivery ? " by #" + latestDelivery : "")),
    table("Objects", ["Object", "Kind", "Health", "Ready", "Age"], tableBody(objects.map(row)), { fixed: true, class: "environment-objects" })];
}

// openNotes opens a release's notes in a dialog (Repository · Environment · Release notes): what Helm rendered from its
// chart's NOTES.txt for the revision, as Helm stores it.
function openNotes(r) {
  const chart = chartOf(r);
  openDialog({ title: "Notes · " + r.name, wide: true, body: [h("div", { class: "caption" }, "NOTES.txt of revision " + r.revision + (chart ? ", chart " + chart : "") + ", as Helm rendered it."),
    notesLog(r.notes)] });
}

// releasesTable is the Helm releases e holds, each with its namespace, chart, revision and Helm's status of it, and
// Notes, which opens what its chart's NOTES.txt rendered; nothing when it holds none.
function releasesTable(releases) {
  if (!releases.length) return null;
  const row = (r) => tableRow([
    codeCell(r.name, { title: "Root " + r.root + (r.delivery ? ", recorded by #" + r.delivery : "") }),
    codeCell(r.namespace, { title: r.namespace }),
    mutedCell(chartOf(r) || cellNothing()),
    cell(String(r.revision)),
    cell(r.status ? releaseWord(r.status) : cellNothing()),
    actionsCell(r.notes ? ghostButton("Notes", { size: "xs", title: "Read the notes of " + r.name + "'s chart", onclick: () => openNotes(r) }) : null)]);
  return [cardSection("Releases", plural(releases.length, "release")),
    table("Releases", ["Release", "Namespace", "Chart", "Revision", "Status", actionsColumn], tableBody(releases.map(row)), { fixed: true, cut: true, class: "environment-releases" })];
}

// deliveryAside is the end of a Delivery row: when it ended and how long it waited, then ran, why it failed, or what
// it waits on and how long it has left.
function deliveryAside(d) {
  if (d.state === "succeeded") return [fromNow(d.endedAt) + " · " + deliveryWaitedThenRan(d) + (d.dryRun ? " · " + wouldChange(d) : ""), false];
  if (d.state === "failed") return [fromNow(d.endedAt || d.queuedAt) + " · failed" + (d.reason ? ": " + plainText(d.reason) : ""), true];
  if (d.state === "cancelled") return [fromNow(d.endedAt || d.queuedAt) + " · cancelled" + (d.reason ? ": " + plainText(d.reason) : ""), false];
  if (d.state === "waiting") return ["pushed " + fromNow(d.queuedAt) + " · waiting for a member", false];
  if (d.state === "queued") return ["queued " + fromNow(d.queuedAt) + queuedNote(d, cantStart(d)) + andLeft(d), false];
  return ["started " + fromNow(d.startedAt || d.queuedAt) + " · " + doingOrState(d) + andLeft(d), false];
}

// deliveryRow is one of e's deliveries: its state's icon, its number, linking to its page, its commit and the commit's
// subject, or what tears it down, Dry run when it applied nothing, and how it went; Start while it waits, for a viewer holding delivery.run.
function deliveryRow({ path, at, can, fail }, e, d, live) {
  const [glyph, tone, word] = d.kind === "teardown" && d.state !== "failed" ? ["trash-2", "neutral", "Teardown"] : deliveryGlyphs[d.state];
  const what = d.kind === "teardown" ? "Teardown: " + why(e, live) : [sha(at, d.sha), " ", d.subject];
  const [aside, danger] = deliveryAside(d);
  const start = d.state === "waiting" && can("delivery.run") ? primaryButton("Start", { size: "xs", glyph: "play", title: "Start #" + d.number + ", delivering " + shortSHA(d.sha) + " to " + e.target.displayName, onclick: () => {
      showBusy(start);
      api("POST", path + "/deliveries/" + d.number + "/start").then(render).catch((err) => { showReady(start); fail(err); });
    } }) : null;
  return listRow({ lead: statusIcon(tone, glyph, capitalized(doing(d)) || word + (d.reason ? ": " + plainText(d.reason) : "")), line: true,
    title: h("span", { title: "Open #" + d.number + ": its roots and their logs" }, "#" + d.number), href: at.delivery(d.environmentID, d.number), code: true, meta: what },
  d.dryRun ? dryRunWord() : null, rowAside(aside, { class: danger ? "delivery-failed" : null, title: whenExactly(d.endedAt || d.startedAt || d.queuedAt) }), start);
}

// deliveriesList is e's deliveries of commits and teardowns, newest first, with a button that lists older ones; the
// page stops following what it shows once the viewer lists them, which a draw would drop.
function deliveriesList(ctx, e, first, live) {
  const list = listOf(first.data.deliveries.map((d) => deliveryRow(ctx, e, d, live)));
  let next = first.next;
  const older = ghostButton("Older deliveries", { size: "xs", class: "environment-older", hidden: !next, onclick: async () => {
    follows(null);
    showBusy(older);
    try {
      const page = await apiPage(next);
      list.append(...page.data.deliveries.map((d) => deliveryRow(ctx, e, d, live)));
      next = page.next;
      older.hidden = !next;
    } catch (err) {
      ctx.fail(err);
    } finally {
      showReady(older);
    }
  } });
  const none = cardNote(candidateFor(e.candidate, e.branch)
    ? h("span", {}, "No deliveries yet. The merge queue delivers the candidate's commit here.")
    : h("span", {}, "No deliveries yet. A push to ", h("code", {}, e.branch), " delivers it."));
  return [cardSection("Deliveries", "Commits and teardowns; resyncs are not listed"),
    first.data.deliveries.length ? list : none, older];
}

// act asks the API to redeliver (Sync now), pause or resume e, then draws the page again.
const act = ({ path, fail }, e, verb, button) => {
  if (button) showBusy(button);
  api("POST", path + "/environments/" + e.id + "/" + verb).then(render).catch((err) => { if (button) showReady(button); fail(err); });
};

// actions are e's header buttons: Open where it answers, until a teardown deletes it; Sync now, or Resume while it is paused, for a viewer
// holding delivery.run; and its menu, which pauses or resumes it and, off its own page, opens it.
function actions(ctx, e, list, page) {
  const { at, can } = ctx;
  const may = can("delivery.run");
  const tearing = list[0] && list[0].kind === "teardown" && !ended(list[0]);
  const name = environmentName(e);
  const head = candidateFor(e.candidate, e.branch) ? "the candidate's commit" : e.branch ? "the head of " + e.branch : e.tag ? "tag " + e.tag : "its last tag";
  const open = e.url && !tearing ? secondaryButton("Open", { size: "xs", glyph: "globe", href: e.url, target: "_blank", rel: "noopener", title: "Open " + e.url }) : null;
  const main = !may ? null : e.paused ? primaryButton("Resume", { size: "xs", glyph: "play", disabled: tearing, title: "Resume " + name + " and deliver " + head, onclick: (ev) => act(ctx, e, "resume", ev.currentTarget) })
    : secondaryButton("Sync now", { size: "xs", glyph: "refresh-cw", disabled: tearing, title: "Deliver " + head + " to " + name + " again", onclick: (ev) => act(ctx, e, "redeliver", ev.currentTarget) });
  // On its own page, the menu holds only Pause or Resume, which a teardown takes away.
  if (page && (!may || tearing)) return [open, main];
  return [open, main, moreButton("More", () => [
    page ? null : menuItem("Open its page", { glyph: "globe", href: at.environment(e.id), "data-nav": "" }),
    may && !tearing ? menuItem(e.paused ? "Resume" : "Pause: take no delivery until resumed", { glyph: e.paused ? "play" : "circle-pause", onclick: () => act(ctx, e, e.paused ? "resume" : "pause") }) : null])];
}

// environmentCard is e's card: its target, and its branch or tag on its own page; Open, Sync now or Resume, and its menu;
// its status; its facts; its Helm releases, for a member; its objects; and its deliveries, which it follows with
// ctx.follow(path, tag) as an apply progresses. head is its branch's head, when known, and live whether the branch
// still is.
// On its own page, Copy branch name follows the branch, and Copy tag name the tag.
export async function environmentCard(ctx, e, { page = false, head = "", live = true } = {}) {
  const { path, at, follow, orgCan } = ctx;
  const visitor = !orgCan("org.read");
  const base = path + "/environments/" + e.id;
  const deliveries = base + "/deliveries?" + new URLSearchParams([["kind", "deliver"], ["kind", "teardown"]]);
  // A visitor reads no releases; releases that can't be read, as from a rest-server of the release before while a
  // rollout replaces it, leave the section out.
  const [objectsAnswer, releasesAnswer, first] = await Promise.all([readTagged(base + "/objects"),
    visitor ? null : readTagged(base + "/releases").catch(() => null), apiPage(deliveries)]);
  follow(base + "/objects", objectsAnswer.tag);
  if (releasesAnswer) follow(base + "/releases", releasesAnswer.tag);
  follow(deliveries, first.tag);
  const objects = objectsAnswer.data.objects;
  const releases = releasesAnswer ? releasesAnswer.data.releases : [];
  const list = first.data.deliveries;
  return card({ title: e.target.displayName, mark: page ? [refIcon(e), environmentBranch(at, e)] : null, actions: actions(ctx, e, list, page),
    class: "environment-card", "aria-label": environmentName(e) },
    h("div", { class: "environment-status" }, statusLines(at, e, list, head)), facts(e, list, live, visitor), releasesTable(releases), objectsTable(objects), deliveriesList(ctx, e, first, live));
}

// environmentName is an environment's target and the branch it delivers, as text, or the tag an environment of tags
// was last given; its target alone before its first tag. A merge queue candidate's environment names the queued branch
// and the candidate instead, since the candidate's own branch is hidden.
function environmentName(e) {
  const candidate = candidateFor(e.candidate, e.branch);
  const ref = candidate ? candidateName(candidate) : e.branch || e.tag;
  return e.target.displayName + (ref ? " of " + ref : "");
}

// archivedDeliveries is an archived branch's Environment tab: the deliveries of commits and teardowns to every
// environment it had, newest first, the teardowns its archiving queued among them; or that it had none. Nobody starts
// one there. It follows them with ctx.follow(path, tag) until every environment there is torn down, after which none has
// another delivery. A page of nothing but teardowns that succeeded may leave out older ones still under way, so it reads
// on until a page says, and follows that page beside the first.
export async function archivedDeliveries(ctx, b) {
  const deliveries = ctx.path + "/archived-branches/" + b.id + "/deliveries?" + new URLSearchParams([["kind", "deliver"], ["kind", "teardown"]]);
  const first = await apiPage(deliveries);
  const isTornDown = (d) => d.kind === "teardown" && d.state === "succeeded";
  let path = deliveries, page = first;
  const listed = [...first.data.deliveries];
  while (page.next && page.data.deliveries.every(isTornDown)) {
    path = deliveries + "&" + new URLSearchParams({ cursor: new URL(page.next).searchParams.get("cursor") });
    page = await apiPage(path);
    listed.push(...page.data.deliveries);
  }
  const newest = new Map(listed.toReversed().map((d) => [d.environmentID, d]));
  if (![...newest.values()].every(isTornDown)) {
    ctx.follow(deliveries, first.tag);
    if (page !== first) ctx.follow(path, page.tag);
  }
  if (!first.data.deliveries.length) return [emptyCard("globe", "No environment", "No target delivered " + b.name + " while it lived.")];
  return [card({ title: "Environments", meta: "Torn down when the branch was archived", class: "environment-card", "aria-label": "Deliveries of " + b.name },
    deliveriesList({ ...ctx, can: () => false }, { branch: b.name }, first, false))];
}

// environmentsOf draws a branch's environments, as its Environment tab does: a card each, or why it has none.
export async function environmentsOf(ctx, b, envs) {
  if (!envs.length) {
    return [emptyCard("globe", "No environment", "No target in /cobranch.yaml on main matches " + b.name +
      ". Add its pattern to a target’s branches on main to deliver this branch.")];
  }
  return Promise.all(envs.map((e) => environmentCard(ctx, e, { head: b.head })));
}
