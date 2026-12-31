// An agent's page (Agent), at /<organization>/agents/<agent ID> (pages/org/agents.js): how it stands in a sentence, over its
// four parts, each at an address of its own: what it is on now (lib/agentnow.js), the issues it holds (lib/agentissues.js),
// its tasks (lib/agenttasks.js) and how it is set up (lib/agentsetup.js). Its words are lib/sentences/agent.js's.

import { agentItem, agentPage, spendReport, worksIn } from "./agent.js";
import { stands } from "./agentcards.js";
import { chatWith } from "./agentchat.js";
import { assignTask } from "./agentdialogs.js";
import { heldIssues, issueHref } from "./agentfeed.js";
import { issuesPart } from "./agentissues.js";
import { nowPart } from "./agentnow.js";
import { setupPart } from "./agentsetup.js";
import { directing, standingOf, startOfDay, waitingIssues } from "./agentstanding.js";
import { tasksPart } from "./agenttasks.js";
import { api, apiPage } from "./api.js";
import { h } from "./dom.js";
import { shownTask } from "./format.js";
import { holdsIssues } from "./issues.js";
import { nameCrumb } from "./layout.js";
import { drawAgain, followLists } from "./live.js";
import { unlessLeft } from "./router.js";
import { remember } from "./sections.js";
import { agentMore, agentNow, issuesNote, nowNote, setupNote, tasksNote } from "./sentences/agent.js";
import { aiButton, link, secondaryButton, tiles } from "./ui/actions.js";
import { emptyCard, hero } from "./ui/containers.js";
import { agentAvatar } from "./ui/people.js";

// parts are the parts of an agent's page by the last part of their address, each its name and what draws it.
const parts = { "": { words: "Now", draw: nowPart }, issues: { words: "Issues", draw: issuesPart }, tasks: { words: "Tasks", draw: tasksPart }, setup: { words: "Setup", draw: setupPart } };
// agentPartOf is the part of an agent's page that the parts of the route after its ID name, or null where they name none.
export const agentPartOf = ([part = "", ...more]) => (Object.hasOwn(parts, part) && !more.length ? part : null);

// showAgent draws the part of an agent's page that part names, under how the agent stands and the parts' Tiles. It goes
// first among the agents that the viewer opened last, unless it is retired. The page follows the agent's tasks while it
// shows, and draws again as they change; kept holds what outlives a draw, such as a transcript that it read.
export async function showAgent(org, main, can, id, part, kept = {}) {
  let agent;
  try {
    agent = await unlessLeft(api("GET", "/orgs/" + org.slug + "/agents/" + encodeURIComponent(id)));
  } catch (err) {
    if (err.status !== 404 && err.status !== 400) throw err;
    return main.replaceChildren(emptyCard("bot", "No such agent", "There is no such agent in " + org.name + ", or you may not see it."));
  }
  const newest = "/orgs/" + org.slug + "/tasks?" + new URLSearchParams({ agent: agent.id, limit: "100" });
  const [{ data, tag, next }, issues, spend] = await unlessLeft(Promise.all([apiPage(newest), heldIssues(org, agent.id), spendReport(org).catch(() => null)]));
  const tasks = data.tasks.map((t) => shownTask(t)), directs = directing(org, can), standing = standingOf(agent, { tasks, issues, spend }, startOfDay(), directs);
  const refresh = () => showAgent(org, main, can, id, part, kept), viewer = { directs, gives: can("agents.assign") && !agent.retiredAt };
  const page = { org, can, agent, tasks, next, issues, standing, viewer, kept, refresh };
  const drawn = h("div", { class: "agent-page" }, topOf(page), tilesOf(page, part), await parts[part].draw(page));
  nameCrumb(main, { label: agent.name });
  if (!agent.retiredAt) remember(org, "agents", agentItem(org, agent));
  main.replaceChildren(drawn);
  const still = () => drawn.isConnected;
  followLists([[newest, tag]], still, () => drawAgain(refresh, still));
}

// topOf is the top of every part of an agent's page: its face, how it stands, what else there is to say of it, and the way to
// give it work for a viewer who may.
function topOf({ org, agent, issues, standing, viewer, refresh }) {
  const key = (issue) => link(h("code", {}, issue.identifier), issueHref(org, issue), { inSentence: true, "data-nav": "" }), more = agentMore(standing, waitingIssues(issues).filter(viewer.directs), key);
  return hero(agentNow(standing), null, { size: "m", lead: agentAvatar(agent.name, { size: 64, state: stands[standing.state].avatarState }), under: more.length ? more : null,
    end: viewer.gives ? [worksIn(agent) ? secondaryButton("Chat with " + agent.name, { size: "l", onclick: () => chatWith(agent.id) }) : null, aiButton("Give it work", { size: "l", glyph: "sparkles", disabled: !agent.model, title: agent.model ? "" : agent.name + " needs a model first", onclick: () => assignTask(org, [agent], agent, refresh) })] : null });
}

// tilesOf are the parts of an agent's page as its Tiles, each with a few words on what it holds. Its issues are for a viewer
// who reads some of the organization's.
function tilesOf({ org, agent, standing }, chosen) {
  const notes = { "": nowNote(standing), issues: issuesNote(standing.heldCount), tasks: tasksNote(standing.month), setup: setupNote(agent) };
  return tiles("The parts of " + agent.name + "\u2019s page", Object.entries(parts).filter(([part]) => part !== "issues" || holdsIssues(org, "issues.read") || part === chosen)
    .map(([part, { words }]) => ({ words, note: notes[part], chosen: part === chosen, href: agentPage(org, agent.id) + (part && "/" + part), "data-nav": "" })));
}
