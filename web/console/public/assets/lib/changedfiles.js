// The files of a branch's change, as the page Review lists them beside the one it shows (lib/change.js): by folder, or by
// the commit that changed each first, all of them, those its viewer hasn't read or those with open comments, with how many
// they read. On a phone, and wherever the page has room for one column alone, the list folds to the line that heads it.

import { api, apiPage } from "./api.js";
import { keptChoice, keptText } from "./choice.js";
import { h } from "./dom.js";
import { finished } from "./drafts.js";
import { countOf, pathsOf } from "./filechange.js";
import { subject } from "./format.js";
import { icon } from "./icons.js";
import { authorFace } from "./principal.js";
import { filesWidthHandle } from "./resizehandle.js";
import { iconButton, segmentedControl } from "./ui/actions.js";
import { changedFile, changedFiles, changedFilesHeading } from "./ui/code.js";
import { failure } from "./ui/containers.js";
import { shareMeter } from "./ui/data.js";
import { menuButton, menuDivider, menuItem } from "./ui/overlay.js";

// shownFilesKey is where this browser keeps which files of a branch's change its viewer lists, on every branch, and
// filesFoldKey whether they hid the list.
const shownFilesKey = "cobranch.diff.shown", filesFoldKey = "cobranch.diff.files";

// maxShare is how much of the page's width the list takes at most (change.css bounds it so too).
const maxShare = 0.4;

// commitLimit is how many of a branch's commits the list reads what they changed of, readsAtOnce at a time.
const commitLimit = 100, readsAtOnce = 4;

// filesShown are the files that the list may be narrowed to, by the word its viewer's choice is kept as: the words that say
// so, and what stands in the place of a list that leaves out every file.
const filesShown = {
  all: { words: "All files" },
  "not-viewed": { words: "Not read", none: "You read every file. All files shows them again." },
  "with-comments": { words: "With comments", none: "No file has a comment that waits. All files shows them again." },
};

// order is how the viewer has the files of any branch in order, "folder" or "commit", while the Console is open, and
// isOpened whether they opened the folded list.
let order = "folder", isOpened = false;

// byFolder are files' places among them, those of one folder together, the root's first, as [{ folder, places }].
export function byFolder(files) {
  const folders = Map.groupBy(files.keys(), (i) => files[i].path.slice(0, Math.max(files[i].path.lastIndexOf("/"), 0)));
  return [...folders].map(([folder, places]) => ({ folder, places })).sort((a, b) => (a.folder ? 1 : 0) - (b.folder ? 1 : 0));
}

// byCommit are files' places among them, each under the first of commits that changed it, as [{ commit, places }]: commits
// are [{ commit, paths }], the first first. Those that none of them changed, as a merge's own changes, come last, under none.
export function byCommit(files, commits) {
  const left = new Set(files.keys());
  const groups = commits.map(({ commit, paths }) => {
    const changed = new Set(paths), places = [...left].filter((i) => pathsOf(files[i]).some((p) => changed.has(p)));
    places.forEach((i) => left.delete(i));
    return { commit, places };
  });
  return [...groups, { commit: null, places: [...left] }].filter(({ places }) => places.length);
}

// commitsRead reads what each commit of branch b, of the repository at path, changed, the first first. A merge changes
// what others did already, so it is left out.
async function commitsRead(path, b) {
  const { commits } = (await apiPage(path + "/commits?" + new URLSearchParams({ branch: b.name, limit: Math.min(b.ahead || 1, commitLimit) }))).data;
  const own = commits.filter((c) => c.parents.length < 2).reverse(), read = [];
  const readOn = async () => {
    for (let i = read.length; i < own.length; i = read.length) {
      read.push(null);
      const d = await api("GET", path + "/commits/" + own[i].sha + "/diff");
      read[i] = { commit: own[i], paths: d.files.flatMap(pathsOf) };
    }
  };
  await Promise.all(Array.from({ length: readsAtOnce }, readOn));
  return read;
}

// changedFilesList lists the files of diff d of branch b, of the repository at path, whose addresses hrefOf(place) gives,
// place being a file's place in d; open(place) shows one. threads, marks and drafting are its chat's threads
// (lib/diffthreads.js), what its viewer read (lib/viewed.js) and what they draft (lib/drafts.js), each null where there is
// none, and whitespace, { ignored, set(on) }, is whether the change hides changes of whitespace alone. It answers the
// element, choose(place), which shows the file there as the one that shows, or none, and places(), those of the files
// listed, in the list's order.
export function changedFilesList({ path, b, d, threads, marks, drafting, whitespace, hrefOf, open }) {
  const kept = keptText(shownFilesKey), folded = keptChoice(filesFoldKey, "collapsed", "expanded"), problem = failure();
  const folders = byFolder(d.files), numbers = new Map(folders.flatMap(({ places }) => places).map((i, n) => [i, n + 1]));
  const shown = () => (kept.value() === "not-viewed" && marks) || (kept.value() === "with-comments" && threads) ? kept.value() : "all";
  const isOpen = (i) => threads.tally(pathsOf(d.files[i])).open > 0;
  const isListed = (i) => (shown() === "all" ? true : shown() === "not-viewed" ? !marks.has(d.files[i]) : isOpen(i));
  let commits = null, chosen = -1, rows = new Map(), listed = [];

  const row = (i, under) => {
    const f = d.files[i], slash = f.path.lastIndexOf("/");
    const drawn = changedFile({ ...f, number: numbers.get(i), href: hrefOf(i), name: f.path.slice(slash + 1), title: f.path, under: under ? f.path.slice(0, Math.max(slash, 0)) : null,
      threads: threads ? countOf(f, threads, "files") : null, open: (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        open(i);
      } });
    rows.set(i, drawn);
    return drawn.el;
  };
  const heading = ({ folder, commit }) => (folder !== undefined ? changedFilesHeading(folder || "/")
    : commit ? changedFilesHeading(subject(commit.message), authorFace(commit.author, { size: 20 })) : changedFilesHeading("No commit of its own"));
  const list = h("div", { class: "change-files-list" });
  // paintRows shows what each row's file is now: read or not, with how many drafts, and the one that shows.
  const paintRows = () => rows.forEach((drawn, i) => {
    const paths = pathsOf(d.files[i]);
    if (marks) drawn.read(marks.has(d.files[i]));
    if (drafting) drawn.draft(finished(drafting.comments).filter((c) => paths.includes(c.anchor.path)).length + (threads ? threads.draftCount(paths) : 0));
    drawn.choose(i === chosen);
  });
  const paintList = () => {
    rows = new Map();
    const groups = (order === "commit" && commits ? byCommit(d.files, commits) : folders).map((group) => ({ ...group, places: group.places.filter(isListed) })).filter(({ places }) => places.length);
    listed = groups.flatMap(({ places }) => places);
    list.replaceChildren(problem.el, listed.length ? changedFiles(groups.flatMap((group) => [heading(group), ...group.places.map((i) => row(i, group.commit !== undefined))]))
      : h("p", { class: "change-files-none" }, filesShown[shown()].none));
    paintRows();
  };

  const count = h("span", { class: "change-files-count" }), meter = h("div", { class: "change-files-meter", hidden: !marks });
  const paintCount = () => {
    const readCount = marks ? d.files.filter(marks.has).length : 0, total = d.files.length;
    count.textContent = marks ? readCount + " of " + total + " read" : total + (total === 1 ? " file" : " files");
    if (marks) meter.replaceChildren(shareMeter("Files read", readCount / total, null, { tone: "success", fill: true }));
  };

  const title = h("button", { class: "change-files-title", type: "button" });
  const paintTitle = () => title.replaceChildren(filesShown[shown()].words, icon("chevron-down"));
  menuButton(title, () => {
    const choice = (value, tail) => menuItem(filesShown[value].words, { checked: shown() === value, tail: String(tail), onclick: () => { kept.set(value); paintTitle(); paintList(); } });
    return [choice("all", d.files.length), marks ? choice("not-viewed", d.files.filter((f) => !marks.has(f)).length) : null, threads ? choice("with-comments", d.files.filter((_, i) => isOpen(i)).length) : null,
      menuDivider(), menuItem("Hide whitespace", { checked: whitespace.ignored, several: true, onclick: () => whitespace.set(!whitespace.ignored) })];
  }, { name: "Files shown" });

  const orders = segmentedControl("Order", [{ value: "folder", words: "By folder" }, { value: "commit", words: "By commit" }], order, async (value) => {
    order = value;
    problem.el.hidden = true;
    if (value === "commit" && !commits) await readCommits();
    paintList();
  }, { size: "s", class: "change-files-order" });
  const readCommits = async () => {
    list.setAttribute("aria-busy", "true");
    try {
      commits = await commitsRead(path, b);
    } catch (err) {
      problem.fail({ message: "What each commit changed couldn’t be read: " + err.message });
    }
    list.removeAttribute("aria-busy");
  };

  const hide = iconButton("panel-left-close", "Hide the files", { class: "change-files-hide", onclick: () => fold(true) }), bring = iconButton("panel-left-open", "Show the files", { class: "change-files-bring", onclick: () => fold(false) });
  const toggle = h("button", { class: "change-files-toggle", type: "button", onclick: () => { isOpened = !isOpened; paintFold(); } }, "Files");
  const body = h("div", { class: "change-files-body" }, h("div", { class: "change-files-orders" }, title, hide, orders), list);
  const el = h("nav", { class: "change-files", "aria-label": "Files" }, h("div", { class: "change-files-head" }, toggle, count, meter, icon("chevron-down")), body, bring);
  el.append(filesWidthHandle(el, { maxWidth: () => el.parentElement.clientWidth * maxShare, show: (width) => el.style.setProperty("--change-files-width", width ? width + "px" : "") }));
  const paintFold = () => {
    el.classList.toggle("change-files-hidden", folded.on());
    el.classList.toggle("change-files-opened", isOpened);
    toggle.setAttribute("aria-expanded", String(isOpened));
  };
  const fold = (on) => {
    folded.set(on);
    paintFold();
    (on ? bring : hide).focus({ preventScroll: true });
  };

  paintTitle();
  paintCount();
  paintFold();
  paintList();
  if (order === "commit") readCommits().then(paintList);
  marks?.listen(() => { paintCount(); if (shown() === "not-viewed") paintList(); else paintRows(); });
  threads?.listen("listed", () => { if (shown() === "with-comments") paintList(); });
  drafting?.listen("files", paintRows);
  return { el, places: () => listed, choose(i) { chosen = i; paintRows(); } };
}
