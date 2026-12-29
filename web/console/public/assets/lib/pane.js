// The conversation pane (App/Conversation pane): one pane on the right of every page in the shell, opened and closed
// from the island, or a phone's header, whose subject follows the page, or stays while the viewer pins it. A page's module names its
// subject with its subject export (lib/organization.js, lib/repository.js), and without one the frame gives it its
// organization's or its repository's. The pane draws a subject's conversation (lib/chat.js) only while it is open,
// and keeps following it, live, while the viewer moves between pages of the same subject.
//
// A subject is { key, title, code, scope, chat, post, moderate, ask, pin, asks, placeholder, gone, at, note }: two pages whose
// subjects have the same key share the conversation the pane shows; title names it in the header, in code type when
// code is set, and scope says under it who sees it. chat is the REST API's path of its conversation; post and moderate are what the viewer may do there, and ask whether they may ask the
// organization's agents there (the page's agents.assign, unless the subject says); pin false leaves the header without
// its mode menu, for a subject the viewer may not pin (a visitor's); asks is the agent of an agent's
// conversation, whose name heads the pane and which every thread asks; placeholder is the composer's text; gone shows
// the conversation to be read, as it was; at holds the repository's links, for threads on lines of its files; none
// says, under the pane's empty state, what would start the subject's conversation; note, for a viewer who may not post,
// says in the composer's place who may (a visitor's).

import { conversation } from "./chat.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { paneKeyARIA, paneKeyName, togglePane } from "./shortcuts.js";
import { iconButton } from "./ui/actions.js";
import { notice } from "./ui/containers.js";
import { menuButton, menuItem } from "./ui/overlay.js";

const openKey = "cobranch.pane";
const opened = () => { try { return localStorage.getItem(openKey) === "open"; } catch { return false; } };

let shownSubject = null; // the subject the pane shows, or will once it opens
let page = null; // the subject of the page on screen, which Following shows
let pageSubject = null; // what converse was last given, which converseOn returns to
let pinned = false; // whether it stays on its subject while the viewer moves to another page's
let drawn = null; // { key, stop, el } of the conversation drawn, while the pane is open: el is it, once it is read
let isAbsent = false; // whether the page has none
let draft = null; // the text compose leaves for the composer of the page's conversation, until the pane draws it
const pane = h("aside", { class: "app-pane", "aria-label": "Conversation", hidden: !opened() });
const toggles = []; // the buttons that open and close it, in step: one for each part of the shell that has it (paneToggle)

// The pane's shortcut opens and closes it from anywhere on a page that has one, its own composer included. The toggle that
// shows is the island's, or the phone's header's.
addEventListener("keydown", (e) => togglePane(e, toggles.find((toggle) => toggle.getClientRects().length), pane, setOpen));

// paneElement is the pane, and paneToggle a button that opens and closes it, one for each part of the shell that has it.
export const paneElement = () => pane;
export function paneToggle() {
  const toggle = iconButton("message-square", "Conversation", { size: 36, title: `Conversation (${paneKeyName()})`, "aria-keyshortcuts": paneKeyARIA(), "aria-pressed": String(!pane.hidden), onclick: () => setOpen(pane.hidden) });
  toggles.push(toggle);
  return toggle;
}

// setOpen opens or closes the pane, which this browser remembers for the next page it loads.
export function setOpen(open) {
  pane.hidden = !open;
  toggles.forEach((toggle) => toggle.setAttribute("aria-pressed", String(open)));
  try { localStorage.setItem(openKey, open ? "open" : "closed"); } catch { /* a convenience */ }
  if (open) draw();
  else stop();
}

// closeOverPage closes the pane where it covers the page whole, as on a phone (lib/shell.css): what a move there shows would
// change behind it.
export function closeOverPage() {
  if (!pane.hidden && matchMedia("(max-width: 767px)").matches) setOpen(false);
}

const stop = () => {
  if (drawn) drawn.stop.abort();
  drawn = null;
};

// leave stops following the conversation the pane shows, as a card that replaces the shell does (showCard); the pane
// draws it again once a page in the shell gives it its subject.
export const leave = () => stop();

let given = 0; // numbers the subjects pages give, so that one a page works out late never replaces a later page's

// absent leaves a page without the pane, as one of the Console's own is, or a visitor's but for a branch's or an issue's:
// the toggles, which keep their room (ui/shell.css), and the pane hide until a page gives it a subject. Whether it was
// open, and what it is pinned to, stay as the viewer left them.
function absent() {
  stop();
  page = null;
  toggles.forEach((toggle) => { toggle.hidden = true; });
  pane.hidden = isAbsent = true;
}

// converse gives the pane the page's subject, or a promise of it, and whether the viewer may ask the organization's
// agents on the page (ask): it shows it, unless it is pinned to another, and a link to one of the subject's threads
// or messages opens it there. A page with no subject (null, or a promise of null) has no pane.
export function converse(subject, ask) {
  pageSubject = [subject, ask];
  give(subject, ask);
}

// converseOn gives the pane subject in place of the page's, as converse does, while the page shows one thing beside
// its own, such as the issue in a view's side panel; null gives it the page's again.
export function converseOn(subject, ask) {
  if (subject) give(subject, ask);
  else if (pageSubject) give(...pageSubject);
}

// give shows subject in the pane, as converse says.
function give(subject, ask) {
  const n = ++given;
  if (!subject) return absent();
  Promise.resolve(subject).catch(() => null).then((p) => (p && p.ask === undefined ? { ...p, ask: !!ask } : p)).then((s) => {
    if (n !== given) return;
    if (!s) return absent();
    if (isAbsent) {
      isAbsent = false;
      toggles.forEach((toggle) => { toggle.hidden = false; });
      pane.hidden = !opened();
    }
    page = s;
    if (!pinned || !shownSubject) shownSubject = s;
    if (/^#(thread|message)-/.test(location.hash)) return openLinked();
    if (!pane.hidden) draw();
    // A conversation drawn already forgets the message a link named, once the address names none.
    drawn?.el?.reveal();
  });
}

// modes are what the header's mode menu switches between.
const modes = { following: ["Following", "The conversation follows the page."], pinned: ["Pinned", "The conversation stays while you move to other pages."] };

// header is the pane's header: Conversation, its subject's title, the mode it is in (unless the subject may not be
// pinned, as a visitor's, whose other pages have no pane) and, while it lies over the content, the button that closes
// it; then who sees it.
function header(s) {
  const button = h("button", { class: "app-pane-mode", type: "button", title: modes[pinned ? "pinned" : "following"][1] },
    pinned ? icon("pin") : null, h("span", {}, modes[pinned ? "pinned" : "following"][0]), icon("chevron-down"));
  const mode = menuButton(button, () => Object.entries(modes).map(([m, [word, title]]) => menuItem(word, { glyph: m === "pinned" ? "pin" : "message-square", checked: pinned === (m === "pinned"), title, onclick: () => {
    pinned = m === "pinned";
    if (!pinned && page) shownSubject = page;
    pane.querySelector(".app-pane-header").replaceWith(header(shownSubject));
    draw();
  } })), { name: "What the conversation follows", align: "end" });
  return h("header", { class: "app-pane-header" },
    h("div", { class: "app-pane-title" }, h("strong", {}, s.asks ? s.title : "Conversation"),
      s.title && !s.asks ? h(s.code ? "code" : "span", { class: "app-pane-subject" }, s.title) : null, s.pin === false ? null : mode,
      iconButton("x", "Close the conversation", { class: "app-pane-close", title: "Close", onclick: () => setOpen(false) })),
    h("p", { class: "app-pane-scope" }, s.scope || ""));
}

// draw draws the subject's conversation into the open pane, unless it shows it already.
function draw() {
  const s = shownSubject;
  if (!s) return void pane.replaceChildren();
  if (drawn && drawn.key === s.key) return;
  stop();
  const signal = new AbortController();
  drawn = { key: s.key, stop: signal };
  const body = h("div", { class: "app-pane-body" });
  pane.replaceChildren(header(s), body);
  conversation(s, signal.signal).then((el) => {
    if (signal.signal.aborted) return;
    body.replaceWith(el);
    // One that is gone has nothing to reveal.
    if (el.reveal) drawn.el = el;
    fill();
  }, (err) => { if (!signal.signal.aborted) body.replaceChildren(notice("danger", null, err.message)); });
}

// compose opens the pane on the page's conversation with text in its composer, for the viewer to finish and send, and,
// when pick is set, the menu of the agents to ask, as a page's "Ask an agent for one" does.
export function compose(text, pick) {
  draft = { text, pick };
  if (page && shownSubject !== page) {
    pinned = false;
    shownSubject = page;
    if (!pane.hidden) draw();
  }
  if (pane.hidden) setOpen(true);
  else fill();
}

// openThread opens the pane at one of the page's conversation's threads, as a page's "Open in conversation" does: the
// address names it, and the pane opens it (openLinked).
export function openThread(id) {
  openAt("#thread-" + id);
}

// openMessage opens the pane at one of the messages of the page's conversation, marked, as a link to it does.
export function openMessage(id) {
  openAt("#message-" + id);
}

function openAt(hash) {
  history.replaceState(history.state, "", location.pathname + location.search + hash);
  openLinked();
}

// openLinked opens the pane at the thread or the message the address names: the pane leaves a subject it is pinned to
// for the page's, and the conversation reads older pages until it shows it.
function openLinked() {
  if (page && shownSubject !== page) {
    pinned = false;
    shownSubject = page;
    const head = pane.hidden ? null : pane.querySelector(".app-pane-header");
    if (head) head.replaceWith(header(shownSubject));
  }
  if (pane.hidden) return setOpen(true);
  const open = drawn && shownSubject && drawn.key === shownSubject.key ? drawn.el : null;
  // A conversation still loading, or drawn anew, opens what the address names itself.
  if (open) open.reveal();
  else draw();
}

// fill puts the text compose left in the composer that starts a thread, once the pane shows one.
function fill() {
  if (!draft || !drawn?.el?.compose) return;
  const { text, pick } = draft;
  draft = null;
  drawn.el.compose(text, pick);
}
