// The palette: Jump to, a search field in the ask bar's place, over which the names that its words find stand. ⌘K, the
// island's Search, a phone's magnifier and the key at the ask bar's end open it, on every page of an organization. It reads
// what the Console lists already, as its viewer may read it, and searches no code, message or log: a visitor finds what the
// organization makes public. Enter goes to the marked row, and what is typed is sent to nobody.
//
// Under the names it offers agents to give work to, for a viewer who may (Give work), what is typed being the task: a press
// or Enter opens the dialog that an agent's page has, and nothing starts before Assign is pressed there.
//
// It lies in the shell, beside the page's main element and never in it, and holds no request: it reads its lists as it
// opens (lib/sections.js), and asks for issues as the viewer types. What it finds, and in which order, is
// lib/palettedata.js's, and how it looks lib/ui/palette.js's.

import { assignTask } from "./agentdialogs.js";
import { api } from "./api.js";
import { orgPages } from "./assets.js";
import { branchStatuses } from "./branchdata.js";
import { branchHref, holdsIssues, issueItem, issuesPath } from "./issues.js";
import { closeMenu, closeMenuIn } from "./menu.js";
import { shownStatus } from "./mergequeue.js";
import { visiting } from "./organization.js";
import { inPlace, isIdentifier, isMeant, jumpRows, keyOf, kindNames, latelyRows, notesOf, saidOf, stillFound, wordsOf, workRows } from "./palettedata.js";
import { readStore } from "./reads.js";
import { revealInPart, shows } from "./scroll.js";
import { latestItems, openedKeys, readSection, sectionEntry } from "./sections.js";
import { paletteKey, paletteKeyARIA, paletteKeyName } from "./shortcuts.js";
import { base } from "./state.js";
import { issueStatuses, issueStatusIcon } from "./statusicons.js";
import { plainSubject, subjectLine } from "./subjectline.js";
import { iconButton } from "./ui/actions.js";
import { askBarSearch } from "./ui/askbar.js";
import { palette, paletteBranchRow, paletteRow, paletteWorkRow } from "./ui/palette.js";
import { agentAvatar } from "./ui/people.js";
import { islandSearch } from "./ui/shell.js";

const searchRest = 200, saidRest = 500; // how long typing rests before the issues are searched, and before a screen reader hears how many rows there are
const placeholder = "Jump to a repository, an issue, an agent…", narrowPlaceholder = "Jump to an issue, an agent…"; // the second for a phone, whose field cuts the first
const readPatience = 2000; // how long the lists have to answer, before those that did show without the rest
const longestWord = 200; // how much of a word the API searches the issues for

const branchReads = readStore(0); // the branches of each repository, as read last, by their path in the API

let page = null; // { org, can } of the page on screen, or null where it is no organization's
let back = null; // what had the focus as the palette opened, which gets it back
let opened = null; // { isLate, sayTimer, stop } while it is open: whether its lists have had their time, and what stops what waits
let typed = "", isMoved = false; // what is typed, and whether the viewer moved among its rows since
let rows = [], agentRows = [], markedKey = null; // the things that show, the agents to give work to under them, and the marked one's (keyOf)
let drawnRows = new Map(); // what draws each of them, by keyOf: { says, row }
let isGoing = false; // whether Enter was pressed before the row that it goes to had come
let search = null; // { key, issues, isSearching, hasFailed, stop } of the search for issues with what is typed

const { el, field, show, mark, holdHeight, toStart, say } = palette({ placeholder, close: () => close(), class: "app-palette" });
el.hidden = true;
const toggles = []; // the island's Search and a phone's magnifier

// paletteElement is what holds the palette. searchButton is the island's Search, phoneSearchButton the magnifier of a
// phone's header, and barSearchButton the key at the ask bar's end, which the palette hides while it is open.
export const paletteElement = () => el;
export const searchButton = () => toggle(islandSearch(paletteKeyName(), opening()));
export const phoneSearchButton = () => toggle(iconButton("search", "Search", { size: 36, ...opening() }));
export const barSearchButton = () => askBarSearch(paletteKeyName(), opening());
const opening = () => ({ title: `Search (${paletteKeyName()})`, "aria-keyshortcuts": paletteKeyARIA(), "aria-haspopup": "dialog", onclick: (e) => (opened ? close() : open(e.currentTarget)) });
function toggle(button) {
  button.hidden = !page;
  button.setAttribute("aria-expanded", "false");
  toggles.push(button);
  return button;
}

// setPalettePage gives the palette org, the organization of the page on screen, or null, where the viewer acts with can.
export function setPalettePage(org, can) {
  if (org?.id !== page?.org.id) close(false);
  page = org ? { org, can } : null;
  for (const button of toggles) button.hidden = !page;
}

function open(from) {
  closeMenuIn(document.body); // the focus in a menu goes back to what opened it, and from the palette there too
  closeMenu();
  back = from ?? (document.activeElement === document.body ? null : document.activeElement);
  opened = { isLate: false, stop: new AbortController() };
  field.placeholder = matchMedia("(max-width: 767px)").matches ? narrowPlaceholder : placeholder;
  el.hidden = false;
  for (const button of toggles) button.setAttribute("aria-expanded", "true");
  field.focus();
  for (const [type, isBack] of [["pointerdown", true], ["focusin", false]]) {
    document.addEventListener(type, (e) => { if (![el, ...toggles].some((held) => held.contains(e.target))) close(isBack); }, { capture: true, signal: opened.stop.signal });
  }
  read();
}

// close closes the palette, and hands the focus back, unless the viewer has it elsewhere by then (isBack).
export function close(isBack = true) {
  if (!opened) return;
  opened.stop.abort();
  clearTimeout(opened.sayTimer);
  search?.stop.abort();
  opened = search = null;
  field.value = "";
  startOver();
  say("");
  el.hidden = true;
  for (const button of toggles) button.setAttribute("aria-expanded", "false");
  if (isBack && back) (shows(back) ? back : toggles.find(shows))?.focus({ preventScroll: true });
}

addEventListener("keydown", (e) => {
  if (!paletteKey(e) || !page || !el.isConnected || document.querySelector("dialog[open]")) return;
  e.preventDefault();
  if (!e.repeat) opened ? close() : open();
});

// repositoryOnScreen is the slug of the repository that the page on screen is in, or null.
function repositoryOnScreen({ slug }) {
  const [orgSlug, part] = location.pathname.slice(base.length).split("/");
  return orgSlug === slug && part && !orgPages.has(part) ? part : null;
}

// lists are what the palette reads for the page on screen, by name: the sections of the island's menus that its viewer may
// open, and the branches of the repository on screen, each { entry, read }.
function lists() {
  const { org, can } = page, slug = repositoryOnScreen(org), path = "/orgs/" + org.slug + "/repos/" + slug + "/branches";
  const mayOpen = (part) => orgPages.get(part)?.allowed?.(can, "", org) ?? orgPages.has(part);
  return new Map([
    ...(slug ? [["branches", { entry: branchReads.entry(path), read: () => branchReads.read(path, () => api("GET", path).then((d) => d.branches, (err) => { if (err.status === 404) return []; throw err; })) }]] : []),
    ...Object.entries({ repositories: "repos", agents: "agents", artifacts: "artifacts", issues: "issues" }).filter(([, part]) => mayOpen(part)).map(([name, part]) =>
      [name, { entry: sectionEntry(org, part), read: () => readSection(org, part) }])]);
}

// startOver leaves what showed for the words typed before, and starts at the top with those typed now.
function startOver() {
  typed = field.value;
  isMoved = isGoing = false;
  rows = [];
  agentRows = [];
  markedKey = null;
  toStart();
}

// read reads the lists, and draws once each came, or failed to, as far as they are there then.
function read() {
  const now = opened, drawNow = () => { if (opened === now) draw(); };
  for (const list of lists().values()) list.read().then(drawNow);
  setTimeout(() => { now.isLate = true; drawNow(); }, readPatience);
  draw();
}

// visitRanks answers what says the visitRank of an item of an organization's section, by its key.
function visitRanks(org, part) {
  const keys = openedKeys(org, part);
  return ({ key }) => { const at = keys.indexOf(key); return at < 0 ? undefined : at; };
}

// things are what the lists hold, by name, each as lib/palettedata.js has them: all that is found by name in all, and
// what shows before a word is typed in lately, with the agents that the viewer may give work to (workers).
function things(listsByName) {
  const { org } = page, slug = repositoryOnScreen(org), valueOf = (name) => valueIn(listsByName, name);
  const agentRank = visitRanks(org, "agents"), artifactRank = visitRanks(org, "artifacts");
  const branches = (valueOf("branches") ?? []).map((b) => ({ kind: "branch", key: b.name, name: b.name, aliases: b.status ? ["#" + b.number, String(b.number)] : [], number: b.status ? b.number : null, status: b.status ? shownStatus(b) : null, updatedAt: b.updatedAt, href: branchHref(org, slug, b.name) }));
  const repositories = (valueOf("repositories")?.items ?? []).map((r) => ({ kind: "repository", key: r.key, name: r.key, aliases: r.name ? [r.name] : [], glyph: r.icon, href: r.href, isHere: r.key === slug }));
  const views = (valueOf("issues")?.views ?? []).map((v) => ({ kind: "view", key: v.id, name: v.name, glyph: v.glyph, href: v.href }));
  const agents = valueOf("agents")?.items ?? [];
  const agentOf = (a) => ({ kind: "agent", key: a.key, name: a.name, aliases: a.username ? [a.username] : [], href: a.href, visitRank: agentRank(a) });
  const artifactOf = (a) => ({ kind: "artifact", key: a.key, name: a.title, glyph: "file", href: a.href, visitRank: artifactRank(a) });
  const latestOf = (name, part) => (valueOf(name) ? latestItems(org, part) : []);
  return {
    all: [...branches, ...repositories, ...views, ...agents.map(agentOf), ...(valueOf("artifacts")?.items ?? []).map(artifactOf)],
    workers: page.can("agents.assign") ? agents.filter(({ hasModel }) => hasModel).map((a) => ({ ...agentOf(a), kind: "work", isBusy: a.isBusy, cap: a.cap, repositoryID: a.repositoryID })) : [],
    lately: { branches, repositories, issues: latestOf("issues", "issues").map(issueOf), agents: latestOf("agents", "agents").map(agentOf), artifacts: latestOf("artifacts", "artifacts").map(artifactOf) },
  };
}
// valueIn is what the list called name holds, or undefined before its first read and once its last one failed.
const valueIn = (listsByName, name) => { const entry = listsByName.get(name)?.entry; return entry?.failed ? undefined : entry?.value; };
const issueOf = (i) => ({ kind: i.kind === "epic" ? "epic" : "issue", key: i.identifier, name: plainSubject(i.title), title: i.title, aliases: [i.identifier], status: i.status, href: i.href });

// repositoryItem is the repository that the page on screen is in, as the island's menu has it, once that is read.
const repositoryItem = (listsByName) => valueIn(listsByName, "repositories")?.items.find(({ key }) => key === repositoryOnScreen(page.org));

// searchedIssues is where the issues are searched, as the API's list of them takes it: all that a member reads, or, for a
// visitor, those of the repository on screen; null where there are none to search.
function searchedIssues(listsByName) {
  const { org } = page;
  if (!visiting(org)) return holdsIssues(org, "issues.read") ? {} : null;
  const repository = repositoryItem(listsByName);
  return repository ? { repository: repository.id } : null;
}

// searchIssues searches the issues for what is typed, once the typing rests, unless it does already: from two letters on.
// Those found for what was typed before stay meanwhile, as far as they still match.
function searchIssues(listsByName) {
  const words = wordsOf(typed), where = words.join("").length > 1 ? searchedIssues(listsByName) : null, key = where && words.join(" ");
  if (key === (search?.key ?? null)) return;
  search?.stop.abort();
  if (!key) return void (search = null);
  const stop = new AbortController(), { org } = page, issueRank = visitRanks(org, "issues"), now = search = { key, issues: stillFound(search?.issues ?? [], typed), isSearching: true, hasFailed: false, stop };
  const conditions = [{ property: "kind", operator: "any_of", values: ["issue", "epic"] }, ...words.slice(0, 19).map((word) => ({ property: "text", operator: "contains", values: [word.slice(0, longestWord)] }))];
  const finish = (found) => {
    if (search !== now) return;
    Object.assign(now, { isSearching: false, ...found });
    draw();
  };
  setTimeout(() => {
    if (!stop.signal.aborted) api("GET", issuesPath(org, { filter: { match: "all", conditions }, sort: "-updated", limit: "20", ...where }), undefined, {}, stop.signal)
      .then(({ issues }) => finish({ issues: issues.map((i) => issueItem(org, i)).map((i) => ({ ...issueOf(i), visitRank: issueRank(i) })) }), () => finish({ hasFailed: true }));
  }, searchRest);
}

// drawRow draws a thing's row: its name after its icon, then what it is, or how a branch stands. A mouse that moves over it,
// or a finger that presses it, marks it, and from then on no row moves.
function drawRow(thing) {
  const { kind, name, href, glyph, number, status } = thing, kindName = kindNames[kind];
  const moveHere = () => {
    holdHeight();
    if (!isMoved || keyOf(thing) !== markedKey) moveTo(shownRows().findIndex((one) => keyOf(one) === keyOf(thing)));
  };
  const attrsOf = (stands, ...said) => ({ href, stands, name: said.filter(Boolean).join(", "), onpointermove: moveHere, onpointerdown: moveHere });
  if (kind === "work") return paletteWorkRow(name, thing.title, { isBusy: thing.isBusy, onclick: () => giveWork(thing), onpointermove: moveHere, onpointerdown: moveHere });
  if (kind === "branch") {
    const statusWord = status && branchStatuses[status].word;
    return paletteBranchRow(name, number, { ...attrsOf(statusWord ?? kindName, name, number && "#" + number, kindName, statusWord), isBlocked: status === "blocked" });
  }
  if (kind === "issue" || kind === "epic") return paletteRow([thing.key, " ", subjectLine(thing.title)], { ...attrsOf(kindName, thing.key + " " + name, kindName, issueStatuses[status]?.word), lead: issueStatusIcon(issueStatuses[status]) });
  return paletteRow(name, { ...attrsOf(kindName, name, kindName), ...(kind === "agent" ? { lead: agentAvatar(name) } : { glyph }) });
}

// giveWork opens the dialog that gives an agent a task, that of its row, in the repository on screen, in the palette's place.
function giveWork({ key, name, cap, repositoryID, title }) {
  const { org } = page, agent = { id: key, name, cap, repositoryID }, repository = repositoryItem(lists());
  close();
  assignTask(org, [agent], agent, undefined, { title, repositoryID: repository?.id });
}

// shownRows are the things that show, in their order: those to jump to, then the agents to give work to.
const shownRows = () => [...rows, ...agentRows];

// drawRows draws the rows, those that say what they did already as they are, so that a press on one is never lost.
function drawRows() {
  const before = drawnRows;
  drawnRows = new Map(shownRows().map((thing) => {
    const key = keyOf(thing), says = JSON.stringify({ ...thing, updatedAt: null, visitRank: null });
    return [key, before.get(key)?.says === says ? before.get(key) : { says, row: drawRow(thing) }];
  }));
  return [...drawnRows.values()].map(({ row }) => row);
}

// draw draws what the lists and the search hold by now for what is typed. What shows for it already stays where it is, but
// for what the viewer had to do with last, before they move there: that is drawn anew, and the marked row stays marked.
function draw() {
  const { org } = page, listsByName = lists(), entries = [...listsByName.values()].map(({ entry }) => entry), isReading = !opened.isLate && entries.some((entry) => !entry?.settled);
  searchIssues(listsByName);
  const { all, workers, lately } = things(listsByName), { issues = [], isSearching = false, hasFailed = false } = search ?? {}, hasWords = typed.trim() !== "";
  if (isReading) rows = [];
  else if (hasWords) rows = jumpRows(all, typed, { issueKey: org.issueKey, issues, isSearching, isMoved, shown: rows });
  else rows = isMoved ? inPlace(latelyRows(lately, location.pathname), rows) : latelyRows(lately, location.pathname);
  agentRows = isReading ? [] : workRows(workers, typed, { issueKey: org.issueKey, repositoryID: repositoryItem(listsByName)?.id, hasNames: rows.length > 0, isSearching, shown: hasWords || isMoved ? agentRows : [] });
  const isUnread = (entry) => (entry?.failed && !entry.reading) || (opened.isLate && !entry?.settled);
  const unread = [...listsByName].filter(([, { entry }]) => isUnread(entry)).map(([name]) => name);
  if (valueIn(listsByName, "issues")?.views === null) unread.push("views");
  const notes = notesOf({ typed, hasRows: rows.length > 0, isReading, isSearching, unread: [...new Set([...unread, ...(hasFailed ? ["issues"] : [])])] });
  const drawn = drawRows(), jumpTo = { heading: hasWords || !rows.length || rows[0].kind === "repository" ? "Jump to" : "Lately", rows: drawn.slice(0, rows.length), notes };
  show(agentRows.length ? [jumpTo, { heading: "Give work", rows: drawn.slice(rows.length) }] : [jumpTo]);
  if (isMoved) markAt(Math.max(0, markedIndex()));
  else markAt(hasWords ? (isSearching && !rows.length ? -1 : 0) : Math.max(0, markedIndex()));
  clearTimeout(opened.sayTimer);
  if (!isReading && !isSearching) opened.sayTimer = setTimeout(() => say(saidOf(rows.length, notes, agentRows.length)), saidRest);
  const [first] = shownRows();
  if (isGoing && !isWaiting() && first && (first.kind === "work" ? hasWords : isMeant(first, typed, org.issueKey))) go();
}

const markedIndex = () => shownRows().findIndex((thing) => keyOf(thing) === markedKey);
// markAt marks the row at index, or none at -1, and answers it.
function markAt(index) {
  const thing = shownRows()[index];
  markedKey = thing ? keyOf(thing) : null;
  return mark(index);
}
// moveTo marks the row at index, for a viewer who moves there, and answers it: no row that comes later takes its place.
function moveTo(index) {
  isMoved = true;
  isGoing = false;
  return markAt(index);
}

// isWaiting is whether the row that Enter goes to may still be on its way: the first that comes, or the issue whose
// identifier is typed whole.
const isWaiting = () => !isMoved && (search?.isSearching ? isIdentifier(typed, page.org.issueKey) || !rows.length : !shownRows().length && [...lists().values()].some(({ entry }) => !entry?.settled));
// go goes to the marked row, as a press on it does, or once it has come, if it is what was meant (isMeant).
function go() {
  isGoing = isWaiting();
  if (!isGoing) el.querySelector('[role="option"][aria-selected="true"]')?.click();
}

field.addEventListener("input", () => {
  startOver();
  draw();
});
el.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  if (e.key === "Escape") {
    e.stopPropagation();
    close();
  } else if (e.target !== field) return;
  else if (e.key === "Enter") {
    if (!e.repeat) go(); // the Enter that opened the palette, still held, goes nowhere
  } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && shownRows().length) {
    const { length } = shownRows(), at = markedIndex();
    revealInPart(moveTo((e.key === "ArrowDown" ? at + 1 : Math.max(at, 0) - 1 + length) % length), "nearest");
  } else return;
  e.preventDefault();
});
