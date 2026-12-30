// A file's page (pages/repo/blob.js, through lib/code.js): what changed it last, its views as Tiles, then its card, of its
// lines, its rendered document, its picture or why it isn't shown, beside the commits that changed it, and over the threads
// of its branch's conversation that are on its lines (lib/filethreads.js).

import { api, apiPage } from "./api.js";
import { broughtByLink } from "./branches.js";
import { linesAnchor } from "./chat.js";
import { colouredLines } from "./codecolours.js";
import { unreadable } from "./directory.js";
import { h } from "./dom.js";
import { fileThreads, readFileThreads } from "./filethreads.js";
import { fromNow, plural, shortSHA, size, subject, whenExactly } from "./format.js";
import { replaceKeeping } from "./keepstate.js";
import { renderedFrame } from "./markdown.js";
import { mdxFrame, mdxPage } from "./mdxpage.js";
import { settle } from "./place.js";
import { authorFace, authorParts } from "./principal.js";
import { redirect, show, unlessLeft } from "./router.js";
import { reveal } from "./scroll.js";
import { commitNote, fileChanged, fileKind, lineRange, linesLeft } from "./sentences/files.js";
import { base } from "./state.js";
import { chooseSegment, chooseTile, copyingButton, ghostButton, primaryButton, secondaryButton, segmentedControl, tiles } from "./ui/actions.js";
import { blameCell, codeLines, commitStop, commitStops, fileCard, fileDocument, fileLink, filePicture, pickCommitStop } from "./ui/code.js";
import { card, cardNote, emptyState, failure, hero, sectionHeader } from "./ui/containers.js";
import { statusWord } from "./ui/status.js";

const shownCommitCount = 6; // the latest of the commits that changed a file, beside its lines
const commitsTimeout = 1000; // milliseconds a page waits for them, since reading them walks all of the history

// repositoryFile is the page of what lies at file of ref: a directory's path goes to its directory's page, and what can't be
// read says why. On a branch, the page lists the threads of the branch's conversation on the file, and a text file's lines start others. The commits that take long to
// read show once they come. Drawn again, it answers once it holds all it shows, in the view and with the commit that its
// reader picked, and brings no line into view.
export async function repositoryFile(ctx, ref, file, branch) {
  const { repo, path, at, again } = ctx;
  const query = new URLSearchParams({ ref, path: file });
  const reading = apiPage(path + "/commits?" + query + "&limit=" + shownCommitCount).then(({ data, next }) => ({ commits: data.commits, isWhole: !next }), (err) => ({ err }));
  const threads = branch ? readFileThreads(path, branch, file) : null;
  let f;
  try {
    f = await unlessLeft(api("GET", path + "/blob?" + query));
  } catch (err) {
    if (err.code === "path.directory") return redirect(at.tree(ref, file).slice(base.length - 1)), [];
    return [card({}, unreadable(err, repo, at, ref, file, true))];
  }
  const { kind, el, lines } = await shownFile(ctx, ref, f);
  const commitsURL = at.history(ref, false, file);
  const found = await (again ? reading : Promise.race([reading, new Promise((resolve) => setTimeout(resolve, commitsTimeout))]));
  const opening = ({ commits: [last] = [] } = {}) => hero(...fileChanged(f.name, last, kind), { size: "m" });
  const top = h("div", {}, opening(found)), stops = commitsColumn(at, commitsURL, lines);
  stops.show(found);
  if (!found) reading.then((late) => { replaceKeeping(top, [opening(late)]); stops.show(late); });
  const blame = lines ? blameView(at, lines) : null;
  const own = lines ? [{ words: "File", note: kind, chosen: !blame.isAsked, onclick: () => blame.show(false) },
    { words: "Blame", note: "Who wrote each line, and why", chosen: blame.isAsked, onclick: () => blame.show(true) }]
    : [{ words: "File", note: kind, chosen: true, href: at.blob(ref, file), "data-nav": "" }];
  const views = tiles("Views of " + f.name, [...own, { words: "Commits", note: "Every change to this file", href: commitsURL, "data-nav": "" }]);
  const blamed = blame?.start(views);
  if (again) await Promise.all([blamed, stops.pickAgain()]);
  else lines?.revealPicked();
  return [top, views, h("div", { class: "file-columns" },
    h("div", { class: "file-column" }, blame?.failed, el, threads ? await fileThreads(ctx, branch, f, lines, await threads) : null), stops.el)];
}

// imageFile reports whether a file's name is an image's, which its page shows from its bytes.
const imageFile = (name) => /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i.test(name);

// languages names a file's language by its whole name, else by its extension, for the facts beside its name.
const languages = new Map(Object.entries({ go: "Go", js: "JavaScript", mjs: "JavaScript", cjs: "JavaScript", jsx: "JavaScript", ts: "TypeScript",
  tsx: "TypeScript", py: "Python", rb: "Ruby", rs: "Rust", java: "Java", kt: "Kotlin", swift: "Swift", c: "C", h: "C", cc: "C++", cpp: "C++",
  hpp: "C++", cs: "C#", php: "PHP", sh: "Shell", bash: "Shell", zsh: "Shell", sql: "SQL", html: "HTML", css: "CSS", scss: "SCSS", json: "JSON",
  yaml: "YAML", yml: "YAML", toml: "TOML", xml: "XML", md: "Markdown", markdown: "Markdown", mdx: "MDX", proto: "Protocol Buffers", tf: "Terraform",
  lua: "Lua", graphql: "GraphQL", svg: "SVG", txt: "Text", dockerfile: "Dockerfile", makefile: "Makefile", "go.mod": "Go module", "go.sum": "Go checksums" }));
const language = (name) => {
  const lower = name.toLowerCase();
  return languages.get(lower) || (lower.includes(".") ? languages.get(lower.split(".").pop()) : undefined);
};

// joined are a file's facts, as its card says them beside its name.
const joined = (facts) => facts.filter(Boolean).join(" · ");

// copyAddress copies the address of the page, with the lines that its reader picked.
const copyAddress = () => navigator.clipboard.writeText(location.href);

// shownFile is file f of ref as its page shows it: its kind in a few words, for its Tile, its card, el, and for a text
// file with lines, those (fileLines).
async function shownFile(ctx, ref, f) {
  const { at } = ctx, bytes = size(f.size);
  const cardOf = (glyph, facts, actions, ...body) => fileCard(glyph, f.name, facts, actions, ...body);
  const copyLink = () => copyingButton("Copy link", copyAddress, { glyph: "link" });
  if (f.kind === "symlink") {
    const target = f.path.split("/").slice(0, -1).concat(f.text.split("/")).reduce((p, n) => (n === ".." ? p.slice(0, -1) : n === "." || !n ? p : [...p, n]), []).join("/");
    return { kind: fileKind({ isLink: true }), el: cardOf("link", joined(["symlink", plural(f.size, "byte")]), [copyingButton("Copy its target", () => navigator.clipboard.writeText(f.text)), copyLink()],
      fileLink(at.blob(f.commitSHA, target), f.text, "Links to this file in the same commit")) };
  }
  const fileAddress = at.raw(f.commitSHA, f.path, true);
  if (imageFile(f.name)) {
    const type = f.name.split(".").pop().toUpperCase(), facts = h("span", {}, joined([bytes, type]));
    const img = h("img", { src: at.raw(f.commitSHA, f.path), alt: f.name });
    img.addEventListener("load", () => {
      if (img.naturalWidth) facts.textContent = joined([img.naturalWidth + " × " + img.naturalHeight, bytes, type]);
    });
    return { kind: fileKind({ isPicture: true, size: bytes }), el: cardOf("file-code", facts, [copyLink(), ghostButton("Download", { href: fileAddress })], filePicture(img)) };
  }
  if (f.binary || f.truncated) {
    return { kind: fileKind({ size: bytes, language: f.binary ? undefined : language(f.name) }), el: cardOf("file-code", joined([bytes, f.binary ? "binary" : language(f.name)]), copyLink(),
      emptyState("file", "Not shown", "Files over 1 MiB, and binary files of any size, aren’t shown. Download it, or clone the repository.", primaryButton("Download " + bytes, { size: "m", href: fileAddress }))) };
  }
  const raw = ghostButton("Raw", { href: at.raw(f.commitSHA, f.path), target: "_blank", rel: "noopener" });
  const lines = f.text === "" ? null : fileLines(ctx, f), lineCount = lines ? lines.rows.length : 0;
  const facts = joined([plural(lineCount, "line"), bytes, language(f.name), f.mode === "100755" ? "executable" : null]);
  const kind = fileKind({ lineCount, language: language(f.name) });
  if (!lines) return { kind, el: cardOf("file-code", facts, [copyLink(), raw], cardNote("This file is empty.")) };
  const copyLines = copyLink();
  lines.onPick((range) => { copyLines.lastElementChild.textContent = "Copy a link to " + lineRange(range); });
  const preview = f.html !== undefined ? fileDocument(renderedFrame(f.html)) : /\.mdx$/i.test(f.name) ? await mdxPreview(ctx, ref, f) : null;
  const views = preview ? renderedViews(preview, lines, ctx.again) : null;
  return { kind, lines, el: cardOf("file-code", facts, [views, copyingButton("Copy", () => navigator.clipboard.writeText(f.text)), copyLines, raw], preview, lines.el) };
}

// mdxPreview is an MDX page's document. It says so, and is busy, until its page is rendered, and says why where it can't
// be shown. Drawn again, it is answered once rendered, so the one shown stays until then.
async function mdxPreview({ path, at, again }, ref, f) {
  const preview = fileDocument(statusWord("neutral", "loader-circle", "Rendering the page"));
  preview.setAttribute("aria-busy", "true");
  const rendered = mdxPage(path, at, ref, f).then(mdxFrame).then((page) => preview.replaceChildren(page)).finally(() => preview.removeAttribute("aria-busy"));
  if (again) await rendered;
  return preview;
}

// renderedViews picks between a rendered file's preview and its lines, which it shows first when the page's address names
// some. Drawn again, it shows the view that shows now. What needs the lines, such as their blame, has them shown.
function renderedViews(preview, lines, again) {
  const pressed = again ? document.querySelector('.file-views [aria-pressed="true"]') : null;
  const atLines = pressed ? pressed.getAttribute("value") === "source" : lines.picked() !== null;
  const showView = (view) => {
    preview.hidden = view !== "preview";
    lines.el.hidden = view === "preview";
  };
  const views = segmentedControl("View", [{ value: "preview", words: "Preview" }, { value: "source", words: "Source" }], atLines ? "source" : "preview", showView, { size: "s", class: "file-views" });
  showView(atLines ? "source" : "preview");
  lines.showSource = () => { chooseSegment(views, "source"); showView("source"); };
  return views;
}

// fileLines are the lines of text file f, and what its page's parts do with them. Their picked() range is the one that the
// page's address names (#L3 or #L3-L5) when it opens, then what its reader picks, which the address follows; onPick(hear)
// has hear told of each, and of the one picked already; revealPicked brings it into view; showSource shows them, where the
// file's document shows in their place; readBlame reads who wrote each, once; and brought(numbered) marks those numbered so.
function fileLines({ path }, f) {
  const [, first, last = first] = /^#L(\d+)(?:-L(\d+))?$/.exec(location.hash) ?? [];
  let range = first ? [Math.min(+first, +last), Math.max(+first, +last)] : null, from = range ? range[0] : 0, blame = null;
  const hearing = [];
  // pick picks line n, or with extend the lines from the one picked before to it.
  const pick = (n, extend) => {
    if (!extend || !from) from = n;
    range = [Math.min(from, n), Math.max(from, n)];
    drawn.mark(range);
    history.replaceState(history.state, "", linesAnchor(...range));
    hearing.forEach((hear) => hear(range));
  };
  const drawn = codeLines(colouredLines(f.name, f.text.replace(/\n$/, "")), { pick, copy: copyAddress });
  drawn.mark(range);
  // The lines picked come into view once the page shows them, which it does only after the calls that draw it: until then,
  // each frame looks again, for up to two seconds.
  const revealPicked = (frames = 120) => requestAnimationFrame(() => {
    const row = range && drawn.rows[range[0] - 1];
    if (row && row.isConnected) {
      settle();
      reveal(row, "center");
    } else if (row && frames) revealPicked(frames - 1);
  });
  const readBlame = () => (blame ??= api("GET", path + "/blame?" + new URLSearchParams({ ref: f.commitSHA, path: f.path })).catch((err) => { blame = null; throw err; }));
  return { el: drawn.el, rows: drawn.rows, brought: drawn.brought, picked: () => range, revealPicked, readBlame, showSource() {},
    onPick(hear) { hearing.push(hear); if (range) hear(range); } };
}

// blameView shows beside each of lines, as Blame draws them, the commit that last changed it, or takes that away again, as
// its file's Tiles File and Blame say. The page's ?blame keeps it, so that a link shows it too: isAsked says that the
// address does, and start(views), once its Tiles are drawn, shows it then. failed says why a blame can't be read.
function blameView(at, lines) {
  const isAsked = new URLSearchParams(location.search).has("blame"), { el: failed, fail } = failure();
  let isOn = false, isWanted = false, views;
  const show = async (want) => {
    if (want === isWanted) return;
    isWanted = want;
    failed.hidden = true;
    chooseTile(views.children[want ? 1 : 0]);
    history.replaceState(history.state, "", location.pathname + (want ? "?blame" : "") + location.hash);
    if (!want) {
      if (isOn) lines.rows.forEach((row) => row.firstChild.remove());
      isOn = false;
      return;
    }
    try {
      const blame = await lines.readBlame();
      if (!isWanted || isOn) return;
      lines.showSource();
      annotate(lines.rows, blame, at);
      isOn = true;
    } catch (err) {
      if (!isWanted) return;
      await show(false);
      fail(err);
    }
  };
  return { isAsked, failed, show, start(shownTiles) { views = shownTiles; return isAsked ? show(true) : null; } };
}

// annotate puts a file's blame beside its rows: a run's first line has its commit and its second the branch that brought
// it, which a run of one line shows beside its title, as its icon alone. A commit no push recorded shows its short name.
function annotate(rows, blame, at) {
  const commits = new Map(blame.commits.map((c) => [c.sha, c]));
  const times = blame.commits.map((c) => new Date(c.author.at).getTime());
  const [oldest, newest] = [Math.min(...times), Math.max(...times)];
  const strength = (c) => (!c ? 0.15 : newest > oldest ? 0.15 + (0.85 * (new Date(c.author.at).getTime() - oldest)) / (newest - oldest) : 1);
  for (const run of blame.ranges) {
    const c = commits.get(run.sha);
    const title = { href: at.commit(run.sha), words: c ? subject(c.message) : shortSHA(run.sha) };
    const first = c ? { title, face: authorFace(c.author, { size: 20 }), branch: c.branch && run.lines === 1 ? broughtByLink(at, c.branch, false) : null,
      when: { words: fromNow(c.author.at), exactly: whenExactly(c.author.at) } } : { title };
    for (let i = 0; i < run.lines; i++) rows[run.start - 1 + i]?.prepend(blameCell(strength(c), i === 0 ? first : i === 1 && c?.branch ? { branch: broughtByLink(at, c.branch) } : {}));
  }
}

// commitsColumn is the line of the latest commits that changed a file, at whose end commitsURL leads to all of them. Picking
// one marks those of lines that it brought and are still there, and where the file shows none, a commit leads to its page.
// show(found) shows them: found is { commits, isWhole }, or { err }, why they can't be read, or nothing until they are.
// pickAgain picks the one that was picked in the page that this one is drawn in place of.
function commitsColumn(at, commitsURL, lines) {
  const said = h("span", { role: "status" }, lines ? "Pick a commit to see its lines" : "The latest first"), { el: failed, fail } = failure();
  const body = h("div", { class: "file-commits" }), notes = new Map();
  const el = h("aside", { class: "file-aside", "aria-label": "This file’s line" }, sectionHeader("This file’s line", said), failed, body);
  const shownPick = document.querySelector('.file-commits [aria-pressed="true"]')?.getAttribute("value");
  let picked = null;
  const pick = async (sha) => {
    picked = picked === sha ? null : sha;
    failed.hidden = true;
    pickCommitStop(body, picked);
    if (!picked) {
      lines.brought([]);
      said.textContent = "Pick a commit to see its lines";
      return null;
    }
    try {
      const { ranges } = await lines.readBlame();
      if (picked !== sha) return null;
      const isLeft = new Set(ranges.map((run) => run.sha));
      for (const [each, { note, isFirst, isOfBranch }] of notes) note.textContent = commitNote({ isFirst, isReplaced: !isLeft.has(each) }, isOfBranch);
      const numbered = ranges.filter((run) => run.sha === sha).flatMap((run) => Array.from({ length: run.lines }, (_, i) => run.start + i));
      lines.showSource();
      lines.brought(numbered);
      said.textContent = linesLeft(numbered.length);
      return lines.rows[numbered[0] - 1] ?? null;
    } catch (err) {
      if (picked === sha) {
        picked = null;
        pickCommitStop(body, null);
        fail(err);
      }
      return null;
    }
  };
  const stopOf = (c, isFirst) => {
    const who = authorParts(c.author, { size: 28 }), note = h("span", {}, commitNote({ isFirst }, Boolean(c.branch)));
    notes.set(c.sha, { note, isFirst, isOfBranch: Boolean(c.branch) });
    const branch = c.branch && h("a", { href: c.branch.archived ? at.archived(c.branch.id) : at.branchPage(c.branch.name), "data-nav": "" }, c.branch.name);
    return commitStop({ face: who.avatar, title: subject(c.message), href: at.commit(c.sha), value: c.sha, pick: lines ? () => pick(c.sha).then((row) => row && reveal(row, "center")) : undefined,
      by: [who.name, " · ", h("span", { title: whenExactly(c.author.at) }, fromNow(c.author.at)), " · ", h("a", { href: at.commit(c.sha), "data-nav": "" }, h("code", {}, shortSHA(c.sha)))],
      note: [branch ? ["In ", branch] : null, note] });
  };
  const showCommits = ({ commits, isWhole, err } = {}) => {
    el.hidden = commits?.length === 0;
    if (err) return body.replaceChildren(cardNote("Its commits can’t be read: " + err.message), secondaryButton("Try again", { glyph: "refresh-cw", onclick: () => show("route") }));
    if (!commits) return body.replaceChildren(statusWord("neutral", "loader-circle", "Reading its commits"));
    body.replaceChildren(commitStops("The commits that changed this file", commits.map((c, i) => stopOf(c, isWhole && i === commits.length - 1))),
      ...(isWhole ? [] : [ghostButton("Every commit", { glyph: "history", href: commitsURL, "data-nav": "" })]));
  };
  return { el, show: showCommits, pickAgain: () => (lines && notes.has(shownPick) ? pick(shownPick) : null) };
}
