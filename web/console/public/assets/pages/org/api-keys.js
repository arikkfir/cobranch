import { redirect } from "../../lib/router.js";

// API keys is a tab of Settings now (pages/org/settings/api-keys.js): its old address opens it.
export default ({ org }) => redirect("/" + org.slug + "/settings/api-keys");
