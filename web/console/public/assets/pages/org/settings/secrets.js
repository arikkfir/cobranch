// Settings · Secrets of an organization (Figma "Settings", Secrets): the organization's own secrets, which its repositories'
// jobs share.

import { drawAgain, followLists } from "../../../lib/live.js";
import { secretsCard } from "../../../lib/secrets.js";
import { failure } from "../../../lib/ui/containers.js";

export const tab = { label: "Secrets", order: 40, glyph: "lock" };
export const allowed = (can) => can("secrets.manage");
export const view = "organization.secrets";
export default ({ org, main, can }) => showSecrets(org, main, can);

// showSecrets draws the page from the secrets, which it follows while it shows, and again once they change, or who reads one
// does, here or elsewhere.
async function showSecrets(org, main, can) {
  const error = failure(), path = "/orgs/" + org.slug + "/secrets", refresh = () => showSecrets(org, main, can);
  const { card, tag } = await secretsCard({ org }, { path, can, fail: error.fail, refresh,
    about: "Values that jobs and agents read. Nobody reads one back, not even its writer.", foot: "A repository’s own secrets are in its settings." });
  main.replaceChildren(error.el, card);
  const still = () => error.el.isConnected;
  followLists([[path, tag]], still, () => drawAgain(refresh, still));
}
