// Tests of who is behind a thing (lib/ui/people.js): the markup of the avatar of a Person, an Agent, a Machine and the
// Unclaimed in every size and state, of an Avatar stack, a Principal and its Principal card, and the name each gives to
// assistive technology. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { answeringDots } from "../public/assets/lib/ui/conversation.js";
import { agentAvatar, agentCard, agentChip, agentChips, agentGlance, agentPill, asPrincipal, avatarStack, initialsOf, machineAvatar, personAvatar, principal, principalCard, principalFace, smallAgentCard, unclaimedAvatar } from "../public/assets/lib/ui/people.js";
import { statusWord } from "../public/assets/lib/ui/status.js";

const glyph = (name) => icon(name).outerHTML;
const sizes = [20, 24, 28, 32, 36, 40, 64];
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
  ...["present", "working", "free", "retired"].map((state) => ({ name: "an agent that is " + state, drawn: agentAvatar("Builder", { state, size: 32, alone: true }),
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
  { name: "a person's card", drawn: principalCard(personAvatar("Noa Levi", { size: 40 }), "Noa Levi", { username: "noa", id: "card" }),
    markup: `<div class="principal-card" role="tooltip" id="card"><div class="principal-card-head"><span class="avatar avatar-40 avatar-person" data-initials="NL" aria-hidden="true"></span>` +
      `<div class="principal-card-names"><span class="principal-card-name">Noa Levi</span><span class="principal-card-username">@noa</span></div><span class="pill pill-neutral">Person</span></div></div>` },
  { name: "an agent's card, which says more of it", drawn: principalCard(null, "Builder", { isAgent: true, words: "An agent of Acme." }),
    markup: `<div class="principal-card" role="tooltip"><div class="principal-card-head"><div class="principal-card-names"><span class="principal-card-name">Builder</span></div><span class="pill pill-ai">Agent</span></div>` +
      `<p class="principal-card-words">An agent of Acme.</p></div>` },
  { name: "the card of an agent at work, which waits for the viewer too", drawn: agentCard({ avatar: "", name: "Builder", href: "/a", stands: "Working", about: "Builds", now: { title: "KF-1", line: "for 6 min", href: "/t", working: true, ask: { words: "Answer it", href: "/i" } },
    facts: [["Nothing waits", "1 done today"]], actions: ["Open"], "data-filter": "builder" }),
    markup: `<article class="agent-card" aria-label="Builder" data-filter="builder"><header class="agent-card-head"><div class="agent-card-text"><div class="agent-card-line"><h2 class="agent-card-name"><a href="/a" data-nav="">Builder</a></h2><span class="agent-card-stands">Working</span></div>` +
      `<p class="agent-card-about">Builds</p></div></header><div class="agent-card-now agent-card-now-ai"><p class="agent-card-title"><a href="/t" data-nav="">KF-1</a> <span class="agent-card-dots">${answeringDots().outerHTML}</span></p><p class="agent-card-more">for 6 min</p>` +
      `<a class="agent-card-ask" href="/i" data-nav="">${glyph("user")}Answer it</a></div><dl class="agent-card-facts"><div><dt>Nothing waits</dt><dd>1 done today</dd></div></dl><div class="agent-card-actions">Open</div></article>` },
  { name: "the card of an agent on nothing, which lacks a model and says nothing of what it is for", drawn: agentCard({ avatar: "", name: "Reader", href: "/a", stands: "Free", now: { title: "Nothing right now", line: "No task of late" }, facts: [["Runs on", "No model yet", true]] }),
    markup: `<article class="agent-card" aria-label="Reader"><header class="agent-card-head"><div class="agent-card-text"><div class="agent-card-line"><h2 class="agent-card-name"><a href="/a" data-nav="">Reader</a></h2><span class="agent-card-stands">Free</span></div></div></header>` +
      `<div class="agent-card-now"><p class="agent-card-title"><span>Nothing right now</span></p><p class="agent-card-more">No task of late</p></div><dl class="agent-card-facts"><div><dt>Runs on</dt><dd class="agent-card-lacking">No model yet</dd></div></dl></article>` },
  { name: "the card of a repository's agent, whose permissions are a list", drawn: agentCard({ avatar: "", name: "Reader", href: "/a", stands: "Free", now: { title: "Nothing right now", line: "No task of late" }, facts: [["May", ["repo.read", "messages.post"]]] }),
    markup: `<article class="agent-card" aria-label="Reader"><header class="agent-card-head"><div class="agent-card-text"><div class="agent-card-line"><h2 class="agent-card-name"><a href="/a" data-nav="">Reader</a></h2><span class="agent-card-stands">Free</span></div></div></header>` +
      `<div class="agent-card-now"><p class="agent-card-title"><span>Nothing right now</span></p><p class="agent-card-more">No task of late</p></div><dl class="agent-card-facts"><div><dt>May</dt><dd class="agent-card-names"><code>repo.read, messages.post</code></dd></div></dl></article>` },
  { name: "an agent's small card", drawn: smallAgentCard({ avatar: "", name: "Links", place: "docs", about: "Reads every page", stands: "Free", href: "/a" }),
    markup: `<a class="agent-card-small" data-nav="" href="/a"><span class="agent-card-small-text"><span class="agent-card-small-name">Links <code>docs</code></span><span class="agent-card-small-about" title="Reads every page">Reads every page</span></span>Free</a>` },
  { name: "Agent chips, and the way to the others", drawn: agentChips("7 agents", [agentChip({ avatar: "", name: "Builder", words: "on KF-1", "data-key": "b" })], h("a", { href: "/agents" }, "6 more")),
    markup: `<div class="agent-chips" role="group" aria-label="7 agents"><button class="agent-chip" type="button" data-key="b"><span class="agent-chip-name">Builder</span> <span class="agent-chip-words">on KF-1</span></button><a href="/agents">6 more</a></div>` },
  { name: "an agent at a glance, with what it spent", drawn: agentGlance({ title: "KF-1", spent: "$1.00 spent, with no cap", track: h("i"), besides: "It holds one issue.", links: [h("a", { href: "/t" }, "Watch it work")] }),
    markup: `<div class="agent-glance">${statusWord("ai", "sparkles", "Agent", { size: "s" }).outerHTML}<p class="agent-glance-title">KF-1</p><p class="agent-glance-spent">$1.00 spent, with no cap</p><i></i>` +
      `<p class="agent-glance-besides">It holds one issue.</p><p class="agent-glance-links"><a href="/t">Watch it work</a></p></div>` },
  { name: "an agent at a glance, on nothing", drawn: agentGlance({ title: "Nothing right now", spent: null, track: null, besides: "", links: [] }),
    markup: `<div class="agent-glance">${statusWord("ai", "sparkles", "Agent", { size: "s" }).outerHTML}<p class="agent-glance-title">Nothing right now</p><p class="agent-glance-links"></p></div>` },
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
  assert.equal(a.outerHTML, `<a class="principal" href="/@noa">${noa}<span class="principal-name">Noa Levi</span></a>`);
});
