import { api } from "../../lib/api.js";
import { branchSubject } from "../../lib/chat.js";
import { h } from "../../lib/dom.js";
import { deliveryPage as deliveryOf } from "../../lib/delivery.js";
import { environmentCard } from "../../lib/environment.js";
import { environmentList } from "../../lib/environmentlist.js";
import { targetsCard } from "../../lib/environments.js";
import { readTagged } from "../../lib/live.js";
import { candidateFor } from "../../lib/mergequeue.js";
import { noTargets, repositoryDelivery } from "../../lib/sentences/environments.js";
import { ghostButton } from "../../lib/ui/actions.js";
import { emptyCard, leadSentence } from "../../lib/ui/containers.js";

export const nav = { label: "Delivery", order: 30 };
export const accepts = (rest) => rest.length <= 2;
export const heading = () => true;
// crumbs name the Delivery tab, an environment under it, or one of its deliveries by its number.
export const crumbs = ({ root, rest }) => (rest.length === 2 ? [{ label: "Delivery #" + rest[1] }]
  : [{ label: "Delivery", href: root + "/environments" }, ...(rest.length ? [{ label: "Environment" }] : [])]);
// subject is an environment's branch's conversation, on the environment's page and on its deliveries'. A merge queue
// candidate's environment shows the queued branch's conversation. It opens over the page.
export const placement = "over";
export const subject = ({ org, repo, path, at, rest, can }) => rest.length ? api("GET", path + "/environments/" + encodeURIComponent(rest[0]))
  .then((e) => {
    // A visitor's candidate names no queued branch, so its environment shows no conversation.
    const candidate = candidateFor(e.candidate, e.branch);
    const branch = candidate ? candidate.branch : e.branch;
    return branch ? branchSubject(org, repo, path, at, branch, can) : null;
  }) : null;
export default (ctx) => ctx.rest.length === 2 ? deliveryOf(ctx) : ctx.rest.length ? environmentPage(ctx, ctx.rest[0]) : deliveryPage(ctx);

// deliveryPage is the repository's Delivery (Figma "Delivery of a repository"): how its environments stand together, main's
// first, then in the order main's /cobranch.yaml declares their targets, and one whose target it no longer declares last,
// until it is torn down; then those targets, or how to declare one. It follows the environments with follow(path, tag),
// and the targets only while there is none: a push to main that changes them delivers one.
async function deliveryPage({ path, at, follow, orgCan }) {
  const [environments, targets] = await Promise.all(["environments", "targets"].map((list) => readTagged(path + "/" + list)));
  const envs = environments.data.environments, declared = targets.data.targets;
  follow(path + "/environments", environments.tag);
  if (!envs.length) follow(path + "/targets", targets.tag);
  const order = new Map(declared.map((t, i) => [t.name, i]));
  const rank = (e) => (e.branch === "main" ? 0 : 1) * (declared.length + 1) + (order.get(e.target.displayName) ?? declared.length);
  envs.sort((a, b) => rank(a) - rank(b));
  const lead = envs.length || declared.length ? repositoryDelivery(envs) : null;
  return [h("div", { class: "delivery-page" }, lead ? leadSentence(lead[0], lead.slice(1), { tag: "h2" }) : null, envs.length ? environmentList(at, envs) : null,
    declared.length ? targetsCard(at, declared, !orgCan("org.read")) : emptyCard("rocket", ...noTargets))];
}

// environmentPage is an environment's page: its card, the full width, under a button back to Delivery. It follows the
// environment, which says once it is torn down.
async function environmentPage(ctx, id) {
  const back = ghostButton("Delivery", { glyph: "arrow-left", href: ctx.root + "/environments", "data-nav": "" });
  const at = ctx.path + "/environments/" + encodeURIComponent(id);
  let e;
  try {
    const answer = await readTagged(at);
    e = answer.data;
    ctx.follow(at, answer.tag);
  } catch (err) {
    if (err.status !== 404 && err.status !== 400) throw err;
    return [h("div", { class: "environment-page" }, back, emptyCard("globe", "No such environment", "This repository has no such environment, or it was torn down."))];
  }
  return [h("div", { class: "environment-page" }, back, await environmentCard(ctx, e, { page: true, live: await branchLives(ctx.path, e) }))];
}

// branchLives reports whether environment e's branch, in the repository at path, still is, which says why a teardown
// deletes it. An environment of tags has none to ask about.
export async function branchLives(path, e) {
  if (!e.branch) return true;
  return api("GET", path + "/branches/" + encodeURIComponent(e.branch)).then(() => true, (err) => {
    if (err.status === 404) return false;
    throw err;
  });
}
