import { redirect } from "../../lib/router.js";

// Secrets is a tab of Settings now (pages/org/settings/secrets.js): its old address opens it.
export default ({ org }) => redirect("/" + org.slug + "/settings/secrets");
