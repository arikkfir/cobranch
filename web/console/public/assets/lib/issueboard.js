// The issues board (Figma "The board" and "In lanes"): a view's issues as cards, in a column for
// each value of its first grouping and, with a second, in a swim-lane for each group of that one: a row across every
// column, which the viewer closes and opens. A cell is where a column crosses a lane, or the whole column without lanes. lib/issuegroups.js reads and
// follows the cells, and draws again only the cards whose issue changed. A card holds its issue's subject line, what holds
// the issue and where its agent stands, and the properties the view picked, those the issue has, but not the one its lane says. A viewer with issues.write drags a card to another cell, which gives
// the issue that column's value and that lane's: the card moves at once, and goes back if the API refuses the change. A
// drop on Duplicate asks first which issue it duplicates. On an epic's page, without a sort, a drop also picks the card's
// place among the cell's (lib/issuedrag.js); elsewhere cards keep the view's sort. A click selects a card, Shift a range and ⌘ or Ctrl one more; the arrow keys move the selection between
// cards and columns, and Enter or a click on its identifier opens an issue.

import { directsAgents } from "./agentatwork.js";
import { api } from "./api.js";
import { copyIssueKey } from "./code.js";
import { h, putChildren } from "./dom.js";
import { since, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { handOrdered, placeIn, placeItem, savePlace, takeDrags } from "./issuedrag.js";
import { changeIssue, clickedIssue, createGroups, holdFocus, issueAPIPath, issueOf, keyedIssue, leafOf, loadAgain, markSelection, moveItem, noteWords, placeLeaves, selectIssue, selectNone,
  showGroups, stopGroups } from "./issuegroups.js";
import { agentMark, blockedByMark, duplicateDialog, epicIcon, holdsIssues, issueBranchLink, issueKeyLink, issuePath, labelPill, mayMove, moveDialog, progressMeter, propertyIcon } from "./issues.js";
import { groupLeading } from "./issuetable.js";
import { alikeProperties, boardOf, groupWord, isOnward, issueEstimates, issuePriorities, movedCounts, movedIssue, movedPlace, propertyWords } from "./issueviews.js";
import { principalAvatar } from "./principal.js";
import { go } from "./router.js";
import { reveal } from "./scroll.js";
import { dragSentence } from "./sentences/issues.js";
import { base, me } from "./state.js";
import { issueBranchIcon, issueStatuses, issueStatusIcon } from "./statusicons.js";
import { subjectLine } from "./subjectline.js";
import { secondaryButton } from "./ui/actions.js";
import { boardCell, boardColumn, boardLane, boardNote, cardBranch, cardFact, cardMore, draggedCardClass, issueCard, pickedCardClass, takingCellClass } from "./ui/data.js";
import { unclaimedAvatar } from "./ui/people.js";
import { statusIcon } from "./ui/status.js";

// shownBranchCount is how many of an issue's branches its card shows, before it says how many more there are.
const shownBranchCount = 3;

// issueBoard is a view's board for org's issues, those about repository on its tab, or those of epic on its page, with choices (issueChoices) for
// its columns. It takes issueTable's options and answers what it does (lib/issuetable.js).
export function issueBoard({ org, ...options }) {
  const root = h("div", { class: "issues-board" });
  const t = createGroups({ org, ...options, root, scroller: root, sync, box: () => boardCell([], { class: "issues-board-cell" }), itemOf: cardOf, noteOf, selectedClass: pickedCardClass });
  t.grid = h("div", { class: "issues-board-grid" });
  t.canvas = h("div", { class: "issues-board-canvas" }, t.grid);
  // closedLanes holds the values of the lanes that the viewer closed.
  t.closedLanes = new Set();
  // The cell under the card being dragged that takes it.
  t.over = null;
  root.addEventListener("click", (e) => clickedIssue(t, e));
  root.addEventListener("keydown", (e) => keyed(t, e));
  takeDrags(t, { boxSelector: ".board-cell", draggingClass: draggedCardClass, targetIn: (leaf, e) => droppedIn(t, leaf, e), showOver: (leaf) => showOver(t, leaf),
    drop: (drag, target) => drop(t, drag, target) });
  // The side panel narrows the board as it opens, which may leave the card just picked out of sight.
  new ResizeObserver(() => {
    const card = !t.drag && root.contains(document.activeElement) && document.activeElement.closest("[data-number]");
    if (card) reveal(card, "nearest");
  }).observe(root);
  return { el: root, show: (shown, q) => show(t, shown, q), mark: () => markSelection(t), stop: () => stopGroups(t) };
}

// show draws the board for a definition shown and the search text q (showGroups). Lanes that the viewer closed stay so
// while the grouping stays, since another has other lanes.
function show(t, shown, q) {
  if (t.shown?.groupBy.join() !== shown.groupBy.join()) t.closedLanes.clear();
  return showGroups(t, shown, q);
}

// sync draws the board's columns, lanes and cells as its counts say, keeping each cell it already shows with its cards
// where they are, and gives the focus back to what held it, since a lane's head is drawn again. A closed lane keeps its
// cells out of the grid. With first, it answers once the first cells' cards have shown.
async function sync(t, first = false) {
  const { answer } = t;
  const wanted = new Map();
  if (!answer.count) {
    t.board = null;
    t.root.replaceChildren(t.empty());
    return placeLeaves(t, wanted, first);
  }
  const [columnsProperty, lanesProperty] = t.shown.groupBy;
  t.board = boardOf(answer, t.shown, t.choices, { meID: me?.id, repositoryID: t.repository?.id });
  const { columns, lanes } = t.board;
  t.closed = new Set((lanes || []).filter((lane) => t.closedLanes.has(lane.value)).flatMap((lane) => columns.map((column) => cellKey(column, lane))));
  const giveFocusBack = holdFocus(t);
  const row = (lane) => columns.map((column) => {
    const inLane = lane && column.groups?.find((g) => g.value === lane.value);
    const leaf = leafOf(t, wanted, [column.value, ...(lane ? [lane.value] : [])], lane ? inLane?.count || 0 : column.count);
    leaf.place = [column, ...(lane ? [lane] : [])];
    leaf.box.setAttribute("aria-label", leaf.place.map((g, n) => groupWord(t.shown.groupBy[n], g)).join(", "));
    return leaf.box;
  });
  const heads = columns.map((column, n) => boardColumn(leadOf(columnsProperty, column, 24), groupWord(columnsProperty, column), column.count,
    { onward: isOnward(columnsProperty, column, columns[n + 1]), class: "issues-board-head" }));
  const rows = lanes ? lanes.map((lane) => {
    const cells = row(lane);
    return [laneHead(t, lanesProperty, lane), t.closedLanes.has(lane.value) ? [] : cells];
  }) : [row(null)];
  t.canvas.style.setProperty("--issues-board-columns", String(columns.length));
  t.grid.classList.toggle("issues-board-lanes", Boolean(lanes));
  putChildren(t.grid, [...heads, ...rows.flat(Infinity)]);
  putChildren(t.canvas, [t.grid, ...(mayDrag(t) ? [h("p", { class: "issues-board-hint" }, dragSentence(t.shown.groupBy, handOrdered(t)))] : [])]);
  putChildren(t.root, [t.canvas]);
  giveFocusBack();
  await placeLeaves(t, wanted, first);
}

// cellKey is the key of the cell where column crosses lane, if any.
const cellKey = (column, lane) => [column, lane].filter(Boolean).map((g) => g.value).join(",");

// laneHead is the head of a lane of property's group g, which closes and opens the lane. An epic's name is the link to it.
function laneHead(t, property, g) {
  const open = !t.closedLanes.has(g.value);
  const toggle = () => {
    if (open) t.closedLanes.add(g.value); else t.closedLanes.delete(g.value);
    sync(t);
  };
  const nameLink = property === "epic" && g.epic ? { href: base + issuePath(t.org, g.epic).slice(1), "data-nav": "", title: "Open its page" } : {};
  return boardLane(leadOf(property, g, 20), groupWord(property, g), g.count, { open, toggle, key: g.value, nameLink, class: "issues-board-lane" });
}

// leadOf is what leads the name of a column or a lane of property's group g: its icon, or an avatar of size.
const leadOf = (property, g, size) => (property === "estimate" ? propertyIcon(property) : groupLeading(property, g, { size }));

// mayDrag is whether the viewer may drag any issue that board t may show: those of its repository, or of the organization.
const mayDrag = (t) => (t.repository ? t.can("issues.write", { repository: t.repository }) : holdsIssues(t.org, "issues.write"));

// noteOf says in a cell that its issues load, or that they didn't, over a button that loads them at once.
function noteOf(t, leaf) {
  if (!leaf.failure) return boardNote("loader-circle", noteWords(leaf));
  const again = secondaryButton("Try again", { size: "xs", onclick: () => {
    leaf.box.setAttribute("tabindex", "-1");
    leaf.box.focus({ preventScroll: true });
    loadAgain(t, leaf);
  } });
  return boardNote("circle-x", h("span", { role: "alert" }, noteWords(leaf)), { failed: true, action: again });
}

// cardOf is an issue's Issue card: an epic's icon, its identifier, which opens it, its priority and its size, the button that copies the identifier, with its status
// at the end where no column or lane says it, its subject line, then its epic, or an epic's progress, what holds it and
// where its agent stands, its labels, its other properties, its branches, and whom it is assigned to. While saving, a
// spinner leads the assignee, and the card stays. The card leaves out the property of the board's lanes.
export function cardOf(t, i, saving = false) {
  const lanesProperty = t.shown.groupBy[1];
  const shows = (p) => t.shown.properties.includes(p) && !alikeProperties(t).includes(p) && p !== lanesProperty;
  const branches = shows("branches") ? i.branches : [], moreCount = branches.length - shownBranchCount;
  return issueCard({
    head: [epicIcon(i), shows("identifier") ? issueKeyLink(t.org, i) : null, shows("priority") ? cardPriority(i) : null, shows("estimate") ? cardSize(i) : null, shows("identifier") ? copyIssueKey(i.identifier) : null],
    end: shows("status") && !t.shown.groupBy.includes("status") ? issueStatusIcon(issueStatuses[i.status]) : null,
    subject: subjectLine(i.title),
    epic: shows("epic") && i.epic ? cardFact(propertyIcon("epic"), subjectLine(i.epic.title)) : null,
    progress: shows("progress") && i.progress ? progressMeter(i.progress) : null,
    marks: [shows("blocked_by") ? blockedByMark(i) : null, lanesProperty === "agent" ? null : agentMark(i, directsAgents((p) => t.can(p, i), i.drive))].filter(Boolean),
    labels: shows("labels") ? i.labels.map(labelPill) : [],
    facts: t.shown.properties.filter(shows).map((p) => factOf(t, i, p)).filter(Boolean),
    branches: [...branches.slice(0, shownBranchCount).map((b) => cardBranch(issueBranchIcon(b), issueBranchLink(t.org, i, b))), moreCount > 0 ? cardMore("+" + moreCount + " more branch" + (moreCount === 1 ? "" : "es")) : null].filter(Boolean),
    person: !shows("assignee") ? null : i.assignee ? principalAvatar(i.assignee, { alone: true }) : unclaimedAvatar(null, { alone: true }),
  }, { saving, "data-number": String(i.number), tabindex: "-1", draggable: (t.can("issues.write", i) || handOrdered(t)) && !saving ? "true" : null });
}

// cardPriority is an issue's priority on its card, by its icon alone, and cardSize its size, null for none.
function cardPriority({ priority }) {
  const { word, tone, icon: glyph } = issuePriorities[priority], says = priority === "none" ? word : word + " priority";
  return tone ? statusIcon(tone, glyph, says) : icon(glyph, says);
}
const cardSize = ({ estimate }) => (estimate === "none" ? null : h("span", { title: propertyWords.estimate }, issueEstimates[estimate].word));

// factOf is a property of an issue on its card, after its icon; null for one the issue doesn't have, and for those a card
// shows elsewhere.
function factOf(t, i, p) {
  const timed = (glyph, word, at) => (at ? cardFact(icon(glyph), word + since(at), { title: whenExactly(at) }) : null);
  switch (p) {
    case "creator": return i.createdBy ? cardFact(icon("user"), "By " + i.createdBy.displayName) : null;
    case "repository": return i.repository ? cardFact(propertyIcon(p, t.choices.repositories.find((r) => r.id === i.repository.id)), h("code", {}, i.repository.slug)) : null;
    case "created": return timed("clock", "Created ", i.createdAt);
    case "updated": return timed("clock", "", i.updatedAt);
    case "closed": return timed("circle-check", "Closed ", i.closedAt);
  }
  return null;
}

// droppedIn is what dropping the card on the cell leaf changes: the issue (movedIssue), its place in the epic (placeIn), or
// both, or null when the drop would change nothing, or an issue that the viewer doesn't hold issues.write on, or
// may not move to the repository where it would go (mayMove).
function droppedIn(t, leaf, e) {
  const { issue, leaf: from } = t.drag;
  const move = movedIssue(issue, t.shown.groupBy, from.place, leaf.place, t.choices.labels);
  if (leaf !== from && !move) return null;
  if (move && !(t.can("issues.write", issue) && (!move.patch.repositoryID || mayMove(t.can, issue, move.issue.repository)))) return null;
  const place = placeIn(t, leaf, issue.number, e.clientY);
  return move || place ? { move, place } : null;
}

// showOver shows the cell leaf as the one that takes the card, in place of the one before; null for none. The cell the card
// is in shows the line of its place alone.
function showOver(t, leaf) {
  const box = leaf && leaf !== t.drag.leaf ? leaf.box : null;
  if (t.over === box) return;
  t.over?.classList.remove(takingCellClass);
  box?.classList.add(takingCellClass);
  t.over = box;
}

// drop moves the card to the cell it is dropped on, and to its place there, once the viewer agreed to move its issue to
// another repository (moveDialog).
function drop(t, { leaf, issue }, { leaf: to, move, place }) {
  if (!move) return placeItem(t, leaf, issue.number, place);
  const { patch } = move;
  const save = () => { if (patch.status === "duplicate") markDuplicate(t, issue, patch); else moveCard(t, issue, leaf, to, move, place); };
  if (!patch.repositoryID) return save();
  moveDialog({ org: t.org, issue, repository: t.choices.repositories.find((r) => r.id === patch.repositoryID), move: save });
}

// markDuplicate asks which issue a card dropped on Duplicate duplicates, then gives its issue what else patch changes:
// its lane's value. The card moves once the API made it a duplicate, and stays if the viewer thinks better of it.
function markDuplicate(t, issue, { status, ...patch }) {
  const path = issueAPIPath(t, issue);
  duplicateDialog({ issue, path, refresh: async () => {
    if (Object.keys(patch).length) await changeIssue(t, await api("GET", path), patch);
  } });
}

// moveCard shows a card in the cell to at once, at its place there or first in it, and saves what the move changes, then the
// place. The board then puts it in its order. When the API refuses the change, such as of an issue someone changed since the board read it, the card goes
// back, and shows what changed once the board reads it. On a board of labels, the cell it goes to holds it already when
// the issue has that label too: the card there stays in its place, and shows the change. The cell it leaves goes too when
// that was its lane's last card: one that comes back then reads its cards again.
async function moveCard(t, issue, from, to, { issue: moved, patch }, place = null) {
  const { number } = issue;
  const { stop } = t;
  const index = [...from.items.keys()].indexOf(number);
  const item = from.items.get(number);
  const held = to.items.get(number);
  const heldIndex = [...to.items.keys()].indexOf(number);
  const shown = { issue: moved, el: cardOf(t, moved, true) };
  const counted = (a, b) => {
    t.answer = movedCounts(t.answer, a?.place, b?.place);
    sync(t);
  };
  t.busyCount++;
  item.el.remove();
  from.items.delete(number);
  if (held) {
    to.items.set(number, shown);
    held.el.replaceWith(shown.el);
  } else {
    to.items.set(number, shown);
  }
  if (place || !held) moveItem(to, number, place?.index ?? 0);
  counted(from, held ? null : to);
  keepFocus(shown.el);
  const still = () => !to.stop.signal.aborted && to.items.get(number) === shown;
  try {
    const saved = await changeIssue(t, issue, patch);
    if (!still()) return;
    const el = cardOf(t, saved);
    shown.el.replaceWith(el);
    keepFocus(el);
    to.items.set(number, { issue: saved, el });
    markSelection(t);
    // The issue changed cells whether or not it takes its place there.
    if (place) await savePlace(t, number, place).catch(t.fail);
  } catch (err) {
    t.fail({ title: issue.identifier + " didn’t move", message: err.status === 412 ? "Someone changed it meanwhile: here it is as they left it." : err.message });
    if (stop.signal.aborted) return;
    if (still()) {
      if (held) {
        shown.el.replaceWith(held.el);
        to.items.set(number, held);
        moveItem(to, number, heldIndex);
      } else {
        shown.el.remove();
        to.items.delete(number);
      }
    }
    if (!from.stop.signal.aborted) {
      if (!from.items.has(number)) from.items.set(number, item);
      moveItem(from, number, index);
    }
    counted(held ? null : to, from);
    keepFocus(item.el);
  } finally {
    t.busyCount--;
  }
}

// keepFocus gives the focus to el, a card drawn in place of one that held it, unless the viewer took it elsewhere.
const keepFocus = (el) => { if ([null, document.body].includes(document.activeElement)) el.focus({ preventScroll: true }); };

// cardsIn are the cards of a cell's box, without what is said of them.
const cardsIn = (box) => [...box.children].filter((el) => el.dataset.number);

// keyed moves the selection to the card above or below with the arrow keys, or to the next column's, a range with
// Shift, opens the issue of the focused card with Enter, and drops the selection with Escape.
function keyed(t, e) {
  const el = keyedIssue(e);
  if (el === undefined || !t.board) return;
  if (["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(e.key)) {
    e.preventDefault();
    const { columns, lanes } = t.board;
    const open = lanes ? lanes.filter((lane) => !t.closedLanes.has(lane.value)) : [null];
    const boxes = open.map((lane) => columns.map((column) => t.leaves.get(cellKey(column, lane)).box));
    const lane = el ? boxes.findIndex((row) => row.includes(el.parentElement)) : -1;
    const at = lane < 0 ? null : { lane, column: boxes[lane].indexOf(el.parentElement), index: cardsIn(el.parentElement).indexOf(el) };
    const to = movedPlace(boxes.map((row) => row.map((box) => cardsIn(box).length)), at, e.key);
    const card = to && cardsIn(boxes[to.lane][to.column])[to.index];
    if (card && card !== el) selectIssue(t, card.dataset.number, { range: e.shiftKey }, card);
  } else if (e.key === "Enter" && el) {
    const issue = issueOf(t, el);
    if (issue) go(issuePath(t.org, issue));
  } else if (e.key === "Escape" && t.selection.numbers.size) {
    e.preventDefault();
    selectNone(t);
  }
}
