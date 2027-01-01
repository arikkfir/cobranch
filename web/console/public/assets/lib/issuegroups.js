// The groups of a view's issues, as the issues table (lib/issuetable.js) and the issues board (lib/issueboard.js) show
// them: how they are read, followed, placed and selected, whatever draws them. A layout reads how many issues each
// group holds first, then each group's issues as it scrolls into sight, a page at a time. It follows those counts, and
// the pages of the groups in sight, a few at a time, and once one changes it puts the issues of that group in their new
// order, drawing again only those that changed, so the viewer's selection, scroll and focus stay. A group whose count
// changed is read again at once, and one that comes back into sight asks with the ETags it read, so it shows what changed
// meanwhile. A change waits while a dialog or a menu of the page is open, or while the layout is busy, as with a card
// being dragged.
//
// A layout is an object t that createGroups makes. It holds the layout's options, what it shows and its groups
// (leaves), and what the layout alone knows how to do: sync(t, first) draws the groups that the counts name, box()
// makes the element that holds a group's issues, and itemOf(t, issue) draws one, an element that carries the issue's
// number as data-number. A layout that has more to show under an issue has underOf(t, issue) too, which answers an element or null.
// A layout that says in a group's place that its issues load, or didn't, has noteOf(t, leaf) too,
// which draws that; one without it says what went wrong over the page.

import { api, apiPage, apiPathOf } from "./api.js";
import { putChildren } from "./dom.js";
import { plural } from "./format.js";
import { groupsPath, leafPath, selectedAfter } from "./issueviews.js";
import { burstMillis, takingTurns, turnMillis, watchLists as watchRead } from "./listchange.js";
import { pause, readTagged, watchLists } from "./live.js";
import { keepPageCount, keptPageCount } from "./place.js";
import { pageCovered } from "./popovers.js";
import { follows } from "./state.js";

// pageSize is how many issues a layout reads of a group at a time.
const pageSize = 50;
// firstLeafCount is how many groups a layout reads before it first shows, so it shows with issues rather than empty.
const firstLeafCount = 4;
// followedPageCount is how many pages of its groups a layout asks about at a time, beside its counts: a page may hold three
// requests open, whatever it lists.
const followedPageCount = 2;

// createGroups makes a layout's object of its options and of what it does (above). scroller is the element its groups
// scroll in, null for the page. selection holds the numbers of the issues selected, as text, and the one a range
// starts at (anchor); onSelect hears that the viewer changed it. onChange hears that issues it shows, or their counts,
// changed since it drew them. followKind is the kind of what the page follows that the groups are (lib/state.js follows).
// selectedClass is the class of a selected issue's element.
export function createGroups({ scroller = null, selection = { numbers: new Set(), anchor: null }, onSelect = () => null, onChange = () => null, followKind = "issues", ...options }) {
  const t = { ...options, scroller, selection, onSelect, onChange, followKind, leaves: new Map(), closed: new Set(), stop: null, shown: null, q: "", answer: null, busyCount: 0, targets: new WeakMap(), readInTurn: takingTurns(readTagged, followedPageCount, turnMillis) };
  // The observer watches each group's box, to read and follow the group while it is in sight, and its last issue, to
  // read its next page. Each group in sight takes its turn to be followed, so a board reads ahead in what scrolls it by one
  // column across, at most 264px, and in the page a group waits until it shows.
  t.observer = new IntersectionObserver((entries) => entries.forEach((e) => {
    const leaf = t.targets.get(e.target);
    if (!leaf) return;
    if (e.target === leaf.box) {
      leaf.inSight = e.isIntersecting;
      tend(t, leaf);
    } else if (e.isIntersecting) loadMore(t, leaf);
  }), { root: scroller, rootMargin: scroller ? "600px 264px" : "0px" });
  return t;
}

// optionsOf are the API's options of the reads of t, a layout or its view (lib/viewbar.js): the search text, the
// repository its tab is about, and the epic its page is.
export const optionsOf = (t) => ({ q: t.q, repository: t.repository?.id || "", epicNumber: t.epic?.number });

// showGroups draws t for a definition shown and the search text q from its counts, dropping what it showed before, and
// follows its counts until it shows another or the Console another page. A read the API refuses, such as of a filter
// that isn't one, leaves the layout empty and says why.
export async function showGroups(t, shown, q) {
  t.stop?.abort();
  const stop = new AbortController();
  t.stop = stop;
  follows(stop, t.followKind);
  t.shown = shown;
  t.q = q;
  t.leaves = new Map();
  const path = groupsPath(t.org, shown, optionsOf(t));
  let answer;
  try {
    answer = await readTagged(path);
  } catch (err) {
    if (stop.signal.aborted) return;
    t.root.replaceChildren();
    t.fail(err);
    return;
  }
  if (stop.signal.aborted) return;
  t.answer = answer.data;
  await t.sync(t, true);
  followGroups(t, path, answer.tag, stop.signal);
}

// followGroups follows a layout's counts, and draws its groups again once they change, until the layout leaves the page.
// A page shows the layout only once all else it awaits was read, so one it is yet to show is followed too.
async function followGroups(t, path, tag, signal) {
  let wasShown = false;
  const still = () => t.root.isConnected ? (wasShown = true) : !wasShown;
  let delay = 1000;
  while (!signal.aborted && await watchLists([[path, tag]], still, signal)) {
    await settled(t, signal);
    try {
      const answer = await readTagged(path);
      await idle(t, signal);
      if (signal.aborted) return;
      tag = answer.tag;
      t.answer = answer.data;
      t.sync(t);
      t.onChange();
      delay = 1000;
    } catch {
      delay = await pause(delay);
    }
  }
}

// settled waits for the burst of changes a change came in to end, then until the layout is idle.
export async function settled(t, signal) {
  await new Promise((resolve) => setTimeout(resolve, burstMillis));
  await idle(t, signal);
}

// idle waits while the viewer has any dialog open, or a menu of the page, since what it opened from may redraw, and
// while the layout is busy. What a read answered waits too, since the viewer may have opened one, or begun a drag,
// while it was read.
async function idle(t, signal) {
  while (!signal.aborted && (t.busyCount || pageCovered())) await new Promise((resolve) => setTimeout(resolve, 200));
}

// holdFocus answers what gives the focus back to what holds it in t, once t has drawn that again: a group's button or its
// link, by the group's key.
export function holdFocus({ root }) {
  const focused = root.contains(document.activeElement) ? document.activeElement : null;
  return () => {
    const again = focused?.isConnected ? focused
      : [...root.querySelectorAll("[data-key]")].find((el) => el.dataset.key === focused?.dataset.key && el.tagName === focused.tagName);
    again?.focus({ preventScroll: true });
  };
}

// stopGroups stops following a layout's groups, once another layout takes its place.
export const stopGroups = (t) => t.stop?.abort();

// placeLeaves makes wanted, by key, the groups t shows, once their boxes are drawn: it drops the others and reads and
// follows those in sight. With first, it answers once the first groups' issues have shown, and those that the reader of a
// page that goes back to its place had read in each: read later, they would come in above that place, or not at all.
export async function placeLeaves(t, wanted, first) {
  for (const [key, leaf] of t.leaves) if (!wanted.has(key)) leaf.stop.abort();
  t.leaves = wanted;
  for (const leaf of wanted.values()) {
    showItems(t, leaf);
    observe(t, leaf);
    tend(t, leaf);
  }
  markSelection(t);
  if (!first) return;
  // What scrolls by itself opens at its top.
  const readCountOf = (leaf) => t.scroller ? 0 : keptPageCount(firstPath(t, leaf));
  const open = [...wanted.values()].filter((leaf) => isOpen(t, leaf));
  await Promise.all(open.map((leaf, i) => loadPages(t, leaf, Math.max(i < firstLeafCount ? 1 : 0, readCountOf(leaf)))));
}

// isOpen is whether a group shows its issues: it holds some, and the viewer didn't close it, nor the group it is in.
export const isOpen = (t, leaf) => leaf.count > 0 && !t.closed.has(leaf.key) && !(leaf.values.length > 1 && t.closed.has(leaf.values[0]));

// showItems shows a group's issues, or hides them while it is closed.
function showItems(t, leaf) {
  for (const { el, under } of leaf.items.values()) for (const shown of [el, under]) if (shown) shown.hidden = !isOpen(t, leaf);
  showNote(t, leaf);
}

// showNote says under an open group's issues that they didn't load, or in their place that they load, once that changed.
function showNote(t, leaf) {
  const noted = !t.noteOf || !isOpen(t, leaf) ? null : leaf.failure ?? (leaf.loaded ? null : leaf.count);
  if (noted === leaf.noted) return;
  leaf.noted = noted;
  leaf.note?.remove();
  leaf.note = noted === null ? null : t.noteOf(t, leaf);
  if (leaf.note) leaf.box.append(leaf.note);
}

// fill puts what a group shows in its box: its head, its issues in their order, and what is said of them.
const fill = (leaf) => putChildren(leaf.box, [leaf.head, ...[...leaf.items.values()].flatMap(({ el, under }) => [el, under]), leaf.note].filter(Boolean));

// leafOf is the group of issues at values, one value for each level of the grouping, as t shows it: the one it shows
// already, or a new one, holding count issues. It joins wanted, by its key.
export function leafOf(t, wanted, values, count) {
  const key = values.join(",");
  let leaf = t.leaves.get(key);
  if (!leaf) {
    leaf = { key, values, box: t.box(), head: null, items: new Map(), pages: [], next: null, loaded: false, loading: null, paused: null, delay: 1000, failure: null, note: null, noted: null, follow: null, isStale: false,
      inSight: false, more: null, stop: new AbortController() };
    const { box, stop } = leaf;
    t.stop.signal.addEventListener("abort", () => stop.abort(), { once: true });
    stop.signal.addEventListener("abort", () => {
      leaf.follow?.abort();
      t.observer.unobserve(box);
    }, { once: true });
    t.targets.set(box, leaf);
    t.observer.observe(box);
  }
  if (leaf.loaded && leaf.count !== count) leaf.isStale = true;
  leaf.count = count;
  wanted.set(key, leaf);
  return leaf;
}

// observe watches for a group's last issue to come into sight, to read its next page, while it has one to read.
function observe(t, leaf) {
  if (leaf.more) t.observer.unobserve(leaf.more);
  leaf.more = isOpen(t, leaf) && leaf.loaded && leaf.next && !leaf.paused && !leaf.stop.signal.aborted ? leaf.box.lastElementChild : null;
  if (!leaf.more) return;
  t.targets.set(leaf.more, leaf);
  t.observer.observe(leaf.more);
}

// tend reads a group's first page once its box comes into sight, and follows the pages it read while it stays there
// and the group is open. Out of sight, or closed, it stops following them: a view of many groups then waits only on
// those the viewer looks at.
function tend(t, leaf) {
  if (leaf.stop.signal.aborted) return;
  if (!leaf.inSight || !isOpen(t, leaf)) {
    leaf.follow?.abort();
    leaf.follow = null;
  } else if (!leaf.loaded) loadMore(t, leaf);
  else if (!leaf.follow || leaf.isStale) followLeaf(t, leaf);
}

// firstPath is the API's path of a group's first page, which names the group whatever draws it.
const firstPath = (t, leaf) => leafPath(t.org, t.shown, leaf.values, optionsOf(t), pageSize);

// loadPages reads a group's pages until it has count of them, or its last one, or a read fails.
async function loadPages(t, leaf, count) {
  while (leaf.pages.length < count && (leaf.next || !leaf.loaded) && !leaf.paused && !leaf.stop.signal.aborted) await loadMore(t, leaf);
}

// loadMore reads a group's next page, its first while it has none, adds its issues, and follows every page it read. A
// read that fails says why, and the group reads again after a pause that grows, while it is open and in sight, or once
// the viewer asks (loadAgain).
function loadMore(t, leaf) {
  if (leaf.loading || leaf.paused || (leaf.loaded && !leaf.next) || leaf.stop.signal.aborted) return leaf.loading;
  const at = leaf.next || firstPath(t, leaf);
  leaf.loading = apiPage(at).then((page) => {
    if (leaf.stop.signal.aborted) return;
    leaf.pages.push([apiPathOf(at), page.tag]);
    keepPageCount(firstPath(t, leaf), leaf.pages.length);
    leaf.next = page.next;
    leaf.loaded = true;
    leaf.failure = null;
    leaf.delay = 1000;
    placeItems(t, leaf, [...[...leaf.items.values()].map((item) => item.issue), ...page.data.issues]);
    followLeaf(t, leaf);
  }, (err) => {
    if (leaf.stop.signal.aborted) return;
    leaf.failure = err;
    if (t.noteOf) showNote(t, leaf);
    else t.fail(err);
    const paused = pause(leaf.delay).then((delay) => {
      if (leaf.paused !== paused) return;
      leaf.delay = delay;
      leaf.paused = null;
      observe(t, leaf);
      tend(t, leaf);
    });
    leaf.paused = paused;
  }).finally(() => {
    leaf.loading = null;
    observe(t, leaf);
  });
  return leaf.loading;
}

// noteWords say of a group, in its place, that its issues load, or that they didn't and why.
export const noteWords = ({ failure, count }) => (failure ? "These issues didn’t load. " + ((failure.status && failure.message) || "Cobranch doesn’t answer.") : "Loading " + plural(count, "issue"));

// loadAgain reads at once a group's page that didn't load, and says that it does.
export function loadAgain(t, leaf) {
  leaf.failure = leaf.paused = null;
  showNote(t, leaf);
  return loadMore(t, leaf);
}

// followLeaf follows the pages a group read, while it is in sight and open (tend), and reads them again once one
// changes, or at once when its count changed.
async function followLeaf(t, leaf) {
  leaf.follow?.abort();
  leaf.follow = null;
  if (!leaf.inSight || !isOpen(t, leaf) || leaf.stop.signal.aborted) return;
  const stop = new AbortController();
  leaf.follow = stop;
  if (!leaf.isStale && !await watchRead(t.readInTurn, leaf.pages, () => t.root.isConnected, stop.signal)) return;
  leaf.isStale = false;
  await settled(t, stop.signal);
  if (!stop.signal.aborted) refreshLeaf(t, leaf, 1000, stop.signal);
}

// refreshLeaf reads again the pages a group shows, as many as it read, puts its issues in their new order, and follows
// the pages anew. A read that fails is tried again later, after delay. It stops once signal aborts: the group closed or
// left the viewer's sight, and asks again with the ETags it holds once it is back (tend).
async function refreshLeaf(t, leaf, delay, signal) {
  const pages = [];
  const issues = [];
  let at = firstPath(t, leaf);
  let next = null;
  try {
    for (let n = 0; n < Math.max(1, leaf.pages.length) && at; n++) {
      const page = await apiPage(at);
      pages.push([apiPathOf(at), page.tag]);
      issues.push(...page.data.issues);
      at = next = page.next;
    }
  } catch {
    if (signal.aborted) return;
    const longer = await pause(delay);
    return signal.aborted ? undefined : refreshLeaf(t, leaf, longer, signal);
  }
  await idle(t, signal);
  if (signal.aborted) return;
  leaf.pages = pages;
  leaf.next = next;
  placeItems(t, leaf, issues);
  observe(t, leaf);
  followLeaf(t, leaf);
  t.onChange();
}

// sameIssue is whether two answers of the API say the same of an issue.
const sameIssue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// itemFor is issue as a group holds it: its element, and what t shows under it.
const itemFor = (t, issue) => ({ issue, el: t.itemOf(t, issue), under: t.underOf?.(t, issue) ?? null });

// moveItem puts the issue of number at index among a group's, and its element with it. The element that held the focus
// keeps it.
export function moveItem(leaf, number, index) {
  const focused = leaf.box.contains(document.activeElement) ? document.activeElement : null;
  const others = [...leaf.items].filter(([other]) => other !== number);
  leaf.items = new Map(others.toSpliced(index, 0, [number, leaf.items.get(number)]));
  fill(leaf);
  focused?.focus({ preventScroll: true });
}

// placeItems puts a group's issues in the order of issues, under its head: the element of an issue it shows already as
// it is stays, an issue that changed gets a new one in place of its old one, and the elements of issues gone go. A
// change of its branches, its labels or its assignee's name leaves its version as it was, so the whole issue compares.
// An issue that a page repeats shows once. The element that held the focus keeps it.
function placeItems(t, leaf, issues) {
  const focused = leaf.box.contains(document.activeElement) ? document.activeElement.closest("[data-number]")?.dataset.number : null;
  const items = new Map();
  for (const issue of issues) {
    if (items.has(issue.number)) continue;
    const old = leaf.items.get(issue.number);
    items.set(issue.number, old && sameIssue(old.issue, issue) ? old : itemFor(t, issue));
  }
  leaf.items = items;
  fill(leaf);
  showItems(t, leaf);
  if (focused && items.has(Number(focused))) items.get(Number(focused)).el.focus({ preventScroll: true });
  markSelection(t);
}

// drawItems draws every issue that t shows again, and what stands in the place of a group's, for a layout that draws them
// another way from now on.
export function drawItems(t) {
  for (const leaf of t.leaves.values()) {
    for (const item of leaf.items.values()) Object.assign(item, itemFor(t, item.issue));
    leaf.note = leaf.noted = null;
    fill(leaf);
    showItems(t, leaf);
    observe(t, leaf);
  }
  markSelection(t);
}

// showSaved shows an issue that the viewer changed as the API answered it, in each group that holds it as it was, and the
// group's own read then says where it goes. Until then a menu or a dialog that the viewer opened meanwhile stays open.
export async function showSaved(t, saved) {
  await idle(t, t.stop.signal);
  for (const leaf of t.leaves.values()) {
    const old = leaf.items.get(saved.number)?.issue;
    if (old && old.version < saved.version) placeItems(t, leaf, [...leaf.items.values()].map(({ issue }) => (issue === old ? saved : issue)));
  }
}

// issueAPIPath is an issue's path in the API.
export const issueAPIPath = (t, i) => "/orgs/" + t.org.slug + "/issues/" + i.number;

// changeIssue changes issue i as patch, from the version the layout shows, and answers it as it then is.
export const changeIssue = (t, i, patch) => api("PATCH", issueAPIPath(t, i), patch,
  { "Content-Type": "application/merge-patch+json", "If-Match": '"' + i.version + '"' });

// shownNumbers are the numbers of the issues under el that show, in their order, each once.
export const shownNumbers = (el) => [...new Set([...el.querySelectorAll("[data-number]:not([hidden])")].map((item) => item.dataset.number))];

// issueOf is the issue that el, an issue's element, shows, or null once the layout holds it no more.
export function issueOf(t, el) {
  const number = Number(el.dataset.number);
  return [...t.leaves.values()].find((leaf) => leaf.items.has(number))?.items.get(number).issue ?? null;
}

// markSelection shows the issues selected as selected, by their boxes too where they have one, and the others as not.
export function markSelection(t) {
  for (const el of t.root.querySelectorAll("[data-number]")) {
    const selected = t.selection.numbers.has(el.dataset.number), tick = el.querySelector('input[type="checkbox"]');
    el.classList.toggle(t.selectedClass, selected);
    if (tick) tick.checked = selected;
  }
}

// selectIssue selects the issue of number as a click with modifiers does (selectedAfter), focuses el, the one of its
// elements the viewer is at, or its first, and tells onSelect.
export function selectIssue(t, number, modifiers = {}, el = null) {
  const next = selectedAfter(shownNumbers(t.root), t.selection.numbers, t.selection.anchor, number, modifiers);
  t.selection.numbers = next.selected;
  t.selection.anchor = next.anchor;
  markSelection(t);
  (el || t.root.querySelector('[data-number="' + number + '"]:not([hidden])'))?.focus({ preventScroll: false });
  t.onSelect();
}

// selectNone drops the selection, and tells onSelect.
export function selectNone(t) {
  t.selection.numbers = new Set();
  t.selection.anchor = null;
  markSelection(t);
  t.onSelect();
}

// controls are what a click or a key on an issue leaves alone, since they act on their own.
const controls = "a, button, input, label, select";

// clickedIssue selects the issue a click lands on, unless it lands on a link, a button or a field of it.
export function clickedIssue(t, e) {
  const el = e.target.closest("[data-number]");
  if (!el || e.target.closest(controls)) return;
  selectIssue(t, el.dataset.number, { range: e.shiftKey, toggle: e.metaKey || e.ctrlKey }, el);
}

// keyedIssue is the element of the issue a key was pressed on, undefined for a key pressed on a control of an issue,
// which acts on its own, and null for a key pressed on none.
export function keyedIssue(e) {
  const el = e.target.closest("[data-number]");
  return e.target !== el && e.target.closest(controls) ? undefined : el;
}
