import { h } from "./dom.js";
import { notesLines, releaseStatus } from "./releases.js";
import { logBlock, logLine } from "./ui/code.js";
import { statusWord } from "./ui/status.js";

// What the cards of an environment and of a delivery's roots share (lib/environments.js, lib/deliveryroots.js): an
// object's health and a Helm release's status as a status word, a Fact row, a card's Section line and a chart's notes.

// healths are an environment's or an object's healths, as a Status word says them.
export const healths = {
  healthy: ["success", "circle-check", "Healthy"],
  progressing: ["info", "loader-circle", "Progressing"],
  unknown: ["neutral", "circle-dashed", "Unknown"],
  missing: ["warning", "circle-slash", "Missing"],
  degraded: ["danger", "circle-x", "Degraded"],
};
export const healthBadge = (health) => statusWord(...(healths[health] || healths.unknown));

// fact is a Fact row of label and value; code sets the value in Code small/Regular.
export const fact = (label, value, code) => h("div", { class: "fact-row" }, h("span", { class: "fact-label" }, label),
  h("span", { class: "fact-value" + (code ? " environment-code" : "") }, value));

// section is a card's Section line: a title and, at its end, what it holds.
export const section = (title, meta, cls) => h("div", { class: "environment-section" + (cls ? " " + cls : "") }, h("h3", {}, title),
  meta ? h("span", { class: "card-meta" }, meta) : null);

// releaseBadge is Helm's status of a release's revision as a Status word says it: Deployed, Failed, Pending upgrade.
export const releaseBadge = (status) => statusWord(...releaseStatus(status));

// notesLog is a chart's notes, numbered as a log's lines are.
export const notesLog = (notes) => logBlock(notesLines(notes).map((text, i) => logLine(i + 1, [{ text }])));
