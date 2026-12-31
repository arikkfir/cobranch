// What scrolls the page, and how much of it shows. The modules that follow the end of a log, keep a reader's place or
// bring a part into view ask this one, the only one that knows that the document scrolls and what the shell covers.
//
// A place in the window is what getBoundingClientRect answers: pixels down from the window's top. A place in the page is
// how far the page is scrolled to have it at the top.
//
// It imports nothing, so its tests run in Node (web/console/tests/scroll.test.js).

// root is the element that the document scrolls by, all of the page in it.
const root = () => document.documentElement;

// viewport is where the page shows in the window: from top to bottom, between what the shell covers at each end, which
// is the document's scroll-padding (lib/shell.css).
export function viewport() {
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(root());
  return { top: parseFloat(scrollPaddingTop) || 0, bottom: window.innerHeight - (parseFloat(scrollPaddingBottom) || 0) };
}

// scrollTop is how far down the page is scrolled. setScrollTop scrolls it there, or as near as the page's end lets it.
export const scrollTop = () => root().scrollTop;
export const setScrollTop = (top) => root().scrollTo({ top });

// endShows is whether the page is scrolled to less than slack pixels from its end. By default that is about a line of a
// log, whose reader still reads the end. The window's height is what shows on a phone whose address bar slid away too,
// where the root's own height leaves room for the bar.
export const endShows = (slack = 24) => root().scrollHeight - scrollTop() - window.innerHeight < slack;

// showEnd scrolls the page down to its end.
export const showEnd = () => setScrollTop(root().scrollHeight);

// shows tells whether el takes a place on the page: an element that isn't drawn has no boxes.
export const shows = (el) => el.getClientRects().length > 0;

// reveal scrolls the page, and any part of it around el that scrolls by itself, until el shows at block: "start",
// "center", "end", or "nearest", which scrolls no further than it must: at once unless behavior is "smooth". An element
// of a rendered document's frame shows too, in the page and the part that hold the frame.
export const reveal = (el, block, behavior = "auto") => el.scrollIntoView({ block, behavior });

// movesAlone is whether part moves el, which it holds, without the page: it scrolls up and down by itself, or it is
// fixed in the window, as the conversation is.
function movesAlone(part) {
  const { overflowY, position } = getComputedStyle(part);
  return position === "fixed" || (part.scrollHeight > part.clientHeight && /auto|scroll/.test(overflowY));
}

// revealInPart does what reveal does in the part around el that scrolls by itself, and leaves the page where it is: a
// message shows in its conversation's list, whatever page is beside it. A browser that scrolls the nearest part
// alone reads container; any other scrolls the page too, which then goes back, unless the page alone moves el.
export function revealInPart(el, block) {
  let nearestAlone = false;
  const top = scrollTop();
  el.scrollIntoView({ block, get container() { nearestAlone = true; return "nearest"; } });
  if (nearestAlone) return;
  let part = el.parentElement;
  while (part && part !== root() && !movesAlone(part)) part = part.parentElement;
  if (part !== root()) setScrollTop(top);
}

// scrollerOf is the part around el that scrolls up and down by itself, or root(), which the page scrolls by.
function scrollerOf(el) {
  let part = el.parentElement;
  while (part && part !== root() && !/auto|scroll/.test(getComputedStyle(part).overflowY)) part = part.parentElement;
  return part ?? root();
}

// startShows is whether the start of el shows, at the top of what scrolls it or under that, or would once el is drawn.
export function startShows(el) {
  if (!shows(el)) return true;
  const part = scrollerOf(el);
  return el.getBoundingClientRect().top >= (part === root() ? viewport().top : part.getBoundingClientRect().top) - 1;
}

// holding makes change, which moves what is around el, and then scrolls what holds el so that el stays where it was in the
// window.
export function holding(el, change) {
  const { top } = el.getBoundingClientRect();
  change();
  if (el.isConnected) scrollerOf(el).scrollTop += el.getBoundingClientRect().top - top;
}

// showAcross scrolls box, wider than its room when it holds much, until el, which it holds, is in the middle of it. It leaves
// box where it is while all of el shows.
export function showAcross(box, el) {
  if (!box || !el || box.scrollWidth <= box.clientWidth) return;
  const left = el.getBoundingClientRect().left - box.getBoundingClientRect().left;
  if (left < 0 || left + el.offsetWidth > box.clientWidth) box.scrollLeft += left - (box.clientWidth - el.offsetWidth) / 2;
}

// pickedShower answers what a page calls each time it has drawn the stops in line, each a link: it brings the one that is picked
// into view once line is on the page. It does so once for each stop picked, so that a page which draws again while a run or a
// delivery goes on leaves its viewer where they scrolled to.
export function pickedShower(line) {
  let shownURL = null;
  return () => requestAnimationFrame(() => {
    const picked = line.querySelector("[aria-current]"), url = picked?.getAttribute("href");
    if (!line.isConnected || !url || url === shownURL) return;
    shownURL = url;
    showAcross(line.querySelector("ol, .columns-of-stops"), picked.parentElement);
  });
}

// onScroll calls listener after the page scrolls, whoever scrolled it, and answers what stops that.
export function onScroll(listener) {
  document.addEventListener("scroll", listener, { passive: true });
  return () => document.removeEventListener("scroll", listener);
}

// setAnchored turns the page's scroll anchoring on, as it is by default, or off: with it, the browser holds what shows
// still as the parts above it change.
export const setAnchored = (anchored) => { root().style.overflowAnchor = anchored ? "" : "none"; };
