// A diff, as the pages of a commit and of an archived branch draw it: a line counting the files and lines it changes beside
// Hide whitespace and the Unified and Split switch, then a card of each file's change (lib/filechange.js). An archived
// branch's lists its files first, in a card its viewer can collapse, draws its chat's threads under the lines they are on,
// and shows all of its files or those with unresolved comments. A commit's lets its viewer collapse each file, and keeps
// which in this browser. The page Review shows a live branch's change one file at a time instead (lib/change.js).

import { api } from "./api.js";
import { linkedMessage } from "./chat.js";
import { keptChoice, keptText } from "./choice.js";
import { lineThreads } from "./diffthreads.js";
import { h } from "./dom.js";
import { countOf, fileChanges, layoutSwitch, pathsOf } from "./filechange.js";
import { plural } from "./format.js";
import { icon } from "./icons.js";
import { arrival, setOpener, settle } from "./place.js";
import { foldReadingOn } from "./readon.js";
import { filesWidthHandle } from "./resizehandle.js";
import { reveal } from "./scroll.js";
import { chooseSegment, iconButton, segmentedControl, setIcon } from "./ui/actions.js";
import { changedFile, changedFiles, diffStat, foldDiffCard } from "./ui/code.js";
import { card, cardHeader, notice } from "./ui/containers.js";
import { option, switchControl } from "./ui/forms.js";
import { chosenWhitespace, whitespaceURL } from "./whitespace.js";

// shownFilesKey is where this browser keeps which files of a branch's diff its viewer shows, on every branch: "all" or
// "with-comments".
const shownFilesKey = "cobranch.diff.shown";

// filesFoldKey is where this browser keeps whether its viewer collapsed the Files card of a branch's diff, on every
// branch: "collapsed" while they did.
const filesFoldKey = "cobranch.diff.files";

// The Files card beside a diff takes at most filesMaxShare of the diff's width (diff.css bounds it so too, for a window
// that changes).
const filesMaxShare = 0.6;

// diffView reads the diff at url and answers what shows it: its counts, the layout switch and its files' cards, or why it
// couldn't be read. With chat, an archived branch's conversation ({ chat, post, moderate } as its subject has them), a card
// lists its files first, the conversation's threads show under the lines they are on, or at the top of their files, and a
// switcher picks which files show. With missing, a diff the API answers 404 for shows what missing answers in place of
// the failure. With folds, the files its viewer collapsed (lib/folds.js foldedFiles), each file's card has Collapse, which
// folds it to its header, or expands it, and keeps which in folds. Hide whitespace, beside the layout switch, reads the
// diff again without changes of whitespace alone, or with them, and keeps which.
export async function diffView(url, at, { chat = null, missing = null, folds = null } = {}) {
  const parts = h("div", { class: "diff-parts" });
  const choice = chosenWhitespace();
  const whitespace = { get ignored() { return choice.ignored(); }, set: (on) => { choice.set(on); return draw(); } };
  const draw = async () => parts.replaceChildren(...(await diffParts(whitespaceURL(url, choice.ignored()), at, { chat, missing, folds, whitespace })).filter(Boolean));
  await draw();
  return [parts];
}

// diffParts are what diffView shows of the diff at url, as it reads it: its counts, Hide whitespace, which
// whitespace ({ ignored, set(on) }) holds, the layout switch and its files' cards, or why it couldn't be read.
async function diffParts(url, at, { chat, missing, folds, whitespace }) {
  let d, threads;
  try {
    // Threads that can't be read leave the diff without them, and say so.
    [d, threads] = await Promise.all([api("GET", url), chat ? lineThreads(chat).catch((err) => ({ failed: err })) : null]);
  } catch (err) {
    if (missing && err.status === 404) return missing();
    // A diff that hides whitespace and can't be read keeps Hide whitespace, to show it with whitespace again.
    return [notice("warning", null, err.code === "git.unavailable" ? "This installation runs no Git server, so its changes can't be shown."
      : "The changes couldn't be read: " + err.message),
    whitespace.ignored ? h("div", { class: "diff-stats" }, h("span", { class: "spacer" }), whitespaceBox(whitespace)) : null];
  }
  const cards = h("div", { class: "diff-cards" });
  const unread = threads && threads.failed ? notice("warning", null, "The branch's threads on these lines couldn't be read: " + threads.failed.message) : null;
  if (unread) threads = null;
  if (threads) threads.follow(cards);
  const changes = fileChanges({ repo: url.split("/").slice(0, 5).join("/"), at, d, threads });
  // shownCards are the files' cards as they show, in the diff's order.
  let shownCards = [];
  const draw = () => {
    // The file that a link showed stays shown.
    const linked = shownCards.findIndex(({ el }) => el.classList.contains("diff-file-linked"));
    shownCards = d.files.map((f, i) => foldableCard(f, changes.card(i, { layout: layout.shown() }), folds));
    cards.replaceChildren(...shownCards.map(({ el }) => el));
    if (linked >= 0) shownCards[linked].el.classList.add("diff-file-linked");
    if (shown) shown.paint();
  };
  const layout = layoutSwitch(draw);
  const files = d.files.length + d.filesLeftOut;
  const list = chat && d.files.length ? filesCard(d, cards, threads) : null;
  const shown = list && threads ? shownFiles(d.files, threads, cards, list) : null;
  const stats = h("div", { class: "diff-stats" },
    h("span", {}, files ? plural(files, "file") + " changed" : "No files changed"),
    files ? diffStat(d.additions, d.deletions) : null,
    h("div", { class: "diff-stats-controls" }, shown ? shown.switcher : null, d.files.length || whitespace.ignored ? whitespaceBox(whitespace) : null, d.files.length ? layout.el : null));
  draw();
  if (threads) revealLinked(threads, (el) => shownCards.find((card) => card.el === el).showLines());
  // With room, the Files card sits left of the cards and scrolls on its own (diff.css); without, it stands above them.
  const body = list ? besideFiles(list, cards) : d.files.length ? cards : null;
  return [stats, unread, shown ? shown.note : null, body, leftOut(d)];
}

// leftOut says how many of diff d's files don't show, past the most that a diff shows, or null while all of them do.
export const leftOut = (d) => d.filesLeftOut ? h("p", { class: "diff-left-out" }, plural(d.filesLeftOut, "more file") + " changed past the 3,000 a diff shows.") : null;

// foldableCard is file f's card, with Collapse before its path where folds keep which files its viewer collapsed. A link
// to a file shows it though the shown files leave it out.
function foldableCard(f, fileCard, folds) {
  if (folds) fileCard.header.firstChild.prepend(foldButton(f, fileCard.el, folds));
  else setOpener(fileCard.el, () => fileCard.el.classList.add("diff-file-linked"));
  return fileCard;
}

// revealedArrival is the arrival (lib/place.js) whose message a diff last brought into view: the page drawn again leaves
// the viewer where they scrolled since.
let revealedArrival = null;

// revealLinked brings the message the page's address names into view, when threads (lib/diffthreads.js) hold it, once
// the page shows the diff: its file's card shows though the shown files leave it out, with its lines in place of a
// document's Preview (showLines). Until then each frame looks again, for up to two seconds.
export function revealLinked(threads, showLines, frames = 120) {
  if (!linkedMessage() || revealedArrival === arrival || !threads.linked()) return;
  requestAnimationFrame(() => {
    const el = threads.linked();
    if (!el || !el.isConnected) {
      if (frames) revealLinked(threads, showLines, frames - 1);
      return;
    }
    revealedArrival = arrival;
    const fileCard = el.closest(".diff-card");
    fileCard.classList.add("diff-file-linked");
    showLines(fileCard);
    settle();
    reveal(el, "center");
  });
}

// whitespaceBox is Hide whitespace, a Switch that is on while whitespace.ignored: turning it on, or off, reads the diff
// again (whitespace.set), the switch held until it has.
function whitespaceBox(whitespace) {
  const box = switchControl({ checked: whitespace.ignored, onchange: () => {
    box.disabled = true;
    whitespace.set(box.checked);
  } });
  return option(box, "Hide whitespace", null, { class: "diff-whitespace" });
}

// shownFiles picks which of a diff's files show, each its card in cards and its row in list, the Files card: all of them,
// or those with unresolved comments, as threads tell. It answers three parts. switcher picks one of these, and this
// browser keeps the choice. note says why no file shows once the choice leaves out every file; list hides then. paint
// shows the choice again on cards drawn anew. A file comes and goes as its threads change.
function shownFiles(files, threads, cards, list) {
  const kept = keptText(shownFilesKey);
  const choice = () => kept.value() === "with-comments" ? "with-comments" : "all";
  const note = h("p", { class: "diff-left-out", hidden: true }, "No file has unresolved comments. Choose All to see every file.");
  const paint = () => {
    const isFiltered = choice() === "with-comments", commented = files.map((f) => threads.tally(pathsOf(f)).open > 0);
    chooseSegment(switcher, choice());
    for (const el of [cards, list]) el.classList.toggle("diff-only-commented", isFiltered);
    commented.forEach((on, i) => {
      list.rows[i].classList.toggle("diff-file-commented", on);
      showCommented(cards.children[i], on, isFiltered);
    });
    list.hidden = isFiltered && !commented.includes(true);
    note.hidden = !list.hidden;
  };
  const switcher = segmentedControl("Files shown", [{ value: "all", words: "All" }, { value: "with-comments", words: "With comments" }], choice(), (value) => {
    kept.set(value);
    for (const fileCard of cards.children) fileCard.classList.remove("diff-file-linked");
    paint();
  }, { size: "s" });
  threads.listen("shown", paint);
  return { switcher, note, paint };
}

// showCommented marks card as a file with unresolved comments, or no longer one. A card that this hides, while only
// files with comments show, leaves its place to the next file.
function showCommented(card, on, only) {
  const mark = (is) => card.classList.toggle("diff-file-commented", is);
  if (only && !on && card.classList.contains("diff-file-commented")) foldReadingOn(card, card.children[0], () => mark(false), () => mark(true));
  else mark(on);
}

// besideFiles is list, the Files card, and cards, the files' changes, which sit side by side where there is room
// (diff.css), with a handle between them that sets how wide list is. This browser keeps the width.
function besideFiles(list, cards) {
  const body = h("div", { class: "diff-body" });
  body.append(list, filesWidthHandle(list, { maxWidth: () => body.clientWidth * filesMaxShare, show: (width) => body.style.setProperty("--diff-files-width", width ? width + "px" : "") }), cards);
  return body;
}

// filesCard is the card that lists a diff's files (Files), each a link down to its change among cards, the n-th file's the
// n-th card. With threads, a file that holds review threads counts them. Clicking its header collapses the card to the
// header, or expands it again, and this browser keeps which. The card's rows hold the files' rows, in the diff's order.
function filesCard(d, cards, threads) {
  const down = (i) => (e) => {
    e.preventDefault();
    const fileCard = cards.children[i];
    if (fileCard) reveal(fileCard, "start");
  };
  const rows = d.files.map((f, i) => {
    const slash = f.path.lastIndexOf("/");
    return changedFile({ ...f, href: "#file-" + (i + 1), number: i + 1, name: f.path.slice(slash + 1), title: f.path, under: f.path.slice(0, Math.max(slash, 0)), open: down(i), threads: threads ? countOf(f, threads, "files") : null }).el;
  });
  const filesList = card({ class: "diff-files", "aria-label": "Files" }, changedFiles(rows, { id: "diff-files-list" }));
  filesList.prepend(filesHeader(filesList));
  filesList.rows = rows;
  return filesList;
}

// filesHeader is the header of the Files card: a chevron and the card's title, which say whether card shows its list. A
// click anywhere on it collapses card to it, or expands card again, and keeps which in this browser. Its button lets the
// keyboard do the same.
// Beside the cards, the header shows the title and a side button instead (diff.css): Collapse files, which narrows card
// to a strip that holds Expand files alone. Both buttons flip the same choice. There, a click elsewhere on the header
// flips nothing.
function filesHeader(card) {
  const choice = keptChoice(filesFoldKey, "collapsed", "expanded");
  const toggle = h("button", { class: "diff-files-toggle", type: "button", "aria-controls": "diff-files-list" });
  const side = iconButton("panel-left-close", "Collapse files", { class: "diff-files-side", "aria-controls": "diff-files-list" });
  const paint = () => {
    const folded = choice.on();
    card.classList.toggle("diff-files-folded", folded);
    toggle.setAttribute("aria-expanded", String(!folded));
    toggle.replaceChildren(icon(folded ? "chevron-right" : "chevron-down"), "Files");
    side.setAttribute("aria-expanded", String(!folded));
    setIcon(side, folded ? "panel-left-open" : "panel-left-close", folded ? "Expand files" : "Collapse files");
  };
  paint();
  const flip = () => {
    choice.set(!choice.on());
    paint();
  };
  // Beside the cards only the side button flips it, so a click elsewhere on the header does nothing there.
  side.addEventListener("click", (e) => {
    e.stopPropagation();
    flip();
  });
  return cardHeader({ title: [toggle, h("span", { class: "diff-files-title" }, "Files")], actions: side, onclick: () => {
    if (getComputedStyle(toggle).display !== "none") flip();
  }, class: "diff-files-header" });
}

// foldButton is a file's Collapse button, first in its card's header: chevron-down while card shows the file's change,
// chevron-right while it is folded to its header. Pressing it folds card, or expands it, and keeps which in folds. A link
// to the file expands it as a press does.
function foldButton(f, card, folds) {
  const fold = (on) => {
    folds.set(f.path, on);
    paint();
  };
  const button = iconButton("chevron-down", "Collapse " + f.path, { onclick: () => fold(!folds.has(f.path)) });
  const paint = () => {
    const folded = folds.has(f.path);
    const word = folded ? "Expand" : "Collapse";
    foldDiffCard(card, folded);
    button.setAttribute("aria-expanded", String(!folded));
    setIcon(button, folded ? "chevron-right" : "chevron-down", word + " " + f.path, word);
  };
  paint();
  setOpener(card, () => fold(false));
  return button;
}
