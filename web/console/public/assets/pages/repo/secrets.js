import { redirect } from "../../lib/router.js";

export const under = "settings";
export const heading = false;
// Secrets is a tab of Settings now (pages/repo/settings/secrets.js): its old address opens it.
export default ({ org, repo }) => {
  redirect("/" + org.slug + "/" + repo.slug + "/settings/secrets");
  return [];
};
