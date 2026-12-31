import { h } from "./dom.js";
import { showPopover } from "./popovers.js";
import { cardPlace, cardWords, mentioned, principalPath, shownPrincipal } from "./principaldata.js";
import { agents, agentsOrg, base } from "./state.js";
import { asMention } from "./ui/conversation.js";
import * as ui from "./ui/people.js";

// A person or an agent wherever the Console names one (lib/ui/people.js principal): its avatar and its name, the whole a
// link to its page, and the Principal card that hovering or focusing it opens (docs/cobranch/designs/usernames.mdx). An
// agent is told apart and described by the agents of the organization shown, which load before its page draws, or by
// the record and org the caller names; its page is in that organization. A person's page is the address of their
// username, /@username, as is an agent's whose organization the Console doesn't know, which leads to it
// (docs/cobranch/designs/mentions.mdx). A machine (an API key, a job) shows its avatar and name alone.

// hoverDelay and leaveDelay are how long, in milliseconds, the pointer rests on a principal before its card opens, and
// how long the card waits after the pointer leaves both before it closes: long enough to cross the gap between them.
const hoverDelay = 300, leaveDelay = 150;

// shownOf is p as principal and principalParts show it, with the organization whose agent it is, and its page
// (principalPath), unless p is nested in a link to something else (a row that opens a version), which a link can't
// hold. agent marks p as an agent where the organization's agents don't list it; record is its agent's record where
// they can't (an agent of another organization, org).
function shownOf(p, { agent = false, org = null, record = null, nested = false } = {}) {
  const listed = record || agents.get(p.id || p.principalID);
  const shown = shownPrincipal(p, listed || (agent ? p : null));
  const orgOf = shown.kind === "agent" ? org || (listed ? agentsOrg : null) : null;
  const path = nested ? null : principalPath(shown, orgOf);
  // A machine without a kind of its own is a job, such as the CI system an annotation came from.
  return { shown, orgName: orgOf ? orgOf.name : null, href: path ? base + path : null, nested, machineKind: p.kind || "job" };
}

// face is a shown principal's avatar; opts are its builder's (lib/ui/people.js), such as size and alone.
const face = ({ shown, machineKind }, opts) => shown.kind === "machine" ? ui.machineAvatar(shown.name, { kind: machineKind, ...opts })
  : shown.kind === "agent" ? ui.agentAvatar(shown.name, opts) : ui.personAvatar(shown.name, opts);

// reachOf are the attributes by which a shown principal is reached: its page's address, or, for one without a page, a
// place in the tab order, unless a link to something else holds it.
const reachOf = (s) => s.href ? { href: s.href, "data-nav": "" } : { tabindex: s.nested ? null : "0" };

// principalAvatar is p's avatar where a layout names p itself and opens no card, such as a menu's choice: an agent's
// when the organization's agents list it, and a person's or a machine's otherwise.
export const principalAvatar = (p, opts) => face(shownOf(p), opts);

// principal is p as the Console names a person or an agent: its avatar and its name, a link to its page with its card on
// hover or focus. opts: agent, record and nested as shownOf takes them, and org, the organization whose agent p is.
// Nested in another link, it opens its card on hover alone.
export function principal(p, opts = {}) {
  const s = shownOf(p, opts), avatar = face(s);
  if (s.shown.kind === "machine") return ui.principal(avatar, s.shown.name, { title: s.shown.name });
  return carded(ui.principal(avatar, s.shown.name, reachOf(s)), s);
}

// principalParts are p's avatar and name apart, for a layout that sets them apart (a message's author, a member's
// row): each opens its card, the name links to its page, and the avatar too, out of the tab order. nameClass is the
// name's own class in that layout. opts are principal's, the avatar's size (20, 24, 28, 32, 36 or 40) and an agent's
// state (lib/ui/people.js agentAvatar).
export function principalParts(p, opts = {}, nameClass = "") {
  const s = shownOf(p, opts), avatar = face(s, { size: opts.size, state: opts.state });
  if (s.shown.kind === "machine") return { avatar, name: h("span", { class: nameClass || null }, s.shown.name) };
  const lead = s.href ? ui.principalFace(avatar, { ...reachOf(s), tabindex: "-1", "aria-hidden": "true" }) : avatar;
  return { avatar: carded(lead, s), name: carded(ui.principal(null, s.shown.name, { class: nameClass, ...reachOf(s) }), s) };
}

// principalFace is p's avatar alone, of opts' size, where a layout has no room for its name (a line of blame): a link to
// its page, or a span to focus, named for it, that opens its card.
export function principalFace(p, opts = {}) {
  const s = shownOf(p, opts);
  if (s.shown.kind === "machine") return face(s, { size: opts.size, alone: true });
  return carded(ui.principalFace(face(s, { size: opts.size }), { ...reachOf(s), role: s.href ? null : "img", "aria-label": s.shown.name }), s);
}

// isClaimed says whether a commit's author or committer is someone the Console can name: an author no account holds is
// behind no principal, or behind a login-less user, who has no username until somebody signs in with their email
// (docs/cobranch/designs/principals-and-permissions.mdx).
const isClaimed = ({ principal: p }) => !!p && (!!p.username || agents.has(p.id));

// author is a commit's author or committer as principal names one: the user behind them, or, for an author no account
// holds, the dashed avatar and the name the commit gives, which open no card. authorParts and authorFace are the same
// as principalParts and principalFace.
export const author = (person, opts = {}) => isClaimed(person) ? principal(person.principal, opts)
  : ui.principal(ui.unclaimedAvatar(person.name), person.name, { title: person.email || null });
export const authorParts = (person, opts = {}, nameClass = "") => isClaimed(person) ? principalParts(person.principal, opts, nameClass)
  : { avatar: ui.unclaimedAvatar(person.name, { size: opts.size }), name: h("span", { class: nameClass || null }, person.name) };
export const authorFace = (person, opts = {}) => isClaimed(person) ? principalFace(person.principal, opts) : ui.unclaimedAvatar(person.name, { size: opts.size, alone: true });

// mention is a mention in a message's rendered HTML (lib/chat.js messageNodes) as the page names a principal: the link
// the API wrote for it (a, of class mention) as principal draws who it names, which its data-id says.
export function mention(a) {
  const p = mentioned(a.dataset, a.textContent), el = asMention(principal(p), shownOf(p).shown.kind === "agent");
  el.setAttribute("data-id", a.dataset.id);
  return el;
}

// mentionsIn draws the mentions in a rendered document's frame (lib/markdown.js) as principal draws one: each link the
// API wrote for one gets the avatar before its name and Principal's class, whose rules the frame takes from the page,
// leads to its page, and opens its card where the frame shows it.
export function mentionsIn(frame) {
  frame.contentDocument.querySelectorAll("a.mention").forEach((a) => {
    const s = shownOf(mentioned(a.dataset, a.textContent));
    ui.asPrincipal(a, face(s), s.shown.name);
    asMention(a, s.shown.kind === "agent");
    if (s.href) a.setAttribute("href", s.href);
    carded(a, s, frame);
  });
}

// opensCard makes el, a row or link that stands for p as a whole (an agent's row in a list of agents), open p's card
// as a Principal does, and returns it.
export const opensCard = (el, p, opts = {}) => carded(el, shownOf(p, opts));

// The one Principal card open, the principal it is about, and the timers that open and close it.
let card = null, cardAnchor = null, opening = 0, closing = 0, watching = false;

// carded makes hovering or focusing el, a principal, open its card, and leaving it close the card. An el in a rendered
// document's frame names the frame, which places the card on the page.
function carded(el, s, frame = null) {
  const open = (delay) => { clearTimeout(closing); clearTimeout(opening); opening = setTimeout(() => showCard(el, s, frame), delay); };
  el.addEventListener("mouseenter", () => open(hoverDelay));
  el.addEventListener("focus", () => open(0));
  el.addEventListener("mouseleave", closeSoon);
  el.addEventListener("blur", closeSoon);
  return el;
}

// cardOf is the Principal card of shown principal s.
const cardOf = (s) => ui.principalCard(face(s, { size: 40 }), s.shown.name,
  { username: s.shown.username, isAgent: s.shown.kind === "agent", words: cardWords(s.shown, s.orgName), id: "principal-popover" });

// showCard opens the card of s under anchor, closing any other, unless the page has drawn anchor away meanwhile; an
// anchor in a frame is where the frame shows it.
function showCard(anchor, s, frame) {
  closeCard();
  if (!anchor.isConnected) return;
  watch();
  card = cardOf(s);
  card.addEventListener("mouseenter", () => clearTimeout(closing));
  card.addEventListener("mouseleave", closeSoon);
  showPopover(card, frame || anchor);
  const at = anchor.getBoundingClientRect(), offset = frame ? frame.getBoundingClientRect() : { top: 0, left: 0 };
  const rect = { top: at.top + offset.top, bottom: at.bottom + offset.top, left: at.left + offset.left };
  const place = cardPlace(rect, card.getBoundingClientRect(), { width: document.documentElement.clientWidth, height: window.innerHeight });
  card.style.top = Math.round(place.top) + "px";
  card.style.left = Math.round(place.left) + "px";
  cardAnchor = anchor;
  anchor.setAttribute("aria-describedby", card.id);
}

// closeCard closes the card open, if any.
function closeCard() {
  clearTimeout(opening);
  clearTimeout(closing);
  if (card) card.remove();
  if (cardAnchor) cardAnchor.removeAttribute("aria-describedby");
  card = cardAnchor = null;
}
const closeSoon = () => { clearTimeout(opening); clearTimeout(closing); closing = setTimeout(closeCard, leaveDelay); };

// watch closes the card when the page moves under it or goes: a scroll, a press outside it, Escape or Enter (which
// follows a link), or the history moving.
function watch() {
  if (watching) return;
  watching = true;
  addEventListener("scroll", closeCard, true);
  addEventListener("pointerdown", (e) => { if (card && !card.contains(e.target)) closeCard(); }, true);
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && card) e.preventDefault(); // which closes the card alone
    if (e.key === "Escape" || e.key === "Enter") closeCard();
  }, true);
  addEventListener("popstate", closeCard);
}
