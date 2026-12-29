// The conversation host: the one part of the shell that shows a conversation, whichever page it is about, and the only
// one whose messages and threads carry the IDs that links name. It lies beside the page's main element and never in it,
// so a page that draws itself again leaves it, and what the viewer writes there, as they are. A page's module names its
// subject with its subject export (lib/organization.js, lib/repository.js), and without one the frame gives it its
// organization's or its repository's. The host draws a subject's conversation (lib/chat.js) only while it is open, and
// keeps following it, live, while the viewer moves between pages of the same subject.
//
// A subject is { key, title, code, scope, chat, post, moderate, ask, pin, asks, placeholder, gone, at, note }: two pages whose
// subjects have the same key share the conversation the host shows; title names it in the header, in code type when
// code is set, and scope says under it who sees it. chat is the REST API's path of its conversation; post and moderate are what the viewer may do there, and ask whether they may ask the
// organization's agents there (the page's agents.assign, unless the subject says); pin false leaves the pane's header without
// its mode menu, for a subject the viewer may not pin (a visitor's); asks is the agent of an agent's
// conversation, whose name heads the pane and which every thread asks; placeholder is the composer's text; gone shows
// the conversation to be read, as it was; at holds the repository's links, for threads on lines of its files; none
// says, under the empty state, what would start the subject's conversation; note, for a viewer who may not post,
// says in the composer's place who may (a visitor's).

import { conversation } from "./chat.js";
import { h } from "./dom.js";
import { paneHeader, pinnedSubject, pinTo } from "./pane.js";
import { paneKeyARIA, paneKeyName, togglePane } from "./shortcuts.js";
import { iconButton } from "./ui/actions.js";
import { notice } from "./ui/containers.js";

const openKey = "cobranch.pane";
const opened = () => { try { return localStorage.getItem(openKey) === "open"; } catch { return false; } };

let page = null; // the subject of the page on screen, null while it has none
let pageSubject = null; // what converse was last given, which converseOn returns to
let isOpen = opened(); // whether the viewer opened the conversation, on this page or on one before it
let drawn = null; // { key, isPinned, stop, el } of the conversation drawn, while it is open: isPinned is whether its header says so, and el is it, once it is read
let composed = null; // the text compose leaves for the composer of the page's conversation, until it is drawn
const drafts = new Map(); // what the viewer wrote and hasn't sent, by its subject's key (lib/chat.js threadBoard), until the Console loads again
const host = h("aside", { class: "app-pane", "aria-label": "Conversation", hidden: !isOpen });
const toggles = []; // the buttons that open and close it, in step: one for each part of the shell that has it (conversationToggle)
const shownToggle = () => toggles.find((toggle) => toggle.getClientRects().length); // the island's, or a phone's header's

// The shortcut opens and closes it from anywhere on a page that has one, its own composer included.
addEventListener("keydown", (e) => togglePane(e, shownToggle(), host, setOpen));

// conversationElement is what holds the conversation, and conversationToggle a button that opens and closes it, one for
// each part of the shell that has it.
export const conversationElement = () => host;
export function conversationToggle() {
  const toggle = iconButton("message-square", "Conversation", { size: 36, title: `Conversation (${paneKeyName()})`, "aria-keyshortcuts": paneKeyARIA(), "aria-pressed": String(!host.hidden), onclick: () => setOpen(host.hidden) });
  toggles.push(toggle);
  return toggle;
}

// setOpen opens or closes the conversation, which this browser remembers for the next page it loads.
export function setOpen(open) {
  isOpen = open;
  try { localStorage.setItem(openKey, open ? "open" : "closed"); } catch { /* a convenience */ }
  show();
}

// closeOverPage closes the conversation where it covers the page whole, as on a phone (lib/shell.css): what a move there
// shows would change behind it.
export function closeOverPage() {
  if (!host.hidden && matchMedia("(max-width: 767px)").matches) setOpen(false);
}

const stop = () => {
  if (drawn) drawn.stop.abort();
  drawn = null;
};

let given = 0; // numbers the subjects pages give, so that one a page works out late never replaces a later page's

// leave stops following the conversation shown, as a card that replaces the shell does (showOutside); a page in the shell
// that gives its subject draws it again.
export function leave() {
  given++;
  stop();
}

// converse gives the page's subject, or a promise of it, and whether the viewer may ask the organization's agents on
// the page (ask): its conversation shows, unless the pane is pinned to another, and a link to one of its threads or
// messages opens it there. A page with no subject (null, or a promise of null) shows none.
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

// give has subject's conversation show, as converse says.
function give(subject, ask) {
  const n = ++given;
  Promise.resolve(subject).catch(() => null).then((s) => {
    if (n !== given) return;
    // On the subject itself, never a copy: a branch's learns who wrote its head as it is read (lib/chat.js branchSubject).
    if (s) s.ask ??= !!ask;
    page = s || null;
    if (page && /^#(thread|message)-/.test(location.hash)) return openLinked();
    show();
    // A conversation drawn already forgets the message a link named, once the address names none.
    drawn?.el?.reveal();
  });
}

// show shows the page's conversation, or the one the pane is pinned to, if the viewer opened it. A page without one has
// neither it nor its buttons, which keep their room (ui/shell.css); whether it was open, and what the pane is pinned to,
// stay as the viewer left them for the next page that has one.
function show() {
  const s = page && (pinnedSubject ?? page);
  host.hidden = !s || !isOpen;
  toggles.forEach((toggle) => {
    toggle.hidden = !s;
    toggle.setAttribute("aria-pressed", String(isOpen));
  });
  if (host.hidden) stop();
  else draw(s);
}

// draw draws s's conversation. One that shows already stays as it is, under a header that says anew whether it is pinned.
function draw(s) {
  const isPinned = s === pinnedSubject, header = () => paneHeader(s, { isPinned, pin: (pinned) => { pinTo(pinned ? s : null); show(); }, close: () => setOpen(false) });
  if (drawn?.key === s.key) {
    if (drawn.isPinned !== isPinned) host.firstElementChild.replaceWith(header());
    drawn.isPinned = isPinned;
    return;
  }
  stop();
  const signal = new AbortController();
  drawn = { key: s.key, isPinned, stop: signal };
  const body = h("div", { class: "app-pane-body" });
  host.replaceChildren(header(), body);
  if (!drafts.has(s.key)) drafts.set(s.key, new Map());
  conversation(s, signal.signal, drafts.get(s.key)).then((el) => {
    if (signal.signal.aborted) return;
    body.replaceWith(el);
    // One that is gone has nothing to reveal.
    if (el.reveal) drawn.el = el;
    fill();
  }, (err) => { if (!signal.signal.aborted) body.replaceChildren(notice("danger", null, err.message)); });
}

// openPage opens the page's own conversation, which the pane leaves the one it is pinned to for.
function openPage() {
  pinTo(null);
  setOpen(true);
}

// compose opens the page's conversation with text in its composer, for the viewer to finish and send, and,
// when pick is set, the menu of the agents to ask, as a page's "Ask an agent for one" does.
export function compose(text, pick) {
  composed = { text, pick };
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

// openLinked opens the page's conversation at the thread or the message the address names, which reads older pages until
// it shows it. One still being read, or drawn anew, opens it itself.
function openLinked() {
  openPage();
  drawn?.el?.reveal();
}

// fill puts the text compose left in the composer that starts a thread, once the conversation shows one.
function fill() {
  if (!composed || !drawn?.el?.compose) return;
  const { text, pick } = composed;
  composed = null;
  drawn.el.compose(text, pick);
}
