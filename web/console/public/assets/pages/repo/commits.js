import { annotationIcons } from "../../lib/annotations.js";
import { api, apiPage } from "../../lib/api.js";
import { broughtByLink } from "../../lib/branches.js";
import { branchSubject } from "../../lib/chat.js";
import { copyBranchName, copyIcon, refPicker } from "../../lib/code.js";
import { commitLanes } from "../../lib/commitlanes.js";
import { h } from "../../lib/dom.js";
import { fileCrumbs } from "../../lib/filecrumbs.js";
import { hasLines, kindOf } from "../../lib/filekind.js";
import { shortSHA, whenExactly } from "../../lib/format.js";
import { author, authorParts } from "../../lib/principal.js";
import { go } from "../../lib/router.js";
import { branchOf } from "../../lib/sentences/commit.js";
import { broughtWords, dayName, emptyWords, headingOf, isStop, liveOf, mainOpening, pathOpening, refOpening, rowOf, stopOf, unreadableWords } from "../../lib/sentences/history.js";
import { base, follows } from "../../lib/state.js";
import { ghostButton, link, secondaryButton, segmentedControl, showBusy, showReady, tiles } from "../../lib/ui/actions.js";
import { broughtCommit, broughtCommits, broughtNote, commitDay, commitDays, commitGraph, commitRow, commitRows, mergeStop, mergeStops, openMergeStop, openStopKeys, roomForLanes } from "../../lib/ui/code.js";
import { emptyCard, hero, notice, sectionHeader } from "../../lib/ui/containers.js";
import { clearSearch, searchField } from "../../lib/ui/forms.js";
import { pill, statusWord } from "../../lib/ui/status.js";

export const under = "branches";
// Its own sentence opens it, in place of the repository's heading.
export const heading = false;
export const crumbs = () => [{ label: "Commits" }];
// subject is the branch's conversation, on its history, which opens over it; a tag's or a commit's has none.
export const placement = "over";
export const subject = ({ org, repo, path, at, rest, can }) => {
  const ref = rest.join("/") || "main";
  return api("GET", path + "/branches/" + encodeURIComponent(ref)).then(() => branchSubject(org, repo, path, at, ref, can), () => null);
};

// The commits of a repository, as the screens of the section Commits draw them, a page at a time, the newest first: main as
// a line of merges, each a stop that opens to the commits it brought, or, where no branch landed, or as ?parents=all asks,
// each commit under its day, beside the lines that the commits are on, as those of another branch, a tag or a commit show;
// ?parents=first follows first parents alone. With ?path=, they are those that changed what is there, and with ?q=, those
// whose message says that, both without the lines, which would join commits that aren't each other's parents. Their first
// page is followed until the viewer reads older ones, which a page drawn again would drop.
export default async function (ctx) {
  const { path, at, rest } = ctx, ref = rest.join("/") || "main";
  const [{ branches }, { tags }] = await Promise.all([api("GET", path + "/branches"), api("GET", path + "/tags")]);
  if (!branches.length) return [emptyCard("git-commit-horizontal", "No commits yet", ["Push ", h("code", {}, "main"), " to start its history."], null, { titleTag: "h1" })];
  const params = new URLSearchParams(location.search), file = params.get("path") || "", asked = params.get("parents");
  const isCommit = /^[0-9a-f]{40,64}$/.test(ref), branch = isCommit ? undefined : branches.find((b) => b.name === ref);
  const shown = { ref: isCommit ? shortSHA(ref) : ref, file, isCommit, branch, isMain: ref === "main" && !file };
  // addressOf is this page's address for the commits of another ref, or along other parents, with the rest as it is.
  const addressOf = (r, parents = asked) => {
    const kept = Object.entries({ parents, path: file, q: new URLSearchParams(location.search).get("q") }).filter(([, value]) => value);
    return at.history(r) + (kept.length ? "?" + new URLSearchParams(kept) : "");
  };
  const reader = commitsReader(path, ref, file), opened = readOpening(reader, shown, asked);
  opened.catch(() => {}); // told below, once the way here shows
  const f = file ? await api("GET", path + "/blob?" + new URLSearchParams({ ref, path: file })).catch(() => null) : null;
  ctx.recrumb(crumbsOf(ctx, ref, shown, refPicker(branches, tags, ref, addressOf, { align: "end" }), f));
  let start;
  try {
    start = await opened;
  } catch (err) {
    return [noCommits(unreadableWords(err.code, shown) ?? failing(err), branch ? null : secondaryButton("See the commits of main", { size: "m", href: at.history("main"), "data-nav": "" }), "h1")];
  }
  if (!start.first.data.commits.length) return [noCommits(emptyWords(shown), null, "h1")];
  return [hero(partsOf(start.opening.lead), partsOf([start.opening.rest]), { size: "m" }), f ? fileTiles(at, ref, f) : null,
    reader.isGitless() ? notice("info", null, "This installation runs no Git server, so history follows first parents alone.") : null,
    await commitList(ctx, shown, reader, start, (parents) => go(addressOf(ref, parents).slice(base.length - 1)))].filter(Boolean);
}

// partsOf are the parts of a sentence (lib/sentences/history.js) as elements.
const partsOf = (parts) => parts.map((part) => (typeof part === "string" ? part : h("code", {}, part.code)));
// failing fails the page by err, as any other does, where no words say why its commits can't be read.
const failing = (err) => { throw err; };
// noCommits stands where commits would, with why none show and what to do about it.
const noCommits = ({ glyph, title, text }, action, titleTag = "h3") => emptyCard(glyph, title, partsOf(text), action, { titleTag });

// crumbsOf are the way to the commits of ref: from the repository, through its branch, or through the directories to the
// file f, whose page it then is, or to a directory. The ref picker stands at their end.
function crumbsOf(ctx, ref, { file, branch, isMain }, picker, f) {
  const { repo, at, root } = ctx, own = { label: "Commits", tools: [picker] };
  if (!file) return [{ label: repo.slug, href: root, code: true }, ...(branch && !isMain ? [{ label: "#" + branch.number + " " + ref, href: at.branchPage(ref), code: true }] : []), own];
  const steps = fileCrumbs(ctx, ref, file);
  return f ? [...steps.slice(0, -1), { ...steps.at(-1), tools: [picker] }] : [...steps, own];
}

// fileTiles are the views of file f of ref, of which its commits show.
const fileTiles = (at, ref, f) => tiles("Views of " + f.name, [{ words: "File", note: kindOf(f), href: at.blob(ref, f.path), "data-nav": "" },
  ...(hasLines(f) ? [{ words: "Blame", note: "Who wrote each line, and why", href: at.blob(ref, f.path) + "?blame", "data-nav": "" }] : []),
  { words: "Commits", note: "Every change to this file", chosen: true, href: at.history(ref, false, f.path), "data-nav": "" }]);

// commitsReader reads the commits of ref that changed file, or with none, all of them: page(parents, query) is the first
// page of those that follow parents, first or all, and say query, as apiPage answers it, with its url. Without a Git
// server, which isGitless() then says, a branch's and a commit's follow first parents alone, and no others can be read.
function commitsReader(path, ref, file) {
  let isGitless = false;
  const page = async (parents, query = "") => {
    const url = path + "/commits?" + new URLSearchParams({ ref, parents: isGitless ? "first" : parents, ...(file ? { path: file } : {}), ...(query ? { q: query } : {}) });
    try {
      return { url, ...(await apiPage(url)) };
    } catch (err) {
      if (err.code !== "git.unavailable" || isGitless || file) throw err;
      isGitless = true;
      return page(parents, query);
    }
  };
  return { page, isGitless: () => isGitless };
}

// readOpening reads what the page opens with: list, how it lists the commits, as headingOf names it, by the parents that its
// address asked for, first, their first page, and opening, its sentence.
async function readOpening(reader, { ref, file, isMain, isCommit, branch }, asked) {
  const sentence = ({ data: { total, commits: [last] } }) => (file ? last && pathOpening(file, { totalCount: total, last }) : refOpening(ref, { isCommit, aheadCount: isMain ? undefined : branch?.ahead, totalCount: total, last }));
  if (isMain) {
    const first = await reader.page("first"), opening = mainOpening(first.data.commits.filter(isStop), Boolean(first.next));
    if (asked !== "all" && (opening || asked === "first")) return { list: "merges", first, opening: opening ?? sentence(first) };
    const every = await reader.page("all");
    return { list: !reader.isGitless() ? "every" : opening ? "merges" : "first", first: every, opening: opening ?? sentence(every) };
  }
  const every = await reader.page("all"), isFirst = !file && (asked === "first" || reader.isGitless());
  return { list: file ? "path" : isFirst ? "first" : "every", first: isFirst && !reader.isGitless() ? await reader.page("first") : every, opening: sentence(every) };
}

// commitList is the page's section of commits, listed as start says (readOpening), under how many they are, or what a stop
// is, a filter of their messages, which the page's address keeps, and what they follow, which follow(parents) changes. A
// filter searches every parent. Typing filters them once the viewer pauses.
async function commitList(ctx, shown, reader, start, follow) {
  const { at, fail } = ctx, title = h("span", {}), note = h("span", { role: "status" }), listed = h("div", {});
  const older = ghostButton(start.list === "merges" ? "Older merges" : "Older commits", { hidden: true });
  let query = new URLSearchParams(location.search).get("q") || "", generation = 0, typing, view, next;
  // add shows the commits of a page, under those shown.
  const add = (page) => {
    next = page.next;
    older.hidden = !next;
    return view.add(page.data.commits);
  };
  const filter = searchField("Filter commits", (words) => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      if (words === query) return;
      query = words;
      const params = new URLSearchParams(location.search);
      if (query) params.set("q", query); else params.delete("q");
      history.replaceState(history.state, "", location.pathname + (params.size ? "?" + params : ""));
      show().catch(fail);
    }, 300);
  }, { value: query, maxlength: 200, "aria-label": "Filter commits by their messages", class: "commits-filter" });
  const parents = segmentedControl("Commits", shown.isMain ? [{ value: "first", words: "Merges" }, { value: "all", words: "Every commit" }] : [{ value: "all", words: "Every commit" }, { value: "first", words: "First parents" }],
    start.list === "every" ? "all" : "first", follow);
  // show lists the commits from their first page, page, or the one it reads, unless they were listed afresh meanwhile. Until
  // they are read, those before them stay.
  const show = async (page) => {
    const drawing = ++generation, clear = query ? secondaryButton("Clear filter", { size: "m", onclick: () => clearSearch(filter) }) : null;
    try {
      page ??= await reader.page(query || start.list !== "first" && start.list !== "merges" ? "all" : "first", query);
    } catch (err) {
      const why = unreadableWords(err.code, shown);
      if (drawing !== generation) return;
      if (!why) throw err;
      older.hidden = true;
      return listed.replaceChildren(noCommits(why, clear));
    }
    if (drawing !== generation) return;
    const { commits, total } = page.data, heading = headingOf(start.list, { ref: shown.ref, query, totalCount: total, isOnlyMerges: commits.filter(isStop).every(({ landing }) => landing?.branch) });
    title.replaceChildren(...partsOf(heading.title));
    note.replaceChildren(...partsOf(heading.note));
    parents.hidden = Boolean(query || shown.file) || reader.isGitless();
    view = !query && start.list === "merges" ? mergesView(ctx) : daysView(at, shown.branch, { isGraphed: !query && !shown.file, isFirst: start.list === "first" });
    listed.replaceChildren(commits.length || page.next ? view.el : noCommits(emptyWords({ ...shown, query }), clear));
    ctx.follow(page.url, page.tag);
    await add(page);
  };
  older.onclick = async () => {
    const drawing = generation;
    follows(null);
    showBusy(older);
    try {
      const page = await apiPage(next);
      if (drawing === generation) add(page);
    } catch (err) {
      fail(err);
    } finally {
      showReady(older);
    }
  };
  await show(query ? undefined : start.first);
  return h("section", { class: "commits" }, sectionHeader(title, note, filter, parents), listed, h("div", {}, older));
}

const shaLink = (at, sha) => h("a", { href: at.commit(sha), "data-nav": "" }, shortSHA(sha));

// daysView lists commits under their days, with isGraphed beside the lines that they are on, one line where isFirst, along
// first parents. A row leaves out the branch that its commit is of where that is shownBranch, whose commits these are.
function daysView(at, shownBranch, { isGraphed, isFirst }) {
  const el = commitDays(), lanes = isGraphed ? commitLanes() : null;
  let day, rows;
  const add = (commits) => {
    for (const c of commits) {
      const name = dayName(c.committer.at);
      if (name !== day) el.append(commitDay(name, rows = commitRows(), lanes ? commitGraph({ through: lanes.passing() }) : null));
      day = name;
      rows.append(commitRowOf(at, c, shownBranch, lanes ? commitGraph(lanes.place(isFirst ? { ...c, parents: c.parents.slice(0, 1) } : c)) : null));
    }
    if (lanes) roomForLanes(el, lanes.laneCount());
  };
  return { el, add };
}

// commitRowOf is commit c's row: its author's avatar, what it does, or what the branch it merged was for, who committed it,
// and when, the branch that brought it, whose name a press copies, its annotations' icons and its SHA.
function commitRowOf(at, c, shownBranch, graph) {
  const { title, words } = rowOf(c), { avatar, name } = authorParts(c.author, { size: 24 }), b = branchOf(c);
  const branch = b && b.id !== shownBranch?.id ? [broughtByLink(at, b, "#" + b.number), copyBranchName(b.name)] : null;
  return commitRow({ graph, face: avatar, title: title.words, isCode: title.isCode, whole: title.whole, href: at.commit(c.sha), by: [name, " ", h("span", { title: whenExactly(c.committer.at) }, words)], branch,
    marks: annotationIcons(c.annotations), sha: shaLink(at, c.sha), copy: copyIcon(c.sha, "Copy the commit’s SHA") });
}

// mergesView lists the commits of main that are stops of its line. Those that were open in the page that this one is drawn
// in place of open again.
function mergesView(ctx) {
  const el = mergeStops({ "aria-label": "What landed on main, the newest first" }), stops = [];
  const openKeys = new Set(ctx.again ? openStopKeys(document) : []);
  const add = (commits) => {
    const added = commits.filter(isStop), from = stops.push(...added) - added.length, lives = liveOf(stops).slice(from);
    const drawn = added.map((c, i) => mergeStopOf(ctx, c, lives[i]));
    el.append(...drawn.map((stop) => stop.el));
    return Promise.all(drawn.filter((_, i) => openKeys.delete(added[i].sha)).map(({ open }) => open()));
  };
  return { el, add };
}

// mergeStopOf is the stop of commit c on main's line: el, with since when it is live, and open(), which shows the commits
// that it brought, as a press does, and a second one hides.
function mergeStopOf({ path, at }, c, live) {
  const { title, words, broughtCount } = stopOf(c), b = c.landing?.branch;
  let brought, isOpen = false;
  const read = () => (brought ??= readBrought(path, c)).then((commits) => broughtList(at, c, commits, broughtCount),
    () => { brought = null; return broughtNote("Its commits couldn’t be read.", secondaryButton("Try again", { size: "s", onclick: open }), "triangle-alert"); });
  const open = async () => {
    isOpen = true;
    openMergeStop(el, broughtNote(statusWord("neutral", "loader-circle", "Reading its commits")));
    const content = await read();
    if (isOpen) openMergeStop(el, content);
  };
  const close = () => { isOpen = false; openMergeStop(el, null); };
  const el = mergeStop({ key: c.sha, isMerge: Boolean(b) || c.parents.length > 1, title: title.words, isCode: title.isCode, href: at.commit(c.sha), by: words, marks: annotationIcons(c.annotations),
    branch: b ? h("a", { href: b.archived ? at.archived(b.id) : at.branchPage(b.name), "data-nav": "" }, "#" + b.number + (title.isCode ? "" : " " + b.name)) : null,
    chip: live ? pill(live.words, { tone: live.isLive ? "success" : "neutral", glyph: "rocket", title: live.whole }) : null,
    sha: shaLink(at, c.sha), copy: copyIcon(c.sha, "Copy the commit’s SHA"), toggle: broughtCount ? () => (isOpen ? close() : open()) : undefined });
  return { el, open };
}

// readBrought reads the commits that came to main with commit c, the last of them first: along the first parents of the
// branch it merged, or its own, where a push brought it.
const readBrought = (path, c) => api("GET", path + "/commits?" + new URLSearchParams({ ref: c.parents[1] ?? c.sha, parents: "first" })).then(({ commits }) => commits.filter(({ landing }) => landing?.commitSHA === c.sha));

// broughtList are commits, those that stop c brought, in the order they were made, and under them where all allCount are,
// if there are more.
const broughtList = (at, c, commits, allCount) => [broughtCommits(commits.toReversed().map((brought) => broughtCommit({ title: brought.message.split("\n")[0], href: at.commit(brought.sha), by: author(brought.author),
  marks: annotationIcons(brought.annotations), sha: shaLink(at, brought.sha) }))),
commits.length < allCount ? broughtNote(broughtWords(commits.length, allCount), link("See them all", at.history(c.parents[1] ?? c.sha), { "data-nav": "" })) : null];
