// The ask bar: the composer of the page's conversation, at the foot of the window while the conversation itself doesn't
// show. What is written there starts a thread in the conversation, which then opens at it. It shows wherever its viewer
// may start one, and says, always in sight, who reads what they write. On a phone a round button opens it.
//
// It lies in the shell, beside the page's main element and never in it, and holds no request: a page that draws itself
// again leaves it as it is, and it holds back no page's redraw (lib/live.js). The conversation's host tells it whose
// words it takes (lib/conversationhost.js show), and it hands the host its draft, and what it started.

import { api } from "./api.js";
import { threadBoard } from "./chat.js";
import { enterThread, setAskBar } from "./conversationhost.js";
import { h, putChildren } from "./dom.js";
import { closeMenuIn } from "./menu.js";
import { endShows, scrollTop, showEnd } from "./scroll.js";
import { askBar, askBarNotice, askButton } from "./ui/askbar.js";

let subject = null; // the subject of the page on screen, null where the bar doesn't show, or undefined until it is known
let drawn = null; // { key, hint, bar, fill, text, stop } of the bar drawn: its subject's key, what it says before anything is written, its element, what puts words in it, its text, and what stops it
let failed = null; // { el, key, isHere } of the notice over the bar that something failed, if any: the key of the subject it is about, and whether its words are in the bar
let moveCount = 0; // how often the viewer moved on to another page
let isLeaving = false; // whether they did, and the page there doesn't show yet
const el = h("div", { class: "app-ask-bar", hidden: true, onkeydown: (e) => { if (e.key === "Escape" && isOpen()) close(); } });
const button = askButton({ hidden: true, "aria-expanded": "false", onclick: () => { setOpen(true); drawn.text.focus(); } });

// askBarElement is what holds the bar, and askBarButton the round button that opens it on a phone.
export const askBarElement = () => el;
export const askBarButton = () => button;

// On a phone the bar lies over the page, and is open until it is closed, or its viewer moves on. A wider window has it
// open always (lib/shell.css).
const isOpen = () => button.getAttribute("aria-expanded") === "true";
function setOpen(open) {
  el.classList.toggle("app-ask-bar-open", open);
  button.setAttribute("aria-expanded", String(open));
}
function close() {
  setOpen(false);
  button.focus();
}
const openOnPhone = () => { if (button.getClientRects().length) setOpen(true); };

// leaveAskBar tells the bar that the viewer moves on to another page: it closes where it lies over the page.
export function leaveAskBar() {
  moveCount++;
  isLeaving = true;
  setOpen(false);
}

// isWritingInAskBar is whether the viewer writes in the bar what goes to the conversation of the page on screen.
export const isWritingInAskBar = () => !!subject && drawn?.key === subject.key && document.activeElement === drawn.text;

// mayStart is whether the viewer may start a thread in s's conversation, as its composer lets them (lib/chat.js).
const mayStart = (s) => s.post && (!s.asks || s.ask);

// goneAnswers are whether a subject is gone, for one that has to ask (a branch's), once each: undefined until it knows.
const goneAnswers = new WeakMap();
// goneOf is whether s is gone, undefined for one that asks, which then calls answered once it knows.
function goneOf(s, answered) {
  if (typeof s.gone !== "function") return !!s.gone;
  if (!goneAnswers.has(s)) {
    goneAnswers.set(s, undefined);
    s.gone().catch(() => false).then((gone) => { // the API says so to whoever writes there all the same
      goneAnswers.set(s, gone);
      answered();
    });
  }
  return goneAnswers.get(s);
}

// show has the bar take the words of s's conversation, whose drafts it shares, or none (null). Until the page's subject
// is known (undefined), and while a branch says whether it is gone, the bar stays with the one it names, and takes no
// word for it. It answers whether its viewer was in the bar as it went, or in what opened from it.
function show(s, drafts) {
  subject = s;
  isLeaving = false;
  const isGone = s && mayStart(s) ? goneOf(s, () => { if (subject === s) show(s, drafts); }) : s === undefined ? undefined : true;
  el.inert = button.inert = isGone === undefined && drawn?.key !== s?.key;
  if (isGone) return hide();
  if (s && !el.inert) draw(s, drafts);
  return false;
}

// changed makes change, which gives the bar its room at the page's end or takes it away, and keeps a reader of the end at it.
function changed(change) {
  const isAtEnd = scrollTop() > 0 && endShows();
  change();
  putChildren(el, [failed?.el, drawn?.bar].filter(Boolean)); // the bar keeps the focus as its notice comes and goes
  el.hidden = !drawn && !failed;
  button.hidden = !drawn;
  if (isAtEnd) showEnd();
}

// stop takes the bar's composer away, which leaves its draft first, and the notice of words that were in it.
function stop() {
  drawn?.stop.abort();
  drawn = null;
  if (failed?.isHere) failed = null;
}

function hide() {
  if (!drawn) return false;
  setOpen(false);
  closeMenuIn(el); // which gives the bar the focus back
  const isFocusIn = el.contains(document.activeElement);
  changed(stop);
  return isFocusIn;
}

// say shows over the bar, or in its place, that something failed for s's conversation, until the viewer writes on in the bar
// that has the words (isHere), comes back to the one where they wait, or closes it.
function say(words, s, isHere) {
  const dismiss = () => {
    changed(() => { failed = null; });
    writeOn();
  };
  changed(() => { failed = { el: askBarNotice(words, dismiss), key: s.key, isHere }; });
}

// hintOf is what the bar says before anything is written: what an agent could be asked, or who reads what is written,
// where the viewer may ask none.
const hintOf = (s) => (s.ask ? s.hint : s.readers.thing ? "Write to everyone who reads " + s.readers.thing : "Write a note only you read");

// unaskedOf is the last row of the agents that open over a message that asks none yet, which sends it to nobody.
const unaskedOf = ({ readers: { thing } }) => (thing ? { words: "No agent, just post it", note: "Everyone who reads " + thing + " sees it" }
  : { words: "No agent, keep it as a note", note: "Only you read it, and nobody answers" });

// draw draws the bar for s, unless it is drawn already. One that is written in stays, whatever a list's page would have
// it say.
function draw(s, drafts) {
  const hint = hintOf(s);
  if (drawn?.key === s.key && (drawn.hint === hint || document.activeElement === drawn.text)) return;
  closeMenuIn(el);
  changed(() => {
    stop();
    if (failed?.key === s.key) failed = null;
    const signal = new AbortController(), isAsking = !!s.ask;
    const { composerBox } = threadBoard(s, { post: true, moderate: false, signal: signal.signal, fail: (err) => say(err.message, s, true), drafts });
    let sentAt = 0; // the count of moves as the bar's words were sent
    const { form, text, fill } = composerBox(isAsking ? "Ask" : "Post", s.asks ? "Ask " + s.asks.name : isAsking ? "Ask" : "Write a message",
      { asks: isAsking && !s.asks, placeholder: hint, unasked: isAsking && !s.asks ? unaskedOf(s) : null, sendSize: 40, onSent: (thread) => { if (moveCount === sentAt && subject?.key === s.key) enterThread(thread.id); } },
      (body, asked) => {
        sentAt = moveCount;
        return api("POST", s.chat + "/threads", { body, ...asked });
      }, (err, isBack) => (isBack === undefined ? say(err.message, s, true) : unsent(s, err, isBack)));
    for (const type of ["input", "submit"]) form.addEventListener(type, () => { if (failed) changed(() => { failed = null; }); });
    drawn = { key: s.key, hint, bar: askBar(form, { readers: s.readers, isAsking, close, class: "app-ask-bar-composer" }), fill, text, stop: signal };
  });
}

// unsent says why what was written to s's conversation didn't go, and where it still is: in the bar (isBack), which a phone
// opens for it, or, once the viewer moved on, in that conversation.
function unsent(s, err, isBack) {
  const isHere = isBack && !isLeaving, why = err.status ? err.message.replace(/\.?$/, ".") : "Cobranch doesn’t answer.";
  say(isHere ? "It didn’t send: " + why + " Your words are still here." : "What you wrote in " + (s.readers.name ?? s.title) + " didn’t send: " + why + " Your words wait there.", s, isHere);
  if (!isHere) return;
  const isFocusLost = [document.body, button].includes(document.activeElement); // the busy button that sent it lost it, and a phone's goes as the bar opens
  openOnPhone();
  if (isFocusLost) drawn.text.focus();
}

// fill puts words in the bar, for its viewer to finish and send, and answers whether it could.
function fill(words) {
  if (!drawn || drawn.key !== subject?.key) return false;
  openOnPhone();
  drawn.fill(words);
  return true;
}

// writeOn has its viewer write on in the bar, where it shows.
const writeOn = () => { if (drawn?.text.getClientRects().length) drawn.text.focus(); };

setAskBar({ show, fill, writeOn });
