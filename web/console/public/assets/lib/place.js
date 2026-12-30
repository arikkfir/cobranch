// Where on its page the reader is: the part that the address names by a fragment, the ID of the part, as a branch's
// reviews (#reviews) or a file's changes (#file-2), and the place they left a page at, which Back and Forward take them
// back to. A page opens at its part, else at the place it was left at, else at its top, where a link starts; and a link to
// a part of the page shown goes there, without drawing it again.
//
// What an address names opens each time the reader arrives at it, and once. A page that draws itself again, as it does
// after an action on it, is no arrival: it stays where its reader is, and doesn't take them back to its part.
//
// The place is in the entry that the browser's history has for the address (history.state), so whoever writes over that
// entry keeps its state. With it is how much the page had read of each list that reads on as it scrolls, or a page that
// opens would end above the place.
//
// Other fragments are others' to open: a message's and a thread's (lib/conversationhost.js, lib/diff.js), a file's lines (lib/code.js)
// and a rendered document's heading (lib/markdown.js), none of which is a part of the page by its ID alone.
//
// It imports only lib/scroll.js, which imports nothing.

import { endShows, onScroll, reveal, scrollTop, setAnchored, setScrollTop, shows } from "./scroll.js";

// settleMillis is how long, in milliseconds, a page that has drawn waits for its part, or to be as tall as the place it
// was left at, and keeps to it while the parts above it draw, as a description does in its frame.
const settleMillis = 5000;
// keepIntervalMillis is how often, in milliseconds, the place of a page that scrolls is kept: the strictest browser takes
// 100 writes of its history in 30 seconds, and the Console makes others.
const keepIntervalMillis = 400;

// arrival is the reader's last move to an address: the Console's first load, a link, Back, Forward or a redirect. A
// module that opens what an address names keeps the arrival it did so in, to do it once in each. settled is whether the
// page has stopped going to its part or to its place; place is where it was left: how far it was scrolled (scrollTop),
// whether its end showed (atEnd), and how many pages it had read of each of its lists, by the list's path in the API
// (pageCounts). It is null when the page is new to the reader, or once it goes to its part. isRedraw is whether the place
// is where the reader was as the page drew itself again.
export let arrival = { settled: true, place: null, isRedraw: false };
// page is the page the shell shows: its main element, its address when it opened, without the fragment, and its lists'
// pageCounts; null from an arrival until its page opens.
let page = null;
// keepTimer is the timer that keeps the place, 0 while nothing of it changed since it was kept.
let keepTimer = 0;
// stopWatching lets go of the page that is going to its part or its place.
let stopWatching = () => {};

// openers holds what shows a part that its page may hide or fold, by the part.
const openers = new WeakMap();
// setOpener has open run as the page first goes to part.
export const setOpener = (part, open) => openers.set(part, open);

const addressOfPage = () => location.pathname + location.search;

// namesPart is whether the address names something of its page. A message or a thread is its conversation's, beside the
// page.
const namesPart = () => /^#(?!(?:message|thread)-)./.test(location.hash);

// keepPlaces has the Console, and not the browser, take the reader back to where they left a page: the browser would
// do so before the page has drawn. Back leaves the address first and tells after, so the place is kept as the page
// scrolls. A reload tells before: pagehide is too late, since the browser has read the entry's state by then.
export function keepPlaces() {
  history.scrollRestoration = "manual";
  onScroll(keepPlaceSoon);
  addEventListener("beforeunload", keepPlace);
}

const keepPlaceSoon = () => { keepTimer ||= setTimeout(keepPlace, keepIntervalMillis); };

// keepPlace keeps where the page shown is with its address, if that changed since it was kept. A page that is still going
// to its place has it kept.
export function keepPlace() {
  if (!keepTimer) return;
  clearTimeout(keepTimer);
  keepTimer = 0;
  if (!page || !arrival.settled || !shows(page.main)) return;
  history.replaceState({ ...history.state, place: placeNow() }, "");
}

// placeNow is where the reader is on the page shown.
const placeNow = () => ({ scrollTop: scrollTop(), atEnd: endShows(), pageCounts: page.pageCounts });

// keepPageCount keeps, with the place, that the page has read count pages of its list at path, and keptPageCount is how
// many it had read when the reader left it: 0 for a page that isn't going back to its place.
export function keepPageCount(path, count) {
  if (!page) return;
  page.pageCounts[path] = count;
  keepPlaceSoon();
}
export const keptPageCount = (path) => (goesBack() && arrival.place.pageCounts[path]) || 0;

// arrive says that the reader moved to the address shown, whose page isn't drawn yet: the one before it, which may still
// show, is no longer where they are.
export function arrive() {
  stopWatching();
  const place = history.state?.place ?? null;
  arrival = { settled: !place && !namesPart(), place, isRedraw: false };
  page = null;
}

// settle ends the page's way to its part or its place: its reader scrolled, or a module brought what the address names
// into view by itself.
export function settle() {
  arrival.settled = true;
  stopWatching();
}

// goTo brings el, a part of the page shown, into view by itself: what an action has the page say above where its reader is.
// Once they moved on from that page, which may still show, it leaves them where they go.
export function goTo(el) {
  if (!page?.main.contains(el)) return;
  settle();
  reveal(el, "center");
}

// goesBack is whether the page is going back to the place that its reader left it at, and holdsPlace whether that place
// is above its end. While it is short, its end shows, and what follows the end of a log or a transcript that grows would
// take it there.
export const goesBack = () => !arrival.settled && arrival.place !== null;
export const holdsPlace = () => goesBack() && !arrival.place.atEnd;
// readsEnd is whether the reader reads the page's end, where a log that grows keeps them.
export const readsEnd = () => !holdsPlace() && endShows();

// partOf is the part of main, a page's main element, that the address names, whether it shows or not; null when the page
// has none.
function partOf(main) {
  const part = namesPart() ? document.getElementById(location.hash.slice(1)) : null;
  return part && main.contains(part) ? part : null;
}

// placeIn is the part of main that the address names, or null when none of it shows.
export function placeIn(main) {
  const part = partOf(main);
  return part && shows(part) ? part : null;
}

// toPart takes main's page to the part its address names, once isShown answers that it shows: go goes there, and left is
// whether its reader has scrolled away. sizes is the observer that has the page go there again.
function toPart(main, sizes) {
  let part = null, atPart = false, top = 0;
  const isShown = () => {
    const named = partOf(main);
    if (!named) return false;
    if (named !== part) {
      openers.get(named)?.();
      // Watching the part too has it looked at again in the same frame, after what sizes itself above it.
      sizes.observe(named);
      part = named;
    }
    return shows(part);
  };
  const go = () => {
    atPart = true;
    reveal(part, "start");
    top = part.getBoundingClientRect().top;
  };
  // A page opens at its top, so a scroll before its part shows is its reader's, who reads it already. Later, the page's
  // own scrolls leave the part where it was put in the window; its reader's move it.
  const left = () => atPart ? shows(part) && Math.abs(part.getBoundingClientRect().top - top) > 1 : scrollTop() > 0;
  return { isShown, go, left };
}

// toPlace takes the page back to where it was left, or to its end while it is shorter than that. A page that gets
// shorter takes its end up with it, which isn't its reader's scroll.
function toPlace(place) {
  let top = 0; // where the page was put: it opens at its top
  const go = () => {
    top = place.scrollTop;
    setScrollTop(top);
    top = scrollTop();
  };
  const left = () => Math.abs(scrollTop() - top) > 1 && !(scrollTop() < top && endShows(1));
  return { go, left };
}

// openAtPlace opens the page that draws into main, which has read pageCounts of its lists. The page of an arrival opens at
// the part its address names, or at the place it was left at, and goes there again as it grows, until the reader scrolls
// or settleMillis pass since it drew. With both, it opens at the place until the part shows, which a page that changed
// since may no longer have. A page drawn again opens where its reader is, and goes to its part no more once it went there.
// It answers whether the page is at its part already.
export function openAtPlace(main, pageCounts = {}) {
  stopWatching();
  if (arrival.settled && page && scrollTop() > 0 && shows(page.main)) Object.assign(arrival, { settled: false, isRedraw: true, place: placeNow() });
  page = { main, address: addressOfPage(), pageCounts };
  if (arrival.settled) return false;
  let timer = 0;
  const sizes = new ResizeObserver(() => go());
  const part = toPart(main, sizes), back = arrival.place && toPlace(arrival.place);
  const go = () => {
    // The shell holds a page back until it draws (lib/swap.js).
    if (!main.childNodes.length || !shows(main)) return false;
    timer ||= setTimeout(settle, settleMillis);
    const atPart = !arrival.isRedraw && part.isShown();
    if (atPart) {
      arrival.place = null;
      setAnchored(true);
      part.go();
    } else if (arrival.place) back.go();
    return atPart;
  };
  const unhear = onScroll(() => {
    if (!shows(main)) { if (arrival.isRedraw) Object.assign(arrival.place, { scrollTop: scrollTop(), atEnd: endShows() }); } // the page before still shows, and its reader reads on
    else if ((arrival.place ? back : part).left()) settle();
  });
  // The browser would hold what shows of a page still as it draws, and so move the page off its place.
  if (arrival.place) setAnchored(false);
  stopWatching = () => {
    sizes.disconnect();
    unhear();
    clearTimeout(timer);
    setAnchored(true);
    stopWatching = () => {};
  };
  sizes.observe(main);
  // The body grows too with what the shell shows under main, a Conversation page's threads.
  sizes.observe(document.body);
  return go();
}

// goToPlace brings the part that the address names into view on the page shown, and answers whether that page has it: a
// move within it, which draws nothing. A move to another page, or to anything else, has the page drawn.
export function goToPlace() {
  if (!page || page.address !== addressOfPage()) return false;
  const { main, pageCounts } = page;
  arrive();
  return openAtPlace(main, pageCounts);
}
