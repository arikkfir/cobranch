// The lists of artifacts, an organization's (pages/org/artifacts.js) and a repository's (pages/repo/artifacts.js): the
// filters over one, which the page's address keeps, the artifacts that are left under them, and what the lists say of one:
// who reads it, who wrote it and where.

import { taskPage } from "./agent.js";
import { startChat } from "./agentchat.js";
import { formats, holdsWords, isMine, isPublic, kinds, listedOnly, privateAudience } from "./artifacts.js";
import { h } from "./dom.js";
import { whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { principalParts } from "./principal.js";
import { noMatch } from "./sentences/artifacts.js";
import { chooseSegment, link, secondaryButton, segmentedControl } from "./ui/actions.js";
import { emptyCard, emptyState, waysForward } from "./ui/containers.js";
import { clearSearch, searchField } from "./ui/forms.js";
import { menuButton, menuItem } from "./ui/overlay.js";
import { statusWord } from "./ui/status.js";

// audienceOf is who reads an artifact at most: everyone (public), the readers of the organization or of its repository,
// or only those it is shared with (private); for one the viewer may only list, listed. repository is the one it is attached
// to, as the viewer read it.
export const audienceOf = (a, repository) => (listedOnly(a) ? "listed" : isPublic(a, repository) ? "public" : a.audience);

// audienceWord is an artifact's widest audience, as audienceOf answers it, as a Status word.
const audiences = { public: ["neutral", "globe", "Public"], organization: ["neutral", "building-2", "Organization"], repository: ["neutral", "folder-git-2", "Repository"] };
export const audienceWord = (a, audience, attrs) => audience === "listed" ? statusWord("neutral", "lock", "Listed", { size: "s", title: "You may see that it exists, not open it", ...attrs })
  : statusWord(...(audiences[audience] || privateAudience(a)), { size: "s", ...attrs });

// formatOf is the format an artifact is written in, such as Markdown, as the tooltip of its kind says it.
export const formatOf = (a) => formats[a.mediaType] || a.mediaType || null;

// writerOf is who wrote an artifact, as principalParts names them: the agent, or the person; for one the viewer may only
// list, whose writer it doesn't say, its owner. It is null for one whose writer is gone.
export function writerOf(org, a, opts = {}) {
  const by = a.agent || a.createdBy || (listedOnly(a) ? a.owner : null);
  return by ? principalParts(by, { agent: !!a.agent, org, ...opts }) : null;
}

// taskOf is the task an artifact was written in, as a link to it, such as #16, whose tooltip names the branch it came
// from; or that branch alone, as an icon, as for a visitor, who can't open a task; null where it names neither.
export function taskOf(org, a, { visitor = false } = {}) {
  const on = a.branch ? "on branch " + a.branch : null;
  if (a.taskNumber && a.agent && !visitor) return link("#" + a.taskNumber, taskPage(org, { agent: a.agent, number: a.taskNumber }), { "data-nav": "", title: ["Written in task #" + a.taskNumber, on].filter(Boolean).join(", ") });
  return on ? icon("git-branch", "Written " + on) : null;
}

// changedAt is when an artifact last changed, as words says it, exactly under the pointer; null where it doesn't say.
export const changedAt = (a, words, attrs) => (a.updatedAt ? h("time", { datetime: a.updatedAt, title: whenExactly(a.updatedAt), ...attrs }, words(a.updatedAt)) : null);

// waysToArtifacts are the ways forward of a list with none, for a viewer who may ask an agent for one: a card for each of
// three things to ask for, which starts a chat with an agent (lib/agentchat.js). The words name repo, the repository that the
// list is of, if any.
export const waysToArtifacts = (repo = null) => waysForward(...[[kinds.document, "A document", "Write how a push travels from Git to a green check."], [kinds.report, "A report", "How long did branches wait in the queue this month, and why?"],
  [kinds.diagram, "A diagram", "Draw what happens between a merge and its delivery."]].map(([kind, title, words]) =>
  emptyState(kind.icon, title, "\u201c" + words + "\u201d", secondaryButton("Ask for it", { glyph: "sparkles", onclick: () => startChat(words + (repo ? " It belongs in repository " + repo.slug + "." : "")) }), { tone: kind.tone })));

// passes are the filters, by the parameter of the page's address that holds the value of each: whether an artifact, which
// audience reads, is one to show.
const passes = {
  kind: (a, value) => a.kind === value,
  by: (a) => !!a.agent,
  mine: (a) => isMine(a),
  repository: (a, value) => a.repository?.id === value,
  access: (a, value, audience) => audience === value,
  q: (a, value) => holdsWords(a, value),
};

// filteredArtifacts are artifacts under their filters, as a page's elements: a segment for each kind they are of and one for
// those by agents, menus, a search and actions; then those left, as draw draws them, or that none is. Each of menus is
// { name, label, any, choices }: the parameter its choice takes, what it chooses by, what it says without one, and its
// choices, { value, words, glyph }. audience answers who reads one. A choice, and the words searched, show at once, and the
// page's address keeps them: the words once their typing pauses, since a browser limits how often an address may change.
export function filteredArtifacts(artifacts, { audience, menus, actions, draw }) {
  const query = new URLSearchParams(location.search);
  // A filter without a value is none, and so is one whose value no control offers, since nothing would say that it filters.
  const offered = { kind: Object.keys(kinds), repository: [], mine: [], access: [], ...Object.fromEntries(menus.map(({ name, choices }) => [name, choices.map(({ value }) => value)])) };
  for (const name of Object.keys(passes)) if (!query.get(name) || (offered[name] && !offered[name].includes(query.get(name)))) query.delete(name);
  // By agents and a kind are one choice.
  if (query.has("by")) query.delete("kind");
  const left = h("div");
  const chosenIn = (menu) => menu.choices.find((c) => c.value === query.get(menu.name));
  const show = () => {
    const asked = [...query].filter(([name]) => passes[name]);
    const shown = artifacts.filter((a) => asked.every(([name, value]) => passes[name](a, value, audience(a))));
    const repository = menus.find((menu) => menu.name === "repository");
    left.replaceChildren(shown.length ? draw(shown) : emptyCard("search", "No artifact matches", noMatch({ kind: kinds[query.get("kind")]?.word.toLowerCase(), byAgents: query.has("by"), mine: query.has("mine"),
      repositoryName: repository && chosenIn(repository)?.words, audience: query.get("access"), words: query.get("q") || "" }), secondaryButton("Clear the filters", { onclick: clear })));
  };
  // change shows what is left under changes, a value or none for each parameter they name; keepQuery has the address of the
  // page, while it shows, say the filters; and choose does both.
  const change = (changes) => {
    for (const [name, value] of Object.entries(changes)) {
      if (value) query.set(name, value);
      else query.delete(name);
    }
    show();
  };
  let typing = 0;
  const keepQuery = () => {
    clearTimeout(typing);
    if (left.isConnected) history.replaceState(history.state, "", location.pathname + (query.size ? "?" + query : "") + location.hash);
  };
  const choose = (changes) => {
    change(changes);
    keepQuery();
  };

  const chosenKind = () => (query.has("by") ? "agents" : query.get("kind") || "");
  const segments = [{ value: "", words: "All", count: artifacts.length }, ...Object.entries(kinds).map(([value, kind]) => ({ value, words: kind.many, count: artifacts.filter((a) => a.kind === value).length })),
    { value: "agents", words: "By agents", count: artifacts.filter((a) => a.agent).length }].filter(({ value, count }) => !value || count || value === chosenKind());
  const kindControl = segmentedControl("Kind", segments, chosenKind(), (value) => choose(value === "agents" ? { kind: "", by: "agents" } : { kind: value, by: "" }));

  const buttons = menus.map((menu) => {
    const button = secondaryButton(menu.any, { menu: true });
    const say = () => {
      const chosen = chosenIn(menu), says = chosen ? chosen.words : menu.any;
      button.setAttribute("aria-label", menu.label + ": " + says);
      button.replaceChildren(...secondaryButton(says, { glyph: chosen?.glyph, menu: true }).childNodes);
    };
    say();
    return { say, el: menuButton(button, () => [{ value: "", words: menu.any }, ...menu.choices].map(({ value, words: option, glyph }) => menuItem(option, { glyph, checked: value === (chosenIn(menu)?.value || ""), onclick: () => {
      choose({ [menu.name]: value });
      say();
    } })), { name: menu.label }) };
  });
  const search = searchField("Find an artifact", (words) => {
    change({ q: words });
    clearTimeout(typing);
    typing = setTimeout(keepQuery, 250);
  }, { value: query.get("q") || "", class: "artifact-search" });
  const clear = () => {
    choose(Object.fromEntries(Object.keys(passes).map((name) => [name, ""])));
    chooseSegment(kindControl, "");
    buttons.forEach(({ say }) => say());
    clearSearch(search);
    search.querySelector("input").focus();
  };
  show();
  return [h("div", { class: "filters" }, h("div", { class: "artifact-kinds" }, kindControl), buttons.map(({ el }) => el), search, actions), left];
}
