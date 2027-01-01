// Tests of what a page counts and what goes through it stop by stop (lib/ui/data.js): the markup of each builder in each
// of its states, with the names and roles that assistive technology hears, and what its keys and presses do. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { actionsCell, actionsColumn, amountCell, amountMeter, bars, boardCell, boardColumn, boardLane, boardNote, cardBranch, cardFact, cardMore, cell, cellBranch, cellIssue, cellLed, cellLines, cellNothing, cellSays,
  cellTags, codeCell, columnsOfStops, figure, groupRow, issueCard, limitTone, lineOfStops, lowBars, lowMeter, menuCell, meter, mutedCell, noteRow, numberCell, numberedSteps, objectChange, objectChanges, outcomes, rail, railRow,
  railRows, rowOfCounts, shareMeter, statistic, statistics, table, tableBody, tableRow, tickCell, tickColumn, timeCell } from "../public/assets/lib/ui/data.js";

const glyph = (name, label) => icon(name, label).outerHTML.replace(/ style="[^"]*"/, "");
const markupOf = (el) => el.outerHTML.replace(/ style="--spin-phase[^"]*"/g, "");

// stopMarkup is a Line stop of size, in state, called word, whose icon says says; attrs are its link's.
const stopMarkup = (size, state, glyphName, says, word, note = "", attrs = "") => `<${attrs.includes("href") ? "a" : "div"} class="line-stop line-stop-${size} line-stop-${state}"${attrs}>` +
  `<span class="line-stop-disc">${glyph(glyphName, says)}</span> <span class="line-stop-word">${word}</span>${note && ` <span class="line-stop-note">${note}</span>`}</${attrs.includes("href") ? "a" : "div"}>`;
const branch = { name: "#412 feature/push-worker", reason: "Blocked: ci/test failed", tone: "danger", href: "/412" };
const live = { tone: "success", glyph: "circle-check", words: "Live" };

// trackMarkup is a Meter's track in tone, called label, which says percent, and of what, and is filled as far as width.
const trackMarkup = (tone, label, percent, width, whole = "") => `<span class="meter-track tone-${tone}" role="meter" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, percent)}" aria-valuetext="${percent}%${whole}">` +
  `<span class="meter-bar" style="width: ${width}%"></span></span>`;
const headMarkup = (label, amount, rest) => `<div class="meter-head"><span class="meter-label">${label}</span> <span class="meter-value"><span class="meter-amount">${amount}</span>${rest}</span></div>`;

const figureMarkup = (label, value, note, labelTag = "span") => `<div class="figure"><${labelTag} class="figure-label">${label}</${labelTag}> <span class="figure-line"><span class="figure-value">${value}</span>${note}</span></div>`;
const barsMarkup = (label, total, body, labelTag) => `<div class="bars" role="group" aria-label="${label}">${figureMarkup(label, total, ` <span class="figure-note">in 3 days</span>`, labelTag)}${body}</div>`;
const dayMarkup = (says, tabindex, parts) => `<span class="bars-day" role="img" aria-label="${says}" data-tooltip="${says}" tabindex="${tabindex}">${parts}</span>`;
// threeDays are three days with amounts tasks.
const threeDays = (...amounts) => ["1 Dec", "2 Dec", "Today"].map((name, i) => ({ name, amount: amounts[i], says: amounts[i] + " tasks" }));

// boardMarkup is the name of a Board column or a Board lane, and its count.
const boardMarkup = (name, count) => `<span class="board-name">${name}</span> <span class="board-count">${count}</span>`;
// groupMarkup is a Table group's name and its count, which lead, an icon or nothing, comes before.
const groupMarkup = (name, count, lead = "") => `${lead}<span class="table-group-label">${name}</span> <span class="table-group-count">${count}</span>`;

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
  { name: "a stop of a dry run", drawn: lineOfStops("Roots", [{ state: "dry", word: "docs" }], { size: "medium" }),
    markup: `<div class="line-of-stops line-of-stops-medium" role="group" aria-label="Roots"><ol><li>${stopMarkup("medium", "dry", "eye", "Only compared", "docs")}</li></ol></div>` },
  { name: "Columns of stops, the first of which went", drawn: columnsOfStops("Roots", [{ caption: "First", went: true, stops: [{ state: "done", word: "infra", note: "8 s", href: "?root=infra" }] }, { caption: "Last", stops: [{ state: "now", word: "web", selected: true, href: "?root=web" }, { state: "next", word: "worker", href: "?root=worker" }] }], { class: "run-line" }),
    markup: `<nav class="columns-of-stops run-line" aria-label="Roots"><div class="stop-column stop-column-went"><span class="stop-column-name" aria-hidden="true">First</span><ul aria-label="First"><li>${stopMarkup("compact", "done", "check", "Done", "infra", "8 s", ` href="?root=infra"`)}</li></ul></div>` +
      `<div class="stop-column"><span class="stop-column-name" aria-hidden="true">Last</span><ul aria-label="Last"><li>${stopMarkup("compact", "now", "loader-circle", "Under way", "web", "", ` aria-current="true" href="?root=web"`)}</li><li>${stopMarkup("compact", "next", "circle", "Not started", "worker", "", ` href="?root=worker"`)}</li></ul></div></nav>` },
  { name: "a column of stops alone, which leads nowhere", drawn: columnsOfStops("Roots", [{ caption: "First", stops: [] }]),
    markup: `<nav class="columns-of-stops columns-of-stops-one" aria-label="Roots"><div class="stop-column"><span class="stop-column-name" aria-hidden="true">First</span><ul aria-label="First"></ul></div></nav>` },
  { name: "Changes, one of which failed", drawn: objectChanges("What web holds", [objectChange({ tone: "success", glyph: "plus", name: "Service/web", word: "Added", title: "shop/web" }), objectChange({ tone: "danger", glyph: "x", name: "Deployment/web", detail: "0 of 2 ready", word: "Degraded", error: "It ran out of memory." })]),
    markup: `<ul class="object-changes" aria-label="What web holds"><li class="object-change object-change-success tone-success" title="shop/web"><span class="object-change-tile">${glyph("plus")}</span><div class="object-change-text"><span class="object-change-name">Service/web</span></div><span class="object-change-word">Added</span></li>` +
      `<li class="object-change object-change-danger tone-danger"><span class="object-change-tile">${glyph("x")}</span><div class="object-change-text"><span class="object-change-name">Deployment/web</span> <span class="object-change-detail">0 of 2 ready</span><p class="object-change-error">It ran out of memory.</p></div><span class="object-change-word">Degraded</span></li></ul>` },
  { name: "a slim Line of stops, whose stops to come are empty and a skipped one a minus", drawn: lineOfStops("#412", [{ state: "ready", word: "Queue", note: "Ready to merge" }, { state: "next", says: "Skipped", glyph: "minus", word: "Preview" }, { state: "next", word: "Live" }], { size: "slim" }),
    markup: `<div class="line-of-stops line-of-stops-slim" role="group" aria-label="#412"><ol><li>${stopMarkup("slim", "ready", "user", "Ready, and waits for a person", "Queue", "Ready to merge")}</li><li>${stopMarkup("slim", "next", "minus", "Skipped", "Preview")}</li>` +
      `<li><div class="line-stop line-stop-slim line-stop-next"><span class="line-stop-disc" role="img" aria-label="Not started"></span> <span class="line-stop-word">Live</span></div></li></ol></div>` },
  { name: "a small Line of stops, one picture with its words under it", drawn: lineOfStops("The way", [{ state: "done", word: "Push" }, { state: "next", word: "Live" }], { size: "small" }),
    markup: `<span class="line-of-stops line-of-stops-small" role="img" aria-label="The way: Push, Done; Live, Not started"><span class="line-stop line-stop-small line-stop-done"><span class="line-stop-word">Push</span></span>` +
      `<span class="line-stop line-stop-small line-stop-next"><span class="line-stop-word">Live</span></span></span>` },
  { name: "a mini Line of stops, one picture that says them all", drawn: lineOfStops("#412", [{ state: "done", word: "Push" }, { state: "failed", says: "ci/test failed", word: "Checks" }, { state: "next", word: "Live" }], { size: "mini" }),
    markup: `<span class="line-of-stops line-of-stops-mini" role="img" aria-label="#412: Push, Done; Checks, ci/test failed; Live, Not started"><span class="line-stop line-stop-mini line-stop-done"></span>` +
      `<span class="line-stop line-stop-mini line-stop-failed"></span><span class="line-stop line-stop-mini line-stop-next"></span></span>` },
  { name: "a wide Line of stops, the same picture larger", drawn: lineOfStops("#412", [{ state: "done", word: "Push" }, { state: "now", word: "Checks" }], { size: "wide" }),
    markup: `<span class="line-of-stops line-of-stops-wide" role="img" aria-label="#412: Push, Done; Checks, Under way"><span class="line-stop line-stop-wide line-stop-done"></span><span class="line-stop line-stop-wide line-stop-now"></span></span>` },
  { name: "how the last of something went, one of them the page's own", drawn: outcomes("The last runs of test", [{ tone: "success", says: "#6 passed", href: "/6" }, { tone: "danger", says: "#7 failed", selected: true, href: "/7" }], { class: "strip" }),
    markup: `<ol class="outcomes strip" aria-label="The last runs of test"><li><a class="outcome outcome-success" aria-label="#6 passed" title="#6 passed" data-nav="" href="/6"></a></li>` +
      `<li><a class="outcome outcome-danger" aria-label="#7 failed" title="#7 failed" aria-current="true" data-nav="" href="/7"></a></li></ol>` },
  ...["info", "neutral"].map((tone) => ({ name: "an Outcome in the tone " + tone, drawn: outcomes("Runs", [{ tone, says: "#8", href: "/8" }]), markup: `<ol class="outcomes" aria-label="Runs"><li><a class="outcome outcome-${tone}" aria-label="#8" title="#8" data-nav="" href="/8"></a></li></ol>` })),
  { name: "numbered steps, which their list counts", drawn: numberedSteps(["Push the branch.", "Turn on auto-merge."], { class: "setup" }),
    markup: `<div class="steps setup"><ol><li>Push the branch.</li><li>Turn on auto-merge.</li></ol></div>` },
  { name: "a Rail, with a person's branch and an agent's", drawn: rail("Open branches of api", [{ name: "Checks", branches: [branch, { ...branch, tone: "success", reason: "Ready", agent: true }] }, { name: "Queue", branches: [] }], { tone: "success", glyph: "circle-check", words: "Live 1 h ago" }),
    markup: `<div class="rail" role="group" aria-label="Open branches of api" style="--rail-column-count: 3"><ul class="rail-stage" aria-label="Checks">` +
      `<li><a class="rail-branch tone-danger" aria-label="#412 feature/push-worker: Blocked: ci/test failed" href="/412"><span class="rail-card">#412 feature/push-worker<span class="rail-reason">Blocked: ci/test failed</span></span></a></li>` +
      `<li><a class="rail-branch rail-branch-agent tone-success" aria-label="#412 feature/push-worker: Ready" href="/412"><span class="rail-card">#412 feature/push-worker<span class="rail-reason">Ready</span></span></a></li></ul>` +
      `<ul class="rail-stage" aria-label="Queue"></ul><span class="rail-main tone-success">${glyph("circle-check")}Live 1 h ago</span></div>` },
  { name: "a small Rail, whose stage has more than it shows, and whose row says how main stands", drawn: rail("Open branches", [{ name: "Checks", branches: [], more: { words: "+4", says: "4 more at Checks", href: "/branches" } }], null, { size: "small", class: "repository-rail" }),
    markup: `<div class="rail rail-small repository-rail" role="group" aria-label="Open branches" style="--rail-column-count: 2"><ul class="rail-stage" aria-label="Checks">` +
      `<li><a class="rail-more" href="/branches" data-nav="" aria-label="4 more at Checks" title="4 more at Checks">+4</a></li></ul></div>` },
  { name: "Rows of a rail under the names of its stages, over what a dot is", drawn: railRows("Repositories", ["Checks", "main"], [railRow({ glyph: "box", tone: "info", title: "api", href: "/acme/api", meta: "Serves it", state: live, moving: "7 moving,", waits: "2 wait for you", movingTitle: "9 open branches", "data-key": "api" })], { note: "Each dot is a branch." }),
    markup: `<div class="rail-rows"><div class="rail-rows-names" aria-hidden="true"><div><span>Checks</span><span>main</span></div></div><ul aria-label="Repositories"><li class="rail-row" data-key="api"><span class="rail-row-tile rail-row-tile-info">${glyph("box")}</span>` +
      `<div class="rail-row-name"><a class="rail-row-title" href="/acme/api" data-nav="">api</a></div><span class="rail-row-meta" title="Serves it">Serves it</span><div class="rail-row-end"><span class="rail-row-state tone-success">${glyph("circle-check")}Live</span>` +
      `<span class="rail-row-moving" title="9 open branches">7 moving, <strong class="rail-row-waits">2 wait for you</strong></span></div></li></ul><p class="rail-rows-note">Each dot is a branch.</p></div>` },
  { name: "a small list of Rows of a rail, each after what holds it, with who works on it", drawn: railRows("Yours", null, [railRow({ glyph: "box", tone: "ai", owner: { words: "acme", href: "/acme", title: "Acme" }, title: "api", href: "/acme/api", mark: icon("lock", "Private"), state: live, moving: "1 moving", faces: "NL", note: "Pushed 4 min ago" })], { size: "small" }),
    markup: `<div class="rail-rows rail-rows-small"><ul aria-label="Yours"><li class="rail-row"><span class="rail-row-tile rail-row-tile-ai">${glyph("box")}</span>` +
      `<div class="rail-row-name"><a class="rail-row-owner" href="/acme" title="Acme" data-nav="">acme</a>/<a class="rail-row-title" href="/acme/api" data-nav="">api</a>${glyph("lock", "Private")}</div><div class="rail-row-end"><span class="rail-row-state tone-success">${glyph("circle-check")}Live</span>` +
      `<span class="rail-row-moving">1 moving</span><span class="rail-row-note">Pushed 4 min ago</span><div class="rail-row-faces">NL</div></div></li></ul></div>` },
  ...[["inverse", 0.42, 42, "42.0"], ["warning", 0.8, 80, "80.0"], ["danger", 1.04, 104, "100.0"]].map(([tone, share, percent, width]) => ({ name: `a Meter of a limit at ${percent}%`, drawn: meter("Storage", "43", " of 50 GiB", share),
    markup: `<div class="meter">${headMarkup("Storage", "43", " of 50 GiB")}${trackMarkup(tone, "Storage", percent, width)}</div>` })),
  { name: "a Meter without a limit, which has no track", drawn: meter("Preview hours", "310", ", without a limit"), markup: `<div class="meter">${headMarkup("Preview hours", "310", ", without a limit")}</div>` },
  { name: "a Meter that is a link, in a tone of its own, whose track says what it is a share of", drawn: meter("#12", "$1.20", " · 24%", 0.24, { tone: "ai", whole: "its cap", href: "/tasks/12", class: "quota" }),
    markup: `<a class="meter quota" href="/tasks/12">${headMarkup("#12", "$1.20", " · 24%")}${trackMarkup("ai", "#12", 24, "24.0", " of its cap")}</a>` },
  { name: "a Meter's share alone, beside its words", drawn: shareMeter("Share of api", 0.42, "42%"), markup: `<span class="meter-share">${trackMarkup("inverse", "Share of api", 42, "42.0")} <span class="meter-words">42%</span></span>` },
  { name: "a Meter's share that takes the width there is, whose page says it", drawn: shareMeter("Files viewed", 1 / 3, null, { tone: "success", fill: true, class: "epic-meter" }),
    markup: `<span class="meter-share meter-share-fill epic-meter">${trackMarkup("success", "Files viewed", 33, "33.3")}</span>` },
  ...[["warning", " tone-warning"], ["inverse", ""]].map(([tone, inTone]) => ({ name: "a Meter's share at the end of a row, whose words are " + tone, drawn: shareMeter("Git data", 0.87, "87%", { tone, row: true }),
    markup: `<span class="meter-share meter-share-row">${trackMarkup(tone, "Git data", 87, "87.0")} <span class="meter-words${inTone}">87%</span></span>` })),
  { name: "an amount beside its share of the most", drawn: amountMeter("Spend of docs", "$5.10", 0.17, { tone: "ai", whole: "the most" }),
    markup: `<span class="meter-led"><span class="meter-led-amount">$5.10</span> ${trackMarkup("ai", "Spend of docs", 17, "17.0", " of the most")}</span>` },
  { name: "a row of Counts, one of which leads to what it counts", drawn: rowOfCounts("Now", [{ glyph: "bot", amount: "6", words: "agents", href: "/agents" }, { glyph: "users", amount: "1", words: "person" }]),
    markup: `<ul class="counts" aria-label="Now"><li><a class="count" href="/agents">${glyph("bot")}<span class="count-amount">6</span> <span>agents</span></a></li><li><span class="count">${glyph("users")}<span class="count-amount">1</span> <span>person</span></span></li></ul>` },
  { name: "a Figure", drawn: figure("Open issues", "9"), markup: figureMarkup("Open issues", "9", "") },
  { name: "a large Figure", drawn: figure("What agents spent", "$41.20", null, { large: true }), markup: figureMarkup("What agents spent", "$41.20", "").replace(`class="figure"`, `class="figure figure-large"`) },
  { name: "a Figure whose note says what is wrong", drawn: figure("Branches ready", "3", "2 blocked", { tone: "warning" }), markup: figureMarkup("Branches ready", "3", ` <span class="figure-note tone-warning">2 blocked</span>`) },
  { name: "a Figure whose label titles a part of its page", drawn: figure("Open issues", "9", null, { headingLevel: 2 }), markup: figureMarkup("Open issues", "9", "", "h2") },
  { name: "a Figure that its card's title names", drawn: figure(null, "9", "this month"), markup: `<div class="figure"><span class="figure-line"><span class="figure-value">9</span> <span class="figure-note">this month</span></span></div>` },
  { name: "Bars without the Figure that their page shows apart", drawn: bars("Tasks per day", null, null, threeDays(0).slice(0, 1), { figured: false }),
    markup: `<div class="bars" role="group" aria-label="Tasks per day"><div class="bars-lone"><span class="bars-lone-value">0 tasks</span> <span>1 Dec</span></div></div>` },
  { name: "Statistics", drawn: statistics(statistic("31", "branches merged"), null), markup: `<div class="statistics"><div class="statistic"><span class="statistic-value">31</span> <span class="statistic-words">branches merged</span></div></div>` },
  { name: "a low Meter", drawn: lowMeter("Go", 0.714, "71%"),
    markup: `<div class="meter meter-low"><div class="meter-head"><span class="meter-label">Go</span> <span class="meter-value">71%</span></div><span class="meter-track tone-inverse" role="meter" aria-label="Go" aria-valuemin="0" aria-valuemax="100" aria-valuenow="71" aria-valuetext="71%"><span class="meter-bar" style="width: 71.4%"></span></span></div>` },
  { name: "low Bars, whose total is in words", drawn: lowBars("Commits per day", "2 commits", threeDays(0, 2, 0), { class: "column" }),
    markup: `<div class="bars bars-low column" role="group" aria-label="Commits per day"><div class="bars-total">2 commits</div><div class="bars-lone"><span class="bars-lone-value">2 tasks</span> <span>2 Dec</span></div></div>` },
  { name: "Bars of a single series, one of whose days has none", drawn: bars("Tasks per day", "6", "in 3 days", threeDays(4, 0, 2), { tone: "ai" }),
    markup: barsMarkup("Tasks per day", "6", `<div class="bars-days"><div class="bars-plot">${dayMarkup("1 Dec · 4 tasks", -1, `<span class="bars-part bars-part-past tone-ai" style="height: 100.0%"></span>`)}` +
      `${dayMarkup("2 Dec · 0 tasks", -1, `<span class="bars-part bars-part-none"></span>`)}${dayMarkup("Today · 2 tasks", 0, `<span class="bars-part tone-ai" style="height: 50.0%"></span>`)}</div>` +
      `<div class="bars-axis"><span>1 Dec</span><span>Today</span></div></div>`) },
  { name: "Bars whose label titles a part of its page", drawn: bars("Tasks per day", "0", "in 3 days", threeDays(0).slice(0, 1), { headingLevel: 2 }),
    markup: barsMarkup("Tasks per day", "0", `<div class="bars-lone"><span class="bars-lone-value">0 tasks</span> <span>1 Dec</span></div>`, "h2") },
  { name: "Bars of two series that stand on each other", drawn: bars("Commits", "8", "in 3 days", [{ name: "1 Dec", amounts: [3, 1], says: "4" }, { name: "Today", amounts: [0, 4], says: "4" }],
    { stack: [{ tone: "inverse", words: "3 by people" }, { tone: "ai", words: "5 by agents", agent: true }] }),
  markup: barsMarkup("Commits", "8", `<div class="bars-days"><div class="bars-plot">` +
      dayMarkup("1 Dec · 4", -1, `<span class="bars-part tone-inverse" style="height: 75.0%"></span><span class="bars-part tone-ai" style="height: 25.0%"></span>`) + dayMarkup("Today · 4", 0, `<span class="bars-part tone-ai" style="height: 100.0%"></span>`) +
      `</div><div class="bars-axis"><span>1 Dec</span><span>Today</span></div><div class="bars-legend"><span class="bars-key tone-inverse">3 by people</span><span class="bars-key bars-key-agent tone-ai">5 by agents</span></div></div>`) },
  ...[["one day alone", threeDays(0, 2, 0), "2 tasks", "2 Dec"], ["no day", threeDays(0, 0, 0), "0 tasks", "1 Dec – Today"], ["no day, of one", threeDays(0).slice(0, 1), "0 tasks", "1 Dec"]].map(([valued, days, says, when]) => ({ name: "Bars where " + valued + " has a value",
    drawn: bars("Tasks per day", "2", "in 3 days", days), markup: barsMarkup("Tasks per day", "2", `<div class="bars-lone"><span class="bars-lone-value">${says}</span> <span>${when}</span></div>`) })),
  { name: "a Table, whose columns are names, a figure's, a sorted one and that of its rows' actions", drawn: table("Runs", ["Job", null, { name: "Tasks", number: true }, { name: "Spend", number: true, sorted: "descending" }, { name: "Started", sorted: "ascending" }, actionsColumn], tableBody([tableRow([cell("test")])])),
    markup: `<div class="table"><table aria-label="Runs"><thead><tr><th>Job</th><th class="cell-number">Tasks</th><th class="cell-number" aria-sort="descending">Spend<span class="table-sorted" aria-hidden="true">\u2193</span></th>` +
      `<th aria-sort="ascending">Started<span class="table-sorted" aria-hidden="true">\u2191</span></th><th aria-label="Actions"></th></tr></thead><tbody><tr><td>test</td></tr></tbody></table></div>` },
  { name: "a Table with a column of amounts beside their shares", drawn: table("Spend", ["Agent", { name: "Spent", amount: true, sorted: "descending" }], tableBody()),
    markup: `<div class="table"><table aria-label="Spend"><thead><tr><th>Agent</th><th class="cell-amount" aria-sort="descending">Spent<span class="table-sorted" aria-hidden="true">\u2193</span></th></tr></thead><tbody></tbody></table></div>` },
  { name: "a Table whose columns keep their widths, move, resize and sort", drawn: table("Issues", ["Issue", { name: "Status", width: "120px", draggable: "true", resize: () => null }, { name: "Spend", sort: () => null }], [tableBody(), tableBody()], { fixed: true, cut: true, class: "issues", hidden: true }),
    markup: `<div class="table table-fixed table-cut issues" hidden><table aria-label="Issues"><colgroup><col></col><col style="width: 120px"></col><col></col></colgroup><thead><tr><th>Issue</th>` +
      `<th draggable="true">Status<span class="table-resize" aria-hidden="true"></span></th><th><button class="table-sort" type="button">Spend</button></th></tr></thead><tbody></tbody><tbody></tbody></table></div>` },
  { name: "a Table row", drawn: tableRow([cell("test")], { "data-filter": "test" }), markup: `<tr data-filter="test"><td>test</td></tr>` },
  { name: "the Table row that a pane shows", drawn: tableRow([cell("test")], { selected: true, class: "issues-row" }), markup: `<tr class="row-selected issues-row"><td>test</td></tr>` },
  { name: "a Table row that no longer counts", drawn: tableRow([cell("test")], { muted: true }), markup: `<tr class="row-muted"><td>test</td></tr>` },
  ...[["words", cell, ""], ["a time", mutedCell, "cell-muted"], ["a name in code", codeCell, "cell-mono"], ["a figure", numberCell, "cell-number"], ["an amount beside its share", amountCell, "cell-amount"], ["a value that changes in place", menuCell, "cell-menu"], ["its row's actions", actionsCell, "cell-actions"]]
    .map(([what, build, kind]) => ({ name: "a Table cell of " + what, drawn: build("35", { title: "Whole" }), markup: `<td${kind && ` class="${kind}"`} title="Whole">35</td>` })),
  { name: "a Table cell that takes the width there is", drawn: codeCell("api", { wide: true, class: "name" }), markup: `<td class="cell-mono cell-wide name">api</td>` },
  { name: "a Table cell whose words end where its column does", drawn: cell("api", { cut: true }), markup: `<td class="cell-cut">api</td>` },
  { name: "a dash for nothing in a cell", drawn: cellNothing(), markup: `<span class="cell-unassigned">\u2013</span>` },
  { name: "words for nobody in a cell", drawn: cellNothing("Unassigned", { title: "Nobody" }), markup: `<span class="cell-unassigned" title="Nobody">Unassigned</span>` },
  { name: "two lines in a cell", drawn: cellLines("deploy", "Pushes tags"), markup: `<span class="cell-lines"><span class="cell-line">deploy</span> <span class="cell-line-more">Pushes tags</span></span>` },
  { name: "three lines in a cell", drawn: cellLines("Run #41", "The log of test", "Why: rotated"),
    markup: `<span class="cell-lines"><span class="cell-line">Run #41</span> <span class="cell-line-more">The log of test</span> <span class="cell-line-more">Why: rotated</span></span>` },
  { name: "a second line that has nothing to say", drawn: cellLines("deploy", ""), markup: `<span class="cell-lines"><span class="cell-line">deploy</span></span>` },
  { name: "an icon before a cell's words", drawn: cellLed(icon("bot"), "Builder"), markup: `<span class="cell-led">${glyph("bot")}Builder</span>` },
  { name: "an icon before a cell's words, both a link", drawn: cellLed(icon("bot"), "Builder", { href: "/builder" }), markup: `<a class="cell-led" href="/builder">${glyph("bot")}Builder</a>` },
  { name: "an issue in a cell", drawn: cellIssue([icon("eye", "In review")], "KF-42", "Show pushes", ["Blocked"]), markup: `<span class="cell-issue">${glyph("eye", "In review")}KF-42<span class="cell-issue-subject">Show pushes</span>Blocked</span>` },
  { name: "a branch in a cell", drawn: cellBranch(icon("git-branch"), "main"), markup: `<span class="cell-branch">${glyph("git-branch")}main</span>` },
  { name: "tags in a cell", drawn: cellTags(["bug", "api"]), markup: `<span class="cell-tags">bugapi</span>` },
  { name: "a Table group on its page, open", drawn: groupRow(icon("eye"), "In review", 2, 3, { open: true, toggle() {}, "data-key": "in_review" }),
    markup: `<tr class="table-group-row"><td colspan="3"><button class="table-group-toggle" type="button" aria-expanded="true" data-key="in_review">${groupMarkup("In review", 2, glyph("eye"))}</button></td></tr>` },
  { name: "a closed one", drawn: groupRow(null, "Delivered", 14, 3, { open: false, toggle() {} }),
    markup: `<tr class="table-group-row"><td colspan="3"><button class="table-group-toggle" type="button" aria-expanded="false">${groupMarkup("Delivered", 14)} <span class="table-group-note">\u00b7 closed<span class="table-group-hint">, click to open</span></span></button></td></tr>` },
  { name: "one without rows, which can't open", drawn: groupRow(null, "Todo", 0, 3, { open: false, toggle() {} }),
    markup: `<tr class="table-group-row"><td colspan="3"><button class="table-group-toggle" type="button" aria-expanded="false" disabled>${groupMarkup("Todo", 0)}</button></td></tr>` },
  { name: "one in a tree, open", drawn: groupRow(null, "In review", 2, 3, { tree: true, open: true, toggle() {} }),
    markup: `<tr class="table-group-row table-group-row-in-tree"><td colspan="3"><button class="table-group-toggle" type="button" aria-expanded="true">${glyph("chevron-down")}${groupMarkup("In review", 2)}</button></td></tr>` },
  { name: "one inside another, closed", drawn: groupRow(null, "Noa", 1, 3, { level: 2, tree: true, open: false, toggle() {} }),
    markup: `<tr class="table-group-row table-group-row-in-tree table-group-row-level-2"><td colspan="3"><button class="table-group-toggle" type="button" aria-expanded="false">${glyph("chevron-right")}${groupMarkup("Noa", 1)}</button></td></tr>` },
  { name: "a line in the place of rows that load", drawn: noteRow("eye", "Loading 2 issues", 3), markup: `<tr><td colspan="3"><div class="table-note">${glyph("eye")}Loading 2 issues</div></td></tr>` },
  { name: "a line in the place of rows that didn't load", drawn: noteRow("eye", ["They didn’t load."], 3, { failed: true }), markup: `<tr><td colspan="3"><div class="table-note table-note-failed">${glyph("eye")}They didn’t load.</div></td></tr>` },
  { name: "when something happened", drawn: timeCell("2 min ago"), markup: `<td class="cell-time">2 min ago</td>` },
  { name: "the box that picks a row", drawn: tickCell("box"), markup: `<td class="cell-tick"><label>box</label></td>` },
  { name: "how a row stands, on its second line", drawn: cellSays("danger", "Blocked by KF-57"), markup: `<span class="cell-says tone-danger">Blocked by KF-57</span>` },
  { name: "a Table on its page, as wide as its columns at least", drawn: table("Issues", [tickColumn, { name: "Issue", leastWidth: "240px" }, { name: "Updated", time: true, width: "80px" }], tableBody(), { onPage: true, fixed: true }),
    markup: `<div class="table table-on-page table-fixed"><table aria-label="Issues" style="min-width: calc(calc(var(--space-16) + var(--space-28)) + 240px + 80px)"><colgroup><col style="width: calc(var(--space-16) + var(--space-28))"></col><col></col><col style="width: 80px"></col></colgroup>` +
      `<thead><tr><th aria-label="Picked"></th><th>Issue</th><th class="cell-time">Updated</th></tr></thead><tbody></tbody></table></div>` },
  { name: "a Board column, whose cards go to the next one", drawn: boardColumn(icon("eye"), "In review", 2, { onward: true, class: "issues-head" }),
    markup: `<div class="board-column issues-head"><span class="board-column-stop">${glyph("eye")}</span><span class="board-column-way"></span><div class="board-column-words">${boardMarkup("In review", 2)}</div></div>` },
  { name: "the last Board column on their way", drawn: boardColumn(icon("eye"), "Delivered", 0), markup: `<div class="board-column"><span class="board-column-stop">${glyph("eye")}</span><div class="board-column-words">${boardMarkup("Delivered", 0)}</div></div>` },
  { name: "a Board lane, whose button has its name", drawn: boardLane(icon("user"), "Needs you", 2, { open: true, key: "needs_you" }),
    markup: `<div class="board-lane"><div class="board-lane-words"><button class="board-lane-toggle" type="button" aria-expanded="true" aria-label="Needs you" data-key="needs_you">${glyph("chevron-down")}</button>${glyph("user")}${boardMarkup("Needs you", 2)}</div></div>` },
  { name: "a closed Board lane, whose name is a link", drawn: boardLane(icon("boxes"), "KF-64 What agents cost", 2, { open: false, key: "64", nameLink: { href: "/kfirs/issues/KF-64" } }),
    markup: `<div class="board-lane"><div class="board-lane-words"><button class="board-lane-toggle" type="button" aria-expanded="false" aria-label="KF-64 What agents cost" data-key="64">${glyph("chevron-right")}</button>${glyph("boxes")}` +
      `<span class="board-name"><a data-key="64" href="/kfirs/issues/KF-64">KF-64 What agents cost</a></span> <span class="board-count">2</span></div></div>` },
  { name: "a Board cell, a group under its name", drawn: boardCell(["a card"], { label: "In review, Noa Levi" }), markup: `<div class="board-cell" role="group" aria-label="In review, Noa Levi">a card</div>` },
  { name: "a line in the place of cards that load", drawn: boardNote("eye", "Loading 2 issues"), markup: `<div class="board-note">${glyph("eye")}<div class="board-note-words">Loading 2 issues</div></div>` },
  { name: "a line in the place of cards that didn't load, over what tries again", drawn: boardNote("eye", "They didn’t load.", { failed: true, action: "Try again" }),
    markup: `<div class="board-note board-note-failed">${glyph("eye")}<div class="board-note-words">They didn’t load.Try again</div></div>` },
  { name: "an Issue card with a subject line alone", drawn: issueCard({ head: [null], subject: "Show pushes" }, { "data-number": "42" }), markup: `<article class="issue-card" data-number="42"><span class="issue-card-subject">Show pushes</span></article>` },
  { name: "an Issue card that is being saved, with all that it may hold", drawn: issueCard({ head: ["KF-42"], end: "In review", subject: "Show pushes", epic: "Faster pushes", progress: "3 of 8", marks: ["Blocked"], labels: ["bug"], facts: [cardFact(icon("clock"), "Today", { title: "At noon" })],
    branches: [cardBranch(icon("git-branch"), "main"), cardMore("+1 more branch")], person: "Noa" }, { saving: true }),
  markup: `<article class="issue-card" aria-busy="true"><div class="issue-card-head">KF-42<span class="issue-card-end">In review</span></div><span class="issue-card-subject">Show pushes</span>Faster pushes3 of 8<div class="issue-card-marks">Blocked</div>` +
    `<div class="issue-card-marks">bug</div><div class="issue-card-facts"><span class="issue-card-fact" title="At noon">${glyph("clock")}<span class="issue-card-fact-words">Today</span></span></div><div class="issue-card-foot"><div class="issue-card-branches">` +
    `<span class="issue-card-branch">${glyph("git-branch")}main</span><span class="issue-card-more">+1 more branch</span></div>${markupOf(icon("loader-circle", "Saving"))}Noa</div></article>` },
]) test(name, () => assert.equal(markupOf(drawn), markup));

test("a press on a group's name opens or closes it, and one beside it does nothing", () => {
  let pressCount = 0;
  const row = groupRow(null, "In review", 2, 3, { open: false, toggle: () => pressCount++ });
  row.click();
  row.querySelector("button").click();
  assert.equal(pressCount, 1);
});

test("a column hears the press that sorts it, and the one on the edge that sizes it", () => {
  const heard = [];
  const head = table("Issues", [{ name: "Spend", sort: () => heard.push("sort"), resize: () => heard.push("resize") }], tableBody());
  head.querySelector(".table-sort").click();
  head.querySelector(".table-resize").dispatchEvent({ type: "pointerdown" });
  assert.deepEqual(heard, ["sort", "resize"]);
});

test("a limit's meter is in its own tone until 80%, amber until 100%, and red from there", () => {
  assert.deepEqual([0, 0.79, 0.8, 0.99, 1, 1.5].map((share) => limitTone(share, "ai")), ["ai", "ai", "warning", "warning", "danger", "danger"]);
});

test("the arrow keys, Home and End move between the days of Bars, which stays one stop of Tab", async (t) => {
  const plot = bars("Tasks per day", "7", "in 3 days", threeDays(4, 1, 2)).querySelector(".bars-plot"), days = plot.children;
  for (const { name, from, key, held = {}, want, taken = true } of [
    { name: "right of the last day", from: 2, key: "ArrowRight", want: 2 }, { name: "to the left", from: 2, key: "ArrowLeft", want: 1 }, { name: "to the first day", from: 2, key: "Home", want: 0 },
    { name: "left of the first day", from: 0, key: "ArrowLeft", want: 0 }, { name: "to the right, from a day that was pressed", from: 0, key: "ArrowRight", want: 1 }, { name: "to the last day", from: 1, key: "End", want: 2 },
    { name: "another key", from: 1, key: "a", want: 1, taken: false }, ...["altKey", "ctrlKey", "metaKey"].map((modifier) => ({ name: "an arrow of the browser's own, with " + modifier, from: 1, key: "ArrowLeft", held: { [modifier]: true }, want: 1, taken: false }))]) {
    await t.test(name, () => {
      days[from].focus();
      let prevented = false;
      plot.dispatchEvent({ type: "keydown", key, ...held, target: document.activeElement, preventDefault() { prevented = true; } });
      assert.deepEqual([days.indexOf(document.activeElement), days.map((day) => day.getAttribute("tabindex")), prevented], [want, days.map((_, i) => (i === want ? "0" : "-1")), taken]);
    });
  }
});

test("a table that scrolls with nothing to focus in it takes the focus, under its name", () => {
  const observed = [];
  globalThis.ResizeObserver = class { constructor(resized) { observed.push(resized); } observe() {} };
  try {
    const plain = table("Objects", ["Kind", "Name"], tableBody([tableRow([cell("Deployment"), codeCell("storefront")])]));
    const [resized] = observed;
    Object.assign(plain, { scrollWidth: 640, clientWidth: 320 });
    resized();
    assert.deepEqual(["tabindex", "role", "aria-label"].map((name) => plain.getAttribute(name)), ["0", "group", "Objects"]);
    Object.assign(plain, { scrollWidth: 320 });
    resized();
    assert.deepEqual(["tabindex", "role", "aria-label"].map((name) => plain.getAttribute(name)), [null, null, null], "one that fits is no stop of Tab");

    const linked = table("Runs", ["Job"], tableBody([tableRow([cell(Object.assign(document.createElement("a"), { textContent: "test" }))])]));
    linked.querySelector("a").setAttribute("href", "/runs/18");
    Object.assign(linked, { scrollWidth: 640, clientWidth: 320 });
    observed[1]();
    assert.equal(linked.getAttribute("tabindex"), null, "a link in it already brings the keyboard there");

    table("Repositories", ["Repository"], tableBody(), { tabindex: "0" });
    assert.equal(observed.length, 2, "a page that gives the focus itself is left alone");
  } finally {
    delete globalThis.ResizeObserver;
  }
});
