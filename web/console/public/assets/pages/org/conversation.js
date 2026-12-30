import { conversationPageHeading } from "../../lib/conversationpage.js";
import { redirect } from "../../lib/router.js";

// The viewer's own conversation about the organization, at /<organization>/conversation (Figma "The organization’s"),
// which the conversation's host shows under this page's heading (lib/conversationhost.js). A visitor has none.
export const allowed = (can) => can("org.read");
export const crumbs = [{ label: "Conversation" }];
export const placement = "page";
export default function show({ org, main, can, sub }) {
  if (sub) return redirect("/" + org.slug + "/conversation");
  main.append(conversationPageHeading(org, "organization", org.name, "Only you see it." + (can("agents.assign") ? " Tag an agent to bring it in." : "")));
}
