// The files of an issue: its artifacts as the issue's page lists them in the Files card (Figma "Issue · Files") and the
// side panel in a section (Figma "Issue panel"), and the question that comes with each file added, whoever may open it
// (Figma "Issue · Add files"), from either, or by a paste or a drop into the text of a description or a comment.

import { api } from "./api.js";
import { artifactHref, holdsWords, isPublic, kinds, listedOnly, readArtifact, readArtifacts, updatedLabel } from "./artifacts.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { plural, separated, size, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { config } from "./state.js";
import { ghostButton } from "./ui/actions.js";
import { card, cardNote, failure, listOf, listRow, notice, sideAside, sideLine, sideLines, sideSection } from "./ui/containers.js";
import { groupField, option, optionsField, radio, showHelp, textField } from "./ui/forms.js";
import { menuButton, menuItem, moreButton } from "./ui/overlay.js";
import { pill } from "./ui/status.js";

// fileHref is the REST API's link to the bytes of a, a file or another artifact on an issue, as an attachment when
// download is set.
const fileHref = (org, a, download = false) => new URL(config.restURL + "/v1/orgs/" + org.slug + "/artifacts/" + a.id + "/versions/" + a.head + "/raw" + (download ? "?download=true" : ""), location.href).href;

const isPicture = (a) => a.mediaType.startsWith("image/");
// typeOf is what a file is, in a word: an artifact of another kind says its kind.
const typeOf = (a) => (a.kind !== "file" ? kinds[a.kind].word : isPicture(a) ? "Picture" : a.mediaType.startsWith("text/") ? "Text" : "File");

// readersOf is who reads issue today, by the repository it belongs to, one of repositories: slug is its name, "" for
// none the viewer reads, and everyone is whether that is anyone at all.
function readersOf(issue, repositories) {
  const repository = repositories.find((r) => r.id === issue.repository?.id);
  return { slug: issue.repository?.slug || "", everyone: repository?.visibility === "public" };
}
// readersWords are those readers, as a sentence starts with them.
const readersWords = (issue, { slug }) => "Whoever may read " + (slug ? "the issues of " + slug : issue.identifier);

// filesCard is the Files card of page's issue (lib/issue.js issueContext): a File row for each of files, as the API
// lists them to the viewer. For a viewer with issues.write, Add files uploads some or takes an artifact that exists, and
// files dropped on the card are added as well; with none, the card says what it holds. A reader sees no card while the
// issue has no file.
export function filesCard(page, files) {
  if (!page.can("issues.write") && !files.length) return null;
  return takesFiles(page, card({ title: "Files", meta: plural(files.length, "file"), actions: addFilesButton(page, files) }, files.length ? listOf(files.map((a) => fileRow(page, a)))
    : cardNote("No file yet. Add a screenshot, a log or anything else, and say who may open it.")));
}

// filesSection is the same files as the side panel's section: a Side line for each, its name, which opens its page, its
// size, and an icon whose tooltip says who may open it.
export function filesSection(page, files) {
  if (!page.can("issues.write") && !files.length) return null;
  const line = (a) => sideLine(a.kind === "file" ? "paperclip" : kinds[a.kind].icon, a.kind === "file" ? h("code", {}, a.title) : a.title, { href: a.readable ? artifactHref(page.org, a) : null,
    more: fileMenu(page, a), end: sideAside(a.kind === "file" ? size(a.size) : null, icon(openersOf(a).glyph, openersOf(a).says)) });
  return takesFiles(page, sideSection({ title: "Files", meta: files.length ? plural(files.length, "file") : null, action: addFilesButton(page, files) }, files.length ? sideLines(files.map(line)) : null));
}

// addPicked puts the files picked on page's issue (addFiles), and shows it as it then is.
const addPicked = (page, picked) => addFiles(page.org, page.issue.number, picked).then((added) => { if (added.length) page.refresh(); }, page.fail);
// takesFiles is el, which takes the files dropped on it for page's issue, from a viewer with issues.write.
function takesFiles(page, el) {
  if (page.can("issues.write")) takeDrops(el, (dropped) => addPicked(page, dropped));
  return el;
}

// addFilesButton is Add files, for a viewer with issues.write, which opens a menu: files to upload, or an artifact that
// exists and isn't one of files, those page's issue has.
function addFilesButton(page, files) {
  if (!page.can("issues.write")) return null;
  const pick = () => {
    const picker = h("input", { type: "file", multiple: true, onchange: () => addPicked(page, [...picker.files]) });
    picker.click();
  };
  return menuButton(ghostButton("Add files", { size: "xs", glyph: "plus" }), () => [menuItem("Upload files", { glyph: "paperclip", onclick: pick }),
    menuItem("Existing artifact", { glyph: "file", onclick: () => attachArtifact(page, files).catch(page.fail) })], { align: "end" });
}

// openersOf is who may open a, a file on an issue: words name them, and says says it in full.
const openersOf = (a) => (a.openToReaders ? { glyph: "users", words: "Everyone who reads this issue", says: "Everyone who reads this issue opens it" }
  : { glyph: "lock", words: "Its own access", says: "Its owner, and those it is shared with, open it" });

// fileActions are what the viewer may do with a, a file on page's issue: whoever manages it opens it to the issue's
// readers, or closes it to them, and a viewer with issues.write removes it from the issue. Each is null where they may not.
function fileActions(page, a) {
  const { path, refresh, fail } = page, place = path + "/artifacts/" + a.id, tag = { "If-Match": '"' + a.version + '"' };
  const change = (call) => call.then(() => refresh(), (err) => (err.status === 412 ? refresh("Someone changed " + a.title + " meanwhile: here it is as they left it.") : fail(err)));
  return { open: a.manageable && !a.openToReaders ? () => openToReaders(page, a, () => setOpen(place, tag, true)) : null,
    close: a.manageable && a.openToReaders ? () => change(setOpen(place, tag, false)) : null,
    remove: page.can("issues.write") ? () => change(api("DELETE", place, undefined, tag)) : null };
}

// fileMenu is More for a, a file on page's issue: Download, and what the viewer may do with it (fileActions), but for
// Open to readers where opensBeside says that a button beside it does that. Null where there is nothing in it.
function fileMenu(page, a, { opensBeside = false } = {}) {
  const { open, close, remove } = fileActions(page, a);
  const items = () => [
    a.readable ? menuItem("Download", { glyph: "external-link", href: fileHref(page.org, a, true), download: "" }) : null,
    open && !opensBeside ? menuItem("Open to readers", { glyph: "users", onclick: open }) : null,
    close ? menuItem("Close to readers", { glyph: "lock", onclick: close }) : null,
    remove ? menuItem("Remove from issue", { glyph: "trash-2", danger: true, onclick: remove }) : null].filter(Boolean);
  return items().length ? moreButton("More for " + a.title, items) : null;
}

// fileRow is a File row: a picture of the file when it is one the viewer may open, its name, which opens its page, over
// what it is, its size and who added it, then who may open it, and what the viewer may do with it (fileActions).
function fileRow(page, a) {
  const { org } = page, picture = a.readable && isPicture(a) ? fileHref(org, a) : null, { open } = fileActions(page, a), { glyph, words, says } = openersOf(a);
  return listRow({ picture, glyph: picture ? null : kinds[a.kind].icon, title: a.title, href: a.readable ? artifactHref(org, a) : null, code: true,
    meta: separated([typeOf(a), size(a.size), h("span", { title: "Added " + whenExactly(a.attachedAt) }, (a.attachedBy ? a.attachedBy.displayName + ", " : "added ") + updatedLabel(a.attachedAt))]) },
  pill(words, { glyph, title: a.openToReaders ? null : says }), open ? ghostButton("Open to readers", { size: "xs", onclick: open }) : null, fileMenu(page, a, { opensBeside: true }));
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
// files it asks about, and keeper names who may open them to more when the viewer may not, which leaves the one answer.
function question(issue, repositories, count, only, already = "", keeper = "") {
  const readers = readersOf(issue, repositories);
  const many = count > 1;
  const radios = ["true", "false"].map((value) => radio({ name: "openToReaders", value, required: true }));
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
// and holds it and those after it, to try again.
export async function addFiles(org, number, files) {
  if (!files.length) return [];
  const { issue, repositories } = await readForQuestion(org, number);
  const waiting = [...files];
  const added = [];
  const closed = new AbortController();
  const names = h("p", {});
  const showWaiting = () => { names.textContent = new Intl.ListFormat("en").format(waiting.map((f) => f.name)); };
  showWaiting();
  const { el, open } = question(issue, repositories, files.length, "Only me, until I share " + (files.length > 1 ? "them" : "it"));
  const send = (file) => api("POST", "/orgs/" + org.slug + "/issues/" + number + "/files?" + new URLSearchParams({ name: file.name, openToReaders: open() }), file,
    { "Content-Type": "application/octet-stream" }, closed.signal);
  const submit = async () => {
    try {
      while (waiting.length) {
        names.textContent = "Adding " + waiting[0].name + "…";
        added.push(await send(waiting[0]));
        waiting.shift();
      }
    } catch (err) {
      showWaiting();
      throw Object.assign(err, { message: waiting[0].name + " wasn’t added: " + err.message });
    }
  };
  const dialog = openDialog({ title: "Add " + plural(files.length, "file") + " to " + issue.identifier, action: files.length > 1 ? "Add files" : "Add file", body: [names, el], submit });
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
    a.title, separated([a.owner?.displayName, updatedLabel(a.updatedAt)]));
  const filter = textField({ type: "search", placeholder: "Search artifacts", "aria-label": "Search artifacts", oninput: () => draw() });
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
