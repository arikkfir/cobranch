// The family Status and people on /help/components (pages/help.js): each builder of lib/ui/status.js and
// lib/ui/people.js in each state that Figma's Components page draws, under Figma's names, sections and words, so that the
// two are held side by side. A state that a page needs and Figma lacks is drawn there first, then here.

import { annotationStatuses } from "./annotations.js";
import { branchStatuses } from "./branchdata.js";
import { h } from "./dom.js";
import { reviewStates } from "./reviews.js";
import { branchStatusIcon, branchStatusOf, issueStatuses, issueStatusIcon } from "./statusicons.js";
import { agentAvatar, avatarStack, machineAvatar, personAvatar, principal, principalCard, principalFace, unclaimedAvatar } from "./ui/people.js";
import { codeChip, key, pill, statusDisc, statusIcon, statusWord } from "./ui/status.js";

// tones are the tones of the status language, by the names Figma gives them.
const tones = { Neutral: "neutral", Info: "info", Success: "success", Warning: "warning", Danger: "danger", AI: "ai" };
const wordTones = { ...tones, Merged: "merged" };
const pillTones = { ...tones, Quiet: "quiet", Merged: "merged" };
// opened are the attributes of a specimen that opens something, at rest or in the state it holds.
const opened = (state) => ({ href: "#", "data-held": state });
const row = (...specimens) => h("div", { class: "specimens-row" }, specimens);

// statusSpecimens are the family's sections on the page, each as section(title, says, names, ...specimens) lays one out,
// with grids of specimens under column headings, as grid(heads, rows) draws one.
export const statusSpecimens = (section, grid) => [labels(section, grid), status(section, grid), people(section, grid)];

const labels = (section, grid) => section("Labels", "Words that say what a thing is, or how it stands. A Pill is a status or a label: colour, and always the word. AI is for agents only, and Merged, which is final, is ink. One that leads somewhere underlines its word under the pointer. A Code chip is the name of a branch, a file, a commit or a key, and a Key is a keyboard shortcut.",
  [["Pill", "pill()"], ["Code chip", "codeChip()"], ["Key", "key()"]],
  grid(["Pill", ...Object.keys(pillTones)], [["Default", {}], ["With an icon", { glyph: "circle" }], ["Hover", opened("hover")], ["Focus", opened("focus")]]
    .map(([state, attrs]) => [state, ...Object.values(pillTones).map((tone) => pill("Pill", { tone, ...attrs }))])),
  grid(["Code chip", "Key"], [[codeChip("code"), key("⌘K")]]));

const status = (section, grid) => section("Status", "A status is an icon, a word and a colour together. A Status word says how a thing stands in a row, a list or a line of facts; where the row's Status disc has the icon, the word stands alone. A Status icon says how an issue or a branch stands before its name, and its word shows under the pointer: an issue's status has an icon of its own, and a branch's is the colour of its branch icon. In amber, too faint to stand alone, the word stands beside it. A Status disc is the status of a row's subject, whose words say it.",
  [["Status word", "statusWord()"], ["Status icon", "statusIcon()"], ["Status disc", "statusDisc()"]],
  grid(["Status word", "M", "Hover", "Focus", "S", "Hover", "Focus", "Beside its disc"], Object.entries(wordTones).map(([name, tone]) =>
    [name, ...["m", "s"].flatMap((size) => [{}, opened("hover"), opened("focus")].map((attrs) => statusWord(tone, "circle", "Status", { size, ...attrs }))), statusWord(tone, null, "Status")])),
  grid(["Status icon", "16", "14", "Status disc", "24", "32", "40"], Object.entries(wordTones).map(([name, tone]) => [name, ...[16, 14].map((size) => statusIcon(tone, "circle", "In review", { size })),
    ...(tone === "merged" ? [null, null, null, null] : [name, ...[24, 32, 40].map((size) => statusDisc(tone, "circle", { size }))])])),
  grid(["Set", "Statuses"], [...[["Branch", branchStatuses], ["Annotation", annotationStatuses], ["Review", reviewStates]].map(([name, set]) =>
    [name, row(...Object.values(set).map((s) => pill(s.word, { tone: s.tone, glyph: s.icon })))]),
  ["Issue, before its key", row(...Object.values(issueStatuses).map((s, n) => h("a", { class: "branch-link", href: "#" }, issueStatusIcon(s), "ACME-" + (42 + n))))],
  ["Branch, before its name", row(...["merged", "ready", "blocked", "processing", "empty"].map((stands, n) =>
    h("a", { class: "branch-link", href: "#" }, branchStatusIcon(branchStatusOf({ name: "feature/push-worker", status: stands })), "#" + (398 + n))))]]));

// faces are an avatar's specimens at each of its sizes, as build draws one.
const faces = (name, build) => [name, ...[20, 24, 28, 32, 36, 40].map((size) => build({ size, alone: true }))];
// stack is a stack of two people and two agents, each of whom draw draws, saying who they are, as an avatar alone or as
// a link to their page.
const stack = (size, draw) => avatarStack("Who works on it", [[personAvatar, "Arik Kfir"], [personAvatar, "Noa Levi"], [agentAvatar, "Builder"], [agentAvatar, "Reviewer"]].map(([avatar, name]) => draw(avatar, name, size)), { size });
const alone = (avatar, name, size) => avatar(name, { size, alone: true });
const linked = (avatar, name, size) => principalFace(avatar(name, { size }), { href: "#", "aria-label": name });

const people = (section, grid) => section("People and agents", "A person is a circle with their initials, or with a person's icon when their name holds no letter, and an agent a rounded square, always violet: one at work right now has a ring that pulses, and one that is free, with nothing to do or asleep, is pale. A machine is a rounded square in grey, with the icon of what it is. Nobody with an account is a dashed circle: a commit's author whose email no user has claimed, or the nobody that an issue still waits for. A Principal is a person or an agent wherever a page names one: it leads to its page, and opens its Principal card under the pointer or with the focus. A machine, and an author no account holds, do neither.",
  [["Person", "personAvatar()"], ["Agent", "agentAvatar()"], ["Machine", "machineAvatar()"], ["Unclaimed", "unclaimedAvatar()"], ["Avatar stack", "avatarStack()"],
    ["Principal", "principal() principalFace()"], ["Principal card", "principalCard()"]],
  grid(["Avatar", "20", "24", "28", "32", "36", "40"], [faces("Person", (opts) => personAvatar("Arik Kfir", opts)), faces("Person, without a letter", (opts) => personAvatar("—", opts)),
    ...["Present", "Working", "Free"].map((state) => faces("Agent, " + state.toLowerCase(), (opts) => agentAvatar("Builder", { state: state.toLowerCase(), ...opts }))),
    ...[["job", "Machine, a job"], ["api_key", "Machine, an API key"], ["app", "Machine, an app"]].map(([kind, name]) => faces(name, (opts) => machineAvatar(name, { kind, ...opts }))),
    faces("Unclaimed, an author", (opts) => unclaimedAvatar("Arik Kfir", opts)), faces("Unclaimed, nobody", (opts) => unclaimedAvatar(null, opts))]),
  grid(["Avatar stack", "Avatars", "Links"], [["24", stack(24, alone), stack(24, linked)], ["28", stack(28, alone), stack(28, linked)]]),
  grid(["Principal", "Default", "Hover", "Focus"], [["Person", () => personAvatar("Noa Levi"), "Noa Levi"], ["Agent", () => agentAvatar("Builder"), "Builder"]].map(([kind, face, name]) =>
    [kind, ...[null, "hover", "focus"].map((state) => principal(face(), name, opened(state)))])
    .concat([["Machine", principal(machineAvatar("ci/test"), "ci/test"), null, null], ["Unclaimed", principal(unclaimedAvatar("Dana Mor"), "Dana Mor"), null, null]])),
  row(principalCard(personAvatar("Noa Levi", { size: 40 }), "Noa Levi", { username: "noa" }),
    principalCard(agentAvatar("Builder", { size: 40 }), "Builder", { username: "builder", isAgent: true, words: "An agent of Acme. Writes code and ships branches." })));
