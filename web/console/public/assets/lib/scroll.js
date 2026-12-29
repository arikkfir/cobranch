// What scrolls the page, and how much of it shows. The modules that follow the end of a log, keep a reader's place or
// bring a part into view ask this one, the only one that knows which element scrolls and what the shell covers.
//
// A place in the window is what getBoundingClientRect answers: pixels down from the window's top. A place in the page is
// how far the page is scrolled to have it at the top.
//
// It imports nothing, so its tests run in Node (web/console/tests/scroll.test.js).

// scroller is the element that scrolls the page: the shell's content area, which lib/layout.js names as it builds it.
let scroller = null;
export const setScroller = (el) => { scroller = el; };

// viewport is where the page shows in the window: from top to bottom, between what the shell covers at each end.
export function viewport() {
  const { top, bottom } = scroller.getBoundingClientRect();
  return { top, bottom };
}

// scrollTop is how far down the page is scrolled. setScrollTop scrolls it there.
export const scrollTop = () => scroller.scrollTop;
export const setScrollTop = (top) => scroller.scrollTo({ top });

// endShows is whether the page is scrolled to less than slack pixels from its end. By default that is about a line of a
// log, whose reader still reads the end.
export const endShows = (slack = 24) => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < slack;

// showEnd scrolls the page down to its end.
export const showEnd = () => setScrollTop(scroller.scrollHeight);

// shows tells whether el takes a place on the page: an element that isn't drawn has no boxes.
export const shows = (el) => el.getClientRects().length > 0;

// reveal scrolls the page, and any part of it around el that scrolls by itself, until el shows at block: "start",
// "center", "end", or "nearest", which scrolls no further than it must: at once unless behavior is "smooth". An element
// of a rendered document's frame shows too, in the page and the part that hold the frame.
export const reveal = (el, block, behavior = "auto") => el.scrollIntoView({ block, behavior });

// scrollsItself is whether part scrolls what it holds up and down.
const scrollsItself = (part) =>
  part.scrollHeight > part.clientHeight && /auto|scroll/.test(getComputedStyle(part).overflowY);

// revealInPart does what reveal does in the part around el that scrolls by itself, and leaves the page where it is: a
// message shows in its conversation's list, whatever page is beside it. A browser that scrolls the nearest part
// alone reads container; any other scrolls the page too, which then goes back, unless the page is that nearest part.
export function revealInPart(el, block) {
  let nearestAlone = false;
  const top = scroller.scrollTop;
  el.scrollIntoView({ block, get container() { nearestAlone = true; return "nearest"; } });
  if (nearestAlone) return;
  let part = el.parentElement;
  while (part && part !== scroller && !scrollsItself(part)) part = part.parentElement;
  if (part !== scroller) setScrollTop(top);
}

// onScroll calls listener after the page scrolls, whoever scrolled it, and answers what stops that.
export function onScroll(listener) {
  scroller.addEventListener("scroll", listener, { passive: true });
  return () => scroller.removeEventListener("scroll", listener);
}

// unanchored makes change with the page's scroll anchoring off: for a part that leaves the page, the browser would hold
// the next one still instead, scrolling the page up by the part's height.
export function unanchored(change) {
  scroller.style.overflowAnchor = "none";
  change();
  void scroller.offsetHeight; // lays the change out while anchoring is off
  scroller.style.overflowAnchor = "";
}
