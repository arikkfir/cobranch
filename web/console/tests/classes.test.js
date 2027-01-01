// Tests that the Console's modules and stylesheets name the same classes: a class without a rule draws nothing and says
// nothing, as a rule for a class nobody writes does, so a component renamed in Figma would lose its look unseen. The
// classes of a component (assets/ui/) are its builder's to write and its stylesheet's to draw. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import * as actions from "../public/assets/lib/ui/actions.js";
import { activityChips, activityColumn, activityComment, activityEmpty, activityEntries, activityEntry, activityFold, activityHeading, activityLine, activityList, activityNews, activityPill, activityReview, filterButton, filterMenu, filterRow, showChips } from "../public/assets/lib/ui/activity.js";
import { appAndPerson, arrival, card, cardBody, cardFootnote, cardNote, cardPart, cardSection, coverCard, coverCards, emptyState, eventRow, eventsOf, eventSubject, fact, factsAcross, factsHeader, factsOf, failure, figuresOf, hero, hint, inkTile,
  invitation, invitations, leadSentence, listOf, listRow, listTitle, mixedValue, notice, noticeWith, noValue, pageHeader, pageHero, panel, panelButtons, panelForm, panelNote, panelOr, panelSection, panelViewer, reportCard, rowAside, rowStanding,
  sectionHeader, settingsCard, sideAside, sideCard, sideFacts, sideLine, sideLines, sideNote, sideSection, standing, standings, statusSentence, waitingCard, waitingCards, wayIn, waysForward, waysIn, well } from "../public/assets/lib/ui/containers.js";
import * as chat from "../public/assets/lib/ui/agentchat.js";
import { codeLines } from "../public/assets/lib/ui/code.js";
import * as conversation from "../public/assets/lib/ui/conversation.js";
import * as data from "../public/assets/lib/ui/data.js";
import { checkbox, copyField, editableWord, fieldRow, formField, ledField, option, optionsField, radio, searchField, select, selectBox, sentence, sentences, showError, swatches, switchControl, textArea, textField,
  wordPanel } from "../public/assets/lib/ui/forms.js";
import * as overlay from "../public/assets/lib/ui/overlay.js";
import { palette, paletteBranchRow, paletteRow, paletteWorkRow } from "../public/assets/lib/ui/palette.js";
import { agentAvatar, agentCard, agentChip, agentChips, agentGlance, avatarStack, machineAvatar, personAvatar, principal, principalCard, principalFace, smallAgentCard, unclaimedAvatar } from "../public/assets/lib/ui/people.js";
import * as shell from "../public/assets/lib/ui/shell.js";
import { codeChip, key, pill, statusDisc, statusIcon, statusWord } from "../public/assets/lib/ui/status.js";
import { ruledIn } from "./support/stylesheet.js";

const root = new URL("../", import.meta.url);

// withoutStates is css without its selectors that hold only in a state, by a pseudo-class or an attribute.
const withoutStates = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/[^{}]+(?=\{)/g, (selectors) => selectors.replace(/\((?:[^()]|\([^()]*\))*\)/g, "").split(",").filter((selector) => !/[:[]/.test(selector)).join(","));

// withoutComments is a module's source without its comments' lines.
const withoutComments = (source) => source.replace(/^\s*\/\/.*$/gm, "");

// stringsIn are the strings source holds, what a template's ${} holds as *.
const stringsIn = (source) => [...source.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`([^`]*)`/g)].map(([, double, single, template]) => double ?? single ?? template.replace(/\$\{[^}]*\}/g, "*"));

// expressionAt is the expression source holds at start, up to the comma, the semicolon or the bracket that ends it.
// With list, its commas are part of it, as in a call's arguments.
function expressionAt(source, start, list) {
  let depth = 0;
  let quote = "";
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (`"'\``.includes(c)) quote = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c) && --depth < 0) return source.slice(start, i);
    else if (!depth && (c === ";" || (c === "," && !list))) return source.slice(start, i);
  }
  return source.slice(start);
}

// writtenIn are the classes a module's source puts on an element, in a class attribute or by classList and className. A
// part of a name that code completes ends, or starts, with a dash: "tone-" of "tone-" + tone.
const writtenIn = (source) => new Set([...source.matchAll(/\bclass(?:Name)?: |\bclassName \+?= |\bclassList\.(add|remove|toggle|replace)\(|\bclass="([^"]*)"/g)]
  .flatMap(({ 0: found, 1: call, 2: markup, index }) => (markup !== undefined ? [markup]
    : stringsIn(expressionAt(source, index + found.length, Boolean(call)).replace(/[!=]== "[^"]*"/g, ""))))
  .flatMap((classes) => classes.split(/\s+/)).map((name) => name.replace(/\*.*$/, "")).filter((name) => /^-?[a-z][\w-]*$/.test(name)));

// named says whether name, or a part of one that code completes, is among names.
const named = (name, names) => (name.endsWith("-") ? names.some((n) => n.startsWith(name)) : name.startsWith("-") ? names.some((n) => n.endsWith(name)) : names.includes(name));

test("ruledIn", () => {
  const css = `/* .gone */ .card > a:hover, .menu:not(.menu-panel) { margin: 0.5px; } @media (min-width: 1px) { .tab[href$=".pdf"] { color: red; } }`;
  assert.deepEqual([...ruledIn(css)], ["card", "menu", "menu-panel", "tab"]);
});

test("withoutStates", () => {
  const css = `.card, .card-note:hover { margin: 0; } :is(.menu, .tab):not(.open, :focus) { color: red; } .tab[aria-current] > .icon, .menu > .tab { color: blue; }`;
  assert.deepEqual([...ruledIn(withoutStates(css))], ["card", "menu", "tab"]);
});

test("writtenIn", async (t) => {
  const cases = [
    { name: "an attribute", source: `h("p", { class: "card card-note", title: "a title" }, "words")`, want: ["card", "card-note"] },
    { name: "an attribute that a condition picks, by another string", source: `h("p", { class: "row" + (kind === "epic" ? " row-epic" : "") })`, want: ["row", "row-epic"] },
    { name: "a name that code completes at its end, or at its start", source: `h("p", { class: "tag tone-" + tone }); h("p", { class: kind + "-header" })`, want: ["tag", "tone-", "-header"] },
    { name: "a template", source: "h(\"p\", { class: `tag tag-${size}` })", want: ["tag", "tag-"] },
    { name: "classList and className", source: `el.classList.toggle("open", on); el.classList.add("a", "b"); el.className = "menu";`, want: ["open", "a", "b", "menu"] },
    { name: "an element of React's", source: `jsx("p", { className: "card card-note", children: "words" })`, want: ["card", "card-note"] },
    { name: "markup", source: `el.innerHTML = '<span class="icon icon-spin"></span>'`, want: ["icon", "icon-spin"] },
    { name: "another attribute, a list and a comment's end", source: `h("p", { title: "card", class: ["a", b ? "c" : ""].join(" ") }, icon("d"))`, want: ["a", "c"] },
  ];
  for (const { name, source, want } of cases) await t.test(name, () => assert.deepEqual([...writtenIn(source)], want));
});

// lookedForIn are the classes that source's selectors name.
const lookedForIn = (source) => stringsIn(source).flatMap((text) => [...text.matchAll(/\.([a-z][\w-]*)/g)].map(([, name]) => name));

const texts = (directory, extension) => new Map(readdirSync(new URL(directory, root), { recursive: true }).filter((path) => path.endsWith(extension) && !/^(frames\/designs|vendor)\b/.test(path))
  .map((path) => [path, readFileSync(new URL(directory + path, root), "utf8")]));
// A design page's drawings have a stylesheet of their own, and so has an outside package.
const sheets = [...texts("public/assets/", ".css")].map(([path, css]) => ({ path, ruled: [...ruledIn(css)] }));
const modules = [...texts("public/assets/", ".js")].map(([path, source]) => ({ path, source: withoutComments(source) }));
// The catalogue also lists the classes it shows, for a person to read.
const catalogue = "pages/help.js";
const page = readFileSync(new URL("public/index.html", root), "utf8");
const tests = [...texts("tests/", ".test.js").values()].map(withoutComments);
const ruled = sheets.flatMap((sheet) => sheet.ruled);
// A component's stylesheet also rules an icon in it, whose class is icon()'s (lib/icons.js) and every page's to name, and
// the marks of a change and a mention, which the API writes into a document (internal/adapters/markdown).
const componentClasses = sheets.filter(({ path }) => path.startsWith("ui/")).flatMap((sheet) => sheet.ruled).filter((name) => name !== "icon" && name !== "mention" && !name.startsWith("md-"));
// The components of an MDX page's document are built in the worker that renders the page, which can load no module of
// lib/ui/.
const isBuilder = (path) => path.startsWith("lib/ui/") || path === "frames/starlight.js";

test("every class a module writes has a rule, or someone who looks for it", () => {
  const lookedFor = [...modules.filter(({ path }) => path !== catalogue).map(({ source }) => source), ...tests].flatMap(lookedForIn).concat(tests.flatMap(stringsIn));
  const lost = modules.flatMap(({ path, source }) => [...writtenIn(source)].filter((name) => !named(name, ruled) && !lookedFor.includes(name)).map((name) => path + ": " + name));
  assert.deepEqual(lost, []);
});

test("every class a stylesheet has a rule for is written", () => {
  // A word with a dash is a class wherever a module holds it, such as a table's. A word alone is one only where a class
  // is written, or in a builder, which passes it on.
  const written = modules.concat({ path: "index.html", source: page }).flatMap(({ path, source }) => [...writtenIn(source),
    ...(path === catalogue ? [] : stringsIn(source)).flatMap((text) => text.replace(/\*.*$/, "").split(/[^\w-]+/)).filter((word) => /^[a-z][\w]*-/.test(word) || isBuilder(path))]);
  const parts = [...new Set(written)].filter((name) => name.startsWith("-") || name.endsWith("-"));
  const unwritten = sheets.flatMap((sheet) => sheet.ruled.filter((name) => !written.includes(name) && !parts.some((part) => named(part, [name]))).map((name) => sheet.path + ": " + name));
  assert.deepEqual(unwritten, []);
});

test("a component's classes are its builder's to write", () => {
  const byHand = modules.filter(({ path }) => !isBuilder(path)).flatMap(({ path, source }) => {
    const words = stringsIn(source).flatMap((text) => text.split(/\s+/)).filter((word) => word.includes("-"));
    return [...new Set([...writtenIn(source), ...words])].filter((name) => componentClasses.includes(name)).map((name) => path + ": " + name);
  });
  assert.deepEqual(byHand, []);
});

test("no module's or page's stylesheet names a component's class", () => {
  const styled = sheets.filter(({ path }) => /^(lib|pages)\//.test(path)).flatMap((sheet) => sheet.ruled.filter((name) => componentClasses.includes(name)).map((name) => sheet.path + ": " + name));
  assert.deepEqual(styled, []);
});

test("only what is an agent's, or an agent does, is violet", () => {
  // Agents' own: the tone and the parts named after them, what they do in a terminal, the ways to ask one, and one that
  // answers.
  const isAgents = (selector) => /\.(terminal|answering|(island|phone)-chat|chat-answered-dot|[\w-]+-(ai|agent|asks?))(?![a-z])/.test(selector);
  const violet = [...texts("public/assets/", ".css")].flatMap(([path, css]) => [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{[^{}]*var\(--color-(?:status-ai|avatar-agent)-[^{}]*\}/g)]
    .flatMap(([, selectors]) => selectors.trim().split(/,\s*/)).filter((selector) => /\./.test(selector) && !isAgents(selector)).map((selector) => path + ": " + selector));
  assert.deepEqual(violet, []);
});

// classesOf are the classes of el and of all it holds, a drawing's markup included.
const classesOf = (el) => [...el.outerHTML.matchAll(/ class="([^"]*)"/g)].flatMap(([, classes]) => classes.split(" "));

// drawnActions, drawnForms, drawnStatusAndPeople, drawnContainers, drawnConversation, drawnAgentChat, drawnActivity, drawnData, drawnOverlays,
// drawnShell and drawnPalette are what the builders of a family draw, in every type, size, tone and state that
// changes a class.
function drawnActions() {
  const { iconButton, link, segmentedControl, segmentedLinks, facet, facets, tile, tiles, settingsTiles, filterChip, changeNote, linkCards, showBusy, titleMenu } = actions;
  const buttons = Object.entries(actions).filter(([name]) => name.endsWith("Button") && name !== "iconButton").map(([, build]) => build);
  const busy = buttons[0]("Save");
  showBusy(busy);
  return [busy, ...buttons.flatMap((build) => ["l", "m", "s", "xs"].map((size) => build("Save", { size }))),
    ...["ghost", "soft", "outlined", "inverse", "primary"].flatMap((type) => [40, 36, 32, 28, 24].map((size) => iconButton("x", "Close", { type, size }))),
    ...[false, true].map((inSentence) => link("See all", "/", { inSentence })),
    ...["m", "s"].map((size) => segmentedControl("State", [{ value: "active", words: "Active", count: 1 }], "active", () => {}, { size })),
    segmentedLinks("Whose conversation", [{ words: "Agent", note: "Builder", glyph: "bot", href: "/a" }]),
    ...["l", "m"].map((size) => titleMenu("All issues", { size })), changeNote("Changed"), facet("Ready", { count: 1 }), facets("Settings", [{ words: "General", href: "/" }]), tile("Changes", "6 files", { count: 6 }), tiles("The file", [{ words: "Blame", note: "Who last changed each line" }]),
    settingsTiles("Settings", [{ words: "Webhooks", glyph: "webhook", note: "1 failing", waits: true, href: "/" }]), linkCards("Join an organization", ["Start one", "Join one"].map((title) => ({ glyph: "plus", title, text: "For your own", href: "/" }))),
    ...["neutral", "warning"].map((tone) => filterChip(["Status", "is", "Todo"], { tone, open() {}, remove() {} }))];
}
function drawnForms() {
  const refused = formField("Name", checkbox(), "What it is for");
  showError(refused, "What to do about it");
  return [refused, ledField("acme/", textField({ size: "l", code: true })), fieldRow([formField("Email", textField())], "What they are for"), ...["l", "s"].flatMap((size) => [textField({ size, code: true }), textArea({ size, code: true }), selectBox(select([["a", "A"]], { size })), copyField("cbk_1", { size })]),
    sentences(sentence(editableWord("Address", "acme", { code: true })), sentence(editableWord("Name", "Acme", { opens() {} }), ".")), wordPanel(formField("Address", textField()), () => {}, () => {}),
    ...["m", "s"].map((size) => searchField("Find a repository", () => {}, { size, shortcut: "T" })),
    optionsField("Who may read it", [option(checkbox(), "What it picks", "What it means"), option(radio(), "What it picks"), option(switchControl(), "What it picks")], "What it is for"),
    swatches("color", ["neutral", "info", "success", "warning", "danger"].map((tone) => [tone, tone, tone]), "info")];
}
function drawnStatusAndPeople() {
  const tones = ["neutral", "info", "success", "warning", "danger", "ai"];
  const faces = [20, 24, 28, 32, 36, 40, 64, 88].map((size) => personAvatar("Noa Levi", { size }));
  return [...[...tones, "quiet", "merged"].map((tone) => pill("Passed", { tone })), ...["m", "s"].flatMap((size) => [...tones, "merged"].map((tone) => statusWord(tone, "check", "Passed", { size }))), statusWord("success", null, "Passed"),
    ...[16, 14].flatMap((size) => [...tones, "merged"].map((tone) => statusIcon(tone, "check", "Passed", { size }))), ...[24, 28, 32, 40, 64].flatMap((size) => [...tones, "merged"].map((tone) => statusDisc(tone, "check", { size }))),
    codeChip("main"), key("⌘K"), ...["present", "working", "free", "retired"].map((state) => agentAvatar("Builder", { state })), machineAvatar("ci/test"), unclaimedAvatar(), ...[24, 28].map((size) => avatarStack("Who works on it", faces, { size })),
    principal(null, "Noa Levi"), principalFace(faces[0]), principalCard(faces[0], "Noa Levi", { username: "noa", words: "What it does." }),
    agentCard({ name: "Builder", about: "Builds", now: { title: "KF-1", line: "for 6 min", working: true, ask: { words: "Answer it" } }, facts: [["Runs on", h("code", {}, "small")], ["Runs on", "No model yet", true], ["May", ["repo.read"]]], actions: ["Open"] }),
    smallAgentCard({ name: "Link checker", place: "docs", about: "Reads every page" }),
    agentChips("1 agent", [agentChip({ name: "Builder", words: "on KF-65" })]), agentGlance({ title: "Show what a run cost", spent: "$1.20 spent, with no cap", besides: "It holds one issue.", links: ["Watch it work"] })];
}
function drawnContainers() {
  const { table, tableBody } = data;
  return [...["neutral", "info", "success", "warning", "danger", "ai"].flatMap((tone) => [notice(tone, "Not saved", "Try again."), card({}, statusSentence(tone, "check", "Ready.", "Every check passed."))]), failure().el,
    hero("Two things need you.", "Main is live.", { greeting: "Good morning, Noa", waits: true }), listTitle("In flight", 3), listOf(listRow({ title: "feature/search", meta: rowStanding("info", "Processing", "Checks run"), dots: "Stops" }), { onPage: true, moving: true }),
    waitingCards("What needs you", [waitingCard({ name: "feature/search", about: ["#421"], needs: "It waits for your review.", tone: "warning", more: "2 commits.", stops: "Stops", actions: ["Review"] })]),
    noticeWith({ tone: "ai", title: "It waits", beneath: well("a: b", { code: true }) }), hero("Two branches wait.", "The rest waits too.", { over: "Today", waits: true, actions: "Review" }), hero("main", "is behind.", { size: "m", tone: "warning", under: "Two others are live." }), hero("Builder is free.", null, { lead: agentAvatar("Builder", { size: 64 }), under: "It holds no issue.", underWaits: "It asks." }), leadSentence(["main is ", { words: "live", tone: "success" }]), leadSentence("Two are open.", [{ words: "One waits", href: "/", waits: true, code: true }]), hint("lightbulb", "Without it."), pageHero("Nothing is here.", "It was moved.", "Back", "Next try"),
    pageHeader({ lead: personAvatar("Noa Levi", { size: 40 }), title: "feature/push-worker", code: true, description: "4 commits", cut: true, actions: "Merge" }), pageHeader({ title: "website", large: true, standing: "main is live." }), pageHeader({ title: "feature/push-worker", large: true, marksOver: true }), pageHeader({ title: "Speed up checkout", story: "It worked for 9 minutes." }), factsHeader({ title: "Load test", marks: ["Report"], facts: ["By the hour"], actions: ["Share"] }), hero("Two artifacts.", "Both are new.", { end: "Add", leadTone: "danger" }),
    sideSection({ title: "Now", meta: "1 branch", action: "Change" }, standings(standing("rocket", "main is live", "Since 14:20", { tone: "success", href: "/" })), sideLines(sideLine("git-branch", "main", { byAgent: true, before: "Blocked by", danger: true, key: "ACME-5", more: "x", end: sideAside("2 KiB") })), sideNote("None yet.")), sectionHeader("Webhooks", "Who hears.", "Add"), panel({ title: "Sign in", centred: true }, panelForm({}, panelSection("Ask to join", { meta: "1 of 3" }, panelButtons("Ask"))), panelOr(),
      panelNote("You asked.", { waits: true, centred: true }), panelViewer(null, "Noa Levi")), waysIn([wayIn({ lead: "Google", name: "Continue with Google" })]), appAndPerson(null), invitations("Acme invited you", [invitation("Acme", "As Developer")]),
    arrival({ lead: "Every change,", rest: "to live." }, "Sign in", ["Cobranch"]),
    settingsCard({ title: "General", about: "What it is called.", actions: actions.primaryButton("Check"), foot: "It asks first.", footAction: "Delete" }), cardPart("What it ran before", data.historyOf("Deliveries", [])), reportCard({ glyph: "box", name: "storefront", says: "changed two objects.", about: "Both are healthy.", mark: actions.ghostButton("Notes"), facts: [fact("Namespace", "main", { code: true })] }, cardNote("None yet."), actions.ghostButton("Show all")), factsAcross(fact("Namespace", "main")), sideCard("Spend", "$1", figuresOf(fact("Turns", "9"))),
    card({ title: "Commits", meta: "4 ahead", actions: "Add", large: true }, table("Commits", [], tableBody([]))), card({}, notice("info", "Read this"), card({}, cardSection("Objects"), cardBody("Words"), cardNote("None yet."), cardFootnote("Declared on main."))),
    listOf([listRow({ glyph: "git-branch", title: "main", code: true, meta: principal(null, "Noa Levi"), wrapped: true }, rowAside("9f3c2e1", { code: true })), listRow({ picture: "/a.png", title: "a.png", line: true, menu: actions.iconButton("ellipsis", "More") }, rowAside("4 min"))], { flush: true }), listOf(listRow({ title: "Load test", words: "By the hour" }, ...["word", "state", "time", "times"].map((width) => rowAside("now", { width }))), { onPage: true }),
    listOf(listRow({ title: "feature/search", dots: "Stops" }), { onPage: true }), listOf(listRow({ title: "ci/test", number: "#7", meta: actions.iconButton("copy", "Copy"), face: personAvatar("Noa Levi"), words: "Noa pushed" }), { onPage: true, stacks: true }),
    listOf(listRow({ title: "Preview", words: actions.link("example.com", "#"), note: { words: "No room", tone: "danger" } }), { onPage: true, stacks: true }),
    coverCards([...["document", "diagram", "report", "page", "file", "listed"].map((kind) => coverCard({ kind, title: "Load test", href: "/a", text: "By the hour" }))]),
    factsOf(fact("Namespace", "main", { code: true }), fact("Status", mixedValue())), sideFacts(fact("Status", statusIcon("info", "eye")), fact("Size", noValue("No size"), { muted: true })), eventsOf([eventRow({ name: "Noa Levi", when: { words: "now" } }, " started it")]), eventsOf([eventRow({ name: "Builder", more: "It says more.", amount: "$1", aside: pill("waits for you") }, eventSubject([h("code", {}, "KF-1"), " A title"], { href: "/i" })), eventRow({ aside: rowAside("web", { code: true }) }, eventSubject("main", { code: true }))], { onLine: true }), eventsOf([], { onPage: true }), card({ title: "Queue" }, emptyState("clock", "No tasks", "They wait here.", null, { centred: true })), emptyState("user", "Nobody", "It is free.", null, { large: true }), inkTile({ name: "Acme", small: true }), waysForward(emptyState("plus", "Create one", "Start empty.", "New"))];
}
function drawnConversation() {
  const { answering, artifactCard, askedState, askMenu, askMenuNote, askMenuRow, asMention, cardComposer, composer, composerCardNote, composerNote, composerReaders, composerSend, composerText, conversationColumns, conversationHeading,
    markLinked, message, messageAsked, messageAsks, messageBody, messageDeleted, messageForm, messageQuote, messageReaders, messageReply, messageTask, openThread, openThreadFoot, openThreadHeader, readerMenu, readerName, showAsked, showMessageTask, showOnPhone, showWarning, statusReply, thread, threadCount, threadEnd, threadFold,
    threadFoot, threadItem, threadList, threadMessages, threadPlace, threadPlaceGone, threadPlaceLines, threadReplies, threadReply, threadResolved, threadRow, threadRows } = conversation;
  const linked = message({ name: "Noa", agent: {}, actions: ["Copy"], onLine: true }, messageDeleted("Deleted."), messageForm("", [], () => {}), messageAsked("Builder", "#7", "Working"));
  markLinked(linked, true);
  const task = messageTask();
  showMessageTask(task, { tone: "ai", glyph: "loader-circle", words: "Working", note: "turn 2" }, actions.link("Task #7", "/7"));
  const asks = composer(composerText("Message", "Message"), { end: [composerSend("Send")] });
  showAsked(asks, "Builder", () => {});
  const menu = askMenu("Ask an agent", [askMenuRow("", "Builder", "Writes changes"), askMenuNote("None.")]);
  const list = threadList(threadCount(), null, threadRows(), null, "A note."), row = threadRow({ title: "Two secrets", words: "They share a limit.", people: "You and Builder" });
  const columns = conversationColumns([], list, openThread(openThreadHeader({ title: "Two secrets", people: "You and Builder" }), "", openThreadFoot()));
  showOnPhone(columns, true);
  const nested = message({ name: "Noa", agent: {}, actions: [messageReply()], nested: true, isNew: true, readers: messageReaders("Only Noa and you") }, messageAsks(principal(null, "Builder"), askedState()));
  const answers = cardComposer(composerText("Reply", "Reply"), { marks: [composerReaders("KF-42", "everyone who reads it", "everyone", { isButton: true })], end: [key("⌘↵"), composerSend("Send")] });
  showAsked(answers, "Builder", () => {});
  showWarning(answers, "Dan won't read this.", actions.secondaryButton("Let Dan read it", { size: "xs" }));
  const readers = readerMenu("readers", { everyone: { words: "Everyone", note: "Now and later." }, isOnly: true, chips: h("div", {}, readerName("", "Noa", () => {})), field: "", list: h("div", { hidden: true }), pick() {} });
  const place = threadPlace({ name: "a.go", attrs: { href: "/a" }, note: ["Line 1, at ", h("code", {}, "9f3c2e1")], isOpen: true }, [threadPlaceLines(codeLines(["x"], null, { commented: [1, 1] }).el), threadPlaceGone(actions.link("See them", "/a"))]);
  return [thread({ nested: true }, threadResolved({ by: principal(null, "Noa"), place: "a.go:1", when: h("time", {}, "now"), toggle() {} }), place), nested, messageQuote("Noa", "Ship it."), thread({ nested: true }, threadReplies(), threadReply()), answers, readers, composerCardNote("Members write here."), composerCardNote("Members write here.", "Sign in"), ...[false, true].map((agent) => asMention(document.createElement("a"), agent)), messageBody("Words", { plain: true, small: true }), linked, artifactCard("Notes", "Document"),
    answering("", "Builder is answering you"), ...["unasked", "failed"].map((why) => statusReply(why, "Nobody will answer this.")),
    thread({ onLine: true }, threadMessages(), threadEnd(), threadFoot()), thread({ inChat: true }, task), threadFold({ resolved: true, words: "Resolved" }),
    asks, composerNote("Members write here."), menu,
    conversationHeading("", ""), row, threadItem(), columns];
}
function drawnAgentChat() {
  const { agentChat, agentChatChoice, agentChatChoices, agentChatFoot, agentChatHeader, agentChatIntro, agentChatMessages, agentChatNotices, showLastWords } = chat;
  const choice = agentChatChoice("", "Builder", { isCurrent: true });
  showLastWords(choice, "Filed KF-71.", h("time", {}, "now"));
  return [agentChat(agentChatHeader({ face: "", name: "Builder" }, "Close"), agentChatNotices(), agentChatMessages(agentChatIntro("", "Ask Builder anything", "Only you two read it."), conversation.thread({ inChat: true })), agentChatFoot()), agentChat(agentChatHeader({}, "Close"), agentChatChoices([choice], "Every agent."))];
}
function drawnActivity() {
  const chips = activityChips(), lines = [null, "success", "danger", "ai"].map((tone) => activityLine({ glyph: "pencil", tone, words: [principal(null, "Noa"), actions.link("KF-1", "/")], when: "now" }));
  showChips(chips, [{ words: "Messages" }], () => {});
  const rows = [true, false].map((isChecked) => filterRow("Messages", { count: 1, isChecked, isUnder: isChecked }));
  const review = activityReview({ avatar: personAvatar("Noa"), name: "Noa", agent: true, when: "now", on: h("code", {}, "9f3c2e1"), verdict: { word: "Approved", tone: "success" } }, { content: ["Words"], note: ["Before ", h("code", {}, "9f3c2e1")],
    comments: [true, false].map((isResolved) => activityComment({ place: "a.go:1", note: "Resolved", words: "Words", isResolved })) });
  return [review, activityColumn(activityHeading(filterButton()), chips, activityList(activityNews(), activityEntries())), activityPill("2 new", () => {}), ...lines.map((line) => activityEntry(line)), activityFold("5 more actions", false, () => {}),
    activityEmpty("Nothing here", "No changes."), filterMenu(rows, rows, { clear() {}, note: "Actions hide." })];
}
function drawnData() {
  const { actionsCell, amountCell, amountMeter, bars, boardCell, boardColumn, boardLane, boardNote, cardBranch, cardFact, cardMore, cell, columnsOfStops, cellBranch, cellIssue, cellLed, cellLines, cellNothing,
    cellSays, cellTags, codeCell, draggedCardClass, draggedColumnClass, draggedRowClass, dropLineClasses, figure, groupRow, historyOf, historyStep, issueCard, liftedRowClass, lineOfStops, lowBars, lowMeter, menuCell, meter, mutedCell,
    noteRow, numberCell, numberedSteps, objectChange, objectChanges, outcomes, part, partsOf, pickedCardClass, rail, railRow, railRows, rowOfCounts, shareMeter, statistic, statistics, stopRow, stopRows, table, tableBody,
    tableRow, takingCellClass, tickCell, tickColumn, timeCell } = data;
  const states = ["done", "live", "now", "agent", "needs-you", "ready", "failed", "dry", "next"].map((state) => ({ state, word: "Stop", note: "Now" }));
  const went = ["Push", "Live"].map((word, i) => ({ state: i ? "next" : "done", word }));
  return [...["large", "medium", "slim", "numbered", "vertical", "small", "mini", "wide", "row"].map((size) => lineOfStops("Steps", states, { size })), ...[[states, went], [states]].map((columns) => columnsOfStops("Roots", columns.map((stops) => ({ caption: "First", went: true, stops })))),
    objectChanges("What it holds", ["neutral", "info", "success", "warning", "danger"].map((tone) => objectChange({ tone, glyph: "x", name: "worker", detail: "1 of 2 ready", word: "Unwell", error: "It ran out of memory." }))),
    rail("Branches", [{ name: "Checks", branches: [{ name: "#1", reason: "Ready", tone: "success", agent: true }], more: { words: "+4", says: "4 more at Checks", href: "/" } }], { tone: "success", glyph: "circle-check", words: "Live" }, { size: "small" }),
    ...["large", "small"].map((size) => railRows("Repositories", ["Push", "main"], ["info", "success", "warning", "ai"].map((tone) => railRow({ glyph: "folder-git-2", tone, owner: { words: "acme", href: "/acme" }, title: "api", href: "/acme/api", meta: "Serves", state: { tone: "neutral", glyph: "circle-dot", words: "No commits yet" }, moving: "2 moving", waits: "1 needs you", faces: "NL", note: "Pushed 4 min ago" })), { size, note: "Each dot is a branch" })),
    numberedSteps(["Push"]), outcomes("Runs", ["success", "danger", "info", "neutral"].map((tone) => ({ tone, says: "#7", selected: tone === "info", href: "/7" }))),
    stopRows("Environments", ["Push", "Live"], [...["neutral", "info", "success", "warning", "danger"].map((tone) => stopRow({ glyph: "box", tone, title: "main", href: "/", meta: "main", stops: went, words: "Live" }))], { pickedOnPhone: true }),
    stopRows("Branches", ["Push", "Live"], [stopRow({ lead: "NL", tone: "success", title: "main", number: "#1", href: "/", meta: "main", stops: went, words: "Ready", says: "All is met", waits: true, ends: [actions.ghostButton("Merge")] })], { toMain: { caption: "Sorted", others: "The others" } }),
    partsOf(part({ glyph: "box", name: "api", href: "/", kind: "Deployment", mark: actions.ghostButton("Notes", { size: "xs" }), why: "It can't start.", amount: "1 of 2", standing: "Unwell" })),
    historyOf("Deliveries", ["holds", "past", "now", "failed", "never"].map((state) => historyStep({ state, title: "Show pushes", href: "/", code: "9f3c2e1", words: "an hour ago", took: "22 s" }))),
    meter("Storage", "43", " of 50 GiB", 0.86), shareMeter("Storage", 0.86, "86%", { fill: true }), shareMeter("Storage", 0.86, "86%", { row: true }), amountMeter("Spend", "$4.10", 0.4), lowMeter("Go", 0.71, "71%"), rowOfCounts("Now", [{ glyph: "bot", amount: "6", words: "agents", href: "/agents" }]), figure("Open issues", "9", "2 blocked", { large: true }), statistics(statistic("31", "branches merged")), lowBars("Commits", "3 commits", [{ name: "Today", amount: 3, says: "3 commits" }]),
    ...[[1, 0, 2], [0, 0, 3]].map((amounts) => bars("Tasks", "3", "in 3 days", amounts.map((amount) => ({ name: "Today", amount, says: amount + " tasks" })))),
    bars("Commits", "3", "in 2 days", [[1, 0], [1, 1]].map((amounts) => ({ name: "Today", amounts, says: "Some" })), { stack: [{ tone: "inverse", words: "2 by people" }, { tone: "ai", words: "1 by agents", agent: true }] }),
    table("Runs", [{ name: "Spend", sorted: "descending", sort() {}, resize() {} }], tableBody([tableRow([], { selected: true }), tableRow([], { muted: true }), ...[draggedRowClass, liftedRowClass, ...Object.values(dropLineClasses)].map((state) => tableRow([], { class: state }))]), { fixed: true, cut: true }),
    ...[actionsCell, amountCell, codeCell, menuCell, mutedCell, numberCell].map((build) => build("")), cell([cellNothing(), cellLines("api", "Serves"), cellLed("", "Builder"), cellIssue([], "KF-42", "Show pushes"), cellBranch("main"), cellTags([])], { wide: true, cut: true }),
    boardColumn(icon("eye"), "In review", 2, { onward: true }), boardLane(icon("user"), "Needs you", 2, { open: true }), boardCell([], { class: takingCellClass }), boardNote("circle-x", "These issues didn’t load.", { failed: true }),
    issueCard({ head: [icon("minus"), "KF-42"], end: "In review", subject: "Show pushes", epic: cardFact(icon("boxes"), document.createElement("code")), marks: ["Blocked"], labels: ["bug"], facts: [cardFact("", "Today")],
      branches: [cardBranch(statusIcon("info", "git-branch"), actions.link("main", "#")), cardMore("+1 more branch")] }, { saving: true }), ...[pickedCardClass, draggedCardClass, ...Object.values(dropLineClasses)].map((state) => issueCard({ head: [] }, { class: state })),
    groupRow(null, "Noa", 1, 3, { level: 2, tree: true, open: true, toggle() {} }),
    table("Issues", [tickColumn, { name: "Updated", time: true, class: draggedColumnClass, draggable: "true", resize() {} }], tableBody([groupRow(null, "Noa", 1, 2, { open: false, toggle() {} }), tableRow([tickCell(checkbox({})), timeCell("Now"), menuCell(actions.valueButton("High", { size: "xs" })), cell(cellBranch("main", actions.iconButton("copy", "Copy"))), cell(cellLed(statusIcon("danger", "bot"), personAvatar("Noa Levi")))]), noteRow("bot", cellSays("danger", "Blocked"), 2, { failed: true })]), { onPage: true })];
}
function drawnOverlays() {
  const { dialog, dialogAdd, dialogAddName, dialogNote, dialogRow, dialogRows, draftAgentButton, draftFact, draftFacts, draftSubject, draftText, draftWords, fileItem, filesMenu, fullSizeDialog, menu, menuDivider, menuGroup, menuItem, menuNote, popover, searchMenu, showDraftFact, tooltip } = overlay;
  const [status, labels] = [draftFact(), draftFact()];
  showDraftFact(status, "Status", { shown: "Todo" });
  showDraftFact(labels, "Labels", { shown: [] });
  return [menu("More", [menuGroup("Name", [menuItem("Rename", { glyph: "pencil", tail: "3" }), menuItem("Status", { checked: true }), menuItem("rotate.go", { code: true })]), menuDivider(), menuItem("Archive", { danger: true, why: "It is main." }), menuNote("It asks first.")]),
    filesMenu(fileItem("web/app.js", [4])), searchMenu("Labels", "", []), searchMenu("Repository", "", [], { isOfField: true }), popover("Clone", []), tooltip("Copy"), ...[false, true].map((wide) => dialog({ title: "Invite someone", body: dialogNote("By email."), action: "Invite", lead: "Skip", wide }).el), fullSizeDialog("Diagram", ""),
    dialog({ title: "Answer or ask for changes", body: "", action: "Approve with answers", also: "Ask for changes" }).el, dialog({ draft: true, title: "A new issue", body: [draftWords(draftSubject({}), draftText({})), draftFacts("Properties", [status, labels])], action: "Create", other: draftAgentButton("Give it") }).el,
    dialog({ title: "Labels", body: dialogRows("Labels", [dialogRow({ tag: "bug", words: "What is wrong", aside: "2 issues", href: "/" })]), foot: dialogAdd({ name: dialogAddName({}) }, "Add") }).el];
}
function drawnShell() {
  const { crumbTrail, island, islandChat, islandDonate, islandMenu, islandSearch, latestAgent, latestIssue, latestRepository, latestRows, menuSetting, organizationChoice, phoneActions, phoneBar, phoneChat, phoneHeader, showAnswered } = shell;
  const rows = () => [], held = { homeHref: "/", search: islandSearch("⌘K"), donate: islandDonate([]), chat: islandChat("⌘J"), organization: { name: "Acme", rows }, places: [{ name: "Issues", href: "/issues", glyph: "circle-dot", rows }], currentHref: null, viewer: { name: "Noa Levi", rows } };
  const answered = phoneChat();
  showAnswered(answered, true);
  const signedOut = { ...held, organization: { name: "Acme" }, viewer: { signInHref: "/sign-in" } };
  return [...[held, signedOut].flatMap((now) => [island(now).el, phoneHeader(now).el]), phoneHeader({ ...held, parent: { name: "Issues", href: "/issues" }, more: rows }).el, phoneBar(held).el, phoneActions().el, answered,
    islandMenu("Issues", [latestIssue("KF-1", "A title"), latestRepository("api", { visibility: ["globe", "Public"] }), latestAgent("Builder", { works: "fixing #1" }), latestAgent("Reviewer"), organizationChoice("Acme", { current: true }), menuSetting("Theme", ""), ["loading", "failed"].map((state) => latestRows("issues", [], { state }))]),
    crumbTrail([{ label: "Acme", href: "/" }, { label: "KF-1", code: true, copyButton: "Copy" }]),
    crumbTrail([{ label: "web", href: "/", beside: { name: "Repositories beside web", rows } }, { label: "a.go", beside: { name: "Files beside a.go", rows } }])];
}
function drawnPalette() {
  const { el, show } = palette({ placeholder: "Jump to", close() {} });
  show([{ heading: "Jump to", rows: [paletteRow("api", { stands: "Repository" }), paletteBranchRow("a", 1, { stands: "Blocked", isBlocked: true })], notes: ["Reading…"] }, { heading: "Give work", rows: [paletteWorkRow("Builder", "", { isBusy: false })] }]);
  return [el];
}

// A name that code completes, such as "button-" + type, passes the tests above whatever completes it, so each builder
// is drawn here. A component may hold one of another family, such as a Search field's Icon button, whose sheet others
// names, and a rule may leave one out, by :not(), as a table's cells do the Links and the Buttons in them.
for (const [path, drawn, others] of [["ui/actions.css", drawnActions, []], ["ui/forms.css", drawnForms, ["ui/actions.css", "ui/status-and-people.css"]], ["ui/status-and-people.css", drawnStatusAndPeople, ["ui/conversation.css"]],
  ["ui/containers.css", drawnContainers, ["components.css", "ui/actions.css", "ui/data.css", "ui/status-and-people.css"]], ["ui/conversation.css", drawnConversation, ["ui/forms.css", "components.css", "ui/actions.css", "ui/code.css", "ui/status-and-people.css"]], ["ui/activity.css", drawnActivity, ["components.css", "ui/actions.css", "ui/conversation.css", "ui/overlay.css", "ui/status-and-people.css"]], ["ui/data.css", drawnData, ["components.css", "ui/actions.css", "ui/forms.css", "ui/status-and-people.css"]],
  ["ui/overlay.css", drawnOverlays, ["ui/actions.css", "ui/containers.css", "ui/status-and-people.css"]], ["ui/shell.css", drawnShell, ["components.css", "ui/actions.css", "ui/overlay.css", "ui/status-and-people.css"]],
  ["ui/agentchat.css", drawnAgentChat, ["ui/conversation.css", "ui/overlay.css"]], ["ui/palette.css", drawnPalette, ["ui/actions.css", "ui/overlay.css", "ui/status-and-people.css"]]]) {
  test(path + " rules each class its builders write, at rest too, and no other", () => {
    const css = readFileSync(new URL("public/assets/" + path, root), "utf8");
    const own = [css.replace(/:not\([^()]*\)/g, ""), withoutStates(css)].map((rules) => [...ruledIn(rules)].filter((name) => name !== "icon").sort());
    const elsewhere = ["icon", "icon-spin", ...sheets.filter((sheet) => others.includes(sheet.path)).flatMap((sheet) => sheet.ruled)];
    const written = [...new Set(drawn().flatMap(classesOf))].filter((name) => name && (own[0].includes(name) || !elsewhere.includes(name))).sort();
    assert.deepEqual(own, [written, written]);
  });
}
