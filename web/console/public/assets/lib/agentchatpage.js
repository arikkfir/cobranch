// The page of the viewer's chats with an agent (Figma "Your chats with an agent"): a list of them, the newest first, beside
// one of them, whole, with the composer that answers it. They are those of the chat over any page (lib/agentchat.js), the
// older ones too. A phone shows the list, or the chat.
//
// Each chat is a thread of the conversation with the agent. The address names the one that shows, by its ID or by one of its
// messages' (#thread-<id>, #message-<id>), or a new one (#thread-new), so that a link opens it, and Back the one before it.

import { worksIn } from "./agent.js";
import { chatPage, draftsOf, introOf, setOwnPage, whyNot } from "./agentchat.js";
import { apiPage } from "./api.js";
import { agentSubject, conversationNotices, followChat, linkedMessage, linkedThread, threadBoard, threadPages } from "./chat.js";
import { h } from "./dom.js";
import { ago, plural, whenExactly } from "./format.js";
import { replaceKeeping } from "./keepstate.js";
import { goesBack, goToPlace, keepPlace, settle } from "./place.js";
import { unlessLeft } from "./router.js";
import { endShows, reveal as scrollTo, setScrollTop, shows } from "./scroll.js";
import { agents, follows } from "./state.js";
import { threadWords } from "./threadwords.js";
import { ghostButton, secondaryButton, segmentedLinks } from "./ui/actions.js";
import { hero } from "./ui/containers.js";
import { conversationColumns, conversationHeading, fitText, openThread, openThreadFoot, openThreadHeader, showOnPhone, threadCount, threadItem, threadList, threadRow, threadRows } from "./ui/conversation.js";

// newThread stands for the ID of a thread that is still to start.
const newThread = "new";
// phone is a window that shows the list or the thread, and not both (ui/conversation.css).
const phone = matchMedia("(max-width: 767px)");

let shownPage = null; // { el, pathname, reveal }, the page drawn last: what holds its chats, its address, and what shows the one that the address names now

// goToThread shows the chat that the address names on the page shown, and answers whether that page has the address: a move
// within it, as Back to the chat read before is, which draws nothing again.
export function goToThread() {
  if (shownPage?.pathname !== location.pathname || !shows(shownPage.el)) return false;
  // The top of a page is no place that Back takes it to (lib/place.js).
  if (!goesBack()) setScrollTop(0);
  shownPage.reveal();
  return true;
}

// showAgentChats draws the page into main, for agent, one of org's, where the viewer acts with can. The chats are followed
// until the Console draws another page.
export async function showAgentChats(org, main, can, agent) {
  const s = agentSubject(org, agent, can), stopped = new AbortController(), { signal } = stopped, readers = "Only you and " + agent.name;
  const first = await unlessLeft(apiPage(s.chat));
  follows(stopped, "own");
  const { error, fail, live, missing } = conversationNotices();
  const count = threadCount(), rows = threadRows(), threads = h("div", {}), foot = openThreadFoot(), header = h("div", {});
  const items = new Map(); // each thread's item in the list, by its ID
  let shown = null; // the view of the thread that shows, null for a new one
  let isWhole = true; // whether the list holds every thread

  // goTo moves within the page, to the thread that hash names, or with none to a phone's list, from its top. moveTo has a
  // link do so, but for one opened in a new tab.
  const goTo = (hash) => {
    if (location.hash !== hash) {
      keepPlace();
      history.pushState(null, "", location.pathname + location.search + hash);
      goToPlace();
    }
    reveal();
    if (!hash) setScrollTop(0);
  };
  const moveTo = (hash) => (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    goTo(hash);
  };
  const messagesOf = (v) => [...v.messages.values()].map(({ m }) => m);
  const drawRow = (v) => {
    const messages = messagesOf(v), at = messages.at(-1)?.createdAt ?? v.t.createdAt;
    replaceKeeping(items.get(v.t.id), [threadRow({ ...threadWords(messages), people: readers, when: h("time", { datetime: at, title: whenExactly(at) }, ago(at)),
      isCurrent: v === shown && !(phone.matches && !isNamed()), href: "#thread-" + v.t.id, onclick: moveTo("#thread-" + v.t.id) })]);
  };
  const drawCount = () => { count.textContent = isWhole ? plural(items.size, "chat") : "The latest " + plural(items.size, "chat"); };
  // drawHeader says over the card what it shows. Without a chat yet, the card alone says it.
  const drawHeader = () => {
    const back = ghostButton("Chats", { size: "s", glyph: "arrow-left", href: location.pathname + location.search, onclick: moveTo("") });
    replaceKeeping(header, items.size ? [openThreadHeader({ back, title: shown ? threadWords(messagesOf(shown)).title : "New chat", people: readers })] : []);
  };

  const showNewest = () => { if (shown) scrollTo(shown.status, "nearest"); };
  const more = ghostButton("Older chats", { size: "xs", hidden: true });
  // The chat over the page leaves its drafts first.
  setOwnPage(agent.id, { shows: () => !!newBox && shows(columns), focus: () => (shows(foot) ? foot.querySelector("textarea").focus() : goTo("#thread-" + newThread)) });
  const board = threadBoard(s, { post: s.post, moderate: s.moderate, signal, fail, drafts: draftsOf(agent.id), atBottom: endShows, keepDown: (was) => { if (was) showNewest(); }, chat: { faceSize: 32 },
    attach: (v, older) => {
      const item = threadItem();
      items.set(v.t.id, item);
      if (older) rows.append(item);
      else rows.prepend(item);
      v.el.hidden = true;
      threads.append(v.el);
      list.hidden = false;
      drawCount();
      // The first chat that starts elsewhere leaves the viewer in the composer of theirs, under words that say so.
      if (items.size === 1 && !shown) drawHeader();
    },
    drawn: (v) => {
      drawRow(v);
      if (v === shown) drawHeader();
    } });
  // A chat that the viewer starts shows in the place of the composer that started it, whose address becomes the chat's.
  const newBox = board.newThreadBox((t) => {
    board.place(t);
    history.replaceState(history.state, "", location.pathname + location.search + "#thread-" + t.id);
    return reveal().then(() => foot.querySelector("textarea")?.focus({ preventScroll: true }));
  });
  const start = newBox ? secondaryButton("New chat", { size: "s", href: "#thread-" + newThread, onclick: moveTo("#thread-" + newThread) }) : null;
  const list = threadList(count, start, rows, more, newBox && "What you ask from the island on any page is in this list too.");
  list.hidden = true;
  const intro = introOf(org, agent, true), note = newBox ? null : whyNot(agent);
  const columns = conversationColumns([error, live, missing], list, openThread(header, [intro, threads], foot));

  const isNamed = () => !!(linkedThread() || linkedMessage());
  // showThread shows v, or with null the start of a new thread, and has a phone show the list unless the address names it.
  const showThread = (v) => {
    const before = shown;
    shown = v;
    for (const other of board.views.values()) other.el.hidden = other !== v;
    drawHeader();
    intro.hidden = !!v;
    const box = v ? board.writerOf(v) : newBox, inFoot = box?.form ?? note;
    if (foot.firstElementChild !== inFoot) foot.replaceChildren(inFoot);
    showOnPhone(columns, isNamed() || !items.size);
    if (box) fitText(box.text);
    if (before) drawRow(before);
    if (!v) return;
    drawRow(v);
    board.show(v);
  };
  // openNamed shows the thread that the address names, reading older ones until it finds it, or else the newest, and answers
  // whether it is one that the address names.
  const openNamed = async () => {
    const { hash } = location;
    let named = board.linked();
    if (!named && isNamed() && linkedThread() !== newThread) {
      try {
        named = await pages.find(board.linked, signal);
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
  const reveal = async () => { if (await openNamed()) bring(); };
  phone.addEventListener("change", () => { if (shown) drawRow(shown); }, { signal });

  const pages = threadPages(first, { more, fail, show: (found, isLast) => {
    isWhole = isLast;
    found.forEach((t) => board.place(t, true));
    drawCount();
  } });
  followChat(s.chat, first.data.updatesCursor, board.apply, live, signal);
  // The address may change while older threads are read for it, which nothing tells the page until it shows.
  let hash, isAtNamed;
  do {
    ({ hash } = location);
    isAtNamed = await openNamed();
  } while (hash !== location.hash && !signal.aborted);
  if (signal.aborted) return;
  const others = [...agents.values()].filter((a) => worksIn(a) || a.id === agent.id);
  main.replaceChildren(conversationHeading(segmentedLinks("Whose chats", others.map(({ id, name }) => ({ words: name, glyph: "bot", href: chatPage(org, id), isShown: id === agent.id }))),
    hero("Your chats with " + agent.name + ".")), columns);
  shownPage = { el: columns, pathname: location.pathname, reveal };
  // The shell shows it first (lib/swap.js).
  setTimeout(() => {
    const text = foot.querySelector("textarea");
    if (text) fitText(text);
    if (isAtNamed && shows(columns)) bring();
  }, 0);
}
