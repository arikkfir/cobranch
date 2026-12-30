// The files of an issue: its artifacts as the issue's page (Figma "Issue", Files) and the side panel (Figma "Issue panel") list
// them, and the question that comes with each file added, whoever may open it (Figma "Who may open it"), from either, or by a
// paste or a drop into the text of a description or a comment.

import { api } from "./api.js";
import { artifactHref, holdsWords, isPublic, kinds, listedOnly, readArtifact, readArtifacts, updatedLabel } from "./artifacts.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { andList, monthDay, plural, size, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { issueSection, sectionNote } from "./issuesections.js";
import { sentence, sentences } from "./sentences/words.js";
import { config } from "./state.js";
import { ghostButton, iconButton } from "./ui/actions.js";
import { failure, listOf, listRow, notice, sideAside, sideLine, sideLines, sideSection, well } from "./ui/containers.js";
import { groupField, option, optionsField, radio, showHelp, textField } from "./ui/forms.js";
import { menuButton, menuDivider, menuItem, moreButton } from "./ui/overlay.js";

// fileHref is the REST API's link to the bytes of a, a file or another artifact on an issue, as an attachment when
// download is set.
const fileHref = (org, a, download = false) => new URL(config.restURL + "/v1/orgs/" + org.slug + "/artifacts/" + a.id + "/versions/" + a.head + "/raw" + (download ? "?download=true" : ""), location.href).href;

const isPicture = (a) => a.mediaType.startsWith("image/");
// readersOf is who reads issue today, by the repository it belongs to, one of repositories: slug is its name, "" for
// none the viewer reads, and everyone is whether that is anyone at all.
function readersOf(issue, repositories) {
  const repository = repositories.find((r) => r.id === issue.repository?.id);
  return { slug: issue.repository?.slug || "", everyone: repository?.visibility === "public" };
}
// readersWords are those readers, as a sentence starts with them.
const readersWords = (issue, { slug }) => "Whoever may read " + (slug ? "the issues of " + slug : issue.identifier);

// filesOnPage is Files on the page of page's issue (lib/issue.js issueContext): a row for each of files, as the API lists them
// to the viewer. A viewer with issues.write adds some from its menu, or by dropping them anywhere on the section, which says so
// while they are held over it. A reader sees no section while the issue has no file.
export function filesOnPage(page, files) {
  if (!page.can("issues.write") && !files.length) return null;
  const el = issueSection({ title: "Files", meta: files.length ? plural(files.length, "file") : null, action: addFilesButton(page, files, { words: "Add a file", size: "s" }) },
    files.length ? h("ul", { class: "issue-files" }, files.map((a) => fileRow(page, a))) : sectionNote("No file yet. Add a screenshot, a log or anything else, and say who may open it."));
  if (page.can("issues.write")) coverDrops(el, "Drop to add them to " + page.issue.identifier, (dropped) => addPicked(page, dropped));
  return el;
}

// filesInPanel is the same in the side panel: a Side line for each, its name, which opens its page, its size, and an icon whose
// tooltip says who may open it.
export function filesInPanel(page, files) {
  const isWriter = page.can("issues.write");
  if (!isWriter && !files.length) return null;
  const line = (a) => sideLine(a.kind === "file" ? "paperclip" : kinds[a.kind].icon, a.kind === "file" ? h("code", {}, a.title) : a.title, { href: a.readable ? artifactHref(page.org, a) : null,
    more: fileMenu(page, a), end: sideAside(a.kind === "file" ? size(a.size) : null, icon(openersOf(a).glyph, openersOf(a).says)) });
  const el = sideSection({ title: "Files", meta: files.length ? plural(files.length, "file") : null, action: addFilesButton(page, files, { words: "Add files", size: "xs" }) }, files.length ? sideLines(files.map(line)) : null);
  if (isWriter) takeDrops(el, (dropped) => addPicked(page, dropped));
  return el;
}

// addPicked puts the files picked on page's issue (addFiles), and shows it as it then is.
const addPicked = (page, picked) => addFiles(page.org, page.issue.number, picked).then((added) => { if (added.length) page.refresh(); }, page.fail);

// addFilesButton is the button that adds files, for a viewer with issues.write, which opens a menu: files to upload, or an
// artifact that exists and isn't one of files, those page's issue has.
function addFilesButton(page, files, { words, size }) {
  if (!page.can("issues.write")) return null;
  const pick = () => {
    const picker = h("input", { type: "file", multiple: true, onchange: () => addPicked(page, [...picker.files]) });
    picker.click();
  };
  return menuButton(ghostButton(words, { size, glyph: "plus" }), () => [menuItem("Upload files", { glyph: "paperclip", onclick: pick }),
    menuItem("An artifact that exists", { glyph: "file", onclick: () => attachArtifact(page, files).catch(page.fail) })], { align: "end" });
}

// openersOf is who may open a, a file on an issue: words name them, and says says it in full.
const openersOf = (a) => (a.openToReaders ? { glyph: "users", words: "Open to everyone who reads the issue", says: "Everyone who reads this issue opens it" }
  : { glyph: "lock", words: "Closed to readers", says: "Its owner, and those it is shared with, open it" });

// fileActions are what the viewer may do with a, a file on page's issue: whoever manages it opens it to the issue's
// readers, or closes it to them, and a viewer with issues.write removes it from the issue. Each is null where they may not.
function fileActions(page, a) {
  const { path, refresh, fail } = page, place = path + "/artifacts/" + a.id, tag = { "If-Match": '"' + a.version + '"' };
  const change = (call) => call.then(() => refresh(), (err) => (err.status === 412 ? refresh("Someone changed " + a.title + " meanwhile: here it is as they left it.") : fail(err)));
  return { open: a.manageable && !a.openToReaders ? () => openToReaders(page, a, () => setOpen(place, tag, true)) : null,
    close: a.manageable && a.openToReaders ? () => change(setOpen(place, tag, false)) : null,
    remove: page.can("issues.write") ? () => change(api("DELETE", place, undefined, tag)) : null };
}

// fileMenu is More for a, a file on page's issue: Download, and what the viewer may do with it (fileActions). Null where there
// is nothing in it.
function fileMenu(page, a) {
  const { open, close, remove } = fileActions(page, a);
  const items = [a.readable ? menuItem("Download", { glyph: "external-link", href: fileHref(page.org, a, true), download: "" }) : null,
    open ? menuItem("Open to readers", { glyph: "users", onclick: open }) : null, close ? menuItem("Close to readers", { glyph: "lock", onclick: close }) : null].filter(Boolean);
  if (!items.length && !remove) return null;
  return moreButton("More for " + a.title, () => [items, items.length && remove ? menuDivider() : null, remove ? menuItem("Remove from the issue", { glyph: "trash-2", danger: true, onclick: remove }) : null]);
}

// fileRow is a, a file or another artifact on page's issue: a small picture of it when it is one the viewer may open, or its icon,
// its name, which opens its page, who added it and its size, or an artifact's version, and who may open it. On a phone those stand
// under its name.
function fileRow(page, a) {
  const isFile = a.kind === "file", picture = a.readable && isPicture(a) ? fileHref(page.org, a) : null, { glyph, words, says } = openersOf(a), menu = fileMenu(page, a);
  const added = (a.attachedBy ? a.attachedBy.displayName + ", " : "Added ") + monthDay(a.attachedAt);
  return h("li", { class: "issue-file" }, picture ? h("img", { class: "issue-file-picture", src: picture, alt: "", loading: "lazy" }) : icon(isFile ? "paperclip" : kinds[a.kind].icon),
    h("div", { class: "issue-file-words" }, h(a.readable ? "a" : "span", { class: "issue-file-name" + (isFile ? " issue-file-code" : ""), href: a.readable ? artifactHref(page.org, a) : null, "data-nav": a.readable ? "" : null }, a.title), " ",
      h("span", { class: "issue-file-about", title: "Added " + whenExactly(a.attachedAt) }, isFile ? added + " \u00b7 " + size(a.size) : "An artifact, version " + a.head), " ",
      h("span", { class: "issue-file-openers", title: a.openToReaders ? null : says }, icon(glyph), words)),
    menu ? h("div", { class: "issue-row-action" }, menu) : null);
}

// setOpen opens the file at place, its API path on the issue, to the issue's readers, or closes it.
const setOpen = (place, tag, open) => api("PATCH", place, { openToReaders: open }, { "Content-Type": "application/merge-patch+json", ...tag });

// openToReaders asks before page's issue opens a to its readers, which open then does: it says who they are, and warns
// when that is everyone.
function openToReaders({ issue, choices, refresh }, a, open) {
  const readers = readersOf(issue, choices.repositories);
  const ends = "Closing it later, or taking it off " + issue.identifier + ", ends that.";
  openDialog({ title: "Open " + a.title + " to readers?", action: "Open to readers", submit: () => open().then(() => refresh()),
    body: readers.everyone ? [notice("warning", readers.slug + " is public", "Anyone will open it, signed in or not."), h("p", {}, ends)]
      : [h("p", {}, readersWords(issue, readers) + " opens it from then on. " + ends)] });
}

// question asks who may open what is added to issue, which neither answer is picked for: its readers, said as they are
// today, or nobody more, in the words of only, over already when some of them may open it already. count is how many
// files it asks about, and keeper names who may open them to more when the viewer may not, which leaves the other answer, picked.
function question(issue, repositories, count, only, already = "", keeper = "") {
  const readers = readersOf(issue, repositories);
  const many = count > 1;
  const radios = ["true", "false"].map((value) => radio({ name: "openToReaders", value, required: true, checked: !!keeper && value === "false" }));
  radios[0].disabled = !!keeper;
  const opened = option(radios[0], "Everyone who can read " + issue.identifier, keeper ? keeper + " can open it to more people."
    : (readers.everyone ? readers.slug + " is public, so this is anyone on the internet, signed in or not." : readersWords(issue, readers) + ".")
      + " They lose " + (many ? "a file" : "it") + " when it leaves " + issue.identifier + ".");
  const closed = option(radios[1], only, already || (readers.everyone ? "Other members who read " : "Everyone else who reads ") + issue.identifier
    + (readers.everyone ? " see " : " sees ") + (many ? "the files’ names" : "its name") + ", and can’t open " + (many ? "them" : "it") + "." + (readers.everyone ? " Visitors see nothing." : ""));
  const heading = "Who may open " + (many ? "them" : "it") + "?";
  return { el: optionsField(heading, [opened, closed], null, { role: "radiogroup" }), open: () => radios[0].checked };
}

// readForQuestion reads the issue of number and org's repositories, so the question names those who read it now.
const readForQuestion = (org, number) => Promise.all([api("GET", "/orgs/" + org.slug + "/issues/" + number), api("GET", "/orgs/" + org.slug + "/repos")])
  .then(([issue, { repositories }]) => ({ issue, repositories }));

// addFiles adds files to the issue of number, once the viewer said who may open them, and answers those added, as the
// API lists them: none when they thought better of it. Each is sent on its own; when one is refused, the dialog says why
// and holds it and those after it, to try again or to leave out.
export async function addFiles(org, number, files) {
  if (!files.length) return [];
  const { issue, repositories } = await readForQuestion(org, number);
  const waiting = [...files], added = [], closed = new AbortController(), list = h("div", {});
  const { el, open } = question(issue, repositories, files.length, "Only me, until I share " + (files.length > 1 ? "them" : "it"));
  let sending = null; // the one that is on its way: none is left out until it is there or was refused
  const leaveOut = (file) => {
    waiting.splice(waiting.indexOf(file), 1);
    if (waiting.length) return showWaiting();
    dialog.close();
  };
  // showWaiting lists the files that wait.
  const showWaiting = () => list.replaceChildren(well(listOf(waiting.map((file) => listRow({ lead: icon("file"), title: file.name, code: true, meta: file === sending ? "Adding it\u2026" : size(file.size) },
    sending ? null : iconButton("x", "Leave out " + file.name, { title: "Leave it out", onclick: () => leaveOut(file) }))), { flush: true })));
  showWaiting();
  const send = (file) => api("POST", "/orgs/" + org.slug + "/issues/" + number + "/files?" + new URLSearchParams({ name: file.name, openToReaders: open() }), file,
    { "Content-Type": "application/octet-stream" }, closed.signal);
  const submit = async () => {
    try {
      while (waiting.length) {
        [sending] = waiting;
        showWaiting();
        added.push(await send(sending));
        waiting.shift();
      }
    } catch (err) {
      const refused = sending;
      sending = null;
      showWaiting();
      throw Object.assign(err, { title: refused.name + " wasn\u2019t added", message: sentences(sentence(err.message),
        added.length ? andList(added.map((a) => a.title)) + (added.length > 1 ? " are" : " is") + " on " + issue.identifier + "." : null) });
    }
  };
  const dialog = openDialog({ title: "Add " + plural(files.length, "file") + " to " + issue.identifier, action: files.length > 1 ? "Add files" : "Add file", body: [list, el], submit });
  return new Promise((resolve) => dialog.addEventListener("close", () => { closed.abort(); resolve(added); }));
}

// offeredCount is how many artifacts a search shows at most.
const offeredCount = 5;

// artifactSearch is a choice of one of artifacts, newest change first, by a search over the newest that match it, each
// under who owns it and when it last changed. It calls pick with the one chosen, and with none once the search hides it.
function artifactSearch(artifacts, pick) {
  let picked = null;
  const list = h("div", { class: "issue-artifact-offers", role: "radiogroup", "aria-label": "Artifact" });
  const offer = (a) => option(radio({ name: "artifactID", value: a.id, checked: a === picked, required: true, onchange: () => pick(picked = a) }),
    a.title, [a.owner?.displayName, "changed " + updatedLabel(a.updatedAt)].filter(Boolean).join(", "));
  const filter = textField({ type: "search", size: "l", placeholder: "Search artifacts", "aria-label": "Search artifacts", oninput: () => draw() });
  const el = groupField("Artifact", [filter, list]);
  const draw = () => {
    const matching = artifacts.filter((a) => holdsWords(a, filter.value.trim()));
    const shown = matching.slice(0, offeredCount);
    if (picked && !shown.includes(picked)) pick(picked = null);
    list.replaceChildren(...shown.map(offer));
    showHelp(el, shown.length === artifacts.length ? null : !shown.length ? "No artifact matches."
      : shown.length + " of " + plural(artifacts.length, "artifact") + (matching.length > shown.length ? ". Type to find another." : ""));
  };
  draw();
  return el;
}

// openersToday says who of issue's readers may open the artifact a of org already, or nothing when it is only those it
// is shared with.
function openersToday(org, issue, repositories, a) {
  const readers = readersOf(issue, repositories);
  if (isPublic(a, repositories.find((r) => r.id === a.repository?.id))) return "Anyone can open it already.";
  if (a.audience === "organization") return "Everyone in " + org.name + " can open it already." + (readers.everyone ? " Visitors see nothing." : "");
  if (a.audience === "repository") return "Whoever reads " + a.repository.slug + " can open it already. Others see its name." + (readers.everyone ? " Visitors see nothing." : "");
  return "";
}

// attachArtifact puts an artifact that exists on page's issue, one the viewer may open and that files, those on it,
// don't hold: it asks which, then who may open it there. Only someone who manages the artifact opens it to more, which
// its list doesn't say: to anyone else the question names its owner.
async function attachArtifact({ org, issue, path, refresh }, files) {
  const [{ repositories }, { data: { artifacts } }] = await Promise.all([readForQuestion(org, issue.number), readArtifacts("/orgs/" + org.slug + "/artifacts")]);
  const offered = artifacts.filter((a) => !listedOnly(a) && !files.some((f) => f.id === a.id));
  const title = "Add an artifact to " + issue.identifier;
  if (!offered.length) return void openDialog({ title, body: h("p", {}, "There is no other artifact you can open.") });
  const place = h("div", { hidden: true });
  const show = (...parts) => {
    place.replaceChildren(...parts);
    place.hidden = !parts.length;
  };
  let picked = null, asked = null;
  const pick = async (a) => {
    [picked, asked] = [a, null];
    show();
    if (!a) return;
    const error = failure();
    const read = await readArtifact(org.slug, a.id).catch(error.fail);
    if (picked !== a) return;
    if (!read) return show(error.el);
    const keeper = read.permissions.includes("artifacts.manage") ? "" : !a.owner ? "Someone who manages it"
      : a.owner.displayName + (a.owner.username ? " (@" + a.owner.username + ")" : "") + ", who owns it,";
    asked = question(issue, repositories, 1, "Those who may today", openersToday(org, issue, repositories, a), keeper);
    show(asked.el);
  };
  openDialog({ title, action: "Add artifact", body: [artifactSearch(offered, pick), place], submit: async () => {
    if (!picked) throw new Error("Choose an artifact to add.");
    if (!asked) throw new Error(picked.title + " can’t be added before Cobranch has read it.");
    await api("POST", path + "/artifacts", { artifactID: picked.id, openToReaders: asked.open() });
    await refresh();
  } });
}

// takeDrops has el take the files dropped on it, as add(files) does.
function takeDrops(el, add) {
  el.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); });
  el.addEventListener("drop", (e) => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    add([...e.dataTransfer.files]);
  });
}

// coverDrops has el take them too, under a cover that says so in words while they are held over it.
function coverDrops(el, words, add) {
  const cover = h("div", { class: "issue-section-cover", hidden: true, ondragleave: () => { cover.hidden = true; }, ondrop: () => { cover.hidden = true; } }, icon("paperclip"), words);
  el.append(cover);
  el.addEventListener("dragenter", (e) => { if (e.dataTransfer.types.includes("Files")) cover.hidden = false; });
  takeDrops(el, add);
}

// takeFiles has text, a Markdown text box about the issue of number, take the files pasted or dropped into it: once
// they are on the issue, the text shows each picture and links each other file, where its cursor was. fail shows why
// they can't be added. A paste that holds text too, such as cells of a sheet, stays text.
export function takeFiles(text, org, number, fail) {
  const add = (files) => {
    // The page draws itself again as each file goes on the issue, which moves the cursor.
    const { selectionStart, selectionEnd } = text;
    return addFiles(org, number, files).then((added) => {
      if (!added.length) return;
      text.setRangeText(added.map((a) => fileMarkdown(org, a)).join("\n"), selectionStart, selectionEnd, "end");
      text.dispatchEvent(new Event("input", { bubbles: true }));
      text.focus();
    }, fail);
  };
  text.addEventListener("paste", (e) => {
    if (!e.clipboardData.files.length || e.clipboardData.types.includes("text/plain")) return;
    e.preventDefault();
    add([...e.clipboardData.files]);
  });
  takeDrops(text, add);
  return text;
}

// fileMarkdown is a file in Markdown: a picture as an image, whose address the API answers to whoever may open it, and
// anything else as a link to its page.
export function fileMarkdown(org, a) {
  const name = a.title.replace(/[\\[\]]/g, "\\$&");
  return isPicture(a) ? "![" + name + "](" + fileHref(org, a) + ")" : "[" + name + "](" + new URL(artifactHref(org, a), location.href).href + ")";
}
