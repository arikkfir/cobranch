// The filter of an activity (lib/activity.js), which the page's address holds as types and authors: { types, authors }, the
// types of entries that show, null for all, and the IDs of those whose threads show, none for anyone's.

// typeWords name the types of entries that an issue's activity holds.
export const typeWords = { message: "Messages", action: "Actions", change: "Changes" };

// filterIn is the filter that search, an address's, holds, and filterParams are the names and values that it holds it as.
export function filterIn(search) {
  const params = new URLSearchParams(search), listOf = (name) => (params.get(name) ?? "").split(",").filter(Boolean);
  const types = listOf("types").filter((type) => type in typeWords);
  return { types: types.length ? types : null, authors: listOf("authors") };
}
export const filterParams = ({ types, authors }) => Object.entries({ types: types ?? [], authors }).filter(([, values]) => values.length).map(([name, values]) => [name, values.join(",")]);

// showInAddress has the address hold filter in place of the one it holds, and dropFilter none, for another issue's activity.
export function showInAddress(filter) {
  const params = new URLSearchParams(location.search);
  ["types", "authors"].forEach((name) => params.delete(name));
  filterParams(filter).forEach(([name, value]) => params.set(name, value));
  history.replaceState(history.state, "", location.pathname + (params.size ? "?" + params : "") + location.hash);
}
export const dropFilter = () => showInAddress({ types: null, authors: [] });
