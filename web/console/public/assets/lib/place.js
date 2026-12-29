// The part of a page that its address names by a fragment, the ID of the part: a branch's reviews (#reviews), a file's
// changes (#file-2). A page opens there, and a link to a part of the page shown goes there, without drawing it again.
//
// Other fragments are others' to open: a message's and a thread's (lib/pane.js, lib/diff.js), a file's lines (lib/code.js)
// and a rendered document's heading (lib/markdown.js), none of which is a part of the page by its ID alone.
//
// It imports only lib/scroll.js, which imports nothing, so its tests run in Node (web/console/tests/place.test.js).

import { onScroll, reveal, scrollTop, shows } from "./scroll.js";

// settleMillis is how long, in milliseconds, a page keeps its place where it opened while the parts above it draw, as a
// description does in its frame.
const settleMillis = 5000;

// page is the page the shell shows: its main element, and its address when it opened, without the fragment.
let page = null;
// stopSettling lets go of the page shown before.
let stopSettling = () => {};

const addressOfPage = () => location.pathname + location.search;

// placeIn is the part of main, a page's main element, that the address names, or null when none of it shows.
export function placeIn(main) {
  const id = location.hash.slice(1);
  const place = id && !/^(message|thread)-/.test(id) ? document.getElementById(id) : null;
  return place && main.contains(place) && shows(place) ? place : null;
}

// openAtPlace opens the page that draws into main at the part its address names, once that shows, and goes to it again as
// the page grows, until the reader scrolls or settleMillis pass. A page opens at its top, so one scrolled down before the
// part shows is being read already, and stays.
export function openAtPlace(main) {
  stopSettling();
  page = { main, address: addressOfPage() };
  if (!location.hash) return;
  let place = null, top = 0, timer = 0;
  const go = () => {
    const now = placeIn(main);
    if (!now) return;
    if (!place) {
      if (scrollTop() > 0) return stopSettling();
      timer = setTimeout(stopSettling, settleMillis);
    }
    if (now !== place) {
      // Watching the part too has it looked at again in the same frame, after what sizes itself above it, as a diff's
      // pinned row does (lib/diff.js keepPinnedHeight).
      sizes.observe(now);
      place = now;
    }
    reveal(place, "start");
    top = place.getBoundingClientRect().top;
  };
  const sizes = new ResizeObserver(go);
  // The page's own scrolls leave the part where it was put in the window; its reader's move it.
  const unhear = onScroll(() => { if (place && Math.abs(place.getBoundingClientRect().top - top) > 1) stopSettling(); });
  stopSettling = () => {
    sizes.disconnect();
    unhear();
    clearTimeout(timer);
    stopSettling = () => {};
  };
  sizes.observe(main);
}

// goToPlace brings the part that the address names into view on the page shown, and answers whether that page has it: a
// move within it, which draws nothing. A move to another page, or to anything else, has the page drawn.
export function goToPlace() {
  const place = page && page.address === addressOfPage() ? placeIn(page.main) : null;
  if (place) reveal(place, "start");
  return !!place;
}
