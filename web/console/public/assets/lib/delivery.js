// A delivery's page (Repository · Delivery · an environment's; Figma "A delivery"): a sentence on how the delivery stands, which
// is its title, with what can be done about it; its roots, as the stops of a line, or in columns where some go side by side; what
// became of the root that matters or that its viewer picks (lib/deliveryroots.js), over that root's log; and beside that what it
// delivered and where (lib/deliveryside.js). Its activity stands at the page's right (lib/deliveryactivity.js).

import { api, apiPage } from "./api.js";
import { ended } from "./deliveries.js";
import { deliveryActivity, factsOf, readBefore } from "./deliveryactivity.js";
import { rootCard } from "./deliveryroots.js";
import { droppedRoots, targetRates, whatItDelivered, whereTo } from "./deliveryside.js";
import { endedRoots, isLine, isPruned, rootRanks } from "./deliverystops.js";
import { awaitedRuns, busyDelivery, waitReason } from "./deliverywaits.js";
import { h } from "./dom.js";
import { startDelivery } from "./environment.js";
import { capitalized } from "./format.js";
import { replaceKeeping } from "./keepstate.js";
import { setupContainers, shownLog } from "./livelog.js";
import { logReader } from "./logreader.js";
import { addLogLines, streamedLog, wholeLog } from "./logview.js";
import { pageActivity, pageTabs } from "./pageactivity.js";
import { go, unlessLeft } from "./router.js";
import { pickedShower } from "./scroll.js";
import { deliveryLead, failureText, foundText, logWords, noRootLog, noRoots, noVisitors, rootName, rootStop } from "./sentences/delivery.js";
import { environmentName } from "./sentences/environments.js";
import { config, follows } from "./state.js";
import { followStream } from "./stream.js";
import { link, primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, emptyCard, hero, notice } from "./ui/containers.js";
import { columnsOfStops, lineOfStops } from "./ui/data.js";

// failedLineCount is how many lines of a failed root's log show at first, its last: what failed it stands there.
const failedLineCount = 40;
// followedPath is the path of the delivery whose stream a page followed last: whoever watched its logs grow keeps all of them.
let followedPath = null;

// deliveryPage is the page of a delivery. Until the delivery ends, the page follows its stream: its roots, and their logs' lines as
// they are written (followDelivery). It draws again whole once the delivery's state changes, all but its activity, which it
// keeps in ctx.kept. It follows its environment, ended or not. A visitor sees how it stands, what it delivered and where, without
// its roots.
export async function deliveryPage(ctx) {
  const { path, at, rest, orgCan, can, root, repo, recrumb, kept } = ctx, deliveryPath = path + "/deliveries/" + rest[1], environmentPath = path + "/environments/" + rest[0];
  const d = /^[1-9][0-9]*$/.test(rest[1]) ? await unlessLeft(api("GET", deliveryPath).catch((err) => {
    if (err.status !== 404 && err.status !== 400) throw err;
    return null;
  })) : null;
  if (d?.environmentID !== rest[0]) return [emptyCard("search", "No delivery #" + rest[1], "This environment has no delivery with that number.", secondaryButton("All its deliveries", { href: at.environment(rest[0]), "data-nav": "" }), { titleTag: "h1" })];
  const member = orgCan("org.read"), streamed = !ended(d), read = await unlessLeft(readOf(path, d, member && !streamed));
  const target = read.e ? environmentName(read.e) : capitalized(d.target);
  recrumb([{ label: repo.slug, href: root, code: true }, { label: "Deliveries", href: root + "/environments" }, { label: target, ...(read.e ? { href: at.environment(d.environmentID) } : {}) },
    { label: String(d.number), windowTitle: "Delivery " + d.number + " to " + target }]);
  const view = { ...read, d, member, isWhole: followedPath === deliveryPath, reportsReadCount: 0, live: streamed && member ? new Map() : null, unfolded: new Set(), picked: null, log: null, drawn: null, card: null };
  const mayDeliver = can("delivery.run"), title = h("div"), line = h("div"), report = h("div"), main = h("div", { class: "run-main" }), side = h("div", { class: "run-side" });
  const showPicked = pickedShower(line);
  // drawAround says how the delivery and its roots stand again, in place: whoever is on a root's stop stays there.
  const drawAround = () => {
    const now = leadHero(ctx, view, mayDeliver), shown = title.firstElementChild;
    if (shown?.outerHTML !== now.outerHTML) replaceKeeping(title, [now]);
    const stops = rootsLine(view, select);
    line.hidden = !stops;
    replaceKeeping(line, stops ? [stops] : []);
    showPicked();
    if (view.roots.length || !view.live) kept.activity?.tell(factsOf(view)); // the stream has yet to send them
    replaceKeeping(side, [whatItDelivered(at, view.d, view.e), whereTo(at, view.d, view.e, member), droppedRoots(view.d, view.roots, view.picked, select), targetRates(view.d)].filter(Boolean));
  };
  const drawReport = () => replaceKeeping(report, [rootCard(view.d, view.picked, view.roots, view)]);
  const draw = () => {
    view.picked = shownRoot(view);
    drawAround();
    main.replaceChildren(...mainPart(path, view, report));
    if (view.picked) drawReport();
  };
  // refresh says how things stand again while the stream fills the logs. The log stays as it is, and so do its reader's place in it
  // and what they look for, until another log shows, as when the next root starts, or when a root's own container starts to log.
  const refresh = () => {
    const picked = shownRoot(view);
    if (picked?.name !== view.picked?.name || (picked && (logOf(view, picked) !== view.log || isLogShown(picked, view.log) !== Boolean(view.card)))) return draw();
    view.picked = picked;
    drawAround();
    if (picked) drawReport();
    view.card?.say(cardWords(view));
  };
  // select shows a root, and names it in the address, so that a reload or a link keeps it.
  const select = (name) => (event) => {
    event?.preventDefault();
    const params = new URLSearchParams(location.search); // the activity's filter is there too
    params.set("root", name);
    history.replaceState(history.state, "", location.pathname + "?" + params);
    draw();
  };
  // sayEnvironment says what becomes of the environment, now e, beside the log, which stays as it is: whether it tries the delivery
  // again, or another came after it, and where the delivery went.
  const sayEnvironment = (e) => {
    view.e = e;
    drawAround();
    return true;
  };
  draw();
  const tabs = kept.tabs ??= pageTabs(ctx.main);
  const activity = deliveryActivity(ctx, d, factsOf(view), { kept: kept.activity, show: () => tabs.show("activity"), onCount: tabs.count });
  if (activity !== kept.activity) Object.assign(kept, { activity, activityBox: pageActivity(activity.el) });
  ctx.follow(environmentPath, read.environmentTag, sayEnvironment);
  if (streamed) await followDelivery(path, deliveryPath, view, refresh, ctx.redraw);
  showPicked();
  return [h("div", { class: "run-page" }, title, tabs.el, line, h("div", { class: "run-parts" }, main, side)), kept.activityBox];
}

// readOf reads what the page of d says beside d itself, all at once: its environment, with the ETag that the page follows it by, or
// null for one torn down since; what it waits for; what came before it (readBefore); and, with whole, its roots, their logs, and
// what they reported. Of a delivery whose stream the page follows, the roots and the logs come from there. Roots that can't be read
// are left out, and logs that can't be are the error, which says why in their place.
async function readOf(path, d, whole) {
  const deliveryPath = path + "/deliveries/" + d.number;
  const [environment, roots, logs, awaited, before] = await Promise.all([apiPage(path + "/environments/" + d.environmentID).catch(() => ({ data: null, tag: null })), whole ? api("GET", deliveryPath + "/roots").then((answer) => endedRoots(d, answer.roots), () => []) : [],
    whole ? api("GET", deliveryPath + "/logs").then((answer) => answer.logs, (err) => err) : [], waitsOn(path, d), readBefore(path, d)]);
  return { e: environment.data, environmentTag: environment.tag, roots, logs, awaited, ...before, reports: await rootReports(path, d, roots) };
}

// rootReports reads what a delivery's page shows of its roots beyond how each stands: what its pods reported of its image,
// bucket and Terraform roots, and the objects its environment holds, for the roots that apply some. It reads only the
// kinds the delivery has. A read that fails, as of an environment torn down since, leaves its roots what they say themselves.
async function rootReports(path, d, roots) {
  const has = (...kinds) => roots.some((r) => kinds.includes(r.kind));
  const read = (wanted, readPath, key) => (wanted ? api("GET", readPath).then((answer) => answer[key], () => []) : []);
  const deliveryPath = path + "/deliveries/" + d.number;
  const [image, bucket, terraform, objects] = await Promise.all([read(has("image"), deliveryPath + "/image-roots", "roots"),
    read(has("bucket"), deliveryPath + "/bucket-roots", "roots"), read(has("terraform"), deliveryPath + "/terraform-roots", "roots"),
    read(has("kubernetes", "helm"), path + "/environments/" + d.environmentID + "/objects", "objects")]);
  return { image, bucket, terraform, objects };
}

// commitRuns are the runs queued delivery d waits for (awaitedRuns), read from every page of its commit's; none for
// one that waits for none, or whose viewer may not list runs.
async function commitRuns(path, d) {
  if (!waitReason(d) || !d.sha) return [];
  const runs = [];
  try {
    for (let next = path + "/runs?" + new URLSearchParams({ sha: d.sha, limit: "100" }); next;) {
      const page = await apiPage(next);
      runs.push(...page.data.runs);
      next = page.next;
    }
  } catch {
    return [];
  }
  return awaitedRuns(runs);
}

// waitsOn reads what queued delivery d waits for: the runs of its commit's jobs, and, when it gives no reason, the
// delivery of its environment that runs before it.
async function waitsOn(path, d) {
  if (d.state !== "queued") return { runs: [], busy: null };
  const [runs, deliveries] = await Promise.all([commitRuns(path, d), waitReason(d) ? []
    : api("GET", path + "/environments/" + d.environmentID + "/deliveries?limit=30").then((page) => page.deliveries, () => [])]);
  return { runs, busy: busyDelivery(d, deliveries) };
}

// leadHero is the sentence that the page opens with (sentences/delivery.js, deliveryLead), beside what the viewer may do: start a
// delivery that waits for a member, or deliver again what its environment's last delivery brought. What the sentence names is a link, or in code.
function leadHero(ctx, { d, e, roots, awaited }, mayDeliver) {
  const { at } = ctx, { now, rest, tone } = deliveryLead(d, roots, { e, awaited, mayStart: mayDeliver });
  const drawn = (part) => (part.code ? h("code", {}, part.code) : part.run ? link(part.run.job.displayName, at.run(part.run.number), { inSentence: true, "data-nav": "", title: "Open run #" + part.run.number })
    : part.delivery ? link(part.words, at.delivery(d.environmentID, part.delivery), { inSentence: true, "data-nav": "" }) : part);
  const action = !mayDeliver || !e ? null : d.state === "waiting" ? startDelivery(ctx, e, d, "Start it", "l")
    : ended(d) && d.kind !== "teardown" && e.latestDelivery?.number === d.number && !e.paused ? deliverAgain(ctx, e) : null;
  return hero(now.map(drawn), rest.length ? rest.map(drawn) : null, { size: "m", leadTone: tone, end: action ? h("div", { class: "run-actions" }, action) : null });
}

// deliverAgain has environment e deliver what it delivers once more, and opens the page of that delivery.
function deliverAgain({ path, at, fail }, e) {
  const what = e.branch ? "the head of " + e.branch : e.tag ? "tag " + e.tag : "its last tag";
  const button = primaryButton("Deliver again", { size: "l", glyph: "refresh-cw", title: "Deliver " + what + " to " + environmentName(e) + " again", onclick: () => {
    showBusy(button);
    api("POST", path + "/environments/" + e.id + "/redeliver").then((d) => go(at.delivery(e.id, d.number))).catch((err) => { showReady(button); fail(err); });
  } });
  return button;
}

// shownRoot is the root that the page shows: the one that the address names, else the first that failed, else the one that runs, or was
// stopped, else the first of those that the delivery ran that changed something, or the first; and none before it has any.
function shownRoot({ d, roots, reports }) {
  const wanted = new URLSearchParams(location.search).get("root"), own = roots.filter((r) => !isPruned(d, r));
  return roots.find((r) => r.name === wanted) || roots.find((r) => r.state === "failed") || roots.find((r) => ["running", "applying", "stopped"].includes(r.state)) || own.find((r) => changedSomething(r, reports)) || own[0] || roots[0] || null;
}

// changedSomething is whether root r changed what it delivers to, as its apply says of its objects, or its pod of its image, its
// bucket or its resources in reports.
const changedSomething = (r, { image, bucket, terraform }) => (r.objects || []).some((o) => o.action !== "unchanged")
  || [image, bucket, terraform].flat().some((report) => report.name === r.name && ["published", "applied", "destroyed", "planned", "pending"].includes(report.state));

// rootsLine is the line of the delivery's roots, a stop each, a link to what became of it: one after another in a line, or, where some start
// together, in a column for each step. Those it pruned alone stand beside the page's main part instead. It is null for a root alone, whose
// card says it all, unless the delivery pruned another, whose card its stop leads back from. A line whose last root brought it live ends in the colour of that.
export function rootsLine({ d, roots, picked }, select) {
  const own = roots.filter((r) => !isPruned(d, r)), ranks = rootRanks(d, own);
  if (roots.length < 2 || !own.length) return null;
  const stopOf = (r) => ({ ...rootStop(d, r), selected: r.name === picked?.name, href: "?root=" + encodeURIComponent(r.name), onclick: select(r.name) });
  if (!isLine(ranks)) {
    const caption = (i) => (!i ? "First" : i === ranks.length - 1 ? "Last" : "Then");
    return card({ class: "run-steps run-columns" }, columnsOfStops("Roots", ranks.map((rank, i) => ({ caption: caption(i), went: rank.every((r) => r.state === "succeeded"), stops: rank.map(stopOf) }))));
  }
  const stops = ranks.map(([r]) => stopOf(r));
  if (d.state === "succeeded" && d.kind !== "teardown" && stops.at(-1).state === "done") stops.at(-1).state = "live";
  return card({ class: "run-steps" }, lineOfStops("Roots", stops, { size: "medium" }));
}

// mainPart is what the page holds beside its side: what its title has no room for, then report, the card of the root that is picked, over
// that root's log, or why there is no root to show.
function mainPart(path, view, report) {
  const { d, roots, picked, member } = view, failure = failureText(d, roots), found = foundText(d);
  view.log = picked ? logOf(view, picked) : null;
  view.card = null;
  const said = failure ? notice("danger", null, failure) : found ? notice("info", found.title, found.text) : null;
  if (!picked) {
    const { glyph, title, text } = member ? noRoots(d) : noVisitors;
    return [said, emptyCard(glyph, title, text)].filter(Boolean);
  }
  if (!isLogShown(picked, view.log)) return [said, report].filter(Boolean);
  const { log } = view;
  view.drawn = view.live ? log : log?.text ? wholeLog(log.text, [], { shownCount: picked.state === "failed" && !view.isWhole ? failedLineCount : Infinity }) : null;
  const url = log ? config.restURL + "/v1" + path + "/deliveries/" + d.number + "/logs/" + encodeURIComponent(picked.name) + "/" + encodeURIComponent(log.container) : null;
  view.card = logReader({ name: rootName(picked), log: view.drawn, rawURL: url });
  view.card.say(cardWords(view));
  return [said, report, view.card.el].filter(Boolean);
}

// isLogShown is whether the page has a card for the log of root r: a root that never started has none, and its own card says why.
const isLogShown = (r, log) => Boolean(log || r.startedAt);

// logOf is the log of root r that its page shows, of those that the stream fills or that were read: its own container's, or its
// setup's, when that is all there is (shownLog). It is null while there is none.
function logOf({ live, logs }, r) {
  if (live) return shownLog([...live.values()].filter((l) => l.root === r.name), (l) => l.count > 0);
  return shownLog(Array.isArray(logs) ? logs.filter((l) => l.root === r.name) : [], (l) => Boolean(l.text));
}

// cardWords are what the card of the log of the root that is picked says of it now (logReader's say). A log that the stream fills is
// live while its root runs. The stream sends every line of a delivery that the page follows, so a root without one there has logged nothing.
function cardWords({ picked, log, drawn, logs, live }) {
  const isLive = Boolean(live) && (picked.state === "running" || picked.state === "applying");
  return { meta: logWords(drawn?.count || 0, Boolean(log) && setupContainers.includes(log.container)), live: isLive, note: noRootLog(picked, logs, (log || live) && { live: isLive }) };
}

// addRootLines adds a root's log's new lines, as the stream sends them, to the log that live keeps of its root and
// container, which it makes when live holds none yet.
export function addRootLines(live, lines) {
  const name = lines.root + "/" + lines.container;
  if (!live.has(name)) live.set(name, { root: lines.root, container: lines.container, ...streamedLog() });
  addLogLines(live.get(name), lines);
}

// followDelivery follows a delivery that hasn't ended through its stream (lib/stream.js), while its page shows. The page draws
// again whole, with redraw, once the delivery's state changes or it ends. How the delivery and its roots stand is said again in
// place (refresh) when its roots change, and every five seconds, for their durations and for what their pods reported, which is
// read again each time. Each log's new lines are added to its end. A visitor's stream holds the delivery alone. followDelivery
// answers once the page can draw: at once for a visitor, else once the roots came, within a second and a half.
function followDelivery(path, deliveryPath, view, refresh, redraw) {
  followedPath = deliveryPath;
  const stop = new AbortController();
  follows(stop, "own");
  // readReports reads again what the roots' pods reported, which no event of the stream tells; an answer a later read
  // overtook is dropped.
  const readReports = () => {
    const readCount = ++view.reportsReadCount;
    rootReports(path, view.d, view.roots).then((reports) => {
      if (readCount !== view.reportsReadCount || stop.signal.aborted) return;
      view.reports = reports;
      refresh();
    });
  };
  // readWaits reads again what a queued delivery waits for, which moves on without an event of its own: a run starts,
  // or is run again. A visitor's page reads it too.
  const readWaits = () => waitsOn(path, view.d).then((awaited) => {
    if (stop.signal.aborted) return;
    view.awaited = awaited;
    refresh();
  });
  const ticks = setInterval(() => {
    if (document.hidden) return;
    if (view.member) readReports();
    if (view.d.state === "queued") readWaits();
  }, 5000);
  stop.signal.addEventListener("abort", () => clearInterval(ticks), { once: true });
  let ready;
  const drawable = new Promise((resolve) => { ready = resolve; });
  const onEvent = (kind, data) => {
    if (kind === "end" || (kind === "state" && data.state !== view.d.state)) {
      ready();
      // After the page that waited for its roots has drawn, if it did.
      setTimeout(() => {
        if (stop.signal.aborted) return;
        stop.abort();
        redraw();
      });
      return true;
    }
    if (kind === "state") {
      view.d = data;
      refresh();
    } else if (kind === "roots") {
      view.roots = data.roots;
      ready();
      refresh();
      readReports();
    } else if (kind === "lines") {
      addRootLines(view.live, data);
      if (view.picked?.name === data.root) refreshLog(view, refresh);
    }
    return false;
  };
  followStream(deliveryPath + "/log-stream", onEvent, stop.signal)
    .catch(() => {}) // the API refused the stream for good, as for a delivery the viewer may no longer read: the page stays as it was
    .finally(ready);
  if (!view.member) ready();
  return Promise.race([drawable, new Promise((resolve) => setTimeout(resolve, 1500))]);
}

// refreshLog says again how long the log that shows is, or draws the page again when another shows now.
function refreshLog(view, refresh) {
  if (!view.card || logOf(view, view.picked) !== view.log) refresh();
  else view.card.say(cardWords(view));
}
