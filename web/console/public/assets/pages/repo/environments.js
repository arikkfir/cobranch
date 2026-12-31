import { api } from "../../lib/api.js";
import { branchSubject } from "../../lib/chat.js";
import { h } from "../../lib/dom.js";
import { deliveryPage as deliveryOf } from "../../lib/delivery.js";
import { environmentList } from "../../lib/environmentlist.js";
import { environmentPage } from "../../lib/environmentpage.js";
import { targetsCard } from "../../lib/environments.js";
import { readTagged } from "../../lib/live.js";
import { candidateFor } from "../../lib/mergequeue.js";
import { noTargets, repositoryDelivery } from "../../lib/sentences/environments.js";
import { deliveryCaption } from "../../lib/sentences/repository.js";
import { emptyCard, leadSentence } from "../../lib/ui/containers.js";

export const nav = { label: "Delivery", order: 30 };
export const told = (standing) => ({ note: deliveryCaption(standing) });
export const accepts = (rest) => rest.length <= 2;
// An environment's page and a delivery's have titles of their own in place of the repository's heading.
export const heading = (rest) => !rest.length;
// crumbs name the Delivery tab, and under it an environment, which its page and its deliveries' name once they read it, and one of
// its deliveries, by its number.
export const crumbs = ({ root, rest, at }) => [{ label: "Delivery", href: root + "/environments" }, ...(rest.length ? [{ label: "Environment", href: at.environment(rest[0]) }] : []), ...(rest.length > 1 ? [{ label: rest[1] }] : [])];
// list is the Delivery tab, for an environment's page, and the environment, for one of its deliveries.
export const list = ({ root, at, rest }) => rest.length > 1 ? at.environment(rest[0]) : rest.length ? root + "/environments" : null;
// hasActivity is whether the page has an activity of its own in place of a conversation: a delivery's does.
export const hasActivity = ({ rest }) => rest.length > 1;
// subject is an environment's branch's conversation, on the environment's page. A merge queue
// candidate's environment shows the queued branch's conversation. It opens over the page.
export const placement = "over";
export const hint = "Ask what is live, or why a delivery failed";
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
  const rank = (e) => (order.has(e.target.displayName) ? (e.branch === "main" ? 0 : declared.length) + order.get(e.target.displayName) : 2 * declared.length);
  envs.sort((a, b) => rank(a) - rank(b));
  const lead = envs.length || declared.length ? repositoryDelivery(envs) : null;
  return [h("div", { class: "delivery-page" }, lead ? leadSentence(lead[0], lead.slice(1), { tag: "h2" }) : null, envs.length ? environmentList(at, envs) : null,
    declared.length ? targetsCard(at, declared, !orgCan("org.read")) : emptyCard("rocket", ...noTargets))];
}
