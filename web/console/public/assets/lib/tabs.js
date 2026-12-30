// A page whose views are tabs, as an organization's Settings is: each tab a module of the page's own directory,
// pages/<org|repo>/<page>/<tab>.js, which the shell names (index.html), its index.js the first tab, at the page's own
// path, and the others at <page>/<tab>. The page's module (pages/org/settings.js) picks the tab its route names and
// draws it under the tabs' Facets, or their Settings tiles; no list names the tabs, so a new tab is a new file. A tab's
// module exports tab, { label, order, glyph }, which places it among them, glyph being its icon where they have one;
// allowed(can), when it has one, which says whether the viewer may open it; count(ctx), when it has one, the promise of a
// number its Facet shows; view, the name the API records its page views under; and a default that draws it.

import { tabPages } from "./assets.js";
import { busyUntil, readStore } from "./reads.js";
import { facets, showFacetCount, showTileNote, tiles } from "./ui/actions.js";

// counts holds each section's count as last read, by its address, so Facets drawn again, as every page draws them, show
// it at once; they read it again each time. notes holds what each section's Tile said last the same way.
const counts = readStore(0), notes = readStore(0);

// tabsOf is the tabs of the page whose directory is dir ("org/settings") that the viewer, who holds
// what can says, may open, in their order, each as [part, module].
export const tabsOf = (dir, can) => [...(tabPages.get(dir) || [])]
  .filter(([, m]) => m.tab && (!m.allowed || m.allowed(can)))
  .sort(([, a], [, b]) => a.tab.order - b.tab.order);

// tabFacets are the Facets of tabs, each a link to its tab at href(part), the tab at part current, which name says the
// purpose of.
export const tabFacets = (tabs, part, href, ctx, name) => sectionFacets(name, tabs.map(([p, m]) =>
  ({ words: m.tab.label, href: href(p), current: p === part, "data-tab": p, count: m.count && (() => m.count(ctx)) }))).el;

// sectionFacets are the Facets of a page's sections (facets), el, where a section's count is what reads it, kept by the
// section's address. A Facet shows at once the number its count answered last, then the one it answers now, and none for
// null; one that fails leaves the number before it, or none. Until every count was read once, answered or failed, el
// stays hidden, so it draws once, with its counts in place. It answers whether every one of them was read before
// (settled), the reads it started, and readAgain, which reads them all again, as a page drawn again does.
export function sectionFacets(name, sections) {
  const el = facets(name, sections.map(({ count, ...section }) => section));
  return shownOnParts(el, sections.map(({ href, count }) => ({ href, load: count })), counts, showFacetCount);
}

// sectionTiles are the Tiles of a page's sections (tiles), each { words, href, chosen, told } and its link's own
// attributes, where told reads what the section's Tile says: its note, and the count that stands for the note on a
// phone. They show, keep and read that as sectionFacets does a count. say shows and keeps what the Tile at an address
// says, as a page does that has learnt it without a read.
export function sectionTiles(name, sections) {
  const el = tiles(name, sections.map(({ told, ...section }) => ({ note: "", ...section })));
  const show = (part, told) => showTileNote(part, told?.note ?? "", told?.count);
  const say = (href, told) => {
    notes.keep(href, told);
    const i = sections.findIndex((section) => section.href === href);
    if (i >= 0) show(el.children[i], told);
  };
  return { ...shownOnParts(el, sections.map(({ href, told }) => ({ href, load: told })), notes, show), say };
}

// shownOnParts shows on el's children what the read of each of parts, { href, load }, answered last (kept, by href),
// then what it answers now, with show, and none for a part without a load. Its answer is sectionFacets'.
function shownOnParts(el, parts, kept, show) {
  const loaded = parts.flatMap(({ href, load }, i) => (load ? [{ part: el.children[i], href, load }] : []));
  for (const { part, href } of loaded) show(part, kept.entry(href)?.value);
  const settled = loaded.every(({ href }) => kept.settled(href));
  const readAgain = () => loaded.map(({ part, href, load }) => kept.read(href, load, true, (value) => show(part, value)));
  const reads = readAgain();
  busyUntil(el, settled, reads);
  return { el, settled, reads, readAgain };
}

// recount shows n on the Facet of the page's tab at part, as a tab does once it changes what it counts, and keeps it for
// the next draw.
export function recount(part, n) {
  // The last is the page's own: the page before may still show above it, until this one has drawn (lib/layout.js).
  const facet = [...document.querySelectorAll('[data-tab="' + part + '"]')].pop();
  if (!facet) return;
  counts.keep(facet.getAttribute("href"), n);
  showFacetCount(facet, n);
}
