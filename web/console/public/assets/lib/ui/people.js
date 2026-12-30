// Who is behind a thing, as Figma's Components page draws them (ui/status-and-people.css): the avatar of a Person, an
// Agent, a Machine and the Unclaimed, an Avatar stack, a Principal and its Principal card, and an Agent card. Every page
// draws them here, so a change to their markup is one change. They draw what they are given; lib/principal.js knows who is
// an agent, where their page is, and when a card opens, and lib/agentcards.js what an agent does.

import { h } from "../dom.js";
import { icon } from "../icons.js";
import { answeringDots } from "./conversation.js";
import { pill, statusWord } from "./status.js";

// initialsOf are the initials of name: the first letter or digit of its first word and of its last, or of its one word,
// as an email's.
export function initialsOf(name) {
  const initials = name.split(/\s+/).map((word) => word.match(/[\p{L}\p{N}]/u)?.[0]).filter(Boolean);
  return [...new Set([0, initials.length - 1])].map((i) => initials[i]).join("").toUpperCase();
}

// machineGlyphs are the icons of a machine's avatar, by its kind.
const machineGlyphs = { job: "cog", api_key: "key-round", app: "server" };

// avatar is an avatar of classes that shows the icon glyph names, or, without one, name's initials, or a person's icon for
// a name without a letter. Its stylesheet draws the initials, so that they are no part of the text of what holds it: a
// sentence that names a person reads as their name alone. The name beside it says whose it is, so it is hidden from
// assistive technology, unless it stands alone, when name is its accessible name and shows under the pointer.
function avatar(classes, name, { glyph, size = 20, alone = false, class: layoutClass } = {}) {
  const initials = glyph ? null : initialsOf(name) || null;
  return h("span", { class: [`avatar avatar-${size}`, classes, layoutClass].filter(Boolean).join(" "), "data-initials": initials,
    ...(alone ? { role: "img", "aria-label": name, title: name } : { "aria-hidden": "true" }) }, initials ? null : icon(glyph || "user"));
}

// personAvatar, agentAvatar, machineAvatar and unclaimedAvatar are the avatars of who name names. size is 20, 24, 28, 32,
// 36, 40, 64 or 88, and alone says that no name stands beside it. An agent's state is present, working, free or retired, and a
// machine's kind job, api_key or app. The unclaimed is an author no account holds, or, without a name, nobody at all.
export const personAvatar = (name, opts) => avatar("avatar-person", name, opts);
export const agentAvatar = (name, { state = "present", ...opts } = {}) => avatar(`avatar-agent avatar-agent-${state}`, name, { glyph: "bot", ...opts });
export const machineAvatar = (name, { kind = "job", ...opts } = {}) => avatar("avatar-machine", name, { glyph: machineGlyphs[kind] || machineGlyphs.app, ...opts });
export const unclaimedAvatar = (name, opts) => avatar("avatar-unclaimed", name || "Nobody", { glyph: name ? null : "user", ...opts });

// avatarStack is an Avatar stack: faces, one for each of those who work on what name says, people before agents. No name
// stands beside them, so each says whose it is: an avatar alone, or a principalFace. size is theirs, 24 or 28.
export const avatarStack = (name, faces, { size = 24, class: layoutClass } = {}) =>
  h("span", { class: `avatar-stack avatar-stack-${size}` + (layoutClass ? " " + layoutClass : ""), role: "group", "aria-label": name }, faces);

// principal is a Principal: face, an avatar of 20, then name; or name alone, where its layout sets the face apart
// (principalFace). It is a link where attrs hold an href, and answers the pointer where it is one or takes the focus.
export const principal = (face, name, { class: layoutClass, ...attrs } = {}) => h(attrs.href ? "a" : "span", {
  class: "principal" + (layoutClass ? " " + layoutClass : ""), ...attrs }, face, h("span", { class: "principal-name" }, name));

// principalFace is the face of a Principal apart from its name: a link where attrs hold an href.
export const principalFace = (face, attrs = {}) => h(attrs.href ? "a" : "span", { class: "principal-face", ...attrs }, face);

// asPrincipal makes a, a link that a rendered document already holds, a Principal: face, then name.
export function asPrincipal(a, face, name) {
  const drawn = principal(face, name);
  a.className = drawn.className;
  a.replaceChildren(...drawn.childNodes);
}

// agentPill is the Pill beside an agent's name that says that it is one, so that words nobody but an agent wrote are told
// apart.
export const agentPill = () => pill("Agent", { tone: "ai", glyph: "sparkles" });

// principalCard is a Principal card: face, an avatar of 40, name over username, and what it is, a person or an agent
// with isAgent; words say more of it, if there is more to say.
export const principalCard = (face, name, { username, isAgent, words, ...attrs }) => h("div", { class: "principal-card", role: "tooltip", ...attrs },
  h("div", { class: "principal-card-head" }, face,
    h("div", { class: "principal-card-names" }, h("span", { class: "principal-card-name" }, name), username ? h("span", { class: "principal-card-username" }, "@" + username) : null),
    isAgent ? pill("Agent", { tone: "ai" }) : pill("Person")),
  words ? h("p", { class: "principal-card-words" }, words) : null);

// agentCard is an Agent card, one of an organization's agents and what it is on: its avatar, its name, a link to its page,
// with what says how it stands (stands, a Pill), and what it is for (about). now is what it is on, a title, a link where
// it has an href, over a line on it, with ask, the link to what it waits for the viewer about; it is on an agent's ground,
// with dots that beat, while it is working. facts say more of it, each a name and its value, a list for names in code,
// and lacking, true where the value is what it can't work without. actions are what the viewer may do with it, which show
// while they point at the card or work in it.
export const agentCard = ({ avatar, name, href, stands, about, now, facts, actions = [], ...attrs }) => h("article", { class: "agent-card", "aria-label": name, ...attrs },
  h("header", { class: "agent-card-head" }, avatar, h("div", { class: "agent-card-text" },
    h("div", { class: "agent-card-line" }, h("h2", { class: "agent-card-name" }, h("a", { href, "data-nav": "" }, name)), h("span", { class: "agent-card-stands" }, stands)), about ? h("p", { class: "agent-card-about" }, about) : null)),
  h("div", { class: "agent-card-now" + (now.working ? " agent-card-now-ai" : "") },
    h("p", { class: "agent-card-title" }, h(now.href ? "a" : "span", now.href ? { href: now.href, "data-nav": "" } : {}, now.title), now.working ? [" ", h("span", { class: "agent-card-dots" }, answeringDots())] : null),
    h("p", { class: "agent-card-more" }, now.line), now.ask ? h("a", { class: "agent-card-ask", href: now.ask.href, "data-nav": "" }, icon("user"), now.ask.words) : null),
  h("dl", { class: "agent-card-facts" }, facts.map(([label, value, lacking]) => h("div", {}, h("dt", {}, label),
    Array.isArray(value) ? h("dd", { class: "agent-card-names" }, h("code", {}, value.join(", "))) : h("dd", lacking ? { class: "agent-card-lacking" } : {}, value)))),
  actions.length ? h("div", { class: "agent-card-actions" }, actions) : null);

// smallAgentCard is an Agent card, small, for an agent that is told of in a line: its avatar, its name, where it belongs
// (place), a line on it (about), and how it stands, a Pill. The whole of it leads to its page.
export const smallAgentCard = ({ avatar, name, place, about, stands, ...attrs }) => h("a", { class: "agent-card-small", "data-nav": "", ...attrs }, avatar,
  h("span", { class: "agent-card-small-text" }, h("span", { class: "agent-card-small-name" }, name, place ? [" ", h("code", {}, place)] : null), h("span", { class: "agent-card-small-about", title: about }, about)), stands);

// agentChips are Agent chips (agentChip), how an organization's agents stand, in a line that wraps; label names them, and end
// is what stands after them, such as the way to the others.
export const agentChips = (label, chips, end) => h("div", { class: "agent-chips", role: "group", "aria-label": label }, chips, end);
// agentChip is an Agent chip: an agent's avatar, its name and a few words on what it is on, a button that opens more of it
// (agentGlance).
export const agentChip = ({ avatar, name, words, ...attrs }) => h("button", { class: "agent-chip", type: "button", ...attrs }, avatar, h("span", { class: "agent-chip-name" }, name), " ", h("span", { class: "agent-chip-words" }, words));

// agentGlance is what an agent is on, up close, in the Popover of its chip: title, what it works on, over how it stands with
// what it may spend, spent and its track, what else it has (besides), and links to more.
export const agentGlance = ({ title, spent, track, besides, links }) => h("div", { class: "agent-glance" }, statusWord("ai", "sparkles", "Agent", { size: "s" }), h("p", { class: "agent-glance-title" }, title), spent ? h("p", { class: "agent-glance-spent" }, spent) : null, track,
  besides ? h("p", { class: "agent-glance-besides" }, besides) : null, h("p", { class: "agent-glance-links" }, links));
