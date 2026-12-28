// The family Code on /help/components (pages/help.js): each builder of lib/ui/code.js in each state that the section Code
// of Figma's Components page draws, under Figma's names and with its words, so that the two are held side by side.

import { mark } from "./brand.js";
import { h } from "./dom.js";
import { avatar, icon } from "./icons.js";
import { blameCell, codeLines, fileCard, fileLink, filePicture, tree, treeRow } from "./ui/code.js";
import { emptyState } from "./ui/containers.js";

// states are a component's states: each a name, then what the component's builder draws in it.
const states = (...drawn) => h("div", { class: "specimens-states" }, drawn.map(([name, ...specimen]) => [h("span", { class: "specimens-head" }, name), h("div", {}, specimen)]));
// ground is the raised surface that a part of a card stands on.
const ground = (...parts) => h("section", { class: "card" }, parts);
const ghost = (label, glyph) => h("button", { class: "btn btn-ghost btn-sm", type: "button" }, glyph ? icon(glyph) : null, label);

const linesOfCode = ["func (k *Key) matches(secret string, now time.Time) bool {", "\tif subtle.ConstantTimeCompare(hash(secret), k.hash) == 1 {", "\t\treturn true", "\t}"];
// pickedLines are lines of code whose numbers pick them, as on a file's page, with the third picked.
function pickedLines() {
  const lines = codeLines(linesOfCode, { pick: (n) => lines.mark([n, n]), copy: () => navigator.clipboard.writeText(location.href) });
  lines.mark([3, 3]);
  return lines;
}

function blamedLines() {
  const { el, rows } = codeLines(linesOfCode);
  const branch = h("a", { class: "row-branch", href: "#" }, icon("git-merge"), "kf-61-api-key-rotation");
  const cells = [blameCell(1, { face: avatar("Noa Levi", false, 20), title: { href: "#", words: "Compare hashes in constant time" }, when: { words: "2 hours ago" } }),
    blameCell(1, { branch }), blameCell(1), blameCell(0.15, { title: { href: "#", words: "41d0b6e" } })];
  rows.forEach((row, i) => row.prepend(cells[i]));
  return el;
}

const treeRows = () => tree([treeRow("up", { href: "#", name: ".." }),
  treeRow("folder", { href: "#", name: "console/", message: { href: "#", words: "Keep a page's scroll when it draws again" }, when: { words: "yesterday" } }),
  treeRow("file", { href: "#", name: "README.md", message: { href: "#", words: "Say where the pages live" }, when: { words: "2 weeks ago" } }),
  treeRow("submodule", { name: "theme @ 41d0b6e", message: { href: "#", words: "Pin the docs' theme" }, when: { words: "3 weeks ago" } })]);

// codeSpecimens are the family's sections on the page, each as section(title, says, names, ...specimens) lays one out.
export const codeSpecimens = (section) => [
  section("Files", "A file on a page of its own, its lines, who last changed them, and a directory's rows.",
    [["File card", "fileCard()"], ["Code line", "codeLines()"], ["Blame", "blameCell()"], ["Tree row", "treeRow()"]],
    states(["Its lines", fileCard("file-code", "rotate.go", "4 lines · 156 B · Go", [ghost("Raw"), ghost("Blame"), ghost("History", "clock")], pickedLines().el)],
      ["Its picture", fileCard("file-code", "logo.png", "32 × 32 · 1.2 KB · PNG", [ghost("Download")], filePicture(mark("logo.png")))],
      ["A link", fileCard("link", "LATEST", "symlink · 14 bytes", [ghost("History", "clock")], fileLink("#", "docs/v3/notes.md", "Links to this file in the same commit"))],
      ["Not shown", fileCard("file-code", "after.webp", "2.4 MB · binary", [ghost("Download")], emptyState("file", "Not shown", "Download it, or clone the repository."))],
      ["Blame", ground(blamedLines())], ["Tree row", ground(treeRows())])),
];
