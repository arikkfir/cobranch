// The family Data on /help/components (pages/help.js): each builder of lib/ui/data.js in each state that the section Data
// of Figma's Components page draws, under Figma's names and with its words, so that the two are held side by side. A
// state that a page needs and Figma lacks is drawn there first, then here.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { branchStatusIcon, issueStatuses, issueStatusIcon } from "./statusicons.js";
import { section, states } from "./specimens.js";
import { ghostButton, iconButton, valueButton } from "./ui/actions.js";
import { card } from "./ui/containers.js";
import { actionsCell, actionsColumn, bars, cell, cellBranch, cellIssue, cellLed, cellLines, cellNothing, cellTags, codeCell, draggedRowClass, dropLineClasses, figure, groupHead, groupRow, historyOf, historyStep, limitTone, lineOfStops, menuCell, meter, mutedCell, numberCell, numberedSteps, part, partsOf, rail, shareMeter, stopRow, stopRows, table, tableBody, tableRow } from "./ui/data.js";
import { agentAvatar, personAvatar } from "./ui/people.js";
import { pill, statusIcon, statusWord } from "./ui/status.js";

// ground is the raised surface that a component stands on in Figma's section.
const ground = (...parts) => card({ class: "specimens-ground" }, parts);

const pushes = [{ state: "done", word: "Push", note: "4 commits" }, { state: "failed", word: "Checks", note: "ci/test failed" }, { state: "needs-you", word: "Review", note: "Waits for you" },
  { state: "agent", word: "Preview", note: "Builder sets it up" }, { state: "now", word: "Queue", note: "Second in line" }, { state: "next", word: "Live" }];
const steps = [{ state: "done", word: "clone", note: "6 s" }, { state: "live", word: "images", note: "Image · 2 min 40 s" }, { state: "failed", word: "go test", note: "1 min 05 s" }, { state: "now", word: "go build", note: "38 s" },
  { state: "agent", word: "Builder #7", note: "12 min" }, { state: "needs-you", word: "approve", note: "Waits for you" }, { state: "next", word: "upload" }];
const skipped = { state: "next", says: "Skipped", glyph: "minus", word: "publish" };
// versions are the stops of an artifact's versions, each told by its number.
const versions = [["done", "First draft", "Builder, 2 days ago"], ["done", "After the review", "Builder, yesterday"], ["live", "A line for the grace", "Noa Levi, 40 minutes ago"]].map(([state, word, note], i) => ({ state, word, note, number: i + 1, says: "Version " + (i + 1) }));
// linked are stops that open what they stand for, the one at index selected, or held in a state that a pointer or the
// keyboard gives.
const linked = (stops, index, more = { selected: true }) => stops.map((stop, i) => ({ ...stop, href: "#", ...(i === index ? more : {}) }));
// upTo are the stops of a branch's line, done up to the one at index, which is in state.
const upTo = (index, state) => ["Push", "Checks", "Preview", "Review", "Queue", "Live"].map((word, i) => ({ word, state: i < index ? "done" : i === index ? state : "next" }));

// deliveries is a list of Rows of stops for environments, with more on the first of them, or only that one with alone.
const deliveryStops = ["Commit", "Images", "Objects", "Checks", "Live"];
const wentTo = (index, state) => deliveryStops.map((word, i) => ({ word, state: i < index ? "done" : i === index ? state : "next" }));
const deliveries = (more = {}, { alone = false, ...options } = {}) => stopRows("Environments", deliveryStops, [
  stopRow({ glyph: "rocket", tone: "success", title: "production", href: "#", meta: "from main", stops: wentTo(4, "live"), words: "Live, 14 minutes ago", ...more }),
  ...(alone ? [] : [stopRow({ glyph: "git-branch", tone: "info", title: "feature/push-worker", href: "#", meta: "#412", stops: wentTo(2, "now"), words: "Applying objects" }),
    stopRow({ glyph: "git-branch", tone: "danger", title: "noa/invites", href: "#", meta: "#421", stops: wentTo(1, "failed"), words: "Copying images failed" }),
    stopRow({ glyph: "git-branch", tone: "warning", title: "agent/kf-57-api", href: "#", meta: "#418", stops: wentTo(2, "needs-you"), words: "Waits for approval" }),
    stopRow({ glyph: "tag", tone: "neutral", title: "staging", href: "#", meta: "from tags v*", words: "Nothing delivered yet" })])], options);

const branch = (name, state, reason, more = {}) => ({ name, state, reason, href: "#", ...more });
const agent = { agent: true };
const stages = (...branches) => ["Pushed", "Checks", "Preview", "Review", "Queue"].map((name, i) => ({ name, branches: branches[i] || [] }));
const moving = (more = {}) => stages([branch("#424 agent/kf-65-run-cost", "now", "Builder works on it", agent)], [branch("#412 feature/push-worker", "failed", "Blocked: ci/test failed", more)], [],
  [branch("#421 noa/invites", "needs-you", "Waits for your review"), branch("#419 agent/kf-61-rotate", "needs-you", "Waits for your review", agent), branch("#418 agent/kf-57-api", "ready", "Ready to merge", agent)], [branch("#417 noa/webhooks", "now", "First in line")]);

// meters are a Meter in each tone: its tone, label, amount, what that is out of, and its share.
const meters = [[limitTone(0.42), "Job minutes", "8,412", " of 20,000", 0.42], ["ai", "Agents' spend", "$41.20", " of $120.00", 0.34], ["success", "Viewed", "7", " of 12 files", 7 / 12],
  [limitTone(0.86), "Storage", "43", " of 50 GiB", 0.86], [limitTone(1.04), "Job minutes", "20,800", " of 20,000", 1.04]];
// linkedMeter is a Meter that opens what it measures, held in a state that a pointer or the keyboard gives.
const linkedMeter = (held) => meter("#424", "$1.20", " · 24%", 0.24, { tone: "ai", whole: "its cap", href: "#", "data-held": held });

// daily is a day of December for each amount, the last today's: 42 tasks, or 1,220 minutes.
const daily = (amounts, unit) => amounts.map((amount, i) => ({ name: i === amounts.length - 1 ? "Today" : i + 4 + " Dec", amount, says: amount + " " + unit }));
const tasks = daily([4, 2, 6, 4, 0, 0, 6, 4, 2, 2, 6, 0, 0, 4, 6, 6, 4, 2, 0, 0, 4, 8, 2, 6, 8], "tasks");
const minutes = daily([52, 40, 60, 48, 5, 3, 70, 60, 52, 46, 64, 6, 3, 30, 66, 60, 50, 44, 5, 8, 50, 80, 36, 58, 72], "min");
const commits = daily([0, 2, 5, 3, 4, 3, 6, 1, 0, 4, 6, 3, 7, 4, 0, 0, 4, 5, 6, 4, 3, 1, 0, 6, 4], "").map(({ name, amount }, i) => {
  const byAgents = [1, 0, 2, 3, 1, 4, 2, 0, 0, 3, 2, 5, 1, 3, 1, 0, 2, 6, 3, 2, 4, 0, 1, 5, 4][i];
  return { name, amounts: [amount, byAgents], says: amount + " by people, " + byAgents + " by agents" };
});
// pointedAt are days, the one at index held in the state that a pointer or the keyboard gives.
const pointedAt = (days, index, held) => days.map((day, i) => (i === index ? { ...day, "data-held": held } : day));
const lone = (amount) => daily(tasks.map((_, i) => (i === tasks.length - 1 ? amount : 0)), "tasks");

const noa = () => cellLed(personAvatar("Noa Levi"), "Noa Levi"), builder = () => cellLed(agentAvatar("Builder"), "Builder");
const issueKey = (key) => h("a", { class: "issue-key-link", href: "#" }, h("code", {}, key));

// repositories is a Table of three rows, the second one pointed at.
export const repositories = (label, attrs = {}) => table(label, ["Repository", "Last run by", { name: "Updated", sorted: "descending" }, { name: "Tasks", number: true }], tableBody([["storefront", noa(), "2 min ago", "27"], ["catalogue", builder(), "35 min ago", "6"], ["docs", cellNothing("Nobody"), "4 days ago", "0"]]
  .map(([name, who, when, count], i) => tableRow([codeCell(name), cell(who), mutedCell(when), numberCell(count)], i === 1 ? { "data-held": "hover" } : {}))), { class: "specimens-wide", ...attrs });

// headCells are the columns of a Table for each state of its header cell, named after it, and heads is the Table.
const headCells = ["Default", { name: "Number", number: true }, { name: "Sorted", sorted: "descending" }, { name: "Sorted the other way", sorted: "ascending" }, { name: "Movable, pointed at", draggable: "true", resize: () => null, "data-held": "hover" },
  { name: "Focus", sort: () => null }, actionsColumn];
const heads = () => {
  const drawn = table("Header cells", headCells, tableBody(), { class: "specimens-wide" });
  drawn.querySelector("button").setAttribute("data-held", "focus");
  return drawn;
};
// cells are the Table cell in each of its kinds, by the kind's name.
const cells = [["Text", cell("Production")], ["Link pointed at", cell(h("a", { href: "#", "data-held": "hover" }, "storefront"))], ["Cut", cell("Rotate the signing keys, then tell each repository that takes a delivery from the old ones when they stop working, and what its next delivery needs so that nobody waits for one that can no longer start", { cut: true })], ["Muted", mutedCell("35 min ago")], ["Mono", codeCell("e41b6a2")],
  ["Mono with icon", codeCell(cellLed(icon("folder-git-2"), "storefront", { href: "#" }))], ["Number", numberCell("1,220")], ["Person", cell(noa())], ["Agent", cell(builder())],
  ["Unassigned", cell(cellNothing("Unassigned"))], ["Nothing", cell(cellNothing())], ["Status word", cell(statusWord("success", "circle-check", "Succeeded"))], ["Two lines", cell(cellLines("release-bot", "Pushes the version tags"))],
  ["Three lines", cell(cellLines("Run #41", "The log of test, line 3 · 2 days ago", "Why: rotated on Monday"))],
  ["Two lines with icon", cell(cellLed(icon("folder-git-2"), cellLines(h("code", {}, "storefront"), "The shop's pages and its cart"), { href: "#" }))],
  ["Two lines with agent", cell(cellLed(agentAvatar("Builder", { size: 32 }), cellLines("Builder", "Builds what an issue asks"), { href: "#" }))],
  ["Issue", cell(cellIssue([issueStatusIcon(issueStatuses.in_progress)], issueKey("KF-42"), "Show pushes as they land", [pill("Blocked by KF-57", { tone: "warning" })]), { wide: true })],
  ["Branch", codeCell(cellBranch(branchStatusIcon({ tone: "neutral" }), h("a", { href: "#" }, "feature/push-worker"), iconButton("copy", "Copy branch name feature/push-worker")))],
  ["Tags", cell(cellTags([pill("bug", { tone: "danger" }), pill("api", { tone: "info" })]))], ["Progress", cell(shareMeter("Issues delivered", 7 / 12, "7 of 12", { tone: "success", fill: true }))],
  ["Menu", menuCell(valueButton("High", { size: "xs" }))], ["Actions", actionsCell([ghostButton("Rotate", { size: "xs" }), iconButton("ellipsis", "More")])]];
// rows are the Table row in each of its states, by the state's name.
const rows = [["Default", {}], ["Hover", { "data-held": "hover" }], ["Selected", { selected: true }], ["Muted", { muted: true }], ["Dragging", { class: draggedRowClass }], ["Drop before", { class: dropLineClasses.before }], ["Drop after", { class: dropLineClasses.after }]]
  .map(([name, state]) => tableRow([cell(name), cell("Rotate the signing keys"), cell(noa()), mutedCell("35 min ago"), numberCell("12")], state));
// groupIcon is a status's icon before a group's name, which says its word.
const groupIcon = (s) => statusIcon(s.tone, s.icon);
const inReview = () => [groupIcon(issueStatuses.in_review), "In review", 2];
// groups are the Table group as a row of a table, in each of its states.
const groups = (columnCount) => [groupRow(...inReview(), columnCount, { open: true, toggle: () => null }), tableRow([cell("Open"), cell(noa())]), groupRow(personAvatar("Noa Levi"), "Noa Levi", 1, columnCount, { level: 2, open: true, toggle: () => null }), tableRow([cell("Second level"), cell(noa())]),
  groupRow(groupIcon(issueStatuses.delivered), "Delivered", 14, columnCount, { open: false, toggle: () => null }), groupRow(...inReview(), columnCount, { open: true, toggle: () => null, "data-held": "focus" }), tableRow([cell("Focus"), cell(noa())]),
  groupRow(groupIcon(issueStatuses.delivered), "Delivered", 0, columnCount, { open: false, toggle: () => null })];

// dataSpecimens are the family's sections on the page.
export const dataSpecimens = () => [
  section("Lines", "Steps in their order, and how far they are. A stop's disc says its state, by its colour, its icon and a word for assistive technology, and a stop that has a page of its own is a link to it. In a row of a list the line is one picture of dots, which says all of its stops.",
    [["Line of stops", "lineOfStops()"], ["Rail", "rail()"]],
    () => [states(["Large", ground(lineOfStops("The line of #412", linked(pushes, 1)))], ["Large, pointed at", ground(lineOfStops("The line of #412", linked(pushes, 1, { "data-held": "hover" })))], ["Large, focused", ground(lineOfStops("The line of #412", linked(pushes, 1, { "data-held": "focus" })))],
      ["Medium", ground(lineOfStops("Steps", linked(steps, 2), { size: "medium" }))], ["Medium, pointed at", ground(lineOfStops("Steps", linked(steps, 2, { "data-held": "hover" }), { size: "medium" }))], ["Medium, focused", ground(lineOfStops("Steps", linked(steps, 2, { "data-held": "focus" }), { size: "medium" }))],
      ["Numbered", ground(lineOfStops("Versions", linked(versions, 1), { size: "numbered" }))], ["Numbered, pointed at", ground(lineOfStops("Versions", linked(versions, 1, { "data-held": "hover" }), { size: "numbered" }))],
      ["Numbered, focused", ground(lineOfStops("Versions", linked(versions, 1, { "data-held": "focus" }), { size: "numbered" }))],
      ["Vertical", ground(lineOfStops("Steps", linked([...steps, skipped], 2), { size: "vertical" }))], ["Vertical, pointed at", ground(lineOfStops("Steps", linked(steps.slice(0, 2), 0, { "data-held": "hover" }), { size: "vertical" }))],
      ["Vertical, focused", ground(lineOfStops("Steps", linked(steps.slice(0, 2), 0, { "data-held": "focus" }), { size: "vertical" }))],
      ["Small", ground(lineOfStops("#412", upTo(3, "now"), { size: "small" }))],
      ["Mini", ground(h("div", { class: "specimens-stack" }, [[1, "failed"], [4, "now"], [2, "agent"], [3, "needs-you"], [5, "live"]].map(([index, state]) => lineOfStops("#412", upTo(index, state), { size: "mini" }))))]),
    states(["Live", rail("Open branches of cobranch", moving(), { state: "live", words: "Live 1 h ago" })], ["Delivering", rail("Open branches of docs", stages([], [], [], [], [branch("#87 noa/typos", "now", "First in line")]), { state: "delivering", words: "Delivering" })],
      ["Failed", rail("Open branches of cli", stages([], [branch("#12 agent/login", "now", "Checks run", agent)]), { state: "failed", words: "Delivery failed" })], ["Pointed at", h("div", { class: "specimens-tipped" }, rail("Open branches of cobranch", moving({ "data-held": "hover" }), { state: "live", words: "Live 1 h ago" }))],
      ["Focused", h("div", { class: "specimens-tipped" }, rail("Open branches of cobranch", moving({ "data-held": "focus" }), { state: "live", words: "Live 1 h ago" }))])]),
  section("Rows of stops", "Things that go the same way, a row each: what the thing is, how far it is on its line, and how it stands, in words. The names of the stops stand once, over the rows. A row rises off the page under the pointer, and stays up where the page is about it; a press anywhere on it opens the thing. One that has no line to show says the rest without it. In a narrow list the line is dots, and a phone may show the picked row alone.",
    [["Row of stops", "stopRows() stopRow()"], ["Line stop in a row", "lineOfStops({ size: \"row\" })"]],
    () => states(["Default", deliveries()], ["Hover", deliveries({ "data-held": "hover" }, { alone: true })], ["Selected", deliveries({ selected: true }, { alone: true, pickedOnPhone: true })], ["Focus", deliveries({ "data-held": "focus" }, { alone: true })],
      ["Narrow", h("div", { class: "specimens-fields" }, deliveries({ selected: true }))])),
  section("Parts and history", "Part is one of the things that something is made of, such as a workload of an environment: what it is, how much of it there is and how it stands, with the reason under it while it is unwell. History step is one time that something went through a change, newest first: a dot in the colour of how it went, on a line, with the commit that it brought and how long it took.",
    [["Part", "partsOf() part()"], ["History step", "historyOf() historyStep()"]],
    () => states(["Parts", ground(partsOf([
      part({ glyph: "box", name: "worker", kind: "Deployment", amount: "1 of 2", why: "Back-off restarting failed container worker in pod worker-7d9f", standing: statusWord("danger", "circle-x", "Unwell") }),
      part({ glyph: "box", name: "api", kind: "Deployment", amount: "3 of 3", standing: statusWord("success", "circle-check", "Healthy") }),
      part({ glyph: "package", name: "postgresql", kind: "Helm release", mark: ghostButton("Notes", { size: "xs" }), amount: "16.4.1", standing: statusWord("success", "circle-check", "Healthy") }),
      part({ glyph: "cloud", name: "infra/dns", href: "#", kind: "Terraform root", standing: statusWord("neutral", "circle-check", "Applied") })]))],
    ["History", ground(historyOf("Deliveries", [
      historyStep({ state: "now", title: "Tell a push from a retry", href: "#", code: h("code", {}, "41f0c2a"), words: "copying images · #216 · push", took: "38 s so far" }),
      historyStep({ state: "holds", title: "Show pushes as they land", href: "#", code: h("code", {}, "8d10c4e"), words: "14 minutes ago · #215 · push", took: "22 s" }),
      historyStep({ state: "failed", title: "Move the queue to its own worker", href: "#", code: h("a", { href: "#" }, "9f3c2e1"), words: "copying images failed yesterday · #214 · push", took: "1 min 05 s" }),
      historyStep({ state: "past", title: "Rotate the signing keys", href: "#", code: h("code", {}, "e41b6a2"), words: "2 days ago · #213 · Noa Levi", took: "24 s" }),
      historyStep({ state: "never", title: "Name the release", href: "#", code: h("code", {}, "77ab0d3"), words: "cancelled 3 days ago · #212 · push" })]))])),
  section("Steps", "What to do in order, in an MDX page or an issue's description. Each step's number sits in a disc, with a line down to the next.", [["Step", "numberedSteps()"]],
    () => ground(numberedSteps([["Read the plan", "It lists every object that the delivery will change."], ["Apply the plan", "The delivery starts by itself once it is approved."]]
      .map(([title, says]) => [h("p", { class: "specimens-title" }, title), h("p", { class: "muted-paragraph" }, says)])))),
  section("Meters", "How much of a limit is used, or how much of a set is done. Ink measures machines and storage, violet what agents spend, and green what is done. From 80% of a limit the track is amber, and from 100% red. An amount without a limit has no track, and one that measures a thing with a page of its own, such as a task, is a link to it.",
    [["Meter", "meter() shareMeter()"]],
    () => states(["Labelled", ground(h("div", { class: "specimens-fields" }, meters.map(([tone, label, amount, rest, share]) => meter(label, amount, rest, share, { tone })), meter("Preview hours", "310", ", without a limit")))],
      ["Link, pointed at", ground(h("div", { class: "specimens-fields" }, linkedMeter("hover")))], ["Link, focused", ground(h("div", { class: "specimens-fields" }, linkedMeter("focus")))],
      ["Share", ground(h("div", { class: "specimens-fields" }, meters.map(([tone, label, , , share]) => shareMeter(label, share, Math.round(100 * share) + "%", { tone }))))],
      ["Share, as wide as its cell", ground(shareMeter("Issues delivered", 7 / 12, "7 of 12", { tone: "success", fill: true }), shareMeter("Files viewed", 7 / 12, null, { tone: "success", fill: true }))])),
  section("Figures", "One number of a page, under the words that say what it counts. A note beside it says what it is out of or, in a tone, what is wrong.", [["Figure", "figure()"]],
    () => states(["No note", ground(figure("Open issues", "9"))], ["Plain note", ground(figure("What agents spent", "$41.20", "of $120.00"))], ["Toned note", ground(figure("Agents at their limit", "2", "Builder and Reviewer wait", { tone: "danger" }))])),
  section("Bars", "A value by day, under the figure of its total. Violet is agents' work and money, ink is machines'. A single series fades every day but the last; a day that is pointed at or focused is solid, under a tooltip of its day and value, and the arrow keys move between the days. While at most one day has a value, that value and its day stand in the bars' place.",
    [["Bars", "bars()"]], () => h("div", { class: "specimens-row" }, [["AI", bars("Tasks per day", "42", "in 30 days", tasks, { tone: "ai" })], ["Ink", bars("Job minutes per day", "1,220", "in 30 days", minutes)],
      ["Pointed at", bars("Tasks per day", "42", "in 30 days", pointedAt(tasks, 10, "hover"), { tone: "ai" })], ["Focused", bars("Tasks per day", "42", "in 30 days", pointedAt(tasks, 1, "focus"), { tone: "ai" })],
      ["One day", bars("Tasks per day", "3", "in 30 days", lone(3), { tone: "ai" })], ["No day", bars("Tasks per day", "0", "in 30 days", lone(0), { tone: "ai" })],
      ["Stacked", bars("Commits per day", "181", "in 30 days", commits, { stack: [{ tone: "inverse", words: "108 by people" }, { tone: "ai", words: "73 by agents", agent: true }] })]]
      .map(([words, drawn]) => h("div", { class: "specimens-stack" }, h("span", { class: "specimens-head" }, words), card({ class: "specimens-ground specimens-card" }, drawn))))),
  section("Tables", "Objects of one kind, a row each: branches, runs, members. The whole row answers the pointer, and a row that leads somewhere names it in its first cell. Names in code, such as a branch, are mono; figures align right, under a head that does. A group heads the rows that share a value, over a table of its own or as a row that opens and closes them. Narrower than its columns, a table scrolls sideways inside its ground, which the keyboard reaches when nothing in it takes the focus.",
    [["Table", "table() tableBody()"], ["Table header cell", "table()"], ["Table row", "tableRow()"], ["Table cell", "cell() mutedCell() codeCell() numberCell() menuCell() actionsCell()"], ["Table group", "groupHead() groupRow()"]],
    () => [repositories("Repositories"), repositories("Repositories, focused", { tabindex: "0", "data-held": "focus" }),
    card({ title: "By repository", meta: "this month", class: "specimens-wide" }, repositories("By repository")),
    heads(), table("Rows", ["State", "Issue", "Assignee", "Updated", { name: "Tasks", number: true }], tableBody(rows), { cut: true, class: "specimens-wide" }),
    table("Cells", [{ name: "Kind", width: "200px" }, "Cell"], tableBody(cells.map(([kind, drawn]) => tableRow([mutedCell(kind), drawn]))), { fixed: true, class: "specimens-wide" }),
    groupHead(...inReview()), table("Groups", ["Group", "Assignee"], tableBody(groups(2)), { class: "specimens-wide" })]),
];
