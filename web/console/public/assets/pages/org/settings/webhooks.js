// Settings · Webhooks of an organization (Figma "Settings", Webhooks): its own, which hear every repository (lib/webhooks.js).

import { drawAgain, followLists } from "../../../lib/live.js";
import { failure } from "../../../lib/ui/containers.js";
import { webhooksCard } from "../../../lib/webhooks.js";

export const tab = { label: "Webhooks", order: 45, glyph: "webhook" };
export const allowed = (can) => can("webhooks.manage");
export const view = "organization.webhooks";
export default ({ org, main, can }) => showWebhooks(org, main, can);

// showWebhooks draws the page from the webhooks, which it follows while it shows, and again once they or their calls change.
async function showWebhooks(org, main, can) {
  const error = failure(), lists = [], refresh = () => showWebhooks(org, main, can);
  const card = await webhooksCard(org, "/orgs/" + org.slug + "/webhooks", { about: "Cobranch calls these addresses when something happens.", foot: "A repository’s own webhooks are in its settings.",
    can, refresh, fail: error.fail, follow: (path, tag) => lists.push([path, tag]) });
  main.replaceChildren(error.el, card);
  const still = () => error.el.isConnected;
  followLists(lists, still, () => drawAgain(refresh, still));
}
