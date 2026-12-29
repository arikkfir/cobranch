// The issues table (Figma "Issues · View" and "Issues · View · Tree"): a view's issues as a grid of the columns its
// properties name, after the Issue column, which holds each issue's identifier, subject line and Blocked by mark. Its
// groups show as separate grids, each under its Table group, or as one grid whose groups are Table groups
// that open and close, the second grouping nested in the first; a second grouping in separate grids nests the same way
// in each grid. lib/issuegroups.js reads and follows the groups, and draws again only the rows whose issue changed.
// Status, priority, estimate, assignee and labels edit in place, from a cell's menu, for a viewer with issues.write. A
// click selects a row, Shift a range and ⌘ or Ctrl one more; the arrow keys move the selection, and Enter or a click on
// its identifier opens an issue. On an epic's page, without a sort, dragging a row moves it within its group
// (lib/issuedrag.js). The viewer moves a column by dragging its header and resizes it by dragging its edge; this browser
// keeps each view's widths.

import { worksIn } from "./agent.js";
import { copyBranchName } from "./code.js";
import { h } from "./dom.js";
import { since, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { assigneeItems, choiceItems, labelChoices, propertyValue } from "./issue.js";
import { handOrdered, placeIn, placeItem, takeDrags } from "./issuedrag.js";
import { changeIssue, clickedIssue, createGroups, issueAPIPath, issueOf, keyedIssue, leafOf, markSelection, placeLeaves, selectIssue, selectNone, showGroups,
  shownNumbers, stopGroups } from "./issuegroups.js";
import { agentStateWord, blockedByMark, branchHref, epicIcon, epicItems, issueKeyLink, issuePath, labelPill, needsYouMark, progressMeter, propertyIcon, statusItems } from "./issues.js";
import { agentStateOf, alikeProperties, columnsOf, columnWidths, groupWord, issueEstimates, issuePriorities, movedProperty, movedSelection, propertyWords, shownGroups } from "./issueviews.js";
import { checkMenu, popover, saving, showSaving } from "./menu.js";
import { principal, principalAvatar } from "./principal.js";
import { go } from "./router.js";
import { base, me } from "./state.js";
import { branchIcon, issueStatuses, issueStatusIcon } from "./statusicons.js";
import { subjectLine } from "./subjectline.js";
import { valueButton } from "./ui/actions.js";
import { cell, cellBranch, cellIssue, cellNothing, cellTags, codeCell, draggedRowClass, groupHead, groupRow, menuCell, mutedCell, selectedRowClass, table, tableBody, tableRow } from "./ui/data.js";
import { unclaimedAvatar } from "./ui/people.js";

// issueTable is a view's table for org's issues, those about repository on its tab, or those of epic on its page, with choices (issueChoices) for
// its cells' menus: show(shown, q) draws it for a definition shown (lib/issueviews.js) and the search text q, and
// answers once it shows. onCount hears how many issues it holds, or null when its read failed; empty() is what it
// shows when it holds none; onProperties(properties) hears the columns' new order once the viewer moves one; fail shows
// what went wrong. selection and onSelect are the issues selected (createGroups), which mark() shows again once
// something else changed them. stop() stops following the groups.
export function issueTable({ org, viewID, ...options }) {
  const t = createGroups({ org, ...options, root: h("div", { class: "issues-groups" }), sync, box: () => tableBody(), itemOf: issueRow, selectedClass: selectedRowClass });
  t.widthsKey = "cobranch.issue-columns." + org.id + "." + viewID;
  t.widths = { ...columnWidths, ...storedWidths(t.widthsKey) };
  for (const [p, w] of Object.entries(t.widths)) t.root.style.setProperty("--issues-col-" + p, w + "px");
  t.root.addEventListener("click", (e) => clickedIssue(t, e));
  t.root.addEventListener("keydown", (e) => keyed(t, e));
  takeDrags(t, { boxSelector: "tbody", draggingClass: draggedRowClass, drop: ({ leaf, issue }, { place }) => placeItem(t, leaf, issue.number, place), targetIn: (leaf, e) => {
    const place = leaf === t.drag.leaf ? placeIn(t, leaf, t.drag.issue.number, e.clientY) : null;
    return place && { place };
  } });
  return { el: t.root, show: (shown, q) => show(t, shown, q), mark: () => markSelection(t), stop: () => stopGroups(t) };
}

// storedWidths are the column widths this browser keeps for a view, in pixels, by property.
function storedWidths(key) {
  try {
    const widths = JSON.parse(localStorage.getItem(key) || "{}");
    return Object.fromEntries(Object.entries(widths).filter(([p, w]) => columnWidths[p] && Number.isFinite(w)));
  } catch {
    return {};
  }
}

// show draws the table for a definition shown and the search text q (showGroups). Groups the viewer closed stay closed
// while the grouping and its layout stay, since another grouping's rows may have no row to open them with.
function show(t, shown, q) {
  if (t.shown?.groupLayout !== shown.groupLayout || t.shown.groupBy.join() !== shown.groupBy.join()) t.closed.clear();
  return showGroups(t, shown, q);
}

// sync draws the table's groups as its counts say, keeping each group it already shows with its rows, and gives the
// focus back to what held it: a group's row is drawn again, so its toggle by the group's key. With first, it answers
// once the first groups' rows have shown.
async function sync(t, first = false) {
  const answer = t.answer;
  t.onCount(answer.count);
  const focused = t.root.contains(document.activeElement) ? document.activeElement : null;
  const wanted = new Map();
  const blocks = !answer.count ? [t.empty()] : !t.shown.groupBy.length ? [grid(t, "Issues", [leafOf(t, wanted, [], answer.count).box])]
    : t.shown.groupLayout === "tree" ? treeBlocks(t, wanted) : gridBlocks(t, wanted);
  t.root.replaceChildren(...blocks);
  const again = focused?.isConnected ? focused
    : [...t.root.querySelectorAll("button[data-key]")].find((b) => b.dataset.key === focused?.dataset.key);
  again?.focus({ preventScroll: true });
  await placeLeaves(t, wanted, first);
}

// setHead puts a group's Table group at the top of its rows, in place of the one before.
function setHead(leaf, row) {
  if (leaf.head) leaf.head.replaceWith(row); else leaf.box.prepend(row);
  leaf.head = row;
}

// gridBlocks are the table's groups as separate grids: each of the first grouping under its Table group, an
// empty one with no grid, and each of the second as a Table group in its grid.
function gridBlocks(t, wanted) {
  const [first, second] = t.shown.groupBy;
  return shownGroups(t.answer, t.shown, t.choices, { meID: me?.id, repositoryID: t.repository?.id }).map((g) => {
    const head = groupHead(groupLeading(first, g), groupWord(first, g), g.count);
    if (!g.count) return h("section", { class: "issues-group" }, head);
    const bodies = second ? (g.groups || []).map((s) => {
      const leaf = leafOf(t, wanted, [g.value, s.value], s.count);
      setHead(leaf, issueGroupRow(t, leaf.key, 1, second, s));
      return leaf.box;
    }) : [leafOf(t, wanted, [g.value], g.count).box];
    return h("section", { class: "issues-group" }, head, grid(t, "Issues, " + groupWord(first, g), bodies));
  });
}

// treeBlocks are the table's groups as one grid of Table groups, those of the second grouping under each of the
// first, while that one is open.
function treeBlocks(t, wanted) {
  const [first, second] = t.shown.groupBy;
  const bodies = shownGroups(t.answer, t.shown, t.choices, { meID: me?.id, repositoryID: t.repository?.id }).flatMap((g) => {
    if (!second) {
      const leaf = leafOf(t, wanted, [g.value], g.count);
      setHead(leaf, issueGroupRow(t, leaf.key, 1, first, g));
      return [leaf.box];
    }
    const head = tableBody(issueGroupRow(t, g.value, 1, first, g));
    if (!g.count || t.closed.has(g.value)) return [head];
    return [head, ...(g.groups || []).map((s) => {
      const leaf = leafOf(t, wanted, [g.value, s.value], s.count);
      setHead(leaf, issueGroupRow(t, leaf.key, 2, second, s));
      return leaf.box;
    })];
  });
  return [grid(t, "Issues", bodies)];
}

// grid is a Table, which label names, of the definition's columns holding bodies, the rows of its groups.
function grid(t, label, bodies) {
  const columns = shownColumns(t).map((p) => propertyColumn(t, p));
  return table(label, ["Issue", ...columns], bodies, { fixed: true, style: "min-width: calc(" + ["240px", ...columns.map(({ width }) => width)].join(" + ") + ")" });
}

// propertyColumn is the column of property p, whose head the viewer drags to move it, and whose edge they drag to resize
// it.
const propertyColumn = (t, p) => ({
  name: propertyWords[p], width: "var(--issues-col-" + p + ")", draggable: "true", "data-property": p,
  ondragstart: (e) => {
    e.dataTransfer.setData("text/x-cobranch-property", p);
    e.dataTransfer.effectAllowed = "move";
  },
  ondragover: (e) => { if (e.dataTransfer.types.includes("text/x-cobranch-property")) e.preventDefault(); },
  ondrop: (e) => {
    const from = e.dataTransfer.getData("text/x-cobranch-property");
    if (!from || from === p) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    t.onProperties(movedProperty(t.shown.properties, from, p, e.clientX > r.left + r.width / 2));
  },
  resize: (e) => resize(t, p, e),
});

// resize follows a drag of a column's edge, widening every grid's column with it, and keeps the width once it ends.
function resize(t, p, e) {
  const edge = e.currentTarget, th = edge.parentElement;
  e.preventDefault();
  th.draggable = false;
  edge.setPointerCapture(e.pointerId);
  const startX = e.clientX;
  const startWidth = t.widths[p];
  const move = (m) => {
    t.widths[p] = Math.round(Math.min(600, Math.max(60, startWidth + m.clientX - startX)));
    t.root.style.setProperty("--issues-col-" + p, t.widths[p] + "px");
  };
  const end = () => {
    edge.removeEventListener("pointermove", move);
    th.draggable = true;
    try {
      const kept = Object.fromEntries(Object.entries(t.widths).filter(([q, w]) => w !== columnWidths[q]));
      localStorage.setItem(t.widthsKey, JSON.stringify(kept));
    } catch { /* a convenience: the next visit shows the default widths */ }
  };
  edge.addEventListener("pointermove", move);
  edge.addEventListener("lostpointercapture", end, { once: true });
}

// groupLeading is what leads a group's name: its status's or priority's icon, a person's or an agent's avatar, or
// the icon of a label, an epic or a repository; an estimate's group has none, nor has one of an agent's states.
export function groupLeading(property, g) {
  switch (property) {
    case "status": return issueStatuses[g.value] ? propertyIcon("status", g.value) : null;
    case "priority": return propertyIcon("priority", g.value);
    case "assignee": case "creator": return g.principal ? principalAvatar(g.principal) : unclaimedAvatar();
    case "labels": return icon("tag");
    case "epic": return propertyIcon("epic");
    case "repository": return icon("folder-git-2");
  }
  return null;
}

// issueGroupRow is a group's Table group at level 1 or 2, by its key, which opens and closes it. A group without
// issues stays closed.
function issueGroupRow(t, key, level, property, g) {
  const toggle = () => {
    if (t.closed.has(key)) t.closed.delete(key); else t.closed.add(key);
    sync(t);
  };
  return groupRow(groupLeading(property, g), groupWord(property, g), g.count, 1 + shownColumns(t).length, { level, open: g.count > 0 && !t.closed.has(key), toggle, "data-key": key });
}

// shownColumns are the columns the table draws after the Issue column: the view's, without those every issue has alike.
const shownColumns = (t) => columnsOf(t.shown).filter((p) => !alikeProperties(t).includes(p));

// save changes issue i as patch, from the version its row shows: the table follows its groups, so the row moves once
// the change saved.
const save = (t, i, patch) => changeIssue(t, i, patch).catch((err) => t.fail(err));

// issueRow is an issue's row: the Issue cell, whose identifier opens the issue, then a cell for each column of the
// definition. It drags where the viewer may order the issues.
export function issueRow(t, i) {
  return tableRow([issueCell(t, i), shownColumns(t).map((p) => cellOf(t, i, p))], { class: "issues-row", "data-number": String(i.number), tabindex: "-1", draggable: handOrdered(t) ? "true" : null });
}
// issueCell is an issue's Issue cell: its status's icon where no column shows it, an epic's icon, its identifier, its
// subject line and its Blocked by mark, those the definition shows, then that its agent waits for a person.
export function issueCell(t, i) {
  const shown = t.shown.properties;
  return cell(cellIssue([shown.includes("status") ? null : issueStatusIcon(issueStatuses[i.status]), epicIcon(i)], shown.includes("identifier") ? issueKeyLink(t.org, i) : null,
    subjectLine(i.title), [shown.includes("blocked_by") ? blockedByMark(i) : null, needsYouMark(i)]), { wide: true });
}

// timeCell is a time as a Muted cell: how long ago, and the time itself on hover.
const timeCell = (at) => (at ? mutedCell(since(at), { title: whenExactly(at) }) : cell(cellNothing()));

// cellOf is an issue's cell of column p: a Menu cell for what edits in place, a Person, Mono or Muted cell for the rest.
export function cellOf(t, i, p) {
  switch (p) {
    case "status": return propertyCell(t, i, "Status", [propertyIcon("status", i.status, 14), issueStatuses[i.status].word],
      (choose) => statusItems({ issue: i, path: issueAPIPath(t, i), refresh: () => null }, choose));
    case "priority": return propertyCell(t, i, "Priority", [propertyIcon("priority", i.priority), issuePriorities[i.priority].word],
      (choose) => choiceItems("priority", issuePriorities, i.priority, choose));
    case "estimate": return propertyCell(t, i, "Estimate", i.estimate === "none" ? cellNothing() : issueEstimates[i.estimate].word,
      (choose) => choiceItems("estimate", issueEstimates, i.estimate, ([, word], patch) => choose(word, patch)));
    case "assignee": return propertyCell(t, i, "Assignee", i.assignee ? [principalAvatar(i.assignee), i.assignee.displayName] : cellNothing("Unassigned"),
      (choose) => assigneeItems({ members: t.choices.members, agents: agentsFor(t, i) }, i.assignee?.id ?? null, (value, patch) => choose(patch.assigneeID ? value : "Unassigned", patch)));
    case "agent": return cell(agentStateOf(i.drive) ? agentStateWord(agentStateOf(i.drive)) : cellNothing());
    case "labels": return labelsCell(t, i);
    case "epic": return i.kind === "epic" ? cell(cellNothing()) : propertyCell(t, i, "Epic", i.epic ? propertyValue("epic", i) : cellNothing(),
      (choose) => epicItems(t.choices.epics, i.epic?.number ?? null, choose));
    case "progress": return cell(i.progress ? progressMeter(i.progress) : cellNothing());
    case "creator": return cell(i.createdBy ? principal(i.createdBy, { org: t.org }) : cellNothing("Someone since gone"));
    case "repository": return i.repository ? codeCell(h("a", { href: base + t.org.slug + "/" + i.repository.slug, "data-nav": "" }, i.repository.slug)) : cell(cellNothing());
    case "branches": return i.branch ? codeCell(cellBranch(branchIcon(t.org.slug, i.branch.repository.slug, i.branch),
      h("a", { href: branchHref(t.org, i.branch.repository.slug, i.branch.name), "data-nav": "" }, i.branch.name), copyBranchName(i.branch.name)))
      : cell(cellNothing());
    case "created": return timeCell(i.createdAt);
    case "updated": return timeCell(i.updatedAt);
    case "closed": return timeCell(i.closedAt);
  }
  return cell(null);
}

// propertyCell is a Table cell Kind=Menu: value as an XS Value button that opens the items build(choose) answers, for a
// viewer with issues.write on the issue, and saves the one picked, showing it saving (showSaving); for anyone else, the value alone.
function propertyCell(t, i, label, value, build) {
  const write = t.can("issues.write", i);
  const button = valueButton(value, { size: "xs", "aria-haspopup": "menu", "aria-label": label + " of " + i.identifier + ": change it", disabled: !write });
  if (write) {
    button.addEventListener("click", () => saving(button) || popover(button, "start", (close) => build((word, patch) => {
      close();
      showSaving(button, word, save(t, i, patch));
    }), "issues-cell-menu"));
  }
  return menuCell(button);
}

// agentsFor are the agents the Assignee menu of an issue offers: those that may take it, which the viewer assigns with
// agents.assign, beside the one it is assigned to now.
const agentsFor = (t, i) => t.choices.agents.filter((a) => (t.can("agents.assign") && worksIn(a, i.repository?.id)) || a.id === i.assignee?.id);

// labelsCell is an issue's labels as a Table cell Kind=Tags, which a viewer with issues.write changes from a check
// menu of the organization's labels; it saves them all once the menu closes.
function labelsCell(t, i) {
  const pills = (labels) => (labels.length ? cellTags(labels.map(labelPill)) : cellNothing());
  const write = t.can("issues.write", i) && t.choices.labels.length > 0;
  const button = valueButton(pills(i.labels), { size: "xs", "aria-haspopup": "menu", "aria-label": "Labels of " + i.identifier + ": change them", disabled: !write });
  if (write) {
    const labelIDs = i.labels.map((l) => l.id);
    button.addEventListener("click", () => saving(button) || checkMenu(button, "start",
      labelChoices(t.choices.labels, (l) => ({ checked: labelIDs.includes(l.id) })),
      (added, removed, picked) => showSaving(button, pills(picked.map((c) => t.choices.labels.find((l) => l.id === c.id))),
        save(t, i, { labelIDs: picked.map((c) => c.id) }))));
  }
  return menuCell(button);
}

// keyed moves the selection a row down or up with the arrow keys, a range with Shift, opens the issue of the focused
// row with Enter, and drops the selection with Escape.
function keyed(t, e) {
  const tr = keyedIssue(e);
  if (tr === undefined) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const to = movedSelection(shownNumbers(t.root), tr?.dataset.number ?? null, e.key === "ArrowDown" ? 1 : -1);
    if (to) selectIssue(t, to, { range: e.shiftKey });
  } else if (e.key === "Enter" && tr) {
    const issue = issueOf(t, tr);
    if (issue) go(issuePath(t.org, issue));
  } else if (e.key === "Escape" && t.selection.numbers.size) selectNone(t);
}
