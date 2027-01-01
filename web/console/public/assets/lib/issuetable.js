// The issues table (Figma "The table" and "What the table shows"): a view's issues on the page itself, under the names of
// the columns that its properties make, after the Issue column, which holds each issue's identifier, its subject line and
// its marks: the epic it is in, that it is blocked, and where its agent stands. Its groups follow each other in the one table, apart, or
// as a tree with the second grouping under the first, and each opens and closes; those of the statuses that close an
// issue start closed beside others. lib/issuegroups.js reads and follows the groups, and draws again only the rows whose
// issue changed. Status, priority, size, assignee, labels and epic change in place, from a cell's menu, for a viewer with
// issues.write. A click on a row picks its issue, which opens beside the table, Shift a range and ⌘, Ctrl or the row's box
// one more; the arrow keys move from row to row, and Enter or a click on its identifier opens an issue's page. Beside the
// side panel, the table leaves out the last columns, those it has no room for, rather than scroll sideways. On an epic's
// page, without a sort, dragging a row moves it within its group (lib/issuedrag.js), and a plan that waits for a yes stands under its
// issue's row (lib/epicplans.js). The viewer moves a column by dragging
// its name and resizes it by dragging its edge; this browser keeps each view's widths. On a phone each issue is two lines,
// which say what it waits for.

import { directsAgents } from "./agentatwork.js";
import { worksIn } from "./agent.js";
import { copyBranchName, copyIssueKey } from "./code.js";
import { h, putChildren } from "./dom.js";
import { planRow } from "./epicplans.js";
import { since, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { assigneeItems, choiceItems, labelChoices, propertyValue } from "./issuefacts.js";
import { handOrdered, placeIn, placeItem, takeDrags } from "./issuedrag.js";
import { changeIssue, clickedIssue, createGroups, drawItems, issueAPIPath, issueOf, keyedIssue, leafOf, loadAgain, markSelection, noteWords, placeLeaves, selectIssue, selectNone, showGroups,
  shownNumbers, showSaved, stopGroups } from "./issuegroups.js";
import { agentMark, blockedByMark, closedStatuses, epicIcon, epicItems, epicLink, issueBranchLink, issueKeyLink, issuePath, labelPill, progressMeter, propertyIcon, statusItems } from "./issues.js";
import { agentStateOf, agentStates, alikeProperties, columnsOf, columnWidths, groupWord, issueEstimates, issuePriorities, movedProperty, movedSelection, propertyWords, shownGroups } from "./issueviews.js";
import { principal, principalAvatar } from "./principal.js";
import { go } from "./router.js";
import { issueStanding } from "./sentences/issues.js";
import { base, me } from "./state.js";
import { issueBranchIcon, issueStatuses, issueStatusIcon } from "./statusicons.js";
import { branchStops } from "./stops.js";
import { subjectLine } from "./subjectline.js";
import { ghostButton, valueButton } from "./ui/actions.js";
import { cell, cellBranch, cellIssue, cellLed, cellLines, cellNothing, cellSays, cellTags, codeCell, draggedColumnClass, draggedRowClass, dropLineClasses, groupRow, liftedRowClass, menuCell, noteRow,
  selectedRowClass, table, tableBody, tableRow, tickCell, tickColumn, timeCell } from "./ui/data.js";
import { checkbox } from "./ui/forms.js";
import { choicesButton, menuButton, showSaving } from "./ui/overlay.js";
import { unclaimedAvatar } from "./ui/people.js";
import { statusIcon } from "./ui/status.js";
import { besideWidth, phoneWidth } from "./viewchange.js";

// issueTable is a view's table for org's issues, those about repository on its tab, or those of epic on its page, with choices (issueChoices) for
// its cells' menus: show(shown, q) draws it for a definition shown (lib/issueviews.js) and the search text q, and
// answers once it shows. empty() is what it
// shows when it holds none; onProperties(properties) hears the columns' new order once the viewer moves one; fail shows
// what went wrong. isPanelShown() is whether the side panel shows. selection and onSelect are the issues selected (createGroups), which mark() shows again once
// something else changed them. stop() stops following the groups.
export function issueTable({ org, viewID, ...options }) {
  const t = createGroups({ org, ...options, root: h("div"), sync, box: () => tableBody(), itemOf: issueRow, underOf: options.epic ? (t, i) => planRow(t, i, columnCount(t)) : null, noteOf, selectedClass: selectedRowClass });
  // opened holds whether each group that the viewer opened or closed is open, by its key.
  t.opened = new Map();
  t.widthsKey = "cobranch.issue-columns." + org.id + "." + viewID;
  t.widths = { ...columnWidths, ...storedWidths(t.widthsKey) };
  for (const [p, w] of Object.entries(t.widths)) t.root.style.setProperty("--issues-col-" + p, w + "px");
  new ResizeObserver(() => fitColumns(t)).observe(t.root);
  t.root.addEventListener("click", (e) => clickedIssue(t, e));
  t.root.addEventListener("keydown", (e) => keyed(t, e));
  takeDrags(t, { boxSelector: "tbody", draggingClass: draggedRowClass, liftedClass: liftedRowClass, drop: ({ leaf, issue }, { place }) => placeItem(t, leaf, issue.number, place), targetIn: (leaf, e) => {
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

// show draws the table for a definition shown and the search text q (showGroups), and again as a phone's list, or no longer,
// once the window gets or leaves a phone's width. Groups the viewer opened or closed stay so while the grouping and its
// layout stay, since another grouping has other groups.
function show(t, shown, q) {
  if (t.shown?.groupLayout !== shown.groupLayout || t.shown.groupBy.join() !== shown.groupBy.join()) t.opened.clear();
  const done = showGroups(t, shown, q);
  phoneWidth.addEventListener("change", () => drawAnew(t), { signal: t.stop.signal });
  return done;
}

// drawAnew draws the whole table again, for a change of what a row holds.
function drawAnew(t) {
  if (!t.answer) return;
  drawItems(t);
  sync(t);
}

// fitColumns gives the columns after the Issue column the room they have (room), which only the side panel beside the table
// takes from them: elsewhere the table scrolls sideways where they are wider.
function fitColumns(t) {
  const { clientWidth } = t.root, before = shownColumns(t).join();
  if (!clientWidth) return; // it isn't on the page
  t.room = besideWidth.matches && t.isPanelShown() ? clientWidth - besidePanelWidth(clientWidth) : null;
  if (shownColumns(t).join() !== before) drawAnew(t);
}
// besidePanelWidth is what a table beside the panel keeps for the box that picks a row, the Issue column, whose subject
// lines are read there and which has two fifths of a wide table, and the end of the row, in pixels.
const besidePanelWidth = (tableWidth) => 44 + Math.max(296, tableWidth * 2 / 5) + 16;

// sync draws the table's groups as its counts say, keeping each group it already shows with its rows, and gives the
// focus back to what held it: a group's row is drawn again, so its button by the group's key. With first, it answers
// once the first groups' rows have shown.
async function sync(t, first = false) {
  const answer = t.answer;
  const focused = t.root.contains(document.activeElement) ? document.activeElement : null;
  const wanted = new Map();
  const bodies = !answer.count ? null : t.shown.groupBy.length ? groupBodies(t, wanted) : [leafOf(t, wanted, [], answer.count).box];
  putChildren(t.root, [bodies ? grid(t, bodies) : t.empty()]);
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

// closedKeys are the keys of the groups that show no issues: those the viewer closed, and those of a status that closes
// an issue, beside groups of others, until the viewer opens them.
function closedKeys(t, groups) {
  const keysOf = (groups, [property, ...inner], outer) => {
    const isClosing = (g) => property === "status" && closedStatuses.includes(g.value), hasOthers = groups.some((g) => g.count && !isClosing(g));
    return groups.flatMap((g) => {
      const values = [...outer, g.value], key = values.join(",");
      return [...((t.opened.get(key) ?? !(isClosing(g) && hasOthers)) ? [] : [key]), ...(inner.length ? keysOf(g.groups || [], inner, values) : [])];
    });
  };
  return new Set(keysOf(groups, t.shown.groupBy, []));
}

// groupBodies are the table's groups, each under its Table group, those of the second grouping under each of the first
// while that one is open.
function groupBodies(t, wanted) {
  const [first, second] = t.shown.groupBy, groups = shownGroups(t.answer, t.shown, t.choices, { meID: me?.id, repositoryID: t.repository?.id });
  t.closed = closedKeys(t, groups);
  const headed = (values, level, property, g) => {
    const leaf = leafOf(t, wanted, values, g.count);
    setHead(leaf, issueGroupRow(t, leaf.key, level, property, g));
    return leaf.box;
  };
  return groups.flatMap((g) => {
    if (!second) return [headed([g.value], 1, first, g)];
    const head = tableBody(issueGroupRow(t, g.value, 1, first, g));
    return [head, ...(!g.count || t.closed.has(g.value) ? [] : (g.groups || []).map((s) => headed([g.value, s.value], 2, second, s)))];
  });
}

// grid is the table holding bodies, the rows of its groups: a Table on its page of the definition's columns, after a box
// that picks each row, or on a phone of one column. While its columns stay, it is the one it showed before, as far across
// as its reader had scrolled it.
function grid(t, bodies) {
  const columns = phoneWidth.matches ? ["Issue"] : tableColumns(t), key = phoneWidth.matches ? "phone" : shownColumns(t).join();
  if (t.grid?.key !== key) t.grid = { key, el: table("Issues", columns, [], { onPage: true, fixed: true }) };
  const rows = t.grid.el.querySelector("table");
  putChildren(rows, [...rows.children].filter((part) => part.tagName !== "TBODY").concat(bodies));
  return t.grid.el;
}

// tableColumns are the table's columns: the box that picks a row, the issue, and the definition's. The last one holds the
// room at the end of a row too.
function tableColumns(t) {
  const shown = shownColumns(t).map((p) => propertyColumn(t, p)), last = shown.at(-1);
  if (last) last.width = "calc(" + last.width + " + var(--space-16))";
  return [tickColumn, { name: "Issue", leastWidth: "240px" }, ...shown];
}

// timeProperties are the properties that say when something happened.
const timeProperties = ["created", "updated", "closed"];
// columnType is the type of what the drag of a column's name carries: its property.
const columnType = "text/x-cobranch-property";

// propertyColumn is the column of property p, whose name the viewer drags to move it, a line showing where it would land,
// and whose edge they drag to resize it.
function propertyColumn(t, p) {
  const isAfter = (e) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    return e.clientX > left + width / 2;
  };
  const showLine = (th, after) => Object.entries(dropLineClasses).forEach(([side, name]) => th.classList.toggle(name, after !== null && (side === "after") === after));
  return {
    name: propertyWords[p], time: timeProperties.includes(p), width: "var(--issues-col-" + p + ")", draggable: "true", "data-property": p,
    ondragstart: ({ currentTarget, dataTransfer }) => {
      dataTransfer.setData(columnType, p);
      dataTransfer.effectAllowed = "move";
      setTimeout(() => currentTarget.classList.add(draggedColumnClass));
      t.draggedProperty = p;
    },
    ondragend: (e) => {
      e.currentTarget.classList.remove(draggedColumnClass);
      t.draggedProperty = null;
    },
    ondragover: (e) => {
      if (!e.dataTransfer.types.includes(columnType)) return;
      e.preventDefault();
      showLine(e.currentTarget, t.draggedProperty === p ? null : isAfter(e));
    },
    ondragleave: (e) => showLine(e.currentTarget, null),
    ondrop: (e) => {
      const from = e.dataTransfer.getData(columnType);
      showLine(e.currentTarget, null);
      if (!from || from === p) return;
      e.preventDefault();
      t.onProperties(movedProperty(t.shown.properties, from, p, isAfter(e)));
    },
    resize: (e) => resize(t, p, e),
  };
}

// resize follows a drag of a column's edge, whose column widens with it, and keeps the width once it ends.
function resize(t, p, e) {
  const edge = e.currentTarget, th = edge.parentElement;
  e.preventDefault();
  th.draggable = false;
  edge.setPointerCapture(e.pointerId);
  const startX = e.clientX;
  const startWidth = t.widths[p];
  const move = (m) => {
    t.widths[p] = Math.round(Math.min(600, Math.max(40, startWidth + m.clientX - startX)));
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

// groupLeading is what leads a group's name: the icon of its status, its priority or its agent's state, a person's or an
// agent's avatar, of size, or the icon of a label, an epic or a repository; an estimate's group has none.
export function groupLeading(property, g, { size } = {}) {
  switch (property) {
    case "status": return issueStatuses[g.value] ? propertyIcon("status", g.value) : null;
    case "priority": return propertyIcon("priority", g.value);
    case "assignee": case "creator": return g.principal ? principalAvatar(g.principal, { size }) : unclaimedAvatar(null, { size });
    case "agent": return statusIcon(agentStates[g.value]?.tone ?? "neutral", agentStates[g.value]?.icon ?? "minus");
    case "labels": return icon("tag");
    case "epic": return propertyIcon("epic");
    case "repository": return icon("folder-git-2");
  }
  return null;
}

// issueGroupRow is a group's Table group at level 1 or 2, by its key, which opens and closes it. A group without
// issues stays closed.
function issueGroupRow(t, key, level, property, g) {
  const open = g.count > 0 && !t.closed.has(key);
  const toggle = () => {
    t.opened.set(key, !open);
    sync(t);
  };
  return groupRow(groupLeading(property, g), groupWord(property, g), g.count, columnCount(t), { level, tree: t.shown.groupLayout === "tree", open, toggle, "data-key": key });
}

// noteOf says in a group's place that its issues load, or that they didn't, with a button that loads them at once.
function noteOf(t, leaf) {
  if (!leaf.failure) return noteRow("loader-circle", noteWords(leaf), columnCount(t));
  const again = ghostButton("Try again", { size: "xs", onclick: () => {
    leaf.head?.querySelector("button").focus();
    loadAgain(t, leaf);
  } });
  return noteRow("circle-x", [h("span", { role: "alert" }, noteWords(leaf)), again], columnCount(t), { failed: true });
}

// shownColumns are the columns the table draws after the Issue column: the view's, without those every issue has alike, as
// far as there is room for them (fitColumns).
function shownColumns(t) {
  const columns = columnsOf(t.shown).filter((p) => !alikeProperties(t).includes(p));
  let { room } = t;
  if (typeof room !== "number") return columns;
  const end = columns.findIndex((p) => (room -= t.widths[p]) < 0);
  return end < 0 ? columns : columns.slice(0, end);
}
// columnCount is how many columns the table has, with the boxes' and the Issue column.
const columnCount = (t) => (phoneWidth.matches ? 1 : 2 + shownColumns(t).length);

// save changes issue i as patch, from the version its row shows, and shows it as it then is: the table follows its groups,
// so the row moves once its group is read again.
const save = (t, i, patch) => changeIssue(t, i, patch).then((saved) => showSaved(t, saved), (err) => t.fail(err));

// issueRow is an issue's row: the box that picks it, the Issue cell, whose identifier opens the issue, then a cell for each
// column of the definition, or on a phone its two lines. It drags where the viewer may order the issues.
export function issueRow(t, i) {
  const attrs = { class: "issues-row", "data-number": String(i.number), tabindex: "-1", draggable: handOrdered(t) ? "true" : null };
  if (phoneWidth.matches) return tableRow([linesCell(t, i)], attrs);
  const tick = checkbox({ "aria-label": "Pick " + i.identifier, onclick: (e) => selectIssue(t, String(i.number), { toggle: true, range: e.shiftKey }, e.currentTarget) });
  return tableRow([tickCell(tick), issueCell(t, i), shownColumns(t).map((p) => cellOf(t, i, p))], attrs);
}
// issueCell is an issue's Issue cell: its status's icon where no column shows it, an epic's icon, its identifier and
// the button that copies it, its subject line, and its marks: the epic it is in and where its agent stands, unless a column says so, and that it is blocked.
export function issueCell(t, i) {
  const shown = t.shown.properties, columns = shownColumns(t);
  return cell(cellIssue([columns.includes("status") ? null : issueStatusIcon(issueStatuses[i.status]), epicIcon(i)], shown.includes("identifier") ? [issueKeyLink(t.org, i), copyIssueKey(i.identifier)] : null,
    subjectLine(i.title), [columns.includes("epic") || t.epic ? null : epicLink(t.org, i), shown.includes("blocked_by") ? blockedByMark(i, { brief: true }) : null,
      columns.includes("agent") ? null : agentMark(i, directsAgents((p) => t.can(p, i), i.drive))]), { wide: true });
}

// linesCell is an issue on a phone: its status, its subject line over its identifier and how it stands (issueStanding),
// and whom it is assigned to.
function linesCell(t, i) {
  const { word, tone, icon: glyph } = issueStatuses[i.status], { words, tone: standingTone } = issueStanding(i, { isInEpic: Boolean(t.epic) });
  return cell(cellLed(statusIcon(tone, glyph, null, { role: "img", "aria-label": word }), [cellLines(subjectLine(i.title), [epicIcon(i), issueKeyLink(t.org, i), " ", cellSays(standingTone, words)]),
    i.assignee ? principalAvatar(i.assignee, { size: 28, alone: true }) : unclaimedAvatar(null, { size: 28 })]), { wide: true });
}

// agoCell is a time as a Time cell: how long ago, and the time itself on hover.
const agoCell = (at) => (at ? timeCell(since(at), { title: whenExactly(at) }) : timeCell(cellNothing()));

// cellOf is an issue's cell of column p: a Menu cell for what edits in place, a Person, Mono or Time cell for the rest.
export function cellOf(t, i, p) {
  switch (p) {
    case "status": return propertyCell(t, i, "Status", [propertyIcon("status", i.status, 14), issueStatuses[i.status].word],
      (choose) => statusItems({ issue: i, path: issueAPIPath(t, i), refresh: () => null }, choose));
    case "priority": return propertyCell(t, i, "Priority", [propertyIcon("priority", i.priority), issuePriorities[i.priority].word],
      (choose) => choiceItems("priority", issuePriorities, i.priority, choose));
    case "estimate": return propertyCell(t, i, "Size", i.estimate === "none" ? cellNothing() : h("span", { class: "issue-size" }, issueEstimates[i.estimate].word),
      (choose) => choiceItems("estimate", issueEstimates, i.estimate, (value, patch) => choose(patch.estimate === "none" ? cellNothing() : value, patch)));
    case "assignee": return propertyCell(t, i, "Assignee", i.assignee ? [principalAvatar(i.assignee), i.assignee.displayName] : [unclaimedAvatar(), cellNothing("Unassigned")],
      (choose) => assigneeItems({ members: t.choices.members, agents: agentsFor(t, i) }, i.assignee?.id ?? null, (value, patch) => choose(patch.assigneeID ? value : "Unassigned", patch)));
    case "agent": {
      const state = agentStates[agentStateOf(i.drive)];
      return cell(state ? cellLed(statusIcon(state.tone, state.icon), state.word, { title: state.says }) : cellNothing());
    }
    case "labels": return labelsCell(t, i);
    case "epic": return i.kind === "epic" ? cell(cellNothing()) : propertyCell(t, i, "Epic", i.epic ? propertyValue("epic", i) : cellNothing(),
      (choose) => epicItems(t.choices.epics, i.epic?.number ?? null, choose));
    case "progress": return cell(i.progress ? progressMeter(i.progress) : cellNothing());
    case "creator": return cell(i.createdBy ? principal(i.createdBy, { org: t.org }) : cellNothing("Someone since gone"));
    case "repository": return i.repository ? codeCell(h("a", { href: base + t.org.slug + "/" + i.repository.slug, "data-nav": "" }, i.repository.slug)) : cell(cellNothing());
    case "branches": return i.branches.length ? codeCell(rowBranch(t, i)) : cell(cellNothing(i.kind === "epic" ? undefined : "No branch yet"));
    case "created": return agoCell(i.createdAt);
    case "updated": return agoCell(i.updatedAt);
    case "closed": return agoCell(i.closedAt);
  }
  return cell(null);
}

// rowBranch is the branch of issue i in its row, the live one that was linked last where it has one: its icon says how it
// stands, its number opens it, and dots say each of its stops.
const rowBranch = (t, i) => {
  const [b] = i.branches;
  return cellBranch(issueBranchIcon(b), issueBranchLink(t.org, i, b), branchStops("The stops of " + b.name, b.stops), copyBranchName(b.name));
};

// propertyCell is a Table cell Kind=Menu: value as an XS Value button that opens the items build(choose) answers, for a
// viewer with issues.write on the issue, and saves the one picked, showing it saving (showSaving); for anyone else, the value alone.
function propertyCell(t, i, label, value, build) {
  const write = t.can("issues.write", i);
  const button = valueButton(value, { size: "xs", "aria-haspopup": "menu", "aria-label": label + " of " + i.identifier + ": change it", disabled: !write });
  if (write) menuButton(button, () => build((word, patch) => showSaving(button, word, save(t, i, patch))), { name: label });
  return menuCell(button);
}

// agentsFor are the agents the Assignee menu of an issue offers: those that may take it, which the viewer assigns with
// agents.assign, beside the one it is assigned to now.
const agentsFor = (t, i) => t.choices.agents.filter((a) => (t.can("agents.assign") && worksIn(a, i.repository?.id)) || a.id === i.assignee?.id);

// labelsCell is an issue's labels as a Table cell Kind=Tags, which a viewer with issues.write changes from a
// menu of the organization's labels; it saves them all once the menu closes.
function labelsCell(t, i) {
  const pills = (labels) => (labels.length ? cellTags(labels.map(labelPill)) : cellNothing());
  const write = t.can("issues.write", i) && t.choices.labels.length > 0;
  const button = valueButton(pills(i.labels), { size: "xs", "aria-haspopup": "menu", "aria-label": "Labels of " + i.identifier + ": change them", disabled: !write });
  if (write) {
    const labelIDs = i.labels.map((l) => l.id);
    choicesButton(button, labelChoices(t.choices.labels, (l) => ({ checked: labelIDs.includes(l.id) })),
      (added, removed, picked) => showSaving(button, pills(picked.map((c) => t.choices.labels.find((l) => l.id === c.id))),
        save(t, i, { labelIDs: picked.map((c) => c.id) })), { name: "Labels" });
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
  } else if (e.key === "Escape" && t.selection.numbers.size) {
    e.preventDefault();
    selectNone(t);
  }
}
