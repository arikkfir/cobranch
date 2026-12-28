// Tests of what a page counts and what goes through it stop by stop (lib/ui/data.js): the markup of each builder in each
// of its states, with the names and roles that assistive technology hears, and what its keys and presses do. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { bars, figure, limitTone, lineOfStops, meter, rail, shareMeter } from "../public/assets/lib/ui/data.js";

const glyph = (name, label) => icon(name, label).outerHTML.replace(/ style="[^"]*"/, "");
const markupOf = (el) => el.outerHTML.replace(/ style="--spin-phase[^"]*"/g, "");

// stopMarkup is a Line stop of size, in state, called word, whose icon says says; attrs are its link's.
const stopMarkup = (size, state, glyphName, says, word, note = "", attrs = "") => `<${attrs.includes("href") ? "a" : "div"} class="line-stop line-stop-${size} line-stop-${state}"${attrs}>` +
  `<span class="line-stop-disc">${glyph(glyphName, says)}</span> <span class="line-stop-word">${word}</span>${note && ` <span class="line-stop-note">${note}</span>`}</${attrs.includes("href") ? "a" : "div"}>`;
const branch = { name: "#412 feature/push-worker", reason: "Blocked: ci/test failed", state: "failed", href: "/412" };

// trackMarkup is a Meter's track in tone, called label, which says percent and is filled as far as width.
const trackMarkup = (tone, label, percent, width) => `<span class="meter-track tone-${tone}" role="meter" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, percent)}" aria-valuetext="${percent}%">` +
  `<span class="meter-bar" style="width: ${width}%"></span></span>`;
const headMarkup = (label, amount, rest) => `<div class="meter-head"><span class="meter-label">${label}</span> <span class="meter-value"><span class="meter-amount">${amount}</span>${rest}</span></div>`;

const figureMarkup = (label, value, note) => `<div class="figure"><span class="figure-label">${label}</span> <span class="figure-line"><span class="figure-value">${value}</span>${note}</span></div>`;
const barsMarkup = (label, total, body) => `<div class="bars" role="group" aria-label="${label}">${figureMarkup(label, total, ` <span class="figure-note">in 3 days</span>`)}${body}</div>`;
const dayMarkup = (says, tabindex, height, parts) => `<span class="bars-day" role="img" aria-label="${says}" data-tooltip="${says}" tabindex="${tabindex}" style="--day-height: ${height}%">${parts}</span>`;
// threeDays are three days with amounts tasks.
const threeDays = (...amounts) => ["1 Dec", "2 Dec", "Today"].map((name, i) => ({ name, amount: amounts[i], says: amounts[i] + " tasks" }));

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
  ...[["inverse", 0.42, 42, "42.0"], ["warning", 0.8, 80, "80.0"], ["danger", 1.04, 104, "100.0"]].map(([tone, share, percent, width]) => ({ name: `a Meter of a limit at ${percent}%`, drawn: meter("Storage", "43", " of 50 GiB", share),
    markup: `<div class="meter">${headMarkup("Storage", "43", " of 50 GiB")}${trackMarkup(tone, "Storage", percent, width)}</div>` })),
  { name: "a Meter without a limit, which has no track", drawn: meter("Preview hours", "310", ", without a limit"), markup: `<div class="meter">${headMarkup("Preview hours", "310", ", without a limit")}</div>` },
  { name: "a Meter whose label is a link, in a tone of its own", drawn: meter(Object.assign(document.createElement("a"), { textContent: "#12" }), "$1.20", " · 24%", 0.24, { tone: "ai", class: "quota" }),
    markup: `<div class="meter quota">${headMarkup("<a>#12</a>", "$1.20", " · 24%")}${trackMarkup("ai", "#12", 24, "24.0")}</div>` },
  { name: "a Meter's share alone, beside its words", drawn: shareMeter("Share of api", 0.42, "42%"), markup: `<span class="meter-share">${trackMarkup("inverse", "Share of api", 42, "42.0")} <span class="meter-words">42%</span></span>` },
  { name: "a Meter's share that takes the width there is, whose page says it", drawn: shareMeter("Files viewed", 1 / 3, null, { tone: "success", fill: true, class: "epic-meter" }),
    markup: `<span class="meter-share meter-share-fill epic-meter">${trackMarkup("success", "Files viewed", 33, "33.3")}</span>` },
  { name: "a Figure", drawn: figure("Open issues", "9"), markup: figureMarkup("Open issues", "9", "") },
  { name: "a Figure whose note says what is wrong", drawn: figure("Branches ready", "3", "2 blocked", { tone: "warning" }), markup: figureMarkup("Branches ready", "3", ` <span class="figure-note tone-warning">2 blocked</span>`) },
  { name: "Bars of a single series, one of whose days has none", drawn: bars("Tasks per day", "6", "in 3 days", threeDays(4, 0, 2), { tone: "ai" }),
    markup: barsMarkup("Tasks per day", "6", `<div class="bars-days"><div class="bars-plot">${dayMarkup("1 Dec · 4 tasks", -1, "100.0", `<span class="bars-part bars-part-past tone-ai" style="height: 100.0%"></span>`)}` +
      `${dayMarkup("2 Dec · 0 tasks", -1, "0.0", `<span class="bars-part bars-part-none"></span>`)}${dayMarkup("Today · 2 tasks", 0, "50.0", `<span class="bars-part tone-ai" style="height: 50.0%"></span>`)}</div>` +
      `<div class="bars-axis"><span>1 Dec</span><span>Today</span></div></div>`) },
  { name: "Bars of two series that stand on each other", drawn: bars("Commits", "8", "in 3 days", [{ name: "1 Dec", amounts: [3, 1], says: "4" }, { name: "Today", amounts: [0, 4], says: "4" }],
    { stack: [{ tone: "inverse", words: "3 by people" }, { tone: "ai", words: "5 by agents", agent: true }] }),
  markup: barsMarkup("Commits", "8", `<div class="bars-days"><div class="bars-plot">` +
      dayMarkup("1 Dec · 4", -1, "100.0", `<span class="bars-part tone-inverse" style="height: 75.0%"></span><span class="bars-part tone-ai" style="height: 25.0%"></span>`) + dayMarkup("Today · 4", 0, "100.0", `<span class="bars-part tone-ai" style="height: 100.0%"></span>`) +
      `</div><div class="bars-axis"><span>1 Dec</span><span>Today</span></div><div class="bars-legend"><span class="bars-key tone-inverse">3 by people</span><span class="bars-key bars-key-agent tone-ai">5 by agents</span></div></div>`) },
  ...[["one day alone", threeDays(0, 2, 0), "2 tasks", "2 Dec"], ["no day", threeDays(0, 0, 0), "0 tasks", "1 Dec – Today"], ["no day, of one", threeDays(0).slice(0, 1), "0 tasks", "1 Dec"]].map(([valued, days, says, when]) => ({ name: "Bars where " + valued + " has a value",
    drawn: bars("Tasks per day", "2", "in 3 days", days), markup: barsMarkup("Tasks per day", "2", `<div class="bars-lone"><span class="bars-lone-value">${says}</span> <span>${when}</span></div>`) })),
]) test(name, () => assert.equal(markupOf(drawn), markup));

test("a limit's meter is in its own tone until 80%, amber until 100%, and red from there", () => {
  assert.deepEqual([0, 0.79, 0.8, 0.99, 1, 1.5].map((share) => limitTone(share, "ai")), ["ai", "ai", "warning", "warning", "danger", "danger"]);
});

test("the arrow keys, Home and End move between the days of Bars, which is one stop of Tab", () => {
  const plot = bars("Tasks per day", "7", "in 3 days", threeDays(4, 1, 2)).querySelector(".bars-plot"), days = plot.children;
  days[2].focus();
  for (const { key, want, kept = true } of [{ key: "ArrowRight", want: 2 }, { key: "ArrowLeft", want: 1 }, { key: "Home", want: 0 }, { key: "ArrowLeft", want: 0 }, { key: "ArrowRight", want: 1 }, { key: "End", want: 2 }, { key: "a", want: 2, kept: false }]) {
    let prevented = false;
    plot.dispatchEvent({ type: "keydown", key, target: document.activeElement, preventDefault() { prevented = true; } });
    assert.deepEqual([days.indexOf(document.activeElement), days.map((day) => day.getAttribute("tabindex")), prevented], [want, days.map((_, i) => (i === want ? "0" : "-1")), kept], key);
  }
});
