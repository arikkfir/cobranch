// The family Status and people on /help/components (pages/help.js): each builder of lib/ui/status.js in each state
// that Figma's Components page draws, under Figma's names, sections and words, so that the two are held side by side. A
// state that a page needs and Figma lacks is drawn there first, then here.

import { annotationStatuses } from "./annotations.js";
import { branchStatuses } from "./branchdata.js";
import { h } from "./dom.js";
import { reviewStates } from "./reviews.js";
import { branchStatusIcon, branchStatusOf, issueStatuses, issueStatusIcon } from "./statusicons.js";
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
export const statusSpecimens = (section, grid) => [labels(section, grid), status(section, grid)];

const labels = (section, grid) => section("Labels", "Words that say what a thing is, or how it stands. A Pill is a status or a label: colour, and always the word. AI is for agents only, and Merged, which is final, is ink. One that leads somewhere underlines its word under the pointer. A Code chip is the name of a branch, a file, a commit or a key, and a Key is a keyboard shortcut.",
  [["Pill", "pill()"], ["Code chip", "codeChip()"], ["Key", "key()"]],
  grid(["Pill", ...Object.keys(pillTones)], [["Default", {}], ["With an icon", { glyph: "circle" }], ["Hover", opened("hover")], ["Focus", opened("focus")]]
    .map(([state, attrs]) => [state, ...Object.values(pillTones).map((tone) => pill("Pill", { tone, ...attrs }))])),
  grid(["Code chip", "Key"], [[codeChip("code"), key("⌘K")]]));

const status = (section, grid) => section("Status", "A status is an icon, a word and a colour together. A Status word says how a thing stands in a row, a list or a line of facts. A Status icon says how an issue or a branch stands before its name, and its word shows under the pointer: an issue's status has an icon of its own, and a branch's is the colour of its branch icon. In amber, too faint to stand alone, the word stands beside it. A Status disc is the status of a row's subject, whose words say it.",
  [["Status word", "statusWord()"], ["Status icon", "statusIcon()"], ["Status disc", "statusDisc()"]],
  grid(["Status word", "M", "Hover", "Focus", "S", "Hover", "Focus"], Object.entries(wordTones).map(([name, tone]) =>
    [name, ...["m", "s"].flatMap((size) => [{}, opened("hover"), opened("focus")].map((attrs) => statusWord(tone, "circle", "Status", { size, ...attrs })))])),
  grid(["Status icon", "16", "14", "Status disc", "24", "32", "40"], Object.entries(wordTones).map(([name, tone]) => [name, ...[16, 14].map((size) => statusIcon(tone, "circle", "In review", { size })),
    ...(tone === "merged" ? [null, null, null, null] : [name, ...[24, 32, 40].map((size) => statusDisc(tone, "circle", { size }))])])),
  grid(["Set", "Statuses"], [...[["Branch", branchStatuses], ["Annotation", annotationStatuses], ["Review", reviewStates]].map(([name, set]) =>
    [name, row(...Object.values(set).map((s) => pill(s.word, { tone: s.tone, glyph: s.icon })))]),
  ["Issue, before its key", row(...Object.values(issueStatuses).map((s, n) => h("a", { class: "branch-link", href: "#" }, issueStatusIcon(s), "ACME-" + (42 + n))))],
  ["Branch, before its name", row(...["merged", "ready", "blocked", "processing", "empty"].map((stands, n) =>
    h("a", { class: "branch-link", href: "#" }, branchStatusIcon(branchStatusOf({ name: "feature/push-worker", status: stands })), "#" + (398 + n))))]]));
