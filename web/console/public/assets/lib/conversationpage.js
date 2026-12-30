// A Conversation page: the viewer's own conversation about an organization, one of its repositories or one of its agents,
// with a page of its own. The page's module draws its heading (conversationPageHeading), and the conversation's host
// (lib/conversationhost.js) its threads under it (conversationPage), so that it stays as it is, what the viewer writes
// included, while the page draws itself again. It shows the threads as a list, the newest first, beside one of them,
// whole, with the composer that answers it. A phone shows the list, or the thread.
//
// The address names the thread that shows, by its ID or by one of its messages' (#thread-<id>, #message-<id>), or a new
// one (#thread-new), so that a link opens it, and Back the one before it.

import { apiPage } from "./api.js";
import { orgPages } from "./assets.js";
import { conversationNotices, followChat, linkedMessage, linkedThread, noConversation, noSubject, startWith, threadBoard, threadPages } from "./chat.js";
import { h } from "./dom.js";
import { ago, plural, whenExactly } from "./format.js";
import { replaceKeeping } from "./keepstate.js";
import { goesBack, goToPlace, keepPlace, settle } from "./place.js";
import { shownPrincipal } from "./principaldata.js";
import { endShows, reveal as scrollTo, shows } from "./scroll.js";
import { latestItems, readSection } from "./sections.js";
import { base, me } from "./state.js";
import { plainSubject } from "./subjectline.js";
import { ghostButton, secondaryButton, segmentedLinks } from "./ui/actions.js";
import { hero } from "./ui/containers.js";
import { conversationColumns, conversationHeading, fitText, openThread, openThreadFoot, openThreadHeader, showOnPhone, threadCount, threadItem, threadList, threadRow, threadRows } from "./ui/conversation.js";

// newThread stands for the ID of a thread that is still to start.
const newThread = "new";
// askBarNote says under the list where else its viewer writes to the conversation (lib/askbar.js).
export const askBarNote = "On every page, the ask bar is this conversation’s composer. What you ask there lands here as a thread, and opens over the page you are on.";
// phone is a window that shows the list or the thread, and not both (ui/conversation.css).
const phone = matchMedia("(max-width: 767px)");

// linesOf are the lines of a message's Markdown that hold words, without the marks around them.
const linesOf = (body) => body.split("\n").filter((line) => !/^\s*(?:`{3,}|~{3,}|\|?\s*:?-{3,})/.test(line))
  .map((line) => plainSubject(line.replace(/^\s*(?:(?:>|#{1,6}|[-*+](?:\s+\[[ xX]\])?|\d+[.)])\s+)*/, "").replaceAll("![", "[")).trim()).filter(Boolean);

// threadWords is what a list says a thread of messages is about: its title, the first line written in it, without whom
// it was put to; and words, what was said last in it, or what else its only message says.
export function threadWords(messages) {
  const written = messages.filter((m) => !m.deletedAt).map((m) => linesOf(m.body)).filter((lines) => lines.length);
  if (!written.length) return { title: messages.every((m) => m.deletedAt) ? "Deleted messages" : "No words", words: "" };
  const [title, ...rest] = written[0];
  return { title: title.replace(/^(?:@[A-Za-z0-9-]+[,:]?\s+)+/, ""), words: (written.length > 1 ? written.at(-1) : rest).join(" ") };
}

// peopleOf names who takes part in a thread of messages, the viewer first, with each agent that was asked in it.
export function peopleOf(messages) {
  const people = new Map(messages.flatMap((m) => [m.author, m.askedAgent]).filter(Boolean).map((p) => [p.id, p]));
  const others = [...people.values()].filter((p) => p.id !== me?.id).map((p) => shownPrincipal(p).name);
  return new Intl.ListFormat("en-GB").format([...(people.has(me?.id) ? ["You"] : []), ...others]);
}

// conversationPage draws subject s's threads for the host, as conversation does (lib/chat.js), and follows them live until
// signal stops it; what the viewer wrote and didn't send goes in drafts. Its reveal shows the thread that the address
// names now, and its compose puts words in the composer that starts one.
export async function conversationPage(s, signal, drafts) {
  const first = await apiPage(s.chat).catch((err) => err.status === 404 ? null : Promise.reject(err));
  if (!first) return conversationColumns([], null, openThread(null, noSubject()));
  if (signal.aborted) return null; // which leaves the drafts to the next
  const { error, fail, live, missing } = conversationNotices();
  const count = threadCount(), rows = threadRows(), threads = h("div", {}), foot = openThreadFoot();
  const items = new Map(); // each thread's item in the list, by its ID
  const boxes = new Map(); // the composer of each thread that showed, by its ID, which keeps what is written in it
  let shown = null; // the view of the thread that shows, null for a new one
  let isWhole = true; // whether the list holds every thread

  // moveTo moves within the page, to the thread that hash names, as a link to it does, but for one opened in a new tab.
  const moveTo = (hash) => (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (location.hash !== hash) {
      keepPlace();
      history.pushState(null, "", location.pathname + location.search + hash);
      goToPlace();
    }
    reveal();
  };
  const messagesOf = (v) => [...v.messages.values()].map(({ m }) => m);
  const drawRow = (v) => {
    const messages = messagesOf(v), at = messages.at(-1)?.createdAt ?? v.t.createdAt;
    replaceKeeping(items.get(v.t.id), [threadRow({ ...threadWords(messages), isResolved: !!v.t.resolvedAt, people: peopleOf(messages), when: h("time", { datetime: at, title: whenExactly(at) }, ago(at)),
      isCurrent: v === shown && !(phone.matches && !isNamed()), href: "#thread-" + v.t.id, onclick: moveTo("#thread-" + v.t.id) })]);
  };
  const drawCount = () => { count.textContent = isWhole ? plural(items.size, "thread") : "The latest " + plural(items.size, "thread"); };
  // drawHeader says over the card what it shows. A conversation without a thread says it in the card alone.
  const header = h("div", {});
  const drawHeader = () => {
    const back = ghostButton("Threads", { size: "s", glyph: "arrow-left", href: location.pathname + location.search, onclick: moveTo("") });
    const { t } = shown ?? {}, messages = shown ? messagesOf(shown) : [];
    replaceKeeping(header, !items.size ? [] : [shown ? openThreadHeader({ back, title: threadWords(messages).title, people: peopleOf(messages),
      resolved: t.resolvedAt ? ["Resolved", t.resolvedBy && "by " + nameOf(t.resolvedBy), whenExactly(t.resolvedAt)].filter(Boolean).join(" ") : null,
      action: board.resolveButton(shown, secondaryButton, { size: "s", glyph: t.resolvedAt ? null : "circle-check" }) }) : openThreadHeader({ back, title: "New thread" })]);
  };

  const showNewest = () => { if (shown) scrollTo(shown.status, "nearest"); };
  const more = ghostButton("Older threads", { size: "xs", hidden: true });
  const board = threadBoard(s, { single: true, post: s.post, moderate: s.moderate, signal, fail, drafts, atBottom: endShows, keepDown: (was) => { if (was) showNewest(); },
    attach: (v, older) => {
      const item = threadItem();
      items.set(v.t.id, item);
      if (older) rows.append(item);
      else rows.prepend(item);
      v.el.hidden = true;
      threads.append(v.el);
      list.hidden = false;
      drawCount();
      // The first thread that starts elsewhere leaves the viewer in the composer of theirs, under words that say so.
      if (items.size === 1 && !shown) drawNew();
    },
    drawn: (v) => {
      drawRow(v);
      if (v === shown) drawHeader();
    } });
  // A thread that the viewer starts shows in the place of the composer that started it, whose address becomes the thread's.
  const newBox = board.newThreadBox((t) => {
    board.place(t);
    history.replaceState(history.state, "", location.pathname + location.search + "#thread-" + t.id);
    return reveal().then(() => boxOf(shown)?.text.focus({ preventScroll: true }));
  });
  const boxOf = (v) => {
    if (!v) return newBox;
    if (s.post && !boxes.has(v.t.id)) boxes.set(v.t.id, board.replyBox(v));
    return boxes.get(v.t.id);
  };
  const start = newBox ? secondaryButton("New thread", { size: "xs", glyph: "plus", href: "#thread-" + newThread, onclick: moveTo("#thread-" + newThread) }) : null;
  const list = threadList(count, start, rows, more, newBox && askBarNote);
  list.hidden = true;
  const none = h("div", {});
  const drawNew = () => {
    drawHeader();
    none.replaceChildren(noConversation(s, items.size > 0));
  };
  const columns = conversationColumns([error, live, missing], list, openThread(header, [none, threads], foot));

  const isNamed = () => !!(linkedThread() || linkedMessage());
  // showThread shows v, or with null the start of a new thread, and has a phone show the list unless the address names it.
  const showThread = (v) => {
    const before = shown;
    shown = v;
    for (const other of board.views.values()) other.el.hidden = other !== v;
    if (v) {
      drawHeader();
      none.replaceChildren();
    } else drawNew();
    const box = boxOf(v);
    if (foot.firstElementChild !== box?.form) foot.replaceChildren(...(box ? [box.form] : []));
    showOnPhone(columns, isNamed() || !items.size);
    if (box) fitText(box.text);
    if (before) drawRow(before);
    if (v) drawRow(v);
  };
  // open shows the thread that the address names, reading older ones until it finds it, or else the newest, and answers
  // whether it is one that the address names.
  const open = async () => {
    const { hash } = location;
    let named = board.linked();
    if (!named && isNamed() && linkedThread() !== newThread) {
      try {
        named = await pages.find(board.linked);
      } catch (err) {
        fail(err);
      }
      if (signal.aborted || hash !== location.hash) return false;
    }
    missing.hidden = !linkedMessage() || !!named;
    const [newestID] = [...items].find(([, item]) => item === rows.firstElementChild) ?? [];
    showThread(named ?? (linkedThread() === newThread && newBox ? null : board.views.get(newestID) ?? null));
    return !!named || linkedThread() === newThread;
  };
  // bring scrolls the page to the message that the address names, or no further than it must for the thread's newest to
  // show, under the thread's title. A new one has the focus in its composer; on a phone, where the thread took the place of
  // the row pressed, the title takes it. A page that goes back to where its reader left it does so by itself (lib/place.js).
  const bring = () => {
    const title = header.querySelector("h2");
    const { activeElement } = document;
    if (!shown) newBox?.text.focus({ preventScroll: true });
    else if (phone.matches && title && (activeElement === document.body || !shows(activeElement))) title.focus({ preventScroll: true });
    if (goesBack()) return;
    settle();
    const message = shown?.messages.get(linkedMessage())?.el;
    if (message) return scrollTo(message, message.offsetHeight > window.innerHeight / 2 ? "start" : "center");
    if (title) scrollTo(title, "nearest");
    showNewest();
  };
  const reveal = async () => { if (await open()) bring(); };
  phone.addEventListener("change", () => { if (shown) drawRow(shown); }, { signal });

  const pages = threadPages(first, { more, fail, show: (found, isLast) => {
    isWhole = isLast;
    found.forEach((t) => board.place(t, true));
    drawCount();
  } });
  followChat(s.chat, first.data.updatesCursor, board.apply, live, signal);
  // The address may change while older threads are read for it, which nothing tells the page until the host shows it.
  let hash, isAtNamed;
  do {
    ({ hash } = location);
    isAtNamed = await open();
  } while (hash !== location.hash && !signal.aborted);
  // The host shows it first.
  setTimeout(() => { if (isAtNamed && shows(columns)) bring(); }, 0);
  return Object.assign(columns, { reveal, compose: newBox && ((words, asks) => {
    if (linkedThread() !== newThread) history.pushState(null, "", location.pathname + location.search + "#thread-" + newThread);
    showThread(null);
    startWith(newBox, words, asks);
  }) });
}

const nameOf = (p) => (p.id === me?.id ? "you" : shownPrincipal(p).name);

// kinds are what a private conversation is about, as the heading's switch leads to each: with its icon, and with the
// section of the island's menus that lists the organization's.
const kinds = { organization: { word: "Organization", glyph: "building-2" }, repository: { word: "Repository", glyph: "folder-git-2", part: "repos" }, agent: { word: "Agent", glyph: "bot", part: "agents" } };

// openedPlaces are where the switch last led to in this tab, { note, href }, by the organization's slug and the kind.
const openedPlaces = new Map();

// conversationPageHeading is what a Conversation page draws itself, over its threads: the switch between the viewer's
// conversations of org, by what they are about, and the sentence that says whom this one is with, name, then rest. kind is
// this one's. The switch leads to the repository and to the agent whose conversation was open last in this tab, or else to
// the latest that the island's menus show, and has no Segment for a kind that the organization has none of.
export function conversationPageHeading(org, kind, name, rest) {
  openedPlaces.set(org.slug + "/" + kind, { note: name, href: location.pathname });
  const latestOfPart = (part) => latestItems(org, part)[0];
  const placeOf = (other) => {
    if (other === "organization") return orgPages.has("conversation") ? { note: org.name, href: base + org.slug + "/conversation" } : null;
    const item = latestOfPart(kinds[other].part);
    return openedPlaces.get(org.slug + "/" + other) ?? (item ? { note: item.name ?? item.key, href: item.href + "/conversation" } : null);
  };
  const places = h("div", {});
  const show = () => replaceKeeping(places, [segmentedLinks("Whose conversation", Object.entries(kinds).map(([other, { word, glyph }]) => ({ words: word, glyph, isShown: other === kind, ...placeOf(other) })).filter(({ href }) => href))]);
  show();
  for (const [other, { part }] of Object.entries(kinds)) if (part && !placeOf(other)) readSection(org, part).then(show);
  return conversationHeading(places, hero("Your conversation with " + name + ".", rest));
}
