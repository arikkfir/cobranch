import { redirect } from "../../lib/router.js";

// Members is a tab of Settings now (pages/org/settings/members.js): its old address opens it.
export default ({ org }) => redirect("/" + org.slug + "/settings/members");
