// The filter of an activity (lib/activity.js), which the page's address holds as types, authors and open: { types, authors,
// open }, the types of entries that show, null for all, the IDs of those whose threads and reviews show, none for anyone's, and
// whether, of its review comments, only the open ones do.

// typeWords name the types of entries that an activity holds, of which a branch's alone has those of reviews.
export const typeWords = { message: "Messages", review_comment: "Review comments", review: "Review results", action: "Actions", change: "Changes" };
export const noFilter = { types: null, authors: [], open: false };

// idPattern is what the ID of somebody looks like. The API refuses a filter by any other.
const idPattern = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// filterIn is the filter that search, an address's, holds, without what the API wouldn't take, and filterParams are the names
// and values that it holds it as.
export function filterIn(search) {
  const params = new URLSearchParams(search), listOf = (name) => [...new Set((params.get(name) ?? "").split(","))];
  const types = listOf("types").filter((type) => Object.hasOwn(typeWords, type));
  return { types: types.length ? types : null, authors: listOf("authors").filter((id) => idPattern.test(id)), open: params.get("open") === "true" };
}
export const filterParams = ({ types, authors, open }) => Object.entries({ types: types ?? [], authors, open: open ? ["true"] : [] }).filter(([, values]) => values.length).map(([name, values]) => [name, values.join(",")]);

// pageFilterIn is the filter of the page's own activity in search: none while a side panel shows an issue, whose activity's it
// then is.
export const pageFilterIn = (search) => filterIn(new URLSearchParams(search).has("issue") ? "" : search);

// showInAddress has the address hold filter in place of the one it holds, and dropFilter none, for another issue's activity.
export function showInAddress(filter) {
  const params = new URLSearchParams(location.search);
  ["types", "authors", "open"].forEach((name) => params.delete(name));
  filterParams(filter).forEach(([name, value]) => params.set(name, value));
  history.replaceState(history.state, "", location.pathname + (params.size ? "?" + params : "") + location.hash);
}
export const dropFilter = () => showInAddress(noFilter);
