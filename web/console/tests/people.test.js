// Tests of who is behind a thing (lib/ui/people.js): the markup of the avatar of a Person, an Agent, a Machine and the
// Unclaimed in every size and state, of an Avatar stack, a Principal and its Principal card, and the name each gives to
// assistive technology. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { agentAvatar, agentPill, asPrincipal, avatarStack, initialsOf, machineAvatar, personAvatar, principal, principalCard, principalFace, unclaimedAvatar } from "../public/assets/lib/ui/people.js";

const glyph = (name) => icon(name).outerHTML;
const sizes = [20, 24, 28, 32, 36, 40];
const noa = `<span class="avatar avatar-20 avatar-person" data-initials="NL" aria-hidden="true"></span>`;

for (const { name, of, want } of [
  { name: "a first and a last name", of: "Noa Levi", want: "NL" },
  { name: "the names between them are left out", of: "Ana Maria de la Cruz", want: "AC" },
  { name: "one name", of: "dana", want: "D" },
  { name: "an email", of: "dana@example.com", want: "D" },
  { name: "a letter past ASCII", of: "Élodie Øst", want: "ÉØ" },
  { name: "marks around the names", of: "(Noa) -  Levi", want: "NL" },
  { name: "a digit", of: "404 Bot", want: "4B" },
  { name: "no letter", of: "—", want: "" },
  { name: "no name", of: "", want: "" },
]) {
  test("initialsOf: " + name, () => assert.equal(initialsOf(of), want));
}

for (const { name, drawn, markup } of [
  { name: "a person, whose name stands beside them", drawn: personAvatar("Noa Levi"), markup: noa },
  ...sizes.map((size) => ({ name: "a person at " + size, drawn: personAvatar("Noa Levi", { size }), markup: `<span class="avatar avatar-${size} avatar-person" data-initials="NL" aria-hidden="true"></span>` })),
  { name: "a person who stands alone says who they are", drawn: personAvatar("Noa Levi", { size: 24, alone: true, class: "row-face" }),
    markup: `<span class="avatar avatar-24 avatar-person row-face" data-initials="NL" role="img" aria-label="Noa Levi" title="Noa Levi"></span>` },
  { name: "a person whose name has no letter", drawn: personAvatar("—"), markup: `<span class="avatar avatar-20 avatar-person" aria-hidden="true">${glyph("user")}</span>` },
  { name: "an agent", drawn: agentAvatar("Builder"), markup: `<span class="avatar avatar-20 avatar-agent avatar-agent-present" aria-hidden="true">${glyph("bot")}</span>` },
  ...["present", "working", "free"].map((state) => ({ name: "an agent that is " + state, drawn: agentAvatar("Builder", { state, size: 32, alone: true }),
    markup: `<span class="avatar avatar-32 avatar-agent avatar-agent-${state}" role="img" aria-label="Builder" title="Builder">${glyph("bot")}</span>` })),
  ...[["job", "cog"], ["api_key", "key-round"], ["app", "server"], ["workload", "server"]].map(([kind, drawnGlyph]) => ({ name: "a machine of kind " + kind, drawn: machineAvatar("ci/test", { kind }),
    markup: `<span class="avatar avatar-20 avatar-machine" aria-hidden="true">${glyph(drawnGlyph)}</span>` })),
  { name: "an author no account holds", drawn: unclaimedAvatar("Dana Mor", { size: 24 }), markup: `<span class="avatar avatar-24 avatar-unclaimed" data-initials="DM" aria-hidden="true"></span>` },
  { name: "nobody, who stands alone", drawn: unclaimedAvatar(null, { alone: true }), markup: `<span class="avatar avatar-20 avatar-unclaimed" role="img" aria-label="Nobody" title="Nobody">${glyph("user")}</span>` },
  ...[24, 28].map((size) => ({ name: "a stack of " + size, drawn: avatarStack("Who works on it", [personAvatar("Noa Levi", { size, alone: true }), agentAvatar("Builder", { size, alone: true })], { size }),
    markup: `<span class="avatar-stack avatar-stack-${size}" role="group" aria-label="Who works on it"><span class="avatar avatar-${size} avatar-person" data-initials="NL" role="img" aria-label="Noa Levi" title="Noa Levi"></span>` +
      `<span class="avatar avatar-${size} avatar-agent avatar-agent-present" role="img" aria-label="Builder" title="Builder">${glyph("bot")}</span></span>` })),
  { name: "a Principal with a page is a link", drawn: principal(personAvatar("Noa Levi"), "Noa Levi", { href: "/@noa", "data-nav": "" }),
    markup: `<a class="principal" href="/@noa" data-nav="">${noa}<span class="principal-name">Noa Levi</span></a>` },
  { name: "a Principal without a page, which takes the focus to open its card", drawn: principal(personAvatar("Noa Levi"), "Noa Levi", { tabindex: "0", class: "event-who" }),
    markup: `<span class="principal event-who" tabindex="0">${noa}<span class="principal-name">Noa Levi</span></span>` },
  { name: "a Principal's name, apart from its face", drawn: principal(null, "Noa Levi", { href: "/@noa" }), markup: `<a class="principal" href="/@noa"><span class="principal-name">Noa Levi</span></a>` },
  { name: "a Principal's face, apart from its name", drawn: principalFace(personAvatar("Noa Levi"), { href: "/@noa", "aria-label": "Noa Levi" }), markup: `<a class="principal-face" href="/@noa" aria-label="Noa Levi">${noa}</a>` },
  { name: "a Principal's face without a page", drawn: principalFace(personAvatar("Noa Levi"), { role: "img", "aria-label": "Noa Levi" }), markup: `<span class="principal-face" role="img" aria-label="Noa Levi">${noa}</span>` },
  { name: "an agent's Pill", drawn: agentPill(), markup: `<span class="pill pill-ai">${glyph("sparkles")}Agent</span>` },
  { name: "an agent's Pill that leads to its task", drawn: agentPill({ href: "/tasks/4", title: "Working task #4" }), markup: `<a class="pill pill-ai" href="/tasks/4" title="Working task #4">${glyph("sparkles")}Agent</a>` },
  { name: "a person's card", drawn: principalCard(personAvatar("Noa Levi", { size: 40 }), "Noa Levi", { username: "noa", id: "card", class: "app-popover" }),
    markup: `<div class="principal-card app-popover" role="tooltip" id="card"><div class="principal-card-head"><span class="avatar avatar-40 avatar-person" data-initials="NL" aria-hidden="true"></span>` +
      `<div class="principal-card-names"><span class="principal-card-name">Noa Levi</span><span class="principal-card-username">@noa</span></div><span class="pill pill-neutral">Person</span></div></div>` },
  { name: "an agent's card, which says more of it", drawn: principalCard(null, "Builder", { isAgent: true, words: "An agent of Acme." }),
    markup: `<div class="principal-card" role="tooltip"><div class="principal-card-head"><div class="principal-card-names"><span class="principal-card-name">Builder</span></div><span class="pill pill-ai">Agent</span></div>` +
      `<p class="principal-card-words">An agent of Acme.</p></div>` },
]) {
  test(name, () => assert.equal(drawn.outerHTML, markup));
}

// A page reads a line's words back for its tooltip, and a person copies them: no avatar adds a letter to them.
for (const { name, drawn, words } of [
  { name: "a person", drawn: principal(personAvatar("Noa Levi"), "Noa Levi"), words: "Noa Levi" },
  { name: "an agent", drawn: principal(agentAvatar("Builder"), "Builder"), words: "Builder" },
  { name: "a machine", drawn: principal(machineAvatar("ci/test"), "ci/test"), words: "ci/test" },
  { name: "an author no account holds", drawn: principal(unclaimedAvatar("Dana Mor"), "Dana Mor"), words: "Dana Mor" },
  { name: "a stack, which names nobody in words", drawn: avatarStack("Who works on it", [personAvatar("Noa Levi", { alone: true })]), words: "" },
]) {
  test("the text of " + name + " is the name alone", () => assert.equal(drawn.textContent, words));
}

test("a link that a document holds becomes a Principal, and stays the link", () => {
  const a = h("a", { class: "mention", href: "/@noa" }, "@noa");
  asPrincipal(a, personAvatar("Noa Levi"), "Noa Levi");
  assert.equal(a.outerHTML, `<a class="mention principal" href="/@noa">${noa}<span class="principal-name">Noa Levi</span></a>`);
});
