import { plainText } from "./ansi.js";
import { api, apiPage } from "./api.js";
import { andLeft, deliveryGlyphs, deliveryWaitedThenRan, dryRunWord, sha, wouldChange } from "./deliveries.js";
import { queuedNote } from "./deliverywaits.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { notesLog } from "./facts.js";
import { cantStart, capitalized, doing, doingOrState, fromNow, shortSHA, whenExactly } from "./format.js";
import { candidateFor } from "./mergequeue.js";
import { chartOf } from "./releases.js";
import { render } from "./router.js";
import { why } from "./sentences/environmentpage.js";
import { follows } from "./state.js";
import { ghostButton, primaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, cardNote, cardSection, emptyCard, listOf, listRow, rowAside } from "./ui/containers.js";
import { statusIcon } from "./ui/status.js";

// What the pages that draw environments share (lib/environmentpage.js, lib/branch.js, lib/delivery.js): what acts on one, what
// a root of it renders and its chart's notes; and the deliveries that an archived branch had, resyncs left out.

// rendered names what a root renders: its kind, then its directory, or a chart of a chart repository or a registry
// as a delivery's log names it.
export const rendered = (r) => r.kind + " " + (!r.chart ? r.path : r.chart.name + " " + r.chart.version + (r.chart.repository ? " of " + r.chart.repository : ""));

// openNotes opens a release's notes in a dialog (Repository · Environment · Release notes): what Helm rendered from its
// chart's NOTES.txt for the revision, as Helm stores it.
export function openNotes(r) {
  const chart = chartOf(r);
  openDialog({ title: "Notes · " + r.name, wide: true, body: [h("div", { class: "caption" }, "NOTES.txt of revision " + r.revision + (chart ? ", chart " + chart : "") + ", as Helm rendered it."),
    notesLog(r.notes)] });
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

// startDelivery is the button, called name, that starts delivery d to e, which waits for a member, then draws the page again.
export function startDelivery({ path, fail }, e, d, name, size) {
  const button = primaryButton(name, { size, glyph: "play", title: "Start #" + d.number + ", delivering " + shortSHA(d.sha) + " to " + e.target.displayName, onclick: () => {
    showBusy(button);
    api("POST", path + "/deliveries/" + d.number + "/start").then(render).catch((err) => { showReady(button); fail(err); });
  } });
  return button;
}

// deliveryRow is one of e's deliveries: its state's icon, its number, linking to its page, its commit and the commit's
// subject, or what tears it down, Dry run when it applied nothing, and how it went; Start while it waits, for a viewer holding delivery.run.
function deliveryRow(ctx, e, d, live) {
  const { at, can } = ctx;
  const [glyph, tone, word] = d.kind === "teardown" && d.state !== "failed" ? ["trash-2", "neutral", "Teardown"] : deliveryGlyphs[d.state];
  const what = d.kind === "teardown" ? "Teardown: " + why(e, live) : [sha(at, d.sha), " ", d.subject];
  const [aside, danger] = deliveryAside(d);
  const start = d.state === "waiting" && can("delivery.run") ? startDelivery(ctx, e, d, "Start", "xs") : null;
  return listRow({ lead: statusIcon(tone, glyph, capitalized(doing(d)) || word + (d.reason ? ": " + plainText(d.reason) : "")), line: true,
    title: h("span", { title: "Open #" + d.number + ": its roots and their logs" }, "#" + d.number), href: at.delivery(d.environmentID, d.number), code: true, meta: what },
  d.dryRun ? dryRunWord() : null, rowAside(aside, { class: danger ? "delivery-failed" : null, title: whenExactly(d.endedAt || d.startedAt || d.queuedAt) }), start);
}

// deliveriesList is e's deliveries of commits and teardowns, newest first, with a button that lists older ones; the
// page stops following what it shows once the viewer lists them, which a draw would drop. live is whether e's branch
// still is.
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
export const act = ({ path, fail }, e, verb, button) => {
  if (button) showBusy(button);
  api("POST", path + "/environments/" + e.id + "/" + verb).then(render).catch((err) => { if (button) showReady(button); fail(err); });
};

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
