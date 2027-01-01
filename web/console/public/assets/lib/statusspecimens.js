// The family Status and people on /help/components (pages/help.js): each builder of lib/ui/status.js and
// lib/ui/people.js in each state that Figma's Components page draws, under Figma's names, sections and words, so that the
// two are held side by side. A state that a page needs and Figma lacks is drawn there first, then here.

import { annotationStatuses } from "./annotations.js";
import { branchStatuses } from "./branchdata.js";
import { h } from "./dom.js";
import { reviewStates } from "./reviews.js";
import { grid, section, states } from "./specimens.js";
import { branchStatusIcon, branchStatusOf, issueStatuses, issueStatusIcon } from "./statusicons.js";
import { aiButton, ghostButton, link, secondaryButton } from "./ui/actions.js";
import { shareMeter } from "./ui/data.js";
import { popover } from "./ui/overlay.js";
import { agentAvatar, agentCard, agentChip, agentChips, agentGlance, avatarStack, machineAvatar, personAvatar, principal, principalCard, principalFace, smallAgentCard, unclaimedAvatar } from "./ui/people.js";
import { codeChip, key, pill, statusDisc, statusIcon, statusWord } from "./ui/status.js";

// tones are the tones of the status language, by the names Figma gives them.
const tones = { Neutral: "neutral", Info: "info", Success: "success", Warning: "warning", Danger: "danger", AI: "ai" };
const wordTones = { ...tones, Merged: "merged" };
const pillTones = { ...tones, Quiet: "quiet", Merged: "merged", Orange: "orange", Teal: "teal", Pink: "pink" };
// opened are the attributes of a specimen that opens something, at rest or in the state it holds.
const opened = (state) => ({ href: "#", "data-held": state });
const row = (...specimens) => h("div", { class: "specimens-row" }, specimens);

// statusSpecimens are the family's sections on the page.
export const statusSpecimens = () => [labels(), status(), people()];

const labels = () => section("Labels", "Words that say what a thing is, or how it stands. A Pill is a status or a label: colour, and always the word. AI is for agents only, and Merged, which is final, is ink. One that leads somewhere underlines its word under the pointer. A Code chip is the name of a branch, a file, a commit or a key, and a Key is a keyboard shortcut.",
  [["Pill", "pill()"], ["Code chip", "codeChip()"], ["Key", "key()"]],
  () => [grid(["Pill", ...Object.keys(pillTones)], [["Default", {}], ["With an icon", { glyph: "circle" }], ["Hover", opened("hover")], ["Focus", opened("focus")]]
    .map(([state, attrs]) => [state, ...Object.values(pillTones).map((tone) => pill("Pill", { tone, ...attrs }))])),
  grid(["Code chip", "Key"], [[codeChip("code"), key("⌘K")]])]);

const status = () => section("Status", "A status is an icon, a word and a colour together. A Status word says how a thing stands in a row, a list or a line of facts; where the row's Status disc has the icon, the word stands alone. A Status icon says how an issue or a branch stands before its name, and its word shows under the pointer: an issue's status has an icon of its own, and a branch's is the colour of its branch icon. In amber, too faint to stand alone, the word stands beside it. A Status disc is the status of a row's subject, whose words say it.",
  [["Status word", "statusWord()"], ["Status icon", "statusIcon()"], ["Status disc", "statusDisc()"]],
  () => [grid(["Status word", "M", "Hover", "Focus", "S", "Hover", "Focus", "Beside its disc"], Object.entries(wordTones).map(([name, tone]) =>
    [name, ...["m", "s"].flatMap((size) => [{}, opened("hover"), opened("focus")].map((attrs) => statusWord(tone, "circle", "Status", { size, ...attrs }))), statusWord(tone, null, "Status")])),
  grid(["Status icon", "16", "14", "Status disc", "24", "28", "32", "40", "64"], Object.entries(wordTones).map(([name, tone]) => [name, ...[16, 14].map((size) => statusIcon(tone, "circle", "In review", { size })),
    name, ...[24, 28, 32, 40, 64].map((size) => statusDisc(tone, "circle", { size }))])),
  grid(["Set", "Statuses"], [...[["Branch", branchStatuses], ["Annotation", annotationStatuses], ["Review", reviewStates]].map(([name, set]) =>
    [name, row(...Object.values(set).map((s) => pill(s.word, { tone: s.tone, glyph: s.icon })))]),
  ["Issue, before its key", row(...Object.values(issueStatuses).map((s, n) => h("a", { class: "branch-link", href: "#" }, issueStatusIcon(s), "ACME-" + (42 + n))))],
  ["Branch, before its name", row(...["merged", "ready", "blocked", "processing", "empty"].map((stands, n) =>
    h("a", { class: "branch-link", href: "#" }, branchStatusIcon(branchStatusOf({ name: "feature/push-worker", status: stands })), "#" + (398 + n))))]])]);

// faces are an avatar's specimens at each of its sizes, as build draws one.
const faces = (name, build) => [name, ...[20, 24, 28, 32, 36, 40, 64, 88].map((size) => build({ size, alone: true }))];
// stack is a stack of two people and two agents, each of whom draw draws, saying who they are, as an avatar alone or as
// a link to their page.
const stack = (size, draw) => avatarStack("Who works on it", [[personAvatar, "Arik Kfir"], [personAvatar, "Noa Levi"], [agentAvatar, "Builder"], [agentAvatar, "Reviewer"]].map(([avatar, name]) => draw(avatar, name, size)), { size });
const alone = (avatar, name, size) => avatar(name, { size, alone: true });
const linked = (avatar, name, size) => principalFace(avatar(name, { size }), { href: "#", "aria-label": name });

// agent is Builder's Agent card, at work, held as attrs say, and others are those of agents that stand another way, as says
// overrides it.
const agent = (says = {}, attrs = {}) => agentCard({ avatar: agentAvatar("Builder", { size: 40, state: "working" }), name: "Builder", href: "#", about: "Works issues to Delivered", stands: pill("Working", { tone: "ai" }),
  now: { title: "Fix ci/test on #424", line: "KF-65 \u00b7 cobranch \u00b7 for 6 min", href: "#", working: true, ask: { words: "Read its plan for KF-61", href: "#" } },
  facts: [["Holds 5 issues", "1 done today"], ["This month", "$28.10 over 24 tasks"], ["Runs on", h("code", {}, "claude-opus")]],
  actions: [aiButton("Give it work", { size: "m", glyph: "sparkles" }), secondaryButton("Open", { size: "m", href: "#", "aria-label": "Open Builder" })], ...says, ...attrs });
const free = (name) => agentAvatar(name, { size: 40, state: "free" });
const agentStates = () => [["Working", agent()], ["Working, hover", agent({}, { "data-held": "hover" })],
  ["Needs you", agent({ avatar: free("Tester"), name: "Tester", about: "Writes the test a bug lacked", stands: pill("Needs you", { tone: "warning" }), now: { title: "KF-71 Cut the cost of a push", line: "It asked a question, and waits for the answer", href: "#", ask: { words: "Answer it on KF-71", href: "#" } } })],
  ["Asleep", agent({ avatar: free("Planner"), name: "Planner", about: "Leads epics", stands: pill("Asleep", { glyph: "moon" }), now: { title: "Leads KF-60", line: "Rotate every key \u00b7 2 of 5 issues done", href: "#" } })],
  ["Free, without a model", agent({ avatar: free("Researcher"), name: "Researcher", about: "Reads, compares and reports", stands: pill("Free"), now: { title: "Nothing right now", line: "Last: How other forges draw a merge queue" },
    facts: [["Nothing waits", "1 done today"], ["This month", "$2.60 over 1 task"], ["Runs on", "No model yet", true]] })],
  ["A repository\u2019s, with what its file gives it", agent({ avatar: free("site-checker"), name: "site-checker", about: "Checks the site\u2019s pages and links", stands: pill("Free"), now: { title: "Nothing right now", line: "Last: Run 31 of ai/site at 4be1c2a" },
    facts: [["Runs on", h("code", {}, "claude-haiku")], ["Image", "The installation\u2019s"], ["Receives", ["SITE_TOKEN"]], ["May", ["repo.read", "annotations.write", "messages.post", "checks.write"]], ["Declared at", link(h("code", {}, "line 14 of /cobranch.yaml"), "#")]] })]].map(([name, el]) => [name, h("div", { class: "specimens-agent" }, el)]);
const small = (attrs) => smallAgentCard({ avatar: agentAvatar("Release notes", { size: 32, state: "free" }), name: "Release notes", place: "cobranch", about: "claude-haiku \u00b7 Writes the notes of each merge into main", stands: pill("Free"), href: "#", ...attrs });
const smallStates = () => [["Small", small()], ["Small, hover", small({ "data-held": "hover" })],
  ["Small, retired", small({ avatar: agentAvatar("Changelog", { size: 32, state: "retired" }), name: "Changelog", place: "website", about: "Its file no longer declares it, so only its history is left", stands: pill("Retired") })]].map(([name, el]) => [name, h("div", { class: "specimens-agent-small" }, el)]);

// chips are the Agent chips of an organization's agents, held as attrs say, and glance what the first one opens.
const chips = (attrs) => agentChips("4 agents", [["Builder", "working", "on KF-65"], ["Reviewer", "working", "reads #423"], ["Planner", "free", "asleep, leads KF-60"], ["Researcher", "free", "free"]]
  .map(([name, state, words], i) => agentChip({ avatar: agentAvatar(name, { size: 28, state }), name, words, ...(i ? {} : attrs) })), ghostButton("3 more", { size: "l", href: "#" }));
const glance = () => popover("Builder", agentGlance({ title: "Show what a run cost on its page", spent: "$6.90 of the $50.00 it may spend", track: shareMeter("Spent of its cap", 0.14, null, { tone: "ai", fill: true }), besides: "It holds four issues. Its plan waits for a yes, on KF-61.",
  links: [link("Watch it work", "#"), link("Its page", "#")] }));

const people = () => section("People and agents", "A person is a circle with their initials, or with a person's icon when their name holds no letter, and an agent a rounded square, always violet: one at work right now has a ring that pulses, one that is free, with nothing to do or asleep, is pale, and one that is retired is grey. A machine is a rounded square in grey, with the icon of what it is. Nobody with an account is a dashed circle: a commit's author whose email no user has claimed, or the nobody that an issue still waits for. A Principal is a person or an agent wherever a page names one: it leads to its page, and opens its Principal card under the pointer or with the focus. A machine, and an author no account holds, do neither. An Agent card is one agent on a page of them: how it stands, what it is on, what waits for you because of it, and what its month came to, and for a repository\u2019s, what its file gives it. What you may do with it shows under the pointer, or with the focus. A small one is a repository\u2019s agent among the organization\u2019s, or a retired one, in a line. An Agent chip is one agent among those of a page about more than agents: its name and a few words on what it is on, and a press opens that up close, with what it may spend and what else it holds.",
  [["Person", "personAvatar()"], ["Agent", "agentAvatar()"], ["Machine", "machineAvatar()"], ["Unclaimed", "unclaimedAvatar()"], ["Avatar stack", "avatarStack()"],
    ["Principal", "principal() principalFace()"], ["Principal card", "principalCard()"], ["Agent card", "agentCard() smallAgentCard()"], ["Agent chip", "agentChips() agentChip() agentGlance()"]],
  () => [grid(["Avatar", "20", "24", "28", "32", "36", "40", "64", "88"], [faces("Person", (opts) => personAvatar("Arik Kfir", opts)), faces("Person, without a letter", (opts) => personAvatar("—", opts)),
    ...["Present", "Working", "Free", "Retired"].map((state) => faces("Agent, " + state.toLowerCase(), (opts) => agentAvatar("Builder", { state: state.toLowerCase(), ...opts }))),
    ...[["job", "Machine, a job"], ["api_key", "Machine, an API key"], ["app", "Machine, an app"]].map(([kind, name]) => faces(name, (opts) => machineAvatar(name, { kind, ...opts }))),
    faces("Unclaimed, an author", (opts) => unclaimedAvatar("Arik Kfir", opts)), faces("Unclaimed, nobody", (opts) => unclaimedAvatar(null, opts))]),
  grid(["Avatar stack", "Avatars", "Links"], [["24", stack(24, alone), stack(24, linked)], ["28", stack(28, alone), stack(28, linked)]]),
  grid(["Principal", "Default", "Hover", "Focus"], [["Person", () => personAvatar("Noa Levi"), "Noa Levi"], ["Agent", () => agentAvatar("Builder"), "Builder"]].map(([kind, face, name]) =>
    [kind, ...[null, "hover", "focus"].map((state) => principal(face(), name, opened(state)))])
    .concat([["Machine", principal(machineAvatar("ci/test"), "ci/test"), null, null], ["Unclaimed", principal(unclaimedAvatar("Dana Mor"), "Dana Mor"), null, null]])),
  row(principalCard(personAvatar("Noa Levi", { size: 40 }), "Noa Levi", { username: "noa" }),
    principalCard(agentAvatar("Builder", { size: 40 }), "Builder", { username: "builder", isAgent: true, words: "An agent of Acme. Writes code and ships branches." })),
  states(...agentStates(), ...smallStates(), ["Chips", chips()], ["Chips, hover", chips({ "data-held": "hover" })], ["Chips, one open", chips({ "aria-expanded": "true" })], ["What a chip opens", glance()])]);
