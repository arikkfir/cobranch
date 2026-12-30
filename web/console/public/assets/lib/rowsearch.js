// A list that is searched in the page: its rows are all drawn, and a Search field keeps those that hold what is typed.

import { listOf, statusSentence } from "./ui/containers.js";
import { searchField } from "./ui/forms.js";

// rowSearch is the Search field of rows, whose placeholder says what it finds: it keeps the rows whose data-filter holds
// the words typed, in either case, and shows none in place of list once it keeps no row.
export const rowSearch = (placeholder, rows, list, none) => searchField(placeholder, (words) => {
  for (const row of rows) row.hidden = !row.dataset.filter.includes(words.toLowerCase());
  list.hidden = rows.every((row) => row.hidden);
  none.hidden = !list.hidden;
}, { class: "filters-search" });

// readAtOnce is how many rows are read at a glance: a longer list has a filter.
export const readAtOnce = 9;

// filteredList is a card's list of rows, each with its data-filter: listing, the list and what stands in its place once no row
// matches, standing and then why; and search, the Search field that filters it, whose placeholder says what it finds, or null
// for a list read at a glance.
export function filteredList(rows, placeholder, standing, why) {
  const list = listOf(rows, { flush: true }), none = statusSentence("neutral", "search", standing, why);
  none.hidden = true;
  return { listing: [list, none], search: rows.length > readAtOnce ? rowSearch(placeholder, rows, list, none) : null };
}
