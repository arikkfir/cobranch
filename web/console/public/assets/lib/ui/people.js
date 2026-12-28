// Who is behind a thing, as Figma's Components page draws them (ui/status-and-people.css): the avatar of a Person, an
// Agent, a Machine and the Unclaimed, an Avatar stack, a Principal and its Principal card. Every page draws them here, so a
// change to their markup is one change. They draw what they are given; lib/principal.js knows who is an agent, where
// their page is, and when a card opens.

import { h } from "../dom.js";
import { icon } from "../icons.js";
import { pill } from "./status.js";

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
// 36 or 40, and alone says that no name stands beside it. An agent's state is present, working or free, and a machine's
// kind job, api_key or app. The unclaimed is an author no account holds, or, without a name, nobody at all.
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
  a.className += " " + drawn.className;
  a.replaceChildren(...drawn.childNodes);
}

// agentPill is the Pill beside an agent's name that says that it is one, so that words nobody but an agent wrote are told
// apart. It is a link where attrs hold an href.
export const agentPill = (attrs) => pill("Agent", { tone: "ai", glyph: "sparkles", ...attrs });

// principalCard is a Principal card: face, an avatar of 40, name over username, and what it is, a person or an agent
// with isAgent; words say more of it, if there is more to say.
export const principalCard = (face, name, { username, isAgent, words, class: layoutClass, ...attrs }) => h("div", { class: "principal-card" + (layoutClass ? " " + layoutClass : ""), role: "tooltip", ...attrs },
  h("div", { class: "principal-card-head" }, face,
    h("div", { class: "principal-card-names" }, h("span", { class: "principal-card-name" }, name), username ? h("span", { class: "principal-card-username" }, "@" + username) : null),
    isAgent ? pill("Agent", { tone: "ai" }) : pill("Person")),
  words ? h("p", { class: "principal-card-words" }, words) : null);
