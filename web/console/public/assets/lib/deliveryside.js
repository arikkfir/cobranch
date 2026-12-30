// The side of a delivery's page (lib/delivery.js): what it delivered, where, the roots that its commit dropped, and how the
// deliveries of its target go.

import { isPruned } from "./deliverystops.js";
import { h } from "./dom.js";
import { addressLink, clusterName } from "./environments.js";
import { capitalized, fromNow, shortSHA, subject, successRates, whenExactly } from "./format.js";
import { principalFace } from "./principal.js";
import { refLine } from "./runside.js";
import { deliveryCause, waitedWords } from "./sentences/delivery.js";
import { environmentName } from "./sentences/environments.js";
import { link } from "./ui/actions.js";
import { sideLine, sideLines, sideSection } from "./ui/containers.js";

// whatItDelivered are the lines of what delivery d to environment e delivered: its commit, linked for whoever may read it, its branch
// or its tag, what brought it and when, and how long it waited and ran.
export function whatItDelivered(at, d, e) {
  const sha = d.sha ? h("code", { title: d.sha }, shortSHA(d.sha)) : null, words = [sha, d.subject ? " " + subject(d.subject) : null], ref = d.tag ? "refs/tags/" + d.tag : d.branch ? "refs/heads/" + d.branch : null;
  return sideSection(d.kind === "teardown" ? "What it took down" : "What it delivered", null, sideLines([
    sha ? sideLine("git-commit-horizontal", at.commit ? link(words, at.commit(d.sha), { "data-nav": "" }) : words) : null, ref ? refLine(at, { ref, candidate: e?.candidate }) : null,
    sideLine(d.startedBy ? principalFace(d.startedBy, { size: 20 }) : { push: "git-branch", drift: "activity", schedule: "trash-2" }[d.trigger] || "refresh-cw", [deliveryCause(d), " ", h("span", { title: whenExactly(d.queuedAt) }, fromNow(d.queuedAt))]),
    sideLine("clock", waitedWords(d)),
  ].filter(Boolean)));
}

// whereTo are the lines of where delivery d goes: its environment e, or its target alone once that is gone; for a member, its namespace
// and its cluster; and its address.
export function whereTo(at, d, e, member) {
  if (!e) return sideSection("Where", null, sideLines([sideLine("globe", [capitalized(d.target), ", which is gone"])]));
  const address = addressLink(e);
  return sideSection("Where", null, sideLines([sideLine("globe", link(environmentName(e), at.environment(e.id), { "data-nav": "" })),
    member && e.namespace ? sideLine("boxes", [h("code", {}, e.namespace), " in ", clusterName(e, "this installation\u2019s cluster")]) : null, address ? sideLine("link", address) : null].filter(Boolean)));
}

// droppedRoots are the roots that delivery d deleted what they had applied of, as its commit no longer has them, each a link to its card, or null
// without one.
export function droppedRoots(d, roots, picked, select) {
  const dropped = roots.filter((r) => isPruned(d, r));
  return dropped.length ? sideSection("Dropped by this commit", null, sideLines(dropped.map((r) => sideLine("trash-2",
    link(h("code", {}, r.name), "?root=" + encodeURIComponent(r.name), { "aria-current": r.name === picked?.name ? "true" : null, onclick: select(r.name) }))))) : null;
}

// targetRates is how often the deliveries of d's target succeed, or null before any ended.
export function targetRates(d) {
  const rates = successRates(d.performance, ["delivery", "deliveries"]);
  return rates ? sideSection("How deliveries to " + d.target + " go", null, h("p", { class: "run-side-words" }, rates + ".")) : null;
}
