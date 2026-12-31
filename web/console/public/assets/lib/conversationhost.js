// The conversation host: the one part of the shell that shows a conversation, whichever page it is about, and the only
// one whose messages and threads carry the IDs that links name. It lies beside the page's main element and never in it,
// so a page that draws itself again leaves it, and what the viewer writes there, as they are. A page's module names its
// subject with its subject export (lib/organization.js, lib/repository.js), and without one the frame gives it its
// organization's or its repository's. The host draws a subject's conversation (lib/chat.js) only while it is open, and
// keeps following it, live, while the viewer moves between pages of the same subject.
//
// It shows a conversation in one of two places, its subject's placement, which the module names beside it: as the "page"
// itself, under the heading that a Conversation page draws, where it is always open (lib/conversationpage.js); and "over"
// the page, as a branch's on its files and runs, and as one that names none. An issue, a branch and a delivery have
// their activity on their page instead (lib/issueactivity.js, lib/branchactivity.js, lib/deliveryactivity.js), and no
// conversation here.
//
// A subject is { key, title, code, scope, placement, chat, pageHref, post, moderate, ask, asks, placeholder, gone, at,
// note }: two pages whose subjects have the same key share the conversation the host shows; title names
// it in the header, in code type when code is set, and scope says under it who sees it. pageHref is the address of its
// Conversation page, for one that has it. chat is the REST API's path of its conversation; post and moderate are what
// the viewer may do there, and ask whether they may ask the organization's agents there (the page's agents.assign,
// unless the subject says); asks is the agent of an agent's conversation, whose name heads it and which every thread
// asks; placeholder is the composer's text; gone shows the conversation to be read, as it was; at holds the
// repository's links, for threads on lines of its files; none says, under the empty state, what would start the
// subject's conversation; note, for a viewer who may not post, says in the composer's place who may (a visitor's).

import { conversation } from "./chat.js";
import { conversationPage } from "./conversationpage.js";
import { h } from "./dom.js";
import { goesBack } from "./place.js";
import { setScrollTop } from "./scroll.js";
import { conversationKeyARIA, conversationKeyName, focusComposer, toggleConversation } from "./shortcuts.js";
import { openActivity, stopGoneActivities } from "./shownactivity.js";
import { pagePending } from "./swap.js";
import { iconButton } from "./ui/actions.js";
import { notice } from "./ui/containers.js";
import { conversationMessages } from "./ui/conversation.js";

// isOpenIn is whether the conversation shows in each place. One over the page covers what its viewer came for, so each page
// opens without it.
const isOpenIn = { over: false, page: true };

let ownSubject = null; // the subject of the page on screen, null while it has none
let ownPath = null; // the path of the page that gave it
// placementNow is where the page has its conversation now.
const placementNow = () => ownSubject?.placement ?? "over";
let given = null; // { subject } that a page gave and the host doesn't show yet: its subject is undefined until it is known
let isKnown = true; // whether ownSubject is that of the page on screen, rather than of the one before while its own is still worked out
let pageSubject = null; // what converse was last given, which converseOn returns to
let drawn = null; // { key, placement, stop, el } of the conversation drawn, while it is open: el is it, once it is read
let composed = null; // { key, text, pick }: the text compose leaves for the composer of the page's conversation, of key, until it is drawn
const drafts = new Map(); // what the viewer wrote and hasn't sent, by its subject's key (lib/chat.js threadBoard), until the Console loads again
const host = h("aside", { "aria-label": "Conversation", hidden: true });
// draftsOf are the drafts of s's conversation, which its composers keep there.
function draftsOf(s) {
  if (!drafts.has(s.key)) drafts.set(s.key, new Map());
  return drafts.get(s.key);
}
const toggles = []; // the buttons that open and close it, in step: one for each part of the shell that has it (conversationToggle)
const shownToggle = () => toggles.find((toggle) => toggle.getClientRects().length); // the island's, or a phone's header's

// The shortcut opens and closes it from anywhere on a page that has one, its own composer included, which it leads to on
// a Conversation page.
addEventListener("keydown", (e) => { if (placementNow() === "page") focusComposer(e, host); else toggleConversation(e, shownToggle(), host, setOpen); });

// conversationElement is what holds the conversation, and conversationToggle a button that opens and closes it, one for
// each part of the shell that has it.
export const conversationElement = () => host;
export function conversationToggle() {
  const toggle = iconButton("message-square", "Conversation", { size: 36, title: `Conversation (${conversationKeyName()})`, "aria-keyshortcuts": conversationKeyARIA(), "aria-pressed": String(!host.hidden), onclick: () => setOpen(host.hidden) });
  toggles.push(toggle);
  return toggle;
}

// setOpen opens or closes the conversation where the page has it.
export function setOpen(open) {
  isOpenIn[placementNow()] = open;
  show();
}

// closeOverPage closes the conversation over the page, as every move does: what a move there shows would change behind it.
export function closeOverPage() {
  isOpenIn.over = false;
  show();
}

// closeConversationOver closes the conversation that shows over the page, as its button does, which takes the focus from it, and
// answers whether one did.
export function closeConversationOver() {
  if (host.hidden || placementNow() !== "over") return false;
  const isFocusIn = host.contains(document.activeElement);
  setOpen(false);
  if (isFocusIn) shownToggle()?.focus();
  return true;
}

const stop = () => {
  if (drawn) drawn.stop.abort();
  drawn = null;
  // A read that was stopped never says that it ended.
  host.removeAttribute("aria-busy");
};

// leave stops following the conversation shown, as a card that replaces the shell does (showOutside): a page in the shell
// draws its own again.
export function leave() {
  stopGoneActivities();
  ownSubject = given = null;
  isKnown = true;
  show();
}

// converse gives the page's subject, or a promise of it, and whether the viewer may ask the organization's agents on
// the page (ask): its conversation shows with the page, and a link to one of its threads or messages opens it there. A
// page with no subject (null, or a promise of null) shows none.
export function converse(subject, ask) {
  pageSubject = [subject, ask];
  give(subject, ask);
}

// converseOn has the page show its conversation, or none, isOn false, while an activity stands on it, as that of the issue in a
// view's side panel does.
export function converseOn(isOn) {
  if (!isOn) give(null, false);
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
// stands over it, but for a page that draws itself again, which keeps its own.
export function showGiven() {
  stopGoneActivities();
  if (!given) return;
  isKnown = given.subject !== undefined;
  if (!isKnown) {
    if (ownPath !== location.pathname) ownSubject = null;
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

// show shows the page's conversation, if the viewer has it open there. A page without one has neither it nor its
// buttons, which keep their room (ui/shell.css), and a Conversation page, where nothing closes it, has no button either;
// whether it was open stays as the viewer left it for the next page that has one.
function show() {
  const placement = placementNow(), isOpen = isOpenIn[placement];
  host.hidden = !ownSubject || !isOpen;
  toggles.forEach((toggle) => {
    toggle.hidden = !ownSubject || placement === "page";
    toggle.setAttribute("aria-pressed", String(isOpen));
  });
  if (host.hidden) stop();
  else draw(ownSubject, placement);
}

// draw draws s's conversation in placement, out of sight until it is read. One that shows already stays as it is, but on a
// Conversation page, which shows its threads in a way of its own, under no header.
function draw(s, placement) {
  const isPage = placement === "page";
  host.className = "app-conversation app-conversation-" + placement;
  if (drawn?.key === s.key && drawn.placement === placement) return;
  stop();
  const signal = new AbortController(), body = conversationMessages();
  drawn = { key: s.key, placement, stop: signal };
  host.replaceChildren(...(isPage ? [] : [headerOf(s)]), body);
  host.setAttribute("aria-busy", "true");
  (isPage ? conversationPage : conversation)(s, signal.signal, draftsOf(s)).then((el) => {
    if (signal.signal.aborted) return;
    body.replaceWith(el);
    host.removeAttribute("aria-busy");
    // One that is gone has nothing to reveal.
    if (el.reveal) drawn.el = el;
    fill();
  }, (err) => {
    if (signal.signal.aborted) return;
    body.replaceChildren(notice("danger", null, err.message));
    host.removeAttribute("aria-busy");
  });
}

// headerOf is the header over s's conversation: Conversation, or the agent that every message there asks; what it is about;
// who sees it; the link to its Conversation page, if it has one; and the button that closes it, which leaves the focus on
// the one that opens it again.
function headerOf(s) {
  const close = () => { setOpen(false); shownToggle()?.focus(); };
  return h("header", { class: "app-conversation-header" },
    h("div", { class: "app-conversation-title" }, h("strong", {}, s.asks ? s.title : "Conversation"),
      s.title && !s.asks ? h(s.code ? "code" : "span", { class: "app-conversation-subject" }, s.title) : null),
    h("p", { class: "app-conversation-scope" }, s.scope || ""),
    s.pageHref ? iconButton("maximize-2", "Open the conversation's own page", { size: 32, class: "app-conversation-page-link", href: s.pageHref, "data-nav": "" }) : null,
    iconButton("x", "Close the conversation", { size: 32, class: "app-conversation-close", title: "Close", onclick: close }));
}

// openPage opens the page's conversation, which a Conversation page always has open.
function openPage() {
  if (placementNow() === "page") show();
  else setOpen(true);
}

// compose opens the page's conversation with text in its composer, for the viewer to finish and send, and, when pick is set, opens the menu of the agents to ask, as a page's "Ask an
// agent for one" does.
export function compose(text, pick) {
  composed = { key: ownSubject?.key, text, pick };
  openPage();
  fill();
}

// openThread opens the page's conversation at one of its threads, as a page's "Open in conversation" does: the
// address names it, and the conversation opens it (openLinked).
export function openThread(id) {
  openAt("#thread-" + id);
}

// openMessage opens it at one of its messages, marked, as a link to it does.
export function openMessage(id) {
  openAt("#message-" + id);
}

function openAt(hash) {
  history.replaceState(history.state, "", location.pathname + location.search + hash);
  openLinked();
}

// openLinked opens the page's activity, or else its conversation, at the thread or the message the address names, which reads
// older pages until it shows it. One still being read, or drawn anew, opens it itself.
function openLinked() {
  if (openActivity()) return;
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
