// The family Data on /help/components (pages/help.js): each builder of lib/ui/data.js in each state that the section Data
// of Figma's Components page draws, under Figma's names and with its words, so that the two are held side by side. A
// state that a page needs and Figma lacks is drawn there first, then here.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { agentMark, blockedByMark, epicIcon, labelPill, progressMeter } from "./issues.js";
import { agentStates } from "./issueviews.js";
import { branchStatusIcon, issueStatuses, issueStatusIcon } from "./statusicons.js";
import { section, states } from "./specimens.js";
import { ghostButton, iconButton, secondaryButton, valueButton } from "./ui/actions.js";
import { card, listOf, listRow } from "./ui/containers.js";
import { actionsCell, actionsColumn, amountCell, amountMeter, bars, boardCell, boardColumn, boardLane, boardNote, cardBranch, cardFact, cardMore, cell, cellBranch, cellIssue, cellLed, cellLines, cellNothing, cellSays,
  cellTags, codeCell, columnsOfStops, draggedCardClass, draggedColumnClass, draggedRowClass, dropLineClasses, figure, groupRow, historyOf, historyStep, issueCard, liftedRowClass, limitTone, lineOfStops, lowBars, lowMeter, menuCell,
  meter, mutedCell, noteRow, numberCell, numberedSteps, objectChange, objectChanges, outcomes, part, partsOf, pickedCardClass, rail, railRow, railRows, rowOfCounts, shareMeter, statistic, statistics, stopRow, stopRows, table, tableBody,
  tableRow, takingCellClass, tickCell, tickColumn, timeCell } from "./ui/data.js";
import { checkbox } from "./ui/forms.js";
import { agentAvatar, avatarStack, personAvatar, unclaimedAvatar } from "./ui/people.js";
import { pill, statusIcon, statusWord } from "./ui/status.js";

// ground is the raised surface that a component stands on in Figma's section.
const ground = (...parts) => card({ class: "specimens-ground" }, parts);

const pushes = [{ state: "done", word: "Push", note: "4 commits" }, { state: "failed", word: "Checks", note: "ci/test failed" }, { state: "needs-you", word: "Review", note: "Waits for you" },
  { state: "agent", word: "Preview", note: "Builder sets it up" }, { state: "now", word: "Queue", note: "Second in line" }, { state: "next", word: "Live" }];
const steps = [{ state: "done", word: "clone", note: "6 s" }, { state: "live", word: "images", note: "Image · 2 min 40 s" }, { state: "failed", word: "go test", note: "1 min 05 s" }, { state: "now", word: "go build", note: "38 s" },
  { state: "agent", word: "Builder #7", note: "12 min" }, { state: "needs-you", word: "approve", note: "Waits for you" }, { state: "next", word: "upload" }];
const skipped = { state: "next", says: "Skipped", glyph: "minus", word: "publish" };
// roots are the roots of a delivery in the order that they start: each column's caption and stops.
const roots = [["First", [{ state: "done", word: "images", note: "Image · 41 s" }, { state: "done", word: "network", note: "Terraform · 12 s" }]], ["Then", [{ state: "done", word: "infra", note: "Terraform · 1 min 05 s" }, { state: "failed", word: "cache", note: "Helm · 9 s" }]],
  ["Last", [{ state: "now", word: "storefront", note: "Kubernetes · 8 s" }, { state: "next", word: "worker", note: "Kubernetes" }]]];
// inColumns are roots as Columns of stops, their second column's second stop picked, or held in a state that a pointer or the keyboard gives.
const inColumns = (more) => columnsOfStops("Roots", roots.map(([caption, stops], i) => ({ caption, went: i === 0, stops: linked(stops, i === 1 ? 1 : -1, more) })));
// versions are the stops of an artifact's versions, each told by its number.
const versions = [["done", "First draft", "Builder, 2 days ago"], ["done", "After the review", "Builder, yesterday"], ["live", "A line for the grace", "Noa Levi, 40 minutes ago"]].map(([state, word, note], i) => ({ state, word, note, number: i + 1, says: "Version " + (i + 1) }));
// linked are stops that open what they stand for, the one at index selected, or held in a state that a pointer or the
// keyboard gives.
const linked = (stops, index, more = { selected: true }) => stops.map((stop, i) => ({ ...stop, href: "#", ...(i === index ? more : {}) }));
// upTo are the stops of a branch's line, done up to the one at index, which is in state.
const upTo = (index, state) => ["Push", "Checks", "Preview", "Review", "Queue", "Live"].map((word, i) => ({ word, state: i < index ? "done" : i === index ? state : "next" }));

// toMain are branches on their way to main, one of which waits for the viewer.
const branchStops = ["Push", "Checks", "Preview", "Review", "Queue", h("code", {}, "main")];
const goneTo = (index, state) => branchStops.map((word, i) => ({ word: i === 5 ? "Live" : word, state: i < index ? "done" : i === index ? state : "next" }));
const more = () => iconButton("ellipsis", "More");
const toMain = (attrs = {}) => stopRows("Branches", branchStops, [
  stopRow({ lead: personAvatar("Noa Levi", { size: 28 }), tone: "info", title: "fix/webhook-retries", number: "#417", href: "#", meta: "3 commits \u00b7 9 minutes ago", stops: goneTo(4, "now"), words: statusWord("info", "list-ordered", "In queue"), says: "First in line", ends: [more()] }),
  stopRow({ lead: agentAvatar("Builder", { size: 28 }), tone: "success", title: "agent/kf-57-annotation-api", number: "#418", href: "#", meta: "6 commits \u00b7 20 minutes ago", stops: goneTo(4, "ready"), words: statusWord("success", "circle-check", "Ready"), says: "Every requirement is met", waits: true, ends: [secondaryButton("Merge", { size: "m", glyph: "git-merge" }), more()], ...attrs }),
  stopRow({ lead: personAvatar("Dana Cohen", { size: 28 }), tone: "info", title: "eng-431-usage-export", number: "#423", href: "#", meta: "3 commits \u00b7 just now", stops: goneTo(1, "now"), words: statusWord("info", "loader-circle", "Processing"), says: "Checks running, 1 of 3", ends: [more()] })],
  { toMain: { caption: ["Sorted by how close each branch is to ", h("code", {}, "main")], others: "Moving without you" } });

// deliveries is a list of Rows of stops for environments, with more on the first of them, or only that one with alone.
const deliveryStops = ["Commit", "Images", "Objects", "Checks", "Live"];
const wentTo = (index, state) => deliveryStops.map((word, i) => ({ word, state: i < index ? "done" : i === index ? state : "next" }));
const deliveries = (more = {}, { alone = false, ...options } = {}) => stopRows("Environments", deliveryStops, [
  stopRow({ glyph: "rocket", tone: "success", title: "production", href: "#", meta: "from main", stops: wentTo(4, "live"), words: "Live, 14 minutes ago", ...more }),
  ...(alone ? [] : [stopRow({ glyph: "git-branch", tone: "info", title: "feature/push-worker", href: "#", meta: "#412", stops: wentTo(2, "now"), words: "Applying objects" }),
    stopRow({ glyph: "git-branch", tone: "danger", title: "noa/invites", href: "#", meta: "#421", stops: wentTo(1, "failed"), words: "Copying images failed" }),
    stopRow({ glyph: "git-branch", tone: "warning", title: "agent/kf-57-api", href: "#", meta: "#418", stops: wentTo(2, "needs-you"), words: "Waits for approval" }),
    stopRow({ glyph: "tag", tone: "neutral", title: "staging", href: "#", meta: "from tags v*", words: "Nothing delivered yet" })])], options);

const branch = (name, tone, reason, more = {}) => ({ name, tone, reason, href: "#", ...more });
const agent = { agent: true };
const stages = (...branches) => ["Push", "Checks", "Preview", "Review", "Queue"].map((name, i) => ({ name, branches: branches[i] || [] }));
const moving = (more = {}) => stages([branch("#424 agent/kf-65-run-cost", "ai", "Builder works on it", agent)], [branch("#412 feature/push-worker", "danger", "Blocked: ci/test failed", more)], [],
  [branch("#421 noa/invites", "warning", "Waits for your review"), branch("#419 agent/kf-61-rotate", "warning", "Waits for your review", agent), branch("#418 agent/kf-57-api", "success", "Ready to merge", agent)], [branch("#417 noa/webhooks", "info", "First in line")]);
// mainIs are how a repository's main stands, as its rail or its row says it.
const mainIs = { live: { tone: "success", glyph: "circle-check", words: "Live 1 h ago" }, delivering: { tone: "info", glyph: "loader-circle", words: "Delivering" }, failed: { tone: "danger", glyph: "circle-x", words: "Delivery failed" }, quiet: { tone: "neutral", glyph: "circle-dot", words: "No environments" } };
const railOf = (name, itsStages, main, options) => rail("Open branches of " + name, itsStages, main, options);
// crowded is a stage with more branches at it than a rail has room for.
const crowded = () => stages([], [branch("#431 noa/labels", "info", "Checks run"), branch("#430 noa/icons", "info", "Checks run"), branch("#429 agent/kf-70-search", "ai", "Builder works on it", agent)]).map((stage, i) => (i === 1 ? { ...stage, more: { words: "+4", says: "4 more at Checks", href: "#" } } : stage));
// repositoryRow is a Row of a rail of a repository, as a list of size shows it, with parts in place of its own.
const repositoryRow = (size, parts = {}) => railRow({ glyph: "folder-git-2", tone: "info", title: "cobranch", href: "#", meta: "The platform itself: Git, jobs, delivery and agents", rail: railOf("cobranch", moving(), size === "large" ? mainIs.live : null, { size }), state: mainIs.live, moving: "7 moving,", waits: "2 wait for you",
  movingTitle: "9 open branches", faces: avatarStack("Who works on cobranch", [personAvatar("Noa Levi", { size: 24 }), agentAvatar("Builder", { size: 24 })]), note: size === "small" ? "Pushed 4 min ago" : null, ...parts });
const quietRow = (size) => repositoryRow(size, { tone: size === "large" ? "warning" : "success", title: "handbook", meta: null, rail: railOf("handbook", stages(), size === "large" ? mainIs.quiet : null, { size }), state: mainIs.quiet, moving: "Nothing is moving", waits: null, movingTitle: null, faces: null, note: size === "small" ? "Pushed 6 Dec" : null });
const railColumns = () => ["Push", "Checks", "Preview", "Review", "Queue", h("code", {}, "main")];

// meters are a Meter in each tone: its tone, label, amount, what that is out of, and its share.
const meters = [[limitTone(0.42), "Job minutes", "8,412", " of 20,000", 0.42], ["ai", "Agents' spend", "$41.20", " of $120.00", 0.34], ["success", "Viewed", "7", " of 12 files", 7 / 12],
  [limitTone(0.86), "Storage", "43", " of 50 GiB", 0.86], [limitTone(1.04), "Job minutes", "20,800", " of 20,000", 1.04]];
// counts are an organization's Counts, the first held in a state that a pointer or the keyboard gives.
const counts = (held) => [{ glyph: "folder-git-2", amount: "6", words: "repositories", href: "#", ...held }, { glyph: "git-branch", amount: "5", words: "branches ready, 2 blocked", href: "#" }, { glyph: "users", amount: "6", words: "people", href: "#" }];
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
const copyKey = (key) => iconButton("copy", "Copy issue key " + key);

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
// groupIcon is a status's icon before a group's name, which says its word.
const groupIcon = (s) => statusIcon(s.tone, s.icon);
// cells are the Table cell in each of its kinds, by the kind's name.
const cells = [["Text", cell("Production")], ["Link pointed at", cell(h("a", { href: "#", "data-held": "hover" }, "storefront"))], ["Cut", cell("Rotate the signing keys, then tell each repository that takes a delivery from the old ones when they stop working, and what its next delivery needs so that nobody waits for one that can no longer start", { cut: true })], ["Muted", mutedCell("35 min ago")], ["Mono", codeCell("e41b6a2")],
  ["Mono with icon", codeCell(cellLed(icon("folder-git-2"), "storefront", { href: "#" }))], ["Number", numberCell("1,220")], ["Amount", amountCell(amountMeter("Spend of docs", "$5.10", 0.17, { tone: "ai" }))], ["Person", cell(noa())], ["Agent", cell(builder())],
  ["Unassigned", cell(cellNothing("Unassigned"))], ["Nothing", cell(cellNothing())], ["Status word", cell(statusWord("success", "circle-check", "Succeeded"))], ["Two lines", cell(cellLines("release-bot", "Pushes the version tags"))],
  ["Three lines", cell(cellLines("Run #41", "The log of test, line 3 · 2 days ago", "Why: rotated on Monday"))],
  ["Two lines with icon", cell(cellLed(icon("folder-git-2"), cellLines(h("code", {}, "storefront"), "The shop's pages and its cart"), { href: "#" }))],
  ["Two lines with agent", cell(cellLed(agentAvatar("Builder", { size: 32 }), cellLines("Builder", "Builds what an issue asks"), { href: "#" }))],
  ["Issue", cell(cellIssue([issueStatusIcon(issueStatuses.in_progress)], [issueKey("KF-42"), copyKey("KF-42")], "Show pushes as they land", [blockedByMark({ blockedBy: ["KF-57"] })]), { wide: true })],
  ["Issue in two lines", cell(cellLed(groupIcon(issueStatuses.in_progress), [cellLines("Show pushes as they land", [issueKey("KF-42"), " ", cellSays("danger", "Blocked by KF-57")]), personAvatar("Noa Levi", { size: 28, alone: true })]), { wide: true })],
  ["Branch", codeCell(cellBranch(branchStatusIcon({ tone: "neutral" }), h("a", { href: "#" }, "#412"), lineOfStops("The stops of feature/push-worker", upTo(2, "failed"), { size: "mini" }), iconButton("copy", "Copy branch name feature/push-worker")))],
  ["Tags", cell(cellTags([pill("bug", { tone: "danger" }), pill("api", { tone: "info" })]))], ["Progress", cell(shareMeter("Issues delivered", 7 / 12, "7 of 12", { tone: "success", fill: true }))],
  ["Menu", menuCell(valueButton("High", { size: "xs" }))], ["Time", timeCell("35 min ago")], ["Tick", tickCell(checkbox({ "aria-label": "Pick KF-42" }))], ["Actions", actionsCell([ghostButton("Rotate", { size: "xs" }), iconButton("ellipsis", "More")])]];
// rows are the Table row in each of its states, by the state's name.
const rows = [["Default", {}], ["Hover", { "data-held": "hover" }], ["Selected", { selected: true }], ["Muted", { muted: true }], ["Dragging", { class: draggedRowClass }], ["Lifted", { class: liftedRowClass }], ["Drop before", { class: dropLineClasses.before }], ["Drop after", { class: dropLineClasses.after }]]
  .map(([name, state]) => tableRow([cell(name), cell("Rotate the signing keys"), cell(noa()), mutedCell("35 min ago"), numberCell("12")], state));
const inReview = () => [groupIcon(issueStatuses.in_review), "In review", 2];

// onPage is a Table on its page as a view of issues has it, holding bodies, columns after those of every such view.
const onPage = (label, bodies, columns = [{ name: "Priority", width: "112px" }, { name: "Branch", width: "196px" }, { name: "Updated", time: true, width: "96px" }]) =>
  table(label, [tickColumn, { name: "Issue", leastWidth: "240px" }, ...columns], bodies, { onPage: true, fixed: true, class: "specimens-wide" });
// namesOnPage are its columns' names in each of their states.
const namesOnPage = () => onPage("Names on its page", tableBody(), [["Default", {}], ["Pointed at", { "data-held": "hover" }], ["Dragging", { class: draggedColumnClass }], ["Drop before", { class: dropLineClasses.before }], ["Drop after", { class: dropLineClasses.after }]]
  .map(([name, state]) => ({ name, width: "120px", draggable: "true", resize: () => null, ...state })));
// issueRow is a row of it, whose issue is named after the row's state.
const issueRow = (subject, attrs = {}) => tableRow([tickCell(checkbox({ "aria-label": "Pick " + subject, checked: attrs.selected })), cell(cellIssue([issueStatusIcon(issueStatuses.in_progress)], [issueKey("KF-42"), copyKey("KF-42")], subject, [blockedByMark({ blockedBy: ["KF-57"] }, { brief: true })]), { wide: true }),
  menuCell(valueButton([icon("signal-high"), "High"], { size: "xs" })), codeCell(cellBranch(branchStatusIcon({ tone: "neutral" }), h("a", { href: "#" }, "#412"), lineOfStops("The stops of feature/push-worker", upTo(3, "agent"), { size: "mini" }), iconButton("copy", "Copy branch name feature/push-worker"))), timeCell("35 min ago")], attrs);
const rowsOnPage = () => [["Default", {}], ["Pointed at", { "data-held": "hover" }], ["Picked", { selected: true }], ["Focused", { "data-held": "focus" }], ["Dragging", { class: draggedRowClass }], ["Lifted", { class: liftedRowClass }], ["Drop before", { class: dropLineClasses.before }], ["Drop after", { class: dropLineClasses.after }]]
  .map(([subject, state]) => issueRow(subject, state));
// groupsOnPage are its Table group in each state, apart or in a tree, and what stands in the place of rows that load, or
// that failed to.
const groupsOnPage = (tree) => {
  const group = (lead, name, count, more) => groupRow(lead, name, count, 5, { tree, toggle: () => null, ...more }), delivered = groupIcon(issueStatuses.delivered);
  return [tableBody(group(...inReview(), { open: true })), ...(tree ? [tableBody([group(personAvatar("Noa Levi"), "Noa Levi", 1, { level: 2, open: true }), issueRow("Second level")])] : [tableBody([group(...inReview(), { open: true, "data-held": "focus" }), issueRow("Focus")])]),
    tableBody(group(delivered, "Delivered", 14, { open: false })), tableBody(group(delivered, "Pointed at", 14, { open: false, "data-held": "hover" })), tableBody(group(delivered, "Nothing in it", 0, { open: false })),
    ...(tree ? [] : [tableBody([group(...inReview(), { open: true }), noteRow("loader-circle", "Loading 2 issues", 5)]), tableBody([group(...inReview(), { open: true }), noteRow("circle-x", ["These issues didn’t load. Cobranch doesn’t answer.", ghostButton("Try again", { size: "xs" })], 5, { failed: true })])])];
};

// onBoard is a part of a board as wide as a column of it.
const onBoard = (...parts) => h("div", { class: "specimens-board" }, parts);
// pushesCard is the Issue card of one issue, with parts in place of its own, and attrs.
const pushesCard = (parts = {}, attrs = {}) => issueCard({ head: [issueKey("KF-42"), statusIcon("danger", "triangle-alert", "Urgent priority"), copyKey("KF-42")], subject: "Show pushes before the client returns", marks: [blockedByMark({ blockedBy: ["KF-57"] })],
  branches: [cardBranch(branchStatusIcon({ tone: "danger" }), h("a", { href: "#" }, "#412"))], person: personAvatar("Noa Levi", { alone: true }), ...parts }, attrs);
// everyProperty are the parts of a card that shows all that an issue may have.
const everyProperty = { head: [issueKey("KF-65"), icon("signal-low", "Low priority"), h("span", { title: "Size" }, "M"), copyKey("KF-65")], end: issueStatusIcon(issueStatuses.in_progress), subject: "Show what a run cost on its page", epic: cardFact(icon("boxes"), "What agents cost"),
  marks: [blockedByMark({ blockedBy: ["KF-57"] }), agentMark({ drive: { state: "working" } })], labels: [labelPill({ name: "api", color: "blue" }), labelPill({ name: "runs", color: "gray" })],
  facts: [cardFact(icon("folder-git-2"), h("code", {}, "cobranch")), cardFact(icon("user"), "By Arik Kfir"), cardFact(icon("clock"), "Created 21 Dec"), cardFact(icon("clock"), "2 min ago"), cardFact(icon("circle-check"), "Closed 27 Dec")],
  branches: [...["info", "success", "neutral"].map((tone, i) => cardBranch(branchStatusIcon({ tone }), h("a", { href: "#" }, "#" + (424 - i)))), cardMore("+2 more branches")],
  person: agentAvatar("Builder", { alone: true }) };
// cards are the Issue card in each of its states, and with each of what it may hold: the state's name, its attributes and
// its parts.
const cards = [["Card", {}], ["Pointed at", { "data-held": "hover" }], ["Picked", { class: pickedCardClass }], ["Focused", { "data-held": "focus" }], ["Dragging", { class: draggedCardClass }], ["Saving", { saving: true }],
  ["Drop before", { class: dropLineClasses.before }], ["Drop after", { class: dropLineClasses.after }], ["Agent", {}, { marks: [agentMark({ drive: { state: "needs_you" } })], branches: [], person: agentAvatar("Builder", { alone: true }) }],
  ["Unassigned", {}, { marks: [], branches: [], person: unclaimedAvatar(null, { alone: true }) }], ["Epic", {}, { head: [epicIcon({ kind: "epic" }), issueKey("KF-64"), copyKey("KF-64")], subject: "What agents cost", marks: [], branches: [], progress: progressMeter({ deliveredCount: 3, issueCount: 8 }) }],
  ["Every property", {}, everyProperty]];

// lastRuns are how the last runs of a job went, attrs the second one's.
const lastRuns = (attrs = {}) => outcomes("How the last runs of ci/test went, the latest last", [["success", "passed"], ["success", "passed"], ["neutral", "was cancelled"], ["success", "passed"], ["info", "runs"], ["danger", "failed"]]
  .map(([tone, went], i) => ({ tone, says: "#" + (1479 + i) + " " + went, href: "#", selected: i === 5, ...(i === 1 ? attrs : {}) })));

// dataSpecimens are the family's sections on the page.
export const dataSpecimens = () => [
  section("Lines", "Steps in their order, and how far they are. A stop's disc says its state, by its colour, its icon and a word for assistive technology, and a stop that has a page of its own is a link to it. Steps that start together stand under each other, in a column for each time that some start. In a card that tells of more than how far a thing is, the line is slim, and dots alone on a phone. In a row of a list it is one picture of dots, which says all of its stops.",
    [["Line of stops", "lineOfStops()"], ["Columns of stops", "columnsOfStops()"], ["Rail", "rail()"]],
    () => [states(["Large", ground(lineOfStops("The line of #412", linked(pushes, 1)))], ["Large, pointed at", ground(lineOfStops("The line of #412", linked(pushes, 1, { "data-held": "hover" })))], ["Large, focused", ground(lineOfStops("The line of #412", linked(pushes, 1, { "data-held": "focus" })))],
      ["Medium", ground(lineOfStops("Steps", linked(steps, 2), { size: "medium" }))], ["Medium, pointed at", ground(lineOfStops("Steps", linked(steps, 2, { "data-held": "hover" }), { size: "medium" }))], ["Medium, focused", ground(lineOfStops("Steps", linked(steps, 2, { "data-held": "focus" }), { size: "medium" }))],
      ["Numbered", ground(lineOfStops("Versions", linked(versions, 1), { size: "numbered" }))], ["Numbered, pointed at", ground(lineOfStops("Versions", linked(versions, 1, { "data-held": "hover" }), { size: "numbered" }))],
      ["Numbered, focused", ground(lineOfStops("Versions", linked(versions, 1, { "data-held": "focus" }), { size: "numbered" }))],
      ["Vertical", ground(lineOfStops("Steps", linked([...steps, skipped], 2), { size: "vertical" }))], ["Vertical, pointed at", ground(lineOfStops("Steps", linked(steps.slice(0, 2), 0, { "data-held": "hover" }), { size: "vertical" }))],
      ["Vertical, focused", ground(lineOfStops("Steps", linked(steps.slice(0, 2), 0, { "data-held": "focus" }), { size: "vertical" }))],
      ["Slim, in a card", ground(lineOfStops("The line of #412", [...upTo(4, "ready").slice(0, 2), { state: "next", glyph: "minus", says: "Skipped", word: "Preview" }, ...upTo(4, "ready").slice(3)].map((stop) => (stop.state === "ready" ? { ...stop, note: "Ready to merge" } : stop)), { size: "slim" }))],
      ["Of a dry run", ground(lineOfStops("Roots", linked(["infra", "storefront"].map((word) => ({ state: "dry", word, note: "8 s" })), 0), { size: "medium" }))],
      ["In columns", ground(inColumns())], ["In columns, pointed at", ground(inColumns({ "data-held": "hover" }))], ["In columns, focused", ground(inColumns({ "data-held": "focus" }))],
      ["One column alone", ground(columnsOfStops("Roots", [{ caption: "First", stops: linked(roots.flatMap(([, stops]) => stops), 3) }]))],
      ["Small", ground(lineOfStops("#412", upTo(3, "now"), { size: "small" }))],
      ["Mini", ground(h("div", { class: "specimens-stack" }, [[1, "failed"], [4, "now"], [2, "agent"], [3, "needs-you"], [4, "ready"], [5, "live"]].map(([index, state]) => lineOfStops("#412", upTo(index, state), { size: "mini" }))))],
      ["Wide", ground(lineOfStops("#412", upTo(3, "now"), { size: "wide" }))]),
    states(["Live", railOf("cobranch", moving(), mainIs.live)], ["Delivering", railOf("docs", stages([], [], [], [], [branch("#87 noa/typos", "info", "First in line")]), mainIs.delivering)],
      ["Failed", railOf("cli", stages([], [branch("#12 agent/login", "ai", "Checks run", agent)]), mainIs.failed)], ["More than fit", railOf("storefront", crowded(), mainIs.live)], ["Small", railOf("cobranch", moving(), null, { size: "small" })],
      ["Pointed at", h("div", { class: "specimens-tipped" }, railOf("cobranch", moving({ "data-held": "hover" }), mainIs.live))], ["Focused", h("div", { class: "specimens-tipped" }, railOf("cobranch", moving({ "data-held": "focus" }), mainIs.live))])]),
  section("Rows of a rail", "Things that much moves in at once, a row each: what the thing is, a dot for each branch on its way to main, and how main stands. A dot says which branch it is and why it stands there, to a pointer and to the keyboard, and opens the branch; a press anywhere else on a row opens the thing. The names of the stages stand once, over the rows, and a line under them says what a dot is. A small list, one among others on its page, does without both, and says at the end of a row how main stands. A narrow one has no rail: it says how much moves, and how main stands.",
    [["Row of a rail", "railRows() railRow()"]],
    () => [...[["Large", railRows("Repositories", railColumns(), [repositoryRow("large"), repositoryRow("large", { "data-held": "hover", title: "pointed-at" }), repositoryRow("large", { "data-held": "focus", title: "focused" }), quietRow("large")], { note: "Each dot is an open branch, at the stop it has reached." })],
      ["Small", railRows("Yours", null, [repositoryRow("small", { faces: null, owner: { words: "acme", href: "#", title: "Acme" }, tone: "ai", mark: icon("lock", "Private") }), quietRow("small")], { size: "small" })]]
      .flatMap(([size, list]) => [h("span", { class: "specimens-head" }, size), h("div", { class: "specimens-scrolled" }, h("div", { class: "specimens-1024" }, list))]),
    states(["Narrow", railRows("Repositories", railColumns(), [repositoryRow("large"), quietRow("large")])])]),
  section("Rows of stops", "Things that go the same way, a row each: what the thing is, how far it is on its line, and how it stands, in words. The names of the stops stand once, over the rows. A row rises off the page under the pointer, and stays up where the page is about it; a press anywhere on it opens the thing. One that has no line to show says the rest without it. In a narrow list the line is dots, and a phone may show the picked row alone.",
    [["Row of stops", "stopRows() stopRow()"], ["Line stop in a row", "lineOfStops({ size: \"row\" })"]],
    () => states(["Default", deliveries()], ["Hover", deliveries({ "data-held": "hover" }, { alone: true })], ["Selected", deliveries({ selected: true }, { alone: true, pickedOnPhone: true })], ["Focus", deliveries({ "data-held": "focus" }, { alone: true })],
      ["Narrow", h("div", { class: "specimens-fields" }, deliveries({ selected: true }))])),
  section("Rows of stops to main", "Branches go to main, a line down their list, each with who wrote its head, what it waits for and what can be done about it at its end. On a phone those that wait for the viewer are cards, ahead of the others.",
    [["Row of stops to main", "stopRows() stopRow()"]],
    () => states(["Default", toMain()], ["Hover", toMain({ "data-held": "hover" })], ["Focus", toMain({ "data-held": "focus" })], ["Narrow", h("div", { class: "specimens-fields" }, toMain())])),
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
  section("Things done", "What was done to each of the things that something holds, such as the objects of a delivery's root: its icon in the tone of that, its name, what else there is to know of it, and what was done to it, in a word. Why that failed stands under it.",
    [["Object change", "objectChanges() objectChange()"]],
    () => ground(objectChanges("What storefront holds", [objectChange({ tone: "danger", glyph: "x", name: "Deployment/worker", detail: "0 of 2 ready", word: "Degraded", error: "Back-off restarting failed container worker in pod worker-7d9f" }), objectChange({ tone: "info", glyph: "loader-circle", name: "Deployment/api", detail: "2 of 3 ready · changed", word: "Starting" }),
      objectChange({ tone: "success", glyph: "plus", name: "ConfigMap/settings", word: "Added" }), objectChange({ tone: "warning", glyph: "pencil", name: "Service/api", word: "Changed" }), objectChange({ tone: "danger", glyph: "trash-2", name: "Ingress/old", word: "Pruned" }), objectChange({ tone: "neutral", glyph: "check", name: "ServiceAccount/api", word: "No change" })]))),
  section("Outcomes", "How the latest of one thing went, such as the runs of a job, oldest first: a mark each, in the colour of how it went, that says so under the pointer and opens it. The one that the page is about is taller.",
    [["Outcome", "outcomes()"]],
    () => states(["Default", lastRuns()], ["Hover", lastRuns({ "data-held": "hover" })], ["Focus", lastRuns({ "data-held": "focus" })])),
  section("Steps", "What to do in order, in an MDX page or an issue's description. Each step's number sits in a disc, with a line down to the next.", [["Step", "numberedSteps()"]],
    () => ground(numberedSteps([["Read the plan", "It lists every object that the delivery will change."], ["Apply the plan", "The delivery starts by itself once it is approved."]]
      .map(([title, says]) => [h("p", { class: "specimens-title" }, title), h("p", { class: "muted-paragraph" }, says)])))),
  section("Meters", "How much of a limit is used, or how much of a set is done. Ink measures machines and storage, violet what agents spend, and green what is done. From 80% of a limit the track is amber, and from 100% red. An amount without a limit has no track, and one that measures a thing with a page of its own, such as a task, is a link to it.",
    [["Meter", "meter() shareMeter() amountMeter() lowMeter()"]],
    () => states(["Labelled", ground(h("div", { class: "specimens-fields" }, meters.map(([tone, label, amount, rest, share]) => meter(label, amount, rest, share, { tone })), meter("Preview hours", "310", ", without a limit")))],
      ["Link, pointed at", ground(h("div", { class: "specimens-fields" }, linkedMeter("hover")))], ["Link, focused", ground(h("div", { class: "specimens-fields" }, linkedMeter("focus")))],
      ["Share", ground(h("div", { class: "specimens-fields" }, meters.map(([tone, label, , , share]) => shareMeter(label, share, Math.round(100 * share) + "%", { tone }))))],
      ["Share, at the end of a row", ground(listOf([["folder-git-2", "Repositories", "12 of 50", 0.24], ["git-branch", "Git data", "8.7 of 10 GiB", 0.87], ["archive", "Run artifacts", "5 of 5 GiB", 1]].map(([glyph, title, meta, share]) =>
        listRow({ glyph, title, meta }, shareMeter(title, share, Math.round(100 * share) + "%", { tone: limitTone(share), row: true })))))],
      ["Share, as wide as its cell", ground(shareMeter("Issues delivered", 7 / 12, "7 of 12", { tone: "success", fill: true }), shareMeter("Files viewed", 7 / 12, null, { tone: "success", fill: true }))],
      ["Amount", ground(h("div", { class: "specimens-fields" }, amountMeter("Spend of cobranch", "$29.40", 1, { tone: "ai" }), amountMeter("Spend of docs", "$5.10", 0.17, { tone: "ai" }), amountMeter("Job minutes of docs", "150", 0.19)))],
      ["Low, in a narrow column", h("div", { class: "specimens-aside" }, h("div", { class: "specimens-stack" }, lowMeter("Go", 0.71, "71%"), lowMeter("JavaScript", 0.17, "17%")))])),
  section("Figures", "One number of a page, under the words that say what it counts. A note beside it says what it is out of or, in a tone, what is wrong.", [["Figure", "figure()"]],
    () => states(["No note", ground(figure("Open issues", "9"))], ["Plain note", ground(figure("What agents spent", "$41.20", "of $120.00"))], ["Large", ground(figure("What agents spent", "$41.20", "over 42 tasks", { large: true }))], ["Toned note", ground(figure("Agents at their limit", "2", "Builder and Reviewer wait", { tone: "danger" }))])),
  section("Counts", "How many of each thing there are now, in a row that wraps. Each is a link to the page that lists them.", [["Count", "rowOfCounts()"]],
    () => states(["Default", rowOfCounts("The organization now", counts())], ["Pointed at", rowOfCounts("The organization now", counts({ "data-held": "hover" }))], ["Focused", rowOfCounts("The organization now", counts({ "data-held": "focus" }))])),
  section("Statistics", "One number of several that stand together in a narrow column, two in a row, over the words that say what it counts.", [["Statistic", "statistics() statistic()"]],
    () => states(["Four", h("div", { class: "specimens-aside" }, statistics(statistic("31", "branches merged"), statistic("42 min", "push to live, median"), statistic("94%", "of 1,120 runs passed"), statistic("28", "deliveries, 1 failed")))])),
  section("Bars", "A value by day, under the figure of its total. Violet is agents' work and money, ink is machines'. A single series fades every day but the last; a day that is pointed at or focused is solid, under a tooltip of its day and value, and the arrow keys move between the days. While at most one day has a value, that value and its day stand in the bars' place.",
    [["Bars", "bars() lowBars()"]], () => h("div", { class: "specimens-row" }, [["AI", bars("Tasks per day", "42", "in 30 days", tasks, { tone: "ai" })], ["Ink", bars("Job minutes per day", "1,220", "in 30 days", minutes)],
      ["Pointed at", bars("Tasks per day", "42", "in 30 days", pointedAt(tasks, 10, "hover"), { tone: "ai" })], ["Focused", bars("Tasks per day", "42", "in 30 days", pointedAt(tasks, 1, "focus"), { tone: "ai" })],
      ["One day", bars("Tasks per day", "3", "in 30 days", lone(3), { tone: "ai" })], ["No day", bars("Tasks per day", "0", "in 30 days", lone(0), { tone: "ai" })],
      ["Stacked", bars("Commits per day", "181", "in 30 days", commits, { stack: [{ tone: "inverse", words: "108 by people" }, { tone: "ai", words: "73 by agents", agent: true }] })],
      ["Stacked, in a narrow column", lowBars("Commits per day", "181 commits", commits, { stack: [{ tone: "inverse", words: "108 by people" }, { tone: "ai", words: "73 by agents", agent: true }], class: "specimens-aside" })]]
      .map(([words, drawn]) => h("div", { class: "specimens-stack" }, h("span", { class: "specimens-head" }, words), card({ class: "specimens-ground specimens-card" }, drawn))))),
  section("Tables", "Objects of one kind, a row each: branches, runs, members. The whole row answers the pointer, and a row that leads somewhere names it in its first cell. Names in code, such as a branch, are mono; figures align right, under a head that does. Narrower than its columns, a table scrolls sideways inside its ground, which the keyboard reaches when nothing in it takes the focus.",
    [["Table", "table() tableBody()"], ["Table header cell", "table()"], ["Table row", "tableRow()"], ["Table cell", "cell() mutedCell() codeCell() numberCell() amountCell() timeCell() menuCell() tickCell() actionsCell()"]],
    () => [repositories("Repositories"), repositories("Repositories, focused", { tabindex: "0", "data-held": "focus" }),
    card({ title: "By repository", meta: "this month", class: "specimens-wide" }, repositories("By repository")),
    heads(), table("Rows", ["State", "Issue", "Assignee", "Updated", { name: "Tasks", number: true }], tableBody(rows), { cut: true, class: "specimens-wide" }),
    table("Cells", [{ name: "Kind", width: "200px" }, "Cell"], tableBody(cells.map(([kind, drawn]) => tableRow([mutedCell(kind), drawn]))), { fixed: true, class: "specimens-wide" })]),
  section("Tables on their page", "A table that is what its page is for, such as a view's issues, lies on the page itself: no ground, and no line between rows. The row pointed at gets a ground, and shows what it offers: a box that picks it, and Copy beside its key and its branch. A picked one keeps an outline. A column's name is dragged to move it, and its edge to size it. A group's name opens and closes its rows, and in a tree an arrow says which. In the place of rows that load, or that didn't, a line says so. On a phone it is a list of two lines a row.",
    [["Table names on its page", "table()"], ["Table row on its page", "tableRow() noteRow()"], ["Table group on its page", "groupRow()"]],
    () => [namesOnPage(), onPage("Rows on its page", tableBody(rowsOnPage())), onPage("Groups apart", groupsOnPage(false)), onPage("Groups in a tree", groupsOnPage(true))]),
  section("Boards", "Issues as cards, in a column for each value that they share, and in lanes across them. A column's name is under a stop, with a line to the next one where its cards go there. A lane's head closes the lane and opens it again, and an epic's name there is the link to it. A card says what holds its issue and who has it, and shows only the properties that the view picked. One pointed at shows Copy, for its key. While a card is dragged, the cell that takes it gets a ground, and a line says where the card would land. A cell says in its place that its cards load, or that they didn't.",
    [["Board column", "boardColumn()"], ["Board lane", "boardLane()"], ["Board cell", "boardCell() boardNote()"], ["Issue card", "issueCard()"]],
    () => [states(["Column", onBoard(boardColumn(groupIcon(issueStatuses.in_review), "In review", 2, { onward: true }))], ["Column, the last on its way", onBoard(boardColumn(groupIcon(issueStatuses.delivered), "Delivered", 14))],
      ["Column of a person", onBoard(boardColumn(personAvatar("Noa Levi", { size: 24 }), "Noa Levi", 3))], ["Lane", onBoard(boardLane(groupIcon(agentStates.needs_you), "Needs you", 2, { open: true }))], ["Lane, closed", onBoard(boardLane(groupIcon(agentStates.needs_you), "Needs you", 2, { open: false }))],
      ["Lane of a person", onBoard(boardLane(personAvatar("Noa Levi"), "Noa Levi", 3, { open: true }))], ["Lane of an epic", onBoard(boardLane(icon("boxes"), "KF-64 What agents cost", 3, { open: true, nameLink: { href: "#" } }))]),
    h("div", { class: "specimens-row" }, cards.map(([name, attrs, parts]) => h("div", { class: "specimens-stack" }, h("span", { class: "specimens-head" }, name), onBoard(boardCell([pushesCard(parts, attrs)]))))),
    states(["Cell that takes the card", onBoard(boardCell([pushesCard(), pushesCard({}, { class: dropLineClasses.before })], { class: takingCellClass }))], ["Cell that loads", onBoard(boardCell(boardNote("loader-circle", "Loading 12 issues")))],
      ["Cell that failed", onBoard(boardCell(boardNote("circle-x", "These issues didn’t load. Cobranch doesn’t answer.", { failed: true, action: secondaryButton("Try again", { size: "xs" }) })))])]),
];
