// The address of a page's list, which names the filters that the list keeps, so that a link, the browser's Back and a draw of
// the page again find the same list.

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
