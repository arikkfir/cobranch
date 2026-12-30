import { conversationPageHeading } from "../../lib/conversationpage.js";

// The viewer's own conversation about the repository, at <repository>/conversation (Figma "The repository’s"), which the
// conversation's host shows under this page's heading (lib/conversationhost.js). A visitor has none.
export const under = "";
export const heading = false;
export const accepts = (rest) => !rest.length;
export const allowed = (can, orgCan) => orgCan("org.read");
export const crumbs = [{ label: "Conversation" }];
export const placement = "page";
export default ({ org, repo }) => [conversationPageHeading(org, "repository", repo.slug, "Only you see it. Branches and issues have their own.")];
