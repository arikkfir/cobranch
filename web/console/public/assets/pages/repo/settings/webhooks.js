// Settings · Webhooks of a repository (Figma "Settings", Webhooks): its own, which hear it alone (lib/webhooks.js).

import { render } from "../../../lib/router.js";
import { webhooksCard } from "../../../lib/webhooks.js";

export const tab = { label: "Webhooks", order: 35, glyph: "webhook" };
export const allowed = (can) => can("webhooks.manage");
export default async ({ org, path, can, fail, follow }) => [await webhooksCard(org, path + "/webhooks", { inRepository: true, about: "Addresses Cobranch calls for this repository only.",
  foot: "The organization’s webhooks hear this repository too.", can, refresh: render, fail, follow })];
