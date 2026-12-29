import { redirect } from "../../lib/router.js";

// Roles is a tab of Settings now (pages/org/settings/roles.js): its old address opens it.
export default ({ org }) => redirect("/" + org.slug + "/settings/roles");
