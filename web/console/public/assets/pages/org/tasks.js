import { api } from "../../lib/api.js";
import { redirect, unlessLeft } from "../../lib/router.js";
import { emptyCard } from "../../lib/ui/containers.js";

// Tasks: the addresses tasks had before each moved under its agent (lib/task.js), kept for the links that name them,
// agents' reviews of branches among them. /<organization>/tasks/<number> opens the task under its agent,
// tasks?agent=<ID> the agent's page, and tasks the Agents page.
// allowed keeps tasks, and their spend, to members.
export const allowed = (can) => can("org.read");
export const crumbs = ({ root, sub }) => [{ label: "Agents", href: root + "/agents" }, ...(sub ? [{ label: "#" + sub }] : [])];

export default async function show({ org, main, sub }) {
  if (!sub) {
    const agent = new URLSearchParams(location.search).get("agent");
    return redirect("/" + org.slug + "/agents" + (agent ? "/" + encodeURIComponent(agent) : ""), "agent");
  }
  let t;
  try {
    t = await unlessLeft(api("GET", "/orgs/" + org.slug + "/tasks/" + encodeURIComponent(sub)));
  } catch (err) {
    if (err.status !== 404 && err.status !== 400) throw err;
    return main.replaceChildren(emptyCard("sparkles", "No such task", "There is no task #" + sub + " in " + org.name + ", or you may not see it."));
  }
  return redirect("/" + org.slug + "/agents/" + t.agent.id + "/tasks/" + t.number);
}
