// The activity of an issue or of a delivery, and later of a branch: what happened to it and what was said about it, in one
// list, newest first, under the composer that writes there (docs/cobranch/designs/flow.mdx, "The activity"). It draws its
// threads with the board that draws every conversation (lib/chat.js threadBoard), nested, and what happened as lines.
//
// It follows its subject live. What others do shows at once while its reader is at its top. While they read further down, or
// write there, it waits behind a pill that says how much came and from whom, and nothing they read moves. A filter by type
// and by author narrows it, which the page's address holds.

import { filterIn, showInAddress, typeWords } from "./activityfilter.js";
import { api, apiPage } from "./api.js";
import { conversationNotices, followUpdates, linkedMessage, linkedThread, threadBoard } from "./chat.js";
import { h, putChildren } from "./dom.js";
import { andList, capitalized, plural } from "./format.js";
import { pause } from "./listchange.js";
import { opens } from "./menu.js";
import { shownPrincipal } from "./principaldata.js";
import { holding, reveal as revealOnPage, startShows } from "./scroll.js";
import { agents, me } from "./state.js";
import { ghostButton, showBusy, showReady } from "./ui/actions.js";
import { activityChips, activityColumn, activityEmpty, activityEntries, activityEntry, activityFold, activityHeading, activityList, activityNews, activityPill, filterButton, filterMenu, filterRow, showChips, showCount, showFiltered } from "./ui/activity.js";
import { notice } from "./ui/containers.js";
import { composerCardNote } from "./ui/conversation.js";
import { agentAvatar, personAvatar } from "./ui/people.js";

// writtenTypes are the types of entries that somebody writes, which a filter by author keeps.
const writtenTypes = ["message"];
// issueTypes are the types of entries that an issue's activity holds, and issueFoldedCount how many actions in a row show whole
// there: more fold into one line under the newest. Another subject says its own, as types and foldedCount.
const issueTypes = ["message", "action", "change"], issueFoldedCount = 3;

// drafts are what the viewer wrote in each activity and hasn't sent, by its subject's key, until the Console loads again.
const drafts = new Map();
const draftsOf = (key) => {
  if (!drafts.has(key)) drafts.set(key, new Map());
  return drafts.get(key);
};

// keyOf is what tells an entry from the others: its thread's ID, by which the answer to a message posted here is the entry
// that the activity's updates bring too, or its own.
const keyOf = (entry) => entry.thread?.id ?? entry.id;
const isMe = (person) => Boolean(me && person?.id === me.id);

// activity is the activity of s, a subject as the conversation host takes it (lib/conversationhost.js), whose timeline is its
// activity's path in the API, eventLine(entry) the line of something that happened, and noteAction what stands beside its
// note, for a viewer who may not post. It follows it until signal stops it. el is its column, ready settles once it was
// read, or was refused, reveal shows the thread or the message that the address names, and answers whether it has it, and
// redraw draws its lines anew, once what eventLine draws them from changed. filter is what it shows at first, the address's when
// left out, and onCount hears how many entries it holds.
export function activity(s, signal, { filter = filterIn(location.search), onCount = () => {} } = {}) {
  const types = s.types ?? issueTypes, known = filter.types?.filter((type) => types.includes(type));
  const a = { s, signal, types, onCount, filter: { ...filter, types: known?.length ? known : null }, entries: new Map(), order: [], waiting: new Map(), newIDs: new Set(), openKeys: new Set(), lines: new Map(), counts: null, chipWords: "", next: null, following: null, ...conversationNotices() };
  a.board = threadBoard(s, { nested: true, post: s.post, moderate: s.moderate, signal, fail: a.fail, drafts: draftsOf(s.key), attach: () => {}, isNew: (m) => a.newIDs.has(m.id), drawn: (v) => showWritten(a, v) });
  a.filterButton = filterButton();
  a.filterButton.setAttribute("aria-haspopup", "menu");
  opens(a.filterButton, (redraw) => { a.redrawMenu = redraw; return menuOf(a); }, { align: "end" });
  a.heading = activityHeading(a.filterButton);
  a.chips = activityChips();
  a.box = a.board.newThreadBox((t) => showPosted(a, t));
  a.composer = a.box?.form ?? (s.note ? composerCardNote(s.note, s.noteAction?.()) : null);
  a.news = activityNews();
  a.list = activityEntries();
  a.empty = h("div", { hidden: true });
  a.more = ghostButton("Older activity", { size: "s", hidden: true, onclick: () => readMore(a).catch(a.fail) });
  a.unread = notice("danger", null, "The activity can\u2019t be read.");
  a.el = activityColumn(a.heading, a.chips, a.composer, a.error, a.missing, a.live, a.unread, activityList(a.news, a.list, a.empty, a.more));
  a.unread.hidden = true;
  // What scrolls is the column, what holds it or the page, and no scroll but the page's bubbles.
  document.addEventListener("scroll", () => { if (a.waiting.size && startShows(a.list)) showWaiting(a); }, { capture: true, passive: true, signal });
  showFilter(a);
  a.loaded = load(a);
  const redraw = () => {
    for (const key of a.lines.keys()) if (!a.entries.get(key)?.thread) a.lines.delete(key);
    draw(a);
  };
  return { el: a.el, ready: a.loaded, redraw, reveal: () => reveal(a) };
}

// queryOf is the query of what a's filter keeps, with the rest of what a read asks.
const queryOf = ({ filter }, rest) => new URLSearchParams([...(filter.types ?? []).map((type) => ["types", type]), ...filter.authors.map((id) => ["authors", id]), ...Object.entries(rest)]);
// isFiltered is whether a's filter leaves anything out, and passes whether it keeps entry.
const isFiltered = ({ filter }) => Boolean(filter.types || filter.authors.length);
const passes = ({ filter: { types, authors } }, { type, thread }) => (!types || types.includes(type)) && (!authors.length || Boolean(thread?.messages.some((m) => authors.includes(m.author?.id))));

// load reads the first page of a, by its filter, in place of what shows, and follows a from there. A read that fails is
// tried again, longer and longer after, unless the API refused it. It settles once a was read or was refused, or another
// read replaced this one.
async function load(a) {
  a.following?.abort();
  const own = a.following = new AbortController(), signal = AbortSignal.any([a.signal, own.signal]);
  a.list.setAttribute("aria-busy", "true");
  for (let delay = 1000; !signal.aborted;) {
    try {
      const { data, next } = await apiPage(a.s.timeline + "?" + queryOf(a, { counts: true }), signal);
      if (signal.aborted) return;
      showUnread(a, null);
      Object.assign(a, { entries: new Map(), order: [], next, counts: data.counts });
      a.waiting.clear();
      showNews(a);
      data.entries.forEach((entry) => put(a, entry));
      draw(a);
      a.list.removeAttribute("aria-busy");
      followUpdates(a.s.timeline + "/updates", data.updatesCursor, ({ entries }) => receive(a, entries), a.live, signal, "This activity is gone.");
      return;
    } catch (err) {
      if (signal.aborted) return;
      const isRefused = err.status >= 400 && err.status < 500 && err.status !== 429;
      showUnread(a, isRefused ? "The activity can\u2019t be read: " + err.message : "The activity can\u2019t be read right now. Trying again.");
      if (isRefused) return;
      delay = await pause(delay, signal);
    }
  }
}

// showUnread shows why a couldn't be read, in place of all but its name, or, given null, that it was.
function showUnread(a, reason) {
  a.unread.hidden = reason === null;
  if (reason) a.unread.querySelector("p").textContent = reason;
  for (const el of [a.filterButton, a.composer, a.heading.querySelector(".activity-heading-count")]) if (el) el.hidden = reason !== null;
}

// readMore reads the page of a after the last one read.
async function readMore(a) {
  const { following } = a;
  showBusy(a.more);
  try {
    const { data, next } = await apiPage(a.next, a.signal);
    if (following !== a.following) return;
    data.entries.forEach((entry) => { if (!a.entries.has(keyOf(entry))) put(a, entry); });
    a.next = next;
    draw(a);
  } finally {
    showReady(a.more);
  }
}

// put keeps entry where its time has it in a, and draws its thread as it is now.
function put(a, entry) {
  const key = keyOf(entry);
  if (entry.thread) a.board.place(entry.thread);
  a.entries.set(key, entry);
  a.order = a.order.filter((other) => other !== key);
  const before = a.order.findIndex((other) => !isNewer(a.entries.get(other), entry));
  a.order.splice(before < 0 ? a.order.length : before, 0, key);
}

// isNewer is whether entry one stands above entry other, by its time and then its ID, as the API orders them. A message posted
// here has no ID yet, and is the newest.
function isNewer(one, other) {
  const apart = Date.parse(one.at) - Date.parse(other.at);
  return apart ? apart > 0 : !one.id || Boolean(other.id && one.id > other.id);
}

// receive takes entries that changed, whole as they are now. What others added waits while a's reader reads; the rest, an edit
// or what the reader did elsewhere, shows where it belongs.
function receive(a, entries) {
  const isReading = !startShows(a.list) || a.list.contains(document.activeElement?.closest("textarea")), shown = [];
  for (const entry of entries) {
    const key = keyOf(entry), isKnown = a.entries.has(key);
    if (!isKnown && (!passes(a, entry) || isBelow(a, entry))) continue;
    const added = addedBy(a, entry);
    if (entry.thread) added.forEach((m) => a.newIDs.add(m.id));
    if (a.waiting.has(key) || (isReading && added.length)) a.waiting.set(key, entry);
    else shown.push(entry);
  }
  if (shown.length) hold(a, () => { shown.forEach((entry) => put(a, entry)); draw(a); });
  showNews(a);
  if (entries.length) count(a);
}

// isBelow is whether entry belongs under what a has read, on a page that it hasn't yet.
const isBelow = (a, entry) => Boolean(a.next && a.order.length && Date.parse(entry.at) < Date.parse(a.entries.get(a.order.at(-1)).at));

// addedBy are what others added with entry since a last showed it, each with its author: a thread's messages, or only the
// newest of one that a hadn't read, or what happened.
function addedBy(a, entry) {
  if (!entry.thread) return a.entries.has(entry.id) || isMe(entry.actor) ? [] : [{ author: entry.actor }];
  const shown = a.entries.has(entry.thread.id) ? a.board.views.get(entry.thread.id).messages : null;
  const unseen = entry.thread.messages.filter((m) => !shown?.has(m.id) && !m.deletedAt);
  return (shown ? unseen : unseen.slice(-1)).filter((m) => !isMe(m.author));
}

// hold makes change and keeps what a's reader sees, the part they write in or else the first entry in view, where it is, unless
// they are at the top.
function hold(a, change) {
  if (startShows(a.list)) return change();
  const seen = [...a.list.children].find((el) => el.getBoundingClientRect().bottom > 0 && startShows(el)) ?? a.list.lastElementChild;
  const focused = document.activeElement;
  holding(a.list.contains(focused) ? focused : seen ?? a.list, change);
}

// count asks again how many entries a has, which its heading and its filter say. Until it answers, or where it can't, they say
// what they did.
async function count(a) {
  const { following } = a;
  try {
    const { counts } = await api("GET", a.s.timeline + "?" + queryOf(a, { limit: 1, counts: true }), undefined, {}, a.signal);
    if (following !== a.following) return;
    a.counts = counts;
    showCounts(a);
  } catch { /* the next change asks again */ }
}

// showPosted shows t, a thread that the viewer started, at the top of a, with what waited there. A filter that would hide it
// goes.
async function showPosted(a, t) {
  const entry = { type: "message", at: t.messages[0].createdAt, thread: t };
  if (!passes(a, entry)) await setFilter(a, { types: null, authors: [] });
  if (!a.entries.has(t.id)) put(a, entry);
  showWaiting(a);
  count(a);
}
// showWritten has a's pill count no more what the thread of v shows by now, as it does once the viewer replied there.
function showWritten(a, v) {
  const entry = a.waiting.get(v.t.id);
  if (!entry || !entry.thread.messages.every((m) => v.messages.has(m.id))) return;
  a.waiting.delete(v.t.id);
  showNews(a);
}

// showWaiting shows what waits, and the top of a, where it is.
function showWaiting(a) {
  const waiting = [...a.waiting.values()];
  a.waiting.clear();
  waiting.forEach((entry) => put(a, entry));
  draw(a);
  showNews(a);
  if (startShows(a.list)) return;
  // The list may scroll by itself under the heading, or with it.
  revealOnPage(a.list, "start");
  revealOnPage(a.heading, "start");
}

// showNews draws the pill of what waits: how much came and from whom, a person by their first name.
function showNews(a) {
  const added = [...a.waiting.values()].flatMap((entry) => addedBy(a, entry));
  if (!added.length) return a.news.replaceChildren();
  const names = [...new Set(added.filter(({ author }) => author).map(({ author }) => (agents.has(author.id) ? shownPrincipal(author).name : shownPrincipal(author).name.split(" ")[0])))];
  const from = names.length > 3 ? [...names.slice(0, 2), names.length - 2 + " others"] : names;
  a.news.replaceChildren(activityPill(added.length + " new" + (from.length ? ", from " + andList(from) : ""), () => {
    showWaiting(a);
    a.heading.firstElementChild.focus({ preventScroll: true });
  }));
}

// draw puts a's entries in its list, each in the element it had.
function draw(a) {
  const nodes = [];
  for (let n = 0; n < a.order.length;) {
    let end = n;
    while (a.entries.get(a.order[end])?.type === "action") end++;
    const run = a.order.slice(n, Math.max(end, n + 1));
    if (run.length <= (a.s.foldedCount ?? issueFoldedCount)) nodes.push(...run.map((key) => entryOf(a, key)));
    else nodes.push(entryOf(a, run[0]), ...foldOf(a, run.slice(1)));
    n += run.length;
  }
  putChildren(a.list, nodes);
  a.more.hidden = !a.next;
  a.empty.hidden = nodes.length > 0 || !isFiltered(a);
  if (!a.empty.hidden) a.empty.replaceChildren(activityEmpty("Nothing here passes this filter", emptyWords(a)));
  showCounts(a);
}

// entryOf is the element of the entry of key in a, which draws what happened again only once it changed.
function entryOf(a, key) {
  const entry = a.entries.get(key), source = entry.thread ? key : JSON.stringify(entry), line = a.lines.get(key);
  if (line?.source === source) return line.el;
  const el = activityEntry(entry.thread ? a.board.views.get(key).el : a.s.eventLine(entry));
  a.lines.set(key, { source, el });
  return el;
}

// foldOf are the elements of the actions of keys, a run: one line, which says how many they are and who did them, and those
// under it once it was opened.
function foldOf(a, keys) {
  const isOpen = keys.some((key) => a.openKeys.has(key));
  const names = [...new Set(keys.map((key) => a.entries.get(key).actor).filter(Boolean).map((actor) => shownPrincipal(actor).name))];
  const by = names.length > 2 ? [names[0], names.length - 1 + " others"] : names;
  const fold = activityFold(plural(keys.length, "more action") + (by.length ? " by " + andList(by) : ""), isOpen, () => {
    keys.forEach((key) => (isOpen ? a.openKeys.delete(key) : a.openKeys.add(key)));
    const at = [...a.list.children].indexOf(el);
    draw(a);
    a.list.children[at].firstElementChild.focus({ preventScroll: true });
  });
  const el = activityEntry(fold);
  return [el, ...(isOpen ? keys.map((key) => entryOf(a, key)) : [])];
}

// emptyWords say what a's filter found none of.
function emptyWords({ s, filter: { types, authors }, counts }) {
  if (authors.length) return andList(authors.map((id) => nameIn(counts, id, "Someone")), " or ") + " wrote no message on " + s.title + ".";
  return s.title + " has no " + andList(types.map((type) => typeWords[type].toLowerCase()), " and no ") + ".";
}
const authorIn = (counts, id) => counts?.authors.find(({ author }) => author.id === id)?.author ?? agents.get(id) ?? (isMe({ id }) ? me : null);
const nameIn = (counts, id, unknown = "someone") => { const author = authorIn(counts, id); return author ? shownPrincipal(author).name : unknown; };

// showCounts says how many entries a has, and how many of them its filter keeps.
function showCounts(a) {
  if (!a.counts) return;
  const all = a.counts.types.reduce((sum, { entryCount }) => sum + entryCount, 0);
  a.onCount(all);
  showCount(a.heading, (isFiltered(a) ? a.counts.keptCount.toLocaleString() + " of " : "") + all.toLocaleString());
  showFilter(a);
  a.redrawMenu?.();
}

// showFilter shows a's filter: a chip for what it asks for, each of which goes by itself.
function showFilter(a) {
  const { types, authors } = a.filter;
  const chips = [...authors.map((id) => ({ words: "Written by " + nameIn(a.counts, id), remove: () => setFilter(a, { types, authors: authors.filter((other) => other !== id) }) })),
    ...(types ?? []).map((type) => ({ words: typeWords[type], remove: () => setFilter(a, { types: types.length > 1 ? types.filter((other) => other !== type) : null, authors }) }))];
  const words = chips.map((chip) => chip.words).join();
  if (words === a.chipWords) return;
  a.chipWords = words;
  const hadFocus = a.chips.contains(document.activeElement);
  showChips(a.chips, chips, () => setFilter(a, { types: null, authors: [] }));
  if (hadFocus) a.filterButton.focus({ preventScroll: true });
  showFiltered(a.filterButton, chips.length);
}

// setFilter has a show what filter keeps, and the address say so.
function setFilter(a, filter) {
  a.filter = filter;
  showInAddress(filter);
  showFilter(a);
  a.redrawMenu?.();
  return (a.loaded = load(a));
}

// menuOf is the menu of a's filter. Asking for somebody's threads leaves out what nobody writes, which the menu then says.
function menuOf(a) {
  const { filter, counts } = a, { authors } = filter, offered = a.types, shown = filter.types ?? offered;
  const set = (types, by) => setFilter(a, { types: types.length === offered.length ? null : types, authors: by });
  const typeRows = offered.map((type) => {
    const isLeftOut = authors.length > 0 && !writtenTypes.includes(type), isChecked = shown.includes(type) && !isLeftOut;
    return filterRow(typeWords[type], { count: counts?.types.find((c) => c.type === type)?.entryCount ?? 0, isChecked, isLocked: isLeftOut || (isChecked && (shown.length === 1 || authors.length > 0)),
      onclick: () => set(offered.filter((other) => (other === type ? !isChecked : shown.includes(other))), authors) });
  });
  const people = [...counts?.authors ?? []], known = new Set(people.map(({ author }) => author.id));
  authors.filter((id) => !known.has(id) && authorIn(counts, id)).forEach((id) => people.push({ author: authorIn(counts, id), entryCount: 0 }));
  const authorRows = [filterRow("Anyone", { isChecked: !authors.length, isLocked: !authors.length, onclick: () => setFilter(a, { types: filter.types, authors: [] }) }), ...people.map(({ author, entryCount }) => {
    const { name } = shownPrincipal(author), isChecked = authors.includes(author.id);
    return filterRow(name, { face: (agents.has(author.id) ? agentAvatar : personAvatar)(name, { size: 20 }), count: entryCount, isChecked,
      onclick: () => setFilter(a, { types: shown.some((type) => writtenTypes.includes(type)) ? filter.types : null, authors: isChecked ? authors.filter((id) => id !== author.id) : [...authors, author.id] }) });
  })];
  return filterMenu(typeRows, authorRows, { clear: isFiltered(a) ? () => setFilter(a, { types: null, authors: [] }) : null, note: authors.length ? capitalized(andList(offered.filter((type) => !writtenTypes.includes(type)).map((type) => typeWords[type].toLowerCase()))) + " hide, because nobody writes them." : null });
}

// reveal shows the thread or the message that the address names, wherever a has it: among what waits, on a page that it hasn't
// read, or behind its filter, which then goes. It answers whether a has it.
async function reveal(a) {
  for (let loaded; loaded !== a.loaded;) await (loaded = a.loaded);
  if (!a.unread.hidden) return false;
  const isNamed = linkedThread() || linkedMessage();
  const find = () => { const v = a.board.linked(); return v && a.entries.has(v.t.id) ? v : null; };
  let v = find();
  try {
    if (isNamed && !v && a.waiting.size) { showWaiting(a); v = find(); }
    for (let isWhole = false; isNamed && !v && !isWhole;) {
      while (!v && a.next) { await readMore(a); v = find(); }
      isWhole = v || !isFiltered(a);
      if (!isWhole) { await setFilter(a, { types: null, authors: [] }); v = find(); }
    }
  } catch (err) {
    a.fail(err);
    return false;
  }
  a.missing.hidden = Boolean(v) || !linkedMessage();
  const named = v?.messages.get(linkedMessage())?.el ?? v?.el;
  if (named) revealOnPage(named, named.offsetHeight > window.innerHeight / 2 ? "start" : "center");
  return Boolean(v);
}
