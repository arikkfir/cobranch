// The address of a page's list, which names the filters that the list keeps, so that a link, the browser's Back and a draw of
// the page again find the same list; and which addresses show one list, for the way back to it (lib/router.js returnToList).

import { base } from "./state.js";

// listPath is the path of the page shown under the Console's root, with the filters that its address names now, each of
// changes set to its value, or dropped for none.
export function listPath(changes) {
  const params = new URLSearchParams(location.search);
  for (const [name, value] of Object.entries(changes)) if (value) params.set(name, value); else params.delete(name);
  return "/" + location.pathname.slice(base.length) + (params.toString() ? "?" + params : "");
}

// keepInAddress puts changes in the address as listPath names them, in place of the one shown, and draws nothing.
export const keepInAddress = (changes) => history.replaceState(history.state, "", base + listPath(changes).slice(1) + location.hash);

// isSameList is whether two addresses show one list, whatever they keep of it: the issues in each of their views, the issues,
// artifacts and agents of an organization or of one of its repositories, and the commits of each branch.
export const isSameList = (address, other) => listNamed(address) === listNamed(other);
function listNamed(address) {
  const { pathname, searchParams } = new URL(address, location.origin), path = pathname.slice(base.length).replace(/\/$/, "");
  const [, org, section] = /^([^/]+)(?:\/[^/]+)?\/(issues|artifacts|agents)(?:\/views\/[^/]+)?$/.exec(path) ?? [];
  if (section) return org + "/" + section;
  const [commits] = /^[^/]+\/[^/]+\/commits(?=\/|$)/.exec(path) ?? [];
  // The review of a branch's change is at the branch's own path, and is a page under it.
  return commits ?? path + (searchParams.get("tab") === "changes" ? "?tab=changes" : "");
}
