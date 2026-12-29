// The part of a page that its address names by a fragment, the ID of the part: a branch's reviews (#reviews), a file's
// changes (#file-2). A page opens there, and a link to a part of the page shown goes there, without drawing it again.
//
// What an address names opens each time the reader arrives at it, and once. A page that draws itself again, as it does
// after an action on it, is no arrival, and doesn't take the reader back to it.
//
// Other fragments are others' to open: a message's and a thread's (lib/pane.js, lib/diff.js), a file's lines (lib/code.js)
// and a rendered document's heading (lib/markdown.js), none of which is a part of the page by its ID alone.
//
// It imports only lib/scroll.js, which imports nothing.

import { onScroll, reveal, scrollTop, shows } from "./scroll.js";

// settleMillis is how long, in milliseconds, a page that has drawn waits for its part, and keeps its place there while
// the parts above it draw, as a description does in its frame.
const settleMillis = 5000;

// arrival is the reader's last move to an address: the Console's first load, a link, Back, Forward or a redirect. A
// module that opens what an address names keeps the arrival it did so in, to do it once in each. settled is whether the
// page has stopped going to its part.
export let arrival = { settled: true };
// page is the page the shell shows: its main element, and its address when it opened, without the fragment; null from
// an arrival until its page opens.
let page = null;
// stopWatching lets go of the page that is going to its part.
let stopWatching = () => {};

// openers holds what shows a part that its page may hide or fold, by the part.
const openers = new WeakMap();
// setOpener has open run as the page first goes to part.
export const setOpener = (part, open) => openers.set(part, open);

const addressOfPage = () => location.pathname + location.search;

// arrive says that the reader moved to the address shown, whose page isn't drawn yet: the one before it, which may still
// show, is no longer where they are.
export function arrive() {
  stopWatching();
  arrival = { settled: !location.hash };
  page = null;
}

// partOf is the part of main, a page's main element, that the address names, whether it shows or not; null when the page
// has none.
function partOf(main) {
  const id = location.hash.slice(1);
  const part = id && !/^(message|thread)-/.test(id) ? document.getElementById(id) : null;
  return part && main.contains(part) ? part : null;
}

// placeIn is the part of main that the address names, or null when none of it shows.
export function placeIn(main) {
  const part = partOf(main);
  return part && shows(part) ? part : null;
}

// openAtPlace opens the page that draws into main. The page of an arrival opens at the part its address names, once that
// shows, and goes to it again as the page grows, until the reader scrolls or settleMillis pass since the page drew. It
// answers whether the page is at its part already.
export function openAtPlace(main) {
  stopWatching();
  page = { main, address: addressOfPage() };
  if (arrival.settled) return false;
  let part = null, atPart = false, top = 0, timer = 0;
  const settle = () => { arrival.settled = true; stopWatching(); };
  const go = () => {
    // The shell holds a page back until it draws (lib/swap.js).
    if (!main.childNodes.length || !shows(main)) return;
    timer ||= setTimeout(settle, settleMillis);
    const named = partOf(main);
    if (!named) return;
    if (named !== part) {
      openers.get(named)?.();
      // Watching the part too has it looked at again in the same frame, after what sizes itself above it, as a diff's
      // pinned row does (lib/diff.js keepPinnedHeight).
      sizes.observe(named);
      part = named;
    }
    if (!shows(part)) return;
    atPart = true;
    reveal(part, "start");
    top = part.getBoundingClientRect().top;
  };
  // A page opens at its top, so a scroll before its part shows is its reader's, who reads it already. Later, the page's
  // own scrolls leave the part where it was put in the window; its reader's move it.
  const scrolledByReader = () => atPart ? shows(part) && Math.abs(part.getBoundingClientRect().top - top) > 1
    : shows(main) && scrollTop() > 0;
  const unhear = onScroll(() => { if (scrolledByReader()) settle(); });
  const sizes = new ResizeObserver(go);
  stopWatching = () => {
    sizes.disconnect();
    unhear();
    clearTimeout(timer);
    stopWatching = () => {};
  };
  sizes.observe(main);
  go();
  return atPart;
}

// goToPlace brings the part that the address names into view on the page shown, and answers whether that page has it: a
// move within it, which draws nothing. A move to another page, or to anything else, has the page drawn.
export function goToPlace() {
  if (!page || page.address !== addressOfPage()) return false;
  const { main } = page;
  arrive();
  return openAtPlace(main);
}
