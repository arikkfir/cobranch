// The conversation host: the one part of the shell that shows a conversation, whichever page it is about, and the only
// one whose messages and threads carry the IDs that links name. It lies beside the page's main element and never in it,
// so a page that draws itself again leaves it, and what the viewer writes there, as they are. A page's module names its
// subject with its subject export (lib/organization.js, lib/repository.js), and without one the frame gives it its
// organization's or its repository's. The host draws a subject's conversation (lib/chat.js) only while it is open, and
// keeps following it, live, while the viewer moves between pages of the same subject.
//
// It shows a conversation in one of four places, its subject's placement, which the module names beside it: "beside"
// the page, as a branch's or an issue's; "over" it, as a branch's on its files and runs; as the "page" itself, under the
// heading that a Conversation page draws, where it is always open (lib/conversationpage.js); and, for one that names none,
// in the pane (lib/pane.js), until that goes. A window too narrow for two has over the page what others have beside it.
//
// A subject is { key, title, code, scope, placement, chat, pageHref, post, moderate, ask, pin, asks, placeholder, gone, at, note, readers, hint }: two pages whose
// subjects have the same key share the conversation the host shows; title names it in the header, in code type when
// code is set, and scope says under it who sees it. pageHref is the address of its Conversation page, for one that has it. chat is the REST API's path of its conversation; post and moderate are what the viewer may do there, and ask whether they may ask the
// organization's agents there (the page's agents.assign, unless the subject says); pin false leaves the pane's header without
// its mode menu, for a subject the viewer may not pin (a visitor's); asks is the agent of an agent's
// conversation, whose name heads it and which every thread asks; placeholder is the composer's text; gone shows
// the conversation to be read, as it was; at holds the repository's links, for threads on lines of its files; none
// says, under the empty state, what would start the subject's conversation; note, for a viewer who may not post,
// says in the composer's place who may (a visitor's). readers and hint are the ask bar's, which stands in for the
// conversation while it doesn't show (lib/askbar.js).

import { conversation } from "./chat.js";
import { conversationPage } from "./conversationpage.js";
import { h } from "./dom.js";
import { modeMenu, pinnedSubject, pinTo } from "./pane.js";
import { goesBack } from "./place.js";
import { setScrollTop } from "./scroll.js";
import { focusComposer, paneKeyARIA, paneKeyName, togglePane } from "./shortcuts.js";
import { pagePending } from "./swap.js";
import { iconButton } from "./ui/actions.js";
import { notice } from "./ui/containers.js";
import { conversationMessages } from "./ui/conversation.js";

// openKeys are where this browser remembers, for each place, whether the viewer left the conversation open there. One over
// the page isn't remembered: it covers what they came for, so each page opens without it.
const openKeys = { pane: "cobranch.pane", beside: "cobranch.conversation" };
const remembered = (placement) => { try { return localStorage.getItem(openKeys[placement]); } catch { return null; } };
const isOpenIn = { pane: remembered("pane") === "open", beside: remembered("beside") !== "closed", over: false, page: true };

// narrowQuery says whether the window has no room for a conversation beside the page (lib/shell.css). A sheet of paper, which has
// no conversation, is no window: printing changes nothing here.
const narrowQuery = matchMedia("(max-width: 1100px)");
narrowQuery.addEventListener("change", () => { if (!matchMedia("print").matches) show(); });

let ownSubject = null; // the subject of the page on screen, null while it has none
let ownPath = null; // the path of the page that gave it
// placementNow is where the page has its conversation now, or the pane while it is open and pinned to another, but for a
// Conversation page's, which is what its viewer came for.
const placementNow = () => ownSubject?.placement === "page" ? "page" : pinnedSubject && isOpenIn.pane ? "pane" : ownSubject?.placement === "beside" && narrowQuery.matches ? "over" : ownSubject?.placement ?? "pane";
let given = null; // { subject } that a page gave and the host doesn't show yet: its subject is undefined until it is known
let isKnown = true; // whether ownSubject is that of the page on screen, rather than of the one before while its own is still worked out
let pageSubject = null; // what converse was last given, which converseOn returns to
let drawn = null; // { key, look, isPage, stop, el } of the conversation drawn, while it is open: look is what its header was drawn for, isPage whether a Conversation page draws it, and el is it, once it is read
let entering = null; // where the focus goes in the conversation once it is read: "thread", the one the ask bar started (enterThread), or "composer", for whoever wrote in the bar as it went
let composed = null; // { key, text, pick }: the text compose leaves for the composer of the page's conversation, of key, until it is drawn
const drafts = new Map(); // what the viewer wrote and hasn't sent, by its subject's key (lib/chat.js threadBoard), until the Console loads again
const host = h("aside", { "aria-label": "Conversation", hidden: true });
let askBar = null; // the ask bar, by what the host tells it: show, fill and writeOn (lib/askbar.js)
export const setAskBar = (bar) => { askBar = bar; };
// draftsOf are the drafts of s's conversation, which its composer and the ask bar hand each other.
function draftsOf(s) {
  if (!drafts.has(s.key)) drafts.set(s.key, new Map());
  return drafts.get(s.key);
}
const toggles = []; // the buttons that open and close it, in step: one for each part of the shell that has it (conversationToggle)
const shownToggle = () => toggles.find((toggle) => toggle.getClientRects().length); // the island's, or a phone's header's

// The shortcut opens and closes it from anywhere on a page that has one, its own composer included, which it leads to on
// a Conversation page.
addEventListener("keydown", (e) => { if (placementNow() === "page") focusComposer(e, host); else togglePane(e, shownToggle(), host, setOpen); });

// conversationElement is what holds the conversation, and conversationToggle a button that opens and closes it, one for
// each part of the shell that has it.
export const conversationElement = () => host;
export function conversationToggle() {
  const toggle = iconButton("message-square", "Conversation", { size: 36, title: `Conversation (${paneKeyName()})`, "aria-keyshortcuts": paneKeyARIA(), "aria-pressed": String(!host.hidden), onclick: () => setOpen(host.hidden) });
  toggles.push(toggle);
  return toggle;
}

// setOpen opens or closes the conversation where the page has it, which this browser remembers for that place.
export function setOpen(open) {
  setOpenIn(placementNow(), open);
  show();
}

function setOpenIn(placement, open) {
  isOpenIn[placement] = open;
  if (openKeys[placement]) try { localStorage.setItem(openKeys[placement], open ? "open" : "closed"); } catch { /* a convenience */ }
}

// closeOverPage closes the conversation over the page, as every move does, for the page after a wider or a narrower window
// too, and the pane where it covers the page, as on a phone (lib/shell.css), one that the page left has no place for too:
// what a move there shows would change behind it.
export function closeOverPage() {
  isOpenIn.over = false;
  if (isOpenIn.pane && matchMedia("(max-width: 767px)").matches) setOpenIn("pane", false);
  show();
}

const stop = () => {
  if (drawn) drawn.stop.abort();
  drawn = null;
  entering = null;
  // A read that was stopped never says that it ended.
  host.removeAttribute("aria-busy");
};

// leave stops following the conversation shown, as a card that replaces the shell does (showOutside): a page in the shell
// draws its own again.
export function leave() {
  ownSubject = given = null;
  isKnown = true;
  show();
}

// converse gives the page's subject, or a promise of it, and whether the viewer may ask the organization's agents on
// the page (ask): its conversation shows with the page, unless the pane is pinned to another, and a link to one of its
// threads or messages opens it there. A page with no subject (null, or a promise of null) shows none.
export function converse(subject, ask) {
  pageSubject = [subject, ask];
  give(subject, ask);
}

// converseOn gives subject in place of the page's, as converse does, while the page shows one thing beside its own, such
// as the issue in a view's side panel; null gives the page's again.
export function converseOn(subject, ask) {
  if (subject) give(subject, ask);
  else if (pageSubject) give(...pageSubject);
}

// give has subject's conversation show, as converse says, once the page that gives it does.
function give(subject, ask) {
  const own = given = {};
  const know = (s) => {
    // On the subject itself, never a copy: a branch's learns who wrote its head as it is read (lib/chat.js branchSubject).
    if (s) s.ask ??= !!ask;
    own.subject = s || null;
    // One that a page works out late never replaces a later page's.
    if (own === given && !pagePending()) showGiven();
  };
  if (typeof subject?.then === "function") subject.then(know, () => know(null));
  else know(subject);
}

// showGiven shows the conversation of the page that shows now, which the frame calls as the page takes the place of the
// one before (lib/swap.js), so that the page and the room beside it change at once. Until its subject is known, nothing
// stands beside it or over it, but for a page that draws itself again, which keeps its own.
export function showGiven() {
  if (!given) return;
  isKnown = given.subject !== undefined;
  if (!isKnown) {
    if (ownSubject?.placement && ownPath !== location.pathname) ownSubject = null;
    return show();
  }
  ownSubject = given.subject;
  ownPath = location.pathname;
  given = null;
  if (ownSubject && /^#(thread|message)-/.test(location.hash)) return openLinked();
  show();
  // A conversation drawn already forgets the message a link named, once the address names none.
  drawn?.el?.reveal();
}

// goToThread shows the thread that the address names on the Conversation page shown, and answers whether that page has the
// address: a move within it, as Back to the thread read before is, which draws nothing again.
export function goToThread() {
  if (ownSubject?.placement !== "page" || ownPath !== location.pathname || !drawn?.el) return false;
  // The top of a page is no place that Back takes it to (lib/place.js).
  if (!goesBack()) setScrollTop(0);
  drawn.el.reveal();
  return true;
}

// show shows the page's conversation, or the one the pane is pinned to, if the viewer has it open there. A page
// without one has neither it nor its buttons, which keep their room (ui/shell.css), and a Conversation page, where nothing
// closes it, has no button either; whether it was open, and what the pane is pinned to, stay as the viewer left them for
// the next page that has one. While none shows, the ask bar is told the page's subject, null where it has none, or
// undefined until it is known. Whichever of the two goes does so first, so that the other finds its draft, and the focus
// of whoever writes it.
function show() {
  const placement = placementNow(), isOpen = isOpenIn[placement];
  host.hidden = !ownSubject || !isOpen;
  toggles.forEach((toggle) => {
    toggle.hidden = !ownSubject || placement === "page";
    toggle.setAttribute("aria-pressed", String(isOpen));
  });
  if (host.hidden) {
    const isWriting = drawn?.el?.isWriting?.();
    stop();
    askBar?.show(isKnown ? ownSubject : undefined, ownSubject && draftsOf(ownSubject));
    if (isWriting) askBar?.writeOn();
  } else {
    const isWriting = askBar?.show(null);
    draw(placement === "pane" ? pinnedSubject ?? ownSubject : ownSubject, placement);
    if (isWriting) enter("composer");
  }
}

// draw draws s's conversation in placement, out of sight until it is read but for the pane, which stands beside what the
// viewer reads. One that shows already stays as it is, under the header of where it is now, but on a Conversation page,
// which shows its threads in a way of its own, under no header.
function draw(s, placement) {
  const isPage = placement === "page", isPinned = s === pinnedSubject, look = placement + isPinned;
  const header = () => headerOf(s, placement, placement === "pane" && s.pin !== false ? modeMenu(isPinned, (pinned) => { pinTo(pinned ? s : null); show(); }) : null);
  host.className = "app-conversation app-conversation-" + placement;
  if (drawn?.key === s.key && drawn.isPage === isPage) {
    if (!isPage && drawn.look !== look) host.firstElementChild.replaceWith(header());
    drawn.look = look;
    return;
  }
  stop();
  const signal = new AbortController(), body = conversationMessages();
  drawn = { key: s.key, look, isPage, stop: signal };
  host.replaceChildren(...(isPage ? [] : [header()]), body);
  host.setAttribute("aria-busy", "true");
  (isPage ? conversationPage : conversation)(s, signal.signal, draftsOf(s)).then((el) => {
    if (signal.signal.aborted) return;
    body.replaceWith(el);
    host.removeAttribute("aria-busy");
    // One that is gone has nothing to reveal.
    if (el.reveal) drawn.el = el;
    fill();
    enter(entering);
  }, (err) => {
    if (signal.signal.aborted) return;
    body.replaceChildren(notice("danger", null, err.message));
    host.removeAttribute("aria-busy");
    enter(entering);
  });
}

// headerOf is the header over s's conversation in placement: Conversation, or the agent that every message there asks;
// what it is about, unless that is the page beside it; the pane's mode, if any; who sees it; the link to its Conversation
// page, if it has one; and the button that closes it, which leaves the focus on the one that opens it again.
function headerOf(s, placement, mode) {
  const close = () => { setOpen(false); shownToggle()?.focus(); };
  const isBeside = placement === "beside";
  return h("header", { class: "app-conversation-header" },
    h("div", { class: "app-conversation-title" }, h("strong", {}, s.asks ? s.title : "Conversation"),
      s.title && !s.asks && !isBeside ? h(s.code ? "code" : "span", { class: "app-conversation-subject" }, s.title) : null, mode),
    h("p", { class: "app-conversation-scope" }, s.scope || ""),
    s.pageHref ? iconButton("maximize-2", "Open the conversation's own page", { size: placement === "pane" ? 28 : 32, class: "app-conversation-page-link", href: s.pageHref, "data-nav": "" }) : null,
    isBeside ? iconButton("panel-right", "Tuck the conversation away", { size: 32, class: "app-conversation-close", title: "Tuck the conversation away", onclick: close })
      : iconButton("x", "Close the conversation", { size: placement === "pane" ? 28 : 32, class: "app-conversation-close", title: "Close", onclick: close }));
}

// openPage opens the page's own conversation, which the pane leaves the one it is pinned to for.
function openPage() {
  if (placementNow() === "page") return show();
  pinTo(null);
  setOpen(true);
}

// compose puts text in the ask bar, for the viewer to finish and send, which asks whom to ask; or, where the page's
// conversation shows, in its composer, and, when pick is set, opens the menu of the agents to ask, as a page's "Ask an
// agent for one" does.
export function compose(text, pick) {
  if (host.hidden && askBar?.fill(text)) return;
  composed = { key: ownSubject?.key, text, pick };
  openPage();
  fill();
}

// openThread opens the page's conversation at one of its threads, as a page's "Open in conversation" does: the
// address names it, and the conversation opens it (openLinked).
export function openThread(id) {
  openAt("#thread-" + id);
}

// enterThread opens it at the thread that the ask bar started, as openThread does. The bar goes as the conversation shows,
// so the focus moves on to the conversation, once it is read, unless its viewer put it elsewhere meanwhile.
export function enterThread(id) {
  openThread(id);
  enter("thread");
}
// enter gives the focus to where in the conversation, if anywhere, once it is read, unless its viewer put it elsewhere
// meanwhile.
function enter(where) {
  entering = where;
  if (!where || host.hidden || host.hasAttribute("aria-busy")) return;
  entering = null;
  if (document.activeElement && document.activeElement !== document.body) return;
  if (where === "composer" && drawn.el?.write) return drawn.el.write();
  host.tabIndex = -1; // for code alone, as a page's heading is (lib/layout.js focusPage)
  host.focus({ preventScroll: true });
}

// openMessage opens it at one of its messages, marked, as a link to it does.
export function openMessage(id) {
  openAt("#message-" + id);
}

function openAt(hash) {
  history.replaceState(history.state, "", location.pathname + location.search + hash);
  openLinked();
}

// openLinked opens the page's conversation at the thread or the message the address names, which reads older pages until
// it shows it. One still being read, or drawn anew, opens it itself.
function openLinked() {
  openPage();
  drawn?.el?.reveal();
}

// fill puts the text compose left in the composer that starts a thread, once the conversation shows one. Another
// conversation drawn first drops it: the words were for the page that started them.
function fill() {
  if (composed && drawn && composed.key !== drawn.key) composed = null;
  if (!composed || !drawn?.el?.compose) return;
  const { text, pick } = composed;
  composed = null;
  drawn.el.compose(text, pick);
}
