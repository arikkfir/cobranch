// Tests of what a page counts and what goes through it stop by stop (lib/ui/data.js): the markup of each builder in each
// of its states, with the names and roles that assistive technology hears, and what its keys and presses do. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { lineOfStops, rail } from "../public/assets/lib/ui/data.js";

const glyph = (name, label) => icon(name, label).outerHTML.replace(/ style="[^"]*"/, "");
const markupOf = (el) => el.outerHTML.replace(/ style="--spin-phase[^"]*"/g, "");

// stopMarkup is a Line stop of size, in state, called word, whose icon says says; attrs are its link's.
const stopMarkup = (size, state, glyphName, says, word, note = "", attrs = "") => `<${attrs.includes("href") ? "a" : "div"} class="line-stop line-stop-${size} line-stop-${state}"${attrs}>` +
  `<span class="line-stop-disc">${glyph(glyphName, says)}</span> <span class="line-stop-word">${word}</span>${note && ` <span class="line-stop-note">${note}</span>`}</${attrs.includes("href") ? "a" : "div"}>`;
const branch = { name: "#412 feature/push-worker", reason: "Blocked: ci/test failed", state: "failed", href: "/412" };

for (const { name, drawn, markup } of [
  { name: "a Line of stops with a stop in each state, which leads nowhere", drawn: lineOfStops("The line of #412", ["done", "live", "now", "agent", "needs-you", "failed", "next"].map((state) => ({ state, word: "Stop" }))),
    markup: `<div class="line-of-stops line-of-stops-large" role="group" aria-label="The line of #412"><ol>${[["done", "check", "Done"], ["live", "check", "Live"], ["now", "loader-circle", "Under way"], ["agent", "bot", "An agent works on it"],
      ["needs-you", "user", "Needs you"], ["failed", "x", "Failed"], ["next", "circle", "Not started"]].map(([state, icon, says]) => `<li>${stopMarkup("large", state, icon, says, "Stop")}</li>`).join("")}</ol></div>` },
  { name: "a vertical Line of stops that link to their logs, one of them shown", drawn: lineOfStops("Steps", [{ state: "done", word: "clone", note: "6 s", href: "?step=clone" },
    { state: "failed", says: "Failed: out of memory", word: "test", note: "1 min", selected: true, href: "?step=test" }], { size: "vertical", class: "run-line" }),
  markup: `<nav class="line-of-stops line-of-stops-vertical run-line" aria-label="Steps"><ol><li>${stopMarkup("vertical", "done", "check", "Done", "clone", "6 s", ` href="?step=clone"`)}</li>` +
    `<li>${stopMarkup("vertical", "failed", "x", "Failed: out of memory", "test", "1 min", ` aria-current="true" href="?step=test"`)}</li></ol></nav>` },
  { name: "a stop with an icon of its own", drawn: lineOfStops("Roots", [{ state: "next", says: "Skipped", glyph: "minus", word: "docs" }], { size: "medium" }),
    markup: `<div class="line-of-stops line-of-stops-medium" role="group" aria-label="Roots"><ol><li>${stopMarkup("medium", "next", "minus", "Skipped", "docs")}</li></ol></div>` },
  { name: "a mini Line of stops, one picture that says them all", drawn: lineOfStops("#412", [{ state: "done", word: "Push" }, { state: "failed", says: "ci/test failed", word: "Checks" }, { state: "next", word: "Live" }], { size: "mini" }),
    markup: `<span class="line-of-stops line-of-stops-mini" role="img" aria-label="#412: Push, Done; Checks, ci/test failed; Live, Not started"><span class="line-stop line-stop-mini line-stop-done"></span>` +
      `<span class="line-stop line-stop-mini line-stop-failed"></span><span class="line-stop line-stop-mini line-stop-next"></span></span>` },
  { name: "a Rail, with a person's branch and an agent's", drawn: rail("Open branches of api", [{ name: "Checks", branches: [branch, { ...branch, state: "ready", reason: "Ready", agent: true }] }, { name: "Queue", branches: [] }], { state: "live", words: "Live 1 h ago" }),
    markup: `<div class="rail" role="group" aria-label="Open branches of api" style="--rail-column-count: 3"><ul class="rail-stage" aria-label="Checks">` +
      `<li><a class="rail-branch tone-danger" aria-label="#412 feature/push-worker: Blocked: ci/test failed" href="/412"><span class="rail-card">#412 feature/push-worker<span class="rail-reason">Blocked: ci/test failed</span></span></a></li>` +
      `<li><a class="rail-branch rail-branch-agent tone-success" aria-label="#412 feature/push-worker: Ready" href="/412"><span class="rail-card">#412 feature/push-worker<span class="rail-reason">Ready</span></span></a></li></ul>` +
      `<ul class="rail-stage" aria-label="Queue"></ul><span class="rail-main tone-success">${glyph("circle-check")}Live 1 h ago</span></div>` },
  ...[["delivering", "info", "loader-circle"], ["failed", "danger", "circle-x"]].map(([state, tone, icon]) => ({ name: "a Rail whose main is " + state, drawn: rail("Open branches", [], { state, words: "Now" }, { class: "repository-rail" }),
    markup: `<div class="rail repository-rail" role="group" aria-label="Open branches" style="--rail-column-count: 1"><span class="rail-main tone-${tone}">${glyph(icon)}Now</span></div>` })),
]) test(name, () => assert.equal(markupOf(drawn), markup));
