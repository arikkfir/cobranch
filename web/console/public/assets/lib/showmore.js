// The button under a list that the API answers a page at a time, for a page that draws itself again with one page more of it.

import { secondaryButton, showBusy, showReady } from "./ui/actions.js";

// showMoreButton counts one page more in shown.pageCount, which every draw of the page shares, and has draw draw it again.
// fail says why it couldn't, and the button asks for that page again.
export function showMoreButton(shown, draw, fail) {
  const button = secondaryButton("Show more", { size: "m", "data-key": "more", onclick: () => {
    showBusy(button);
    shown.pageCount++;
    draw().catch((err) => { shown.pageCount--; showReady(button); fail(err); });
  } });
  return button;
}
