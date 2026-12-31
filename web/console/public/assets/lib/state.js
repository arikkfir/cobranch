// What every page of the Console reads: where it runs, who views it and what the page shown holds. Other modules read
// these bindings, which stay live, and change them only through the setters beside them.

// The Console's root, wherever the operator mounts it (its route strips the prefix): the path of the Console's URL,
// which config.json names, and which every directory serves. Every page's path is relative to it; the Auth
// server sends a failed sign-in back to /sign-in.
export let base = "/";
export let config = { restURL: "", authURL: "", gitURL: "", gitSSHURL: "", donationLinks: [] };
export let me = null;
export let orgs = [];
export let publicAccess = true; // whether the installation shows anyone what is public, read for a viewer in no organization
export let roles = []; // the roles the organization shown grants
export let permissions = []; // what a role at an organization may hold
export let agents = new Map(); // the agents of the organization shown, by ID, read before its page draws
export let agentsOrg = null; // the organization those agents are of
const pageStops = { lists: null, own: null, words: null, issues: null, standing: null, panel: null, epic: null, activity: null, panelActivity: null }; // stop what the page follows live, by its kind, once the Console draws another
// follows makes stop the one way to stop what the page follows live of a kind, stopping the one before of that kind: null
// when it follows none. A page follows nine kinds at once: its lists (lib/live.js), what it reads of its own
// every few seconds (a run's progress, a delivery's), which goes on while the page follows its lists anew, the words that it
// says again as time passes (lib/runs.js keptCurrent), the issues of its view (lib/viewbar.js), how those stand
// (lib/viewhead.js), what the side panel beside them shows (lib/issuepanel.js), the issues of the epic it shows
// (lib/epic.js), and the activity of what the page and the panel are about (lib/activity.js). The conversation follows its own,
// across pages (lib/conversationhost.js).
export const follows = (stop, kind = "lists") => { if (pageStops[kind]) pageStops[kind].abort(); pageStops[kind] = stop; };
// unfollow stops everything the page follows live: the Console draws another.
export const unfollow = () => Object.keys(pageStops).forEach((kind) => follows(null, kind));
export let carried = null; // what the next repository page says went wrong, once: a step that failed after the step before it re-rendered

// isConsolePage is whether url is a page of the Console, rather than another site or one of the installation's servers,
// which may share its address (as /api, /auth and /git).
export const isConsolePage = (url) => {
  const under = (root) => {
    if (!root) return false;
    const { origin, pathname } = new URL(root, location.origin), path = pathname.replace(/\/$/, "");
    // An API at its origin's root shares every path with the Console, so its address tells nothing.
    return path !== "" && url.origin === origin && (url.pathname === path || url.pathname.startsWith(path + "/"));
  };
  return url.origin === location.origin && url.pathname.startsWith(base) && ![config.restURL, config.authURL, config.gitURL].some(under);
};

// shownAddress is the address of the page shown, with its query and its fragment, as go takes one (lib/router.js): under
// the Console's root.
export const shownAddress = () => location.pathname.slice(base.length - 1) + location.search + location.hash;

export const setBase = (b) => { base = b; };
export const setConfig = (c) => { config = c; };
export const setMe = (m) => { me = m; };
export const setOrgs = (o) => { orgs = o; };
export const setPublicAccess = (allowed) => { publicAccess = allowed; };
export const setRoles = (r) => { roles = r; };
export const setPermissions = (p) => { permissions = p; };
export const setCarried = (err) => { carried = err; };
// setAgents keeps list as the agents of org: of the organization the Console now shows when shown, else a newer read of
// them, which changes nothing once the Console shows another organization's.
export const setAgents = (org, list, shown = false) => {
  if (!shown && agentsOrg && agentsOrg.slug !== org.slug) return;
  agentsOrg = org; agents = new Map(list.map((a) => [a.id, a]));
};
