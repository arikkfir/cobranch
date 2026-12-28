// A list that is searched in the page: its rows are all drawn, and a Search field keeps those that hold what is typed.

import { searchField } from "./ui/forms.js";

// rowSearch is the Search field of rows, whose placeholder says what it finds: it keeps the rows whose data-filter holds
// the words typed, in either case, and shows none in place of list once it keeps no row.
export const rowSearch = (placeholder, rows, list, none) => searchField(placeholder, (words) => {
  for (const row of rows) row.hidden = !row.dataset.filter.includes(words.toLowerCase());
  list.hidden = rows.every((row) => row.hidden);
  none.hidden = !list.hidden;
}, { class: "filters-search" });
