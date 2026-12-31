// What the tests of the chats with an agent share (lib/agentchat.js, lib/agentchatpage.js), over the stand-in for the shell
// (shell.js): an organization whose agents answer, what was said to them, an address that moves, and pages to show them on.
import { ScrolledPage } from "./scrolledpage.js";
import { answers, settled } from "./shell.js";

const { h } = await import("../../public/assets/lib/dom.js");
const { frame } = await import("../../public/assets/lib/layout.js");
const { orgPages } = await import("../../public/assets/lib/assets.js");
const state = await import("../../public/assets/lib/state.js");
export const showAgents = await import("../../public/assets/pages/org/agents.js");
orgPages.set("agents", showAgents);

export const scrolledPage = new ScrolledPage();
export const org = { id: "o1", slug: "acme", name: "Acme", issueKey: "ACME", viewerPermissions: ["org.read"] };
export const noa = { id: "u1", displayName: "Noa Levi", username: "noa" };
const agentOf = (n, name, extra = {}) => ({ id: "01a2c449-0000-7000-8000-00000000000" + n, name, username: name.toLowerCase(), ...extra });
export const builder = agentOf(1, "Builder"), critic = agentOf(2, "Critic"), retired = agentOf(3, "Scribe", { retiredAt: "2026-12-18T09:00:00Z" }), tied = agentOf(4, "Mender", { repositoryID: "r1", repositorySlug: "web" });
state.setMe({ ...noa, emails: [] });
state.setAgents(org, [builder, critic, retired, tied], true);
answers["/orgs/acme/agents"] = { agents: [builder, critic, retired, tied] };

export const pathOf = (agent) => "/acme/agents/" + agent.id + "/conversation";
export const chatOf = (agent) => "/orgs" + pathOf(agent);
export const said = (id, body, extra = {}) => ({ id, version: 1, body, author: noa, createdAt: "2026-12-18T09:00:00Z", ...extra });
export const threadOf = (id, messages, extra = {}) => ({ id, version: 1, createdAt: "2026-12-18T09:00:00Z", messages, ...extra });
export const taskOf = (number, agent, taskState, extra = {}) => ({ number, version: 1, state: taskState, agent, spentUSD: "0.09", ...extra });

// history keeps the address as a browser does, and moves are the addresses it was given on top of it.
export const moves = [];
const moveTo = (address) => { if (address) location.href = new URL(address, location.href).href; };
history.replaceState = (kept, title, address) => { history.state = kept; moveTo(address); };
history.pushState = (kept, title, address) => { moves.push(address); history.replaceState(kept, title, address); };

// showIssues draws a page that is about no agent, for a viewer of organization of who acts with can.
export async function showIssues(can = () => true, of = org) {
  state.unfollow(); // as the router does
  location.href = "https://cobranch.test/acme/issues";
  frame({ org: of, can, crumbs: [{ label: "Issues" }] }).append(h("h1", {}, "Issues"));
  await settled();
}

// showChats draws the page of the chats with agent, at its address with hash, whose threads are the newest first.
export async function showChats(agent, threads, { hash = "", can = () => true } = {}) {
  await showIssues();
  Object.assign(answers, { ["/orgs/acme/agents/" + agent.id]: agent, [chatOf(agent)]: { threads } });
  location.href = "https://cobranch.test" + pathOf(agent) + hash;
  const route = { org, can, sub: agent.id, rest: ["conversation"] };
  const main = frame({ ...route, crumbs: [{ label: "Chat" }] });
  showAgents.default({ ...route, main }); // which goes on reading older chats, for one that the address names
  await settled();
  await settled();
  return main;
}

// button is the button or the link in el that says, or is called, words.
export const button = (el, words) => el.querySelectorAll("button, a").find((one) => (one.getAttribute("aria-label") || one.textContent) === words);
export const press = (el) => el.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, metaKey: false, ctrlKey: false, shiftKey: false });
