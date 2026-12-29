// The Palette on /help/components (pages/help.js), of the family Getting around: its builders (lib/ui/palette.js) in each
// state that the section draws on Figma's Components page, under Figma's names and with its words, so that the two are held
// side by side. A state that the palette needs and Figma lacks is drawn there first, then here.

import { h } from "./dom.js";
import { states } from "./specimens.js";
import { issueStatuses, issueStatusIcon } from "./statusicons.js";
import { palette, paletteBranchRow, paletteRow } from "./ui/palette.js";
import { agentAvatar } from "./ui/people.js";

const attrsOf = (stands, name) => ({ stands, name, href: "#", onclick: (e) => e.preventDefault() });
const row = (words, stands, attrs) => paletteRow(words, { ...attrsOf(stands, words + ", " + stands), ...attrs });
const branch = (name, number, stands) => paletteBranchRow(name, number, { ...attrsOf(stands, `${name}, #${number}, Branch, ${stands}`), isBlocked: stands === "Blocked" });
const issue = (key, title, status = "in_progress") => row(key + " " + title, "Issue", { lead: issueStatusIcon(issueStatuses[status]) });
const blocked = () => branch("feature/push-worker", 412, "Blocked");
const repository = () => row("push-relay", "Repository", { glyph: "folder-git-2" });
const named = () => [repository(), blocked(), row("Pushed this week", "View", { glyph: "pin" })];

// lately and jumpTo are a Palette with rows before a word is typed, and once words are, with notes under its rows. Its field
// has the focus for as long as it is open.
const drawn = (heading, words, rows, notes, placeholder = "Jump to a repository, an issue, an agent…") => {
  const { el, field, show, mark } = palette({ placeholder, close() {} });
  field.value = words;
  field.dataset.held = "focus";
  show({ heading, rows, notes });
  mark(0);
  return el;
};
const lately = (rows, placeholder) => drawn("Lately", "", rows, [], placeholder);
const jumpTo = (words, rows, ...notes) => drawn("Jump to", words, rows, notes);
const latelyRows = () => [blocked(), issue("KF-57", "Annotation API", "in_review"), issue("KF-61", "Rotate API keys without a sign-out"), row("Builder", "Agent", { lead: agentAvatar("Builder") }), row("Queue times, November", "Artifact", { glyph: "file" })];
const onPhone = (specimen) => h("div", { class: "specimens-ask-phone" }, specimen);

// paletteSpecimens are the sections of the palette on the page, each as section(title, says, names, ...specimens) lays one out.
export const paletteSpecimens = (section) => [
  section("Palette", "Jump to: a search field in the Ask bar’s place, over which the names that its words find stand. The island’s Search, a phone’s magnifier, the key at the Ask bar’s end and ⌘K open it, on every page of an organization. The arrows move through its rows while the field keeps the focus, Enter goes to the marked one, and nothing typed is sent. Issues come last, and go under the rest.",
    [["Palette", "palette() paletteRow() paletteBranchRow()"]],
    states(["Before a word", lately(latelyRows())], ["Typing", jumpTo("push", [...named(), issue("KF-88", "Push events reach the console late")])], ["Issues on their way", jumpTo("push", named(), "Searching issues…")],
      ["Nothing matches", jumpTo("queue times", [], "Nothing here is called “queue times”. Jump to finds names, not code, messages or logs.")], ["Reading", jumpTo("", [], "Reading…")],
      ["A list not read", jumpTo("push", [repository(), blocked()], "Couldn’t read the artifacts.")],
      ["On a phone", onPhone(lately(latelyRows(), "Jump to an issue, an agent…"))], ["On a phone, a long name", onPhone(jumpTo("translate", [branch("feature/translate-every-page-and-its-checks", 419, "Ready")]))])),
];
