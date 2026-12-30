// Settings · Secrets of a repository (Figma "Settings", Repository secrets): its own secrets, which its jobs read beside the
// organization's.

import { render } from "../../../lib/router.js";
import { secretsCard } from "../../../lib/secrets.js";

export const tab = { label: "Secrets", order: 20, glyph: "lock" };
export const allowed = (can) => can("secrets.manage");

export default async ({ org, repo, path, orgCan, fail, follow }) => {
  const listPath = path + "/secrets";
  const { card, tag } = await secretsCard({ org, repository: repo }, { path: listPath, can: orgCan, fail, refresh: render,
    about: "Values that this repository’s jobs, deliveries and agents read, beside the organization’s. Nobody reads one back." });
  follow(listPath, tag);
  return [card];
};
