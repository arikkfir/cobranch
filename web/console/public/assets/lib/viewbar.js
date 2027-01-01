// A view of an organization's issues, as its Issues page, a repository's Issues tab and an epic's page show it (Figma
// "Issues" and the screens beside it): its head (lib/viewhead.js) over its bar and the table (lib/issuetable.js) or the
// board (lib/issueboard.js). The bar says what the list shows: its layout, the conditions its issues meet, each a chip
// (lib/viewconditions.js), a search in their text, what they group and sort by, and which properties show. A change shows
// at once and lives in the address (lib/viewchange.js), and the bar offers to save it. A repository's tab shows the same
// views, about the repository alone, and an epic's page those of its issues, in the order they were dragged into while the
// view has no sort, which it says under them (orderFoot).

import { pageFilterIn } from "./activityfilter.js";
import { api } from "./api.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { issueBoard } from "./issueboard.js";
import { issuePanel } from "./issuepanel.js";
import { holdsIssues, issueCan, issueChoices } from "./issues.js";
import { issueTable } from "./issuetable.js";
import { changedParts, groupProperties, groupWords, issueNumber, laidOut, laneProperties, patchOf, propertyWords, savedDefinition, shownDefinition, shownProperties, sortProperties, sortWords,
  toggledProperty, viewAddress, viewWords } from "./issueviews.js";
import { labelsLink } from "./labels.js";
import { readTagged } from "./live.js";
import { visiting } from "./organization.js";
import { go, unlessLeft } from "./router.js";
import { base, me } from "./state.js";
import { addressOf, change, editsView, listedDefinition, offeredProperties, phoneWidth, showIssueKey, viewHref, widen, withConditions } from "./viewchange.js";
import { viewConditions } from "./viewconditions.js";
import { isEmpty, isUnmatched, keptConditions, noneHint } from "./viewempty.js";
import { noSuchView, viewHead } from "./viewhead.js";
import { changeNote, ghostButton, iconButton, segmentedControl, settingButton, showBusy, showReady, showSetting } from "./ui/actions.js";
import { failure } from "./ui/containers.js";
import { checkbox, clearSearch, formField, groupField, option, searchField, select, selectBox, showChoices, switchControl, textField } from "./ui/forms.js";
import { lockItem, menuButton, menuDivider, menuItem, menuNote, popoverButton, showChecked } from "./ui/overlay.js";

// issuesView is a view of org's issues, of those about repository on its tab, or of those of epic on its page, by its ID:
// its head, its bar and the issues, as the address changes the view, which names itself there as it draws, from whatever
// address it was drawn (issuePanel's onName). An epic's page shows view All issues
// ungrouped, so its order shows whole, with the few columns that it has the room for beside its conversation, and epicIssueCount
// answers how many issues the epic has. can is what the viewer may do at the organization. choicesRead are what the
// issues' menus offer (issueChoices), read when not given.
//
// Its parts share v: what it is of (org, repository, epic), the view, as saved and as shown, the search q, the issue its
// panel shows (issueKey), a phone's quick choice (choiceID), what the viewer may do (can, orgCan), and, once its head has counted them, how its issues stand.
export async function issuesView({ org, can: orgCan, repository = null, epic = null, epicIssueCount, choicesRead = issueChoices(org), viewID = "all" }) {
  const viewPath = "/orgs/" + org.slug + "/issue-views/" + encodeURIComponent(viewID);
  let answer;
  const listed = api("GET", "/orgs/" + org.slug + "/issue-views").then((d) => d.views).catch(() => []);
  try {
    answer = await unlessLeft(readTagged(viewPath));
  } catch (err) {
    if (err.status === 404) return [noSuchView({ org, repository, epic, views: await listed })];
    throw err;
  }
  const [choices, views] = await unlessLeft(Promise.all([choicesRead, listed]));
  const can = issueCan(orgCan, choices.repositories);
  const v = { org, can, orgCan, repository, epic, epicIssueCount, view: answer.data, viewTag: answer.tag, views, choices, error: failure(), standing: null, mineCount: null, blockedKey: null, epicActivityFilter: pageFilterIn(location.search) };
  v.path = viewHref(org, v, v.view.id);
  v.saved = savedDefinition(epic && v.view.id === "all" ? { definition: { ...v.view.definition, groupBy: [], properties: epicProperties } } : v.view);
  const params = new URLSearchParams(location.search);
  v.shown = shownDefinition(v.saved, params);
  v.q = params.get("q")?.trim() || "";
  v.choiceID = params.get("choice"); // the quick choice made on a phone (lib/viewchange.js)
  // The identifier of the one issue the side panel shows, which the address names, so a link to it opens the panel too.
  v.issueKey = params.get("issue");
  widen(v);
  const number = issueNumber(v.issueKey);
  // The numbers of the issues selected, as text, and the one a range starts at (lib/issuegroups.js).
  v.selection = { numbers: new Set(number ? [number] : []), anchor: number || null };
  v.head = viewHead(v);
  v.bar = viewBar(v);
  v.foot = orderFoot(v);
  v.body = issuesBody({ org, can, choices: v.choices, repository, epic, followKind: epic ? "epic" : "issues", viewID: v.view.id, fail: (err) => v.error.fail(err), empty: () => noneHint(v), onDrag: (isDragging) => v.foot.show(isDragging),
    onChange: v.head.changed, onProperties: (properties) => change(v, { ...v.shown, properties }), selection: v.selection, onSelect: () => v.panel.show(), isPanelShown: () => !v.panel.el.hidden });
  v.panel = issuePanel({ org, can, choices: v.choices, selection: v.selection, onName: (identifier) => showIssueKey(v, identifier), onClose: () => {
    Object.assign(v.selection, { numbers: new Set(), anchor: null });
    v.body.mark();
    v.panel.show();
  } });
  v.head.refresh();
  await Promise.all([v.body.show(listedDefinition(v), v.q), v.panel.show(), v.head.read()]);
  return [v.head.el, v.bar.el, v.error.el, h("div", { class: "issues-body" }, v.body.el, v.panel.el), ...(epic ? [v.foot.el] : [])];
}

// epicProperties are what All issues shows of each issue on an epic's page.
const epicProperties = ["identifier", "status", "branches", "assignee", "blocked_by"];

// orderFoot says under an epic's issues what order they stand in: the epic's own, for a viewer who may drag them into another, or a
// sort's, which hides it, with the way back. show(isDragging) draws it, as v shows its issues now, and says where one lands while it is
// dragged. The board says it in its own place (lib/issueboard.js).
function orderFoot(v) {
  const el = h("div", { class: "view-foot" });
  const show = (isDragging = false) => {
    const { sort, layout } = v.shown, isShown = layout === "table" && v.standing?.issueCount > 0;
    const words = !isShown ? null : isDragging ? "It lands where the line stands. Esc puts it back."
      : sort.length ? "Sorted by " + sortWords(sort).toLowerCase() + ". The epic\u2019s own order is kept."
        : v.standing.issueCount > 1 && !phoneWidth.matches && v.can("issues.write", v.epic) ? "Drag an issue up or down to place it. The order is the epic\u2019s, the same for everyone." : null;
    el.hidden = !words;
    el.replaceChildren(...(words ? [h("p", { class: "view-foot-words" }, words)] : []), ...(isShown && sort.length ? [ghostButton("Back to the epic\u2019s order", { size: "s", onclick: () => change(v, { ...v.shown, sort: [] }) })] : []));
  };
  return { el, show };
}

// issuesBody is a view's issues in one element, whatever their layout: as a table or as a board, each made of options
// when it first shows. Both take the same options and answer the same (lib/issuetable.js).
function issuesBody(options) {
  const el = h("div", { class: "issues-view-content" });
  const bodies = {};
  let body = null;
  const show = async (shown, q) => {
    const next = bodies[shown.layout] ??= (shown.layout === "board" ? issueBoard : issueTable)(options);
    if (body !== next) body?.stop();
    body = next;
    await next.show(shown, q);
    if (body === next && next.el.parentElement !== el) el.replaceChildren(next.el);
  };
  return { el, show, mark: () => body.mark() };
}

// maxSearch is the longest text the API takes as a condition's value, so the search box holds no more.
const maxSearch = 200;

// viewBar is the bar of v: el; refresh(), which draws it again as v shows its issues now; showStanding(), which only shows
// or hides what goes by how many there are, once v has counted them, so that a chip keeps the focus and its open editor;
// openerOf(n), the button that opens the editor of the condition at n; and focusCondition(property), which gives the focus
// to that of the condition on property; and clear(), which takes away every condition and the search. In it are, first, what decides which issues show, Table or Board, the conditions,
// Filter and the search; then how they show: that the view is changed, Match, once there are several conditions to meet,
// Group, Sort, Labels and Properties. While nothing matches, Clear all does what clear() does, but on an epic's page, whose list
// says it in its place. A list with no issue to show has no bar.
function viewBar(v) {
  const layout = segmentedControl("Layout", [{ value: "table", words: "Table", glyph: "table" }, { value: "board", words: "Board", glyph: "kanban" }], v.shown.layout, (picked) => change(v, laidOut(v.saved, v.shown, picked)));
  const conditions = viewConditions(v), search = searchPart(v);
  const clearAll = () => {
    v.q = "";
    search.clear();
    change(v, withConditions(v, keptConditions(v)));
    conditions.add.focus();
  };
  const clear = ghostButton("Clear all", { onclick: clearAll });
  const note = h("div", { class: "view-note" });
  const match = menuButton(settingButton("Match", "", { glyph: "list-filter" }), () => matchItems(v), { name: "Match" });
  const group = popoverButton(settingButton("Group", "", { glyph: "layers" }), () => groupPanel(v), { name: "Group" });
  const sort = popoverButton(settingButton("Sort", "", { glyph: "arrow-up-down" }), () => sortPanel(v), { name: "Sort", class: "view-sort-panel" });
  const labels = visiting(v.org) ? null : iconButton("tag", "Labels", { size: 32, ...labelsLink(v, () => refresh()) });
  const properties = menuButton(iconButton("list-checks", "Properties", { size: 32 }), () => propertyItems(v));
  const el = h("div", { class: "view-bar" }, h("div", { class: "view-bar-part" }, layout, conditions.chips, conditions.add, search.parts, clear),
    h("div", { class: "view-bar-part" }, note, match, group, sort, labels, properties));
  const showStanding = () => {
    el.hidden = isEmpty(v);
    clear.hidden = Boolean(v.epic) || !isUnmatched(v);
    if (v.epic) v.foot?.show();
  };
  const refresh = () => {
    const { filter, groupBy, sort: keys } = v.shown;
    showStanding();
    conditions.refresh();
    note.replaceChildren(...(changedParts(v.saved, v.shown).length ? [changeNote("Changed", ...editActions(v))] : []));
    match.hidden = filter.conditions.length + (v.q ? 1 : 0) < 2;
    showSetting(match, "Match", matchWords[filter.match]);
    showSetting(group, ...(v.shown.layout === "board" ? ["Lanes", groupWords(groupBy.slice(1))] : ["Group", groupWords(groupBy)]));
    showSetting(sort, "Sort", sortWords(keys, Boolean(v.epic)));
  };
  refresh();
  return { el, refresh, showStanding, clear: clearAll, openerOf: conditions.openerOf, focusCondition: (property) => conditions.openerOf(v.shown.filter.conditions.findIndex((c) => c.property === property)).focus() };
}

// searchPart is the search of v's bar, which finds the text of the issues' subject lines and descriptions as it is typed
// (a page that draws itself again says its text again, which asks for nothing). Its icon opens its field in its place, and
// the field stays while it holds words or the focus. Escape empties it. parts are both, and clear() empties the field and
// puts the icon back.
function searchPart(v) {
  let typing = 0;
  const field = searchField("Search issues", (words) => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      if (words === v.q) return;
      v.q = words;
      change(v, v.shown);
    }, 250);
  }, { maxlength: maxSearch, value: v.q, class: "view-search" });
  const input = field.querySelector("input");
  const open = iconButton("search", "Search issues", { size: 32, onclick: () => {
    show(true);
    input.focus();
  } });
  const show = (isOpen) => {
    open.hidden = isOpen;
    field.hidden = !isOpen;
  };
  const clear = () => {
    clearSearch(field);
    show(false);
  };
  field.addEventListener("focusout", (e) => { if (!field.contains(e.relatedTarget) && !input.value.trim()) show(false); });
  field.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    clear();
    open.focus();
  });
  show(Boolean(v.q));
  return { parts: [open, field], clear };
}

// matchWords are how many of the conditions an issue must meet, as Match says it, and matchItems its menu's items.
const matchWords = { all: "All", any: "Any" };
const matchItems = (v) => [["all", "All of the conditions"], ["any", "Any of the conditions"]].map(([match, words]) =>
  menuItem(words, { checked: v.shown.filter.match === match, onclick: () => change(v, { ...v.shown, filter: { ...v.shown.filter, match } }) }));

// groupPanel is Group's panel. On a table, it is what the issues group by and then by, how the groups draw, and whether
// empty groups show; on a board, the property of its columns, which it always has and which is none of laneProperties, and
// the property of its swim-lanes.
function groupPanel(v) {
  const board = v.shown.layout === "board";
  const offered = offeredProperties(v, groupProperties, v.shown.groupBy);
  const choices = (other) => [board && !other ? null : ["", "Nothing"], ...offered.filter((p) => p !== other && !(board && !other && laneProperties.includes(p))).map((p) => [p, propertyWords[p]])];
  const first = select(choices(""), { value: v.shown.groupBy[0] || "" });
  const second = select(choices(v.shown.groupBy[0]), { value: v.shown.groupBy[1] || "" });
  second.disabled = !first.value;
  const regroup = () => {
    const groupBy = [first.value, second.value].filter((p, n, all) => p && all.indexOf(p) === n && (n === 0 || all[0]));
    showChoices(second, choices(groupBy[0]), groupBy[1] || "");
    second.disabled = !groupBy.length;
    change(v, { ...v.shown, groupBy });
  };
  first.addEventListener("change", regroup);
  second.addEventListener("change", regroup);
  if (board) return [formField("Columns", first), formField("Lanes", second)];
  const empty = switchControl({ checked: v.shown.emptyGroupsShown, onchange: () => change(v, { ...v.shown, emptyGroupsShown: empty.checked }) });
  return [formField("Group by", first), formField("Then by", second),
    groupField("Draw groups as", segmentedControl("Draw groups as", [{ value: "grids", words: "Sections" }, { value: "tree", words: "One tree" }], v.shown.groupLayout, (groupLayout) => change(v, { ...v.shown, groupLayout }), { size: "s" })),
    option(empty, "Show empty groups")];
}

// sortPanel is Sort's panel: a row for each property the issues sort by, three at most, each from the largest
// (Descending) or the smallest (Ascending), and Add sort; newest first breaks every tie. In an epic, a note says what the
// issues' own order is while no sort hides it.
function sortPanel(v) {
  const rows = h("div", { class: "view-sort-rows" });
  const note = h("p", { class: "caption" });
  // The rows are drawn again, so the focus goes on from the row at n, to what control finds there, or to Add sort once
  // no row is there: what had it is gone, and what is open closes once the focus leaves it.
  const set = (sort, n, control) => {
    change(v, { ...v.shown, sort });
    draw();
    const at = rows.children[Math.min(n, sort.length)];
    (at.matches("button") ? at : at.querySelector(control)).focus();
  };
  const draw = () => {
    const sort = v.shown.sort;
    const used = sort.map((k) => k.replace(/^-/, ""));
    const offered = offeredProperties(v, sortProperties, used);
    note.textContent = v.epic && !sort.length ? "Drag an issue up or down to place it. The order is the epic's, the same for everyone. A sort hides it, and changes nothing in it."
      : "Newest first breaks every tie. Issues without the property come last, either way.";
    rows.replaceChildren(...sort.map((key, n) => {
      const property = used[n];
      const picker = select(offered.filter((p) => p === property || !used.includes(p)).map((p) => [p, propertyWords[p]]), { "aria-label": "Sort by", value: property,
        onchange: () => set(sort.map((k, m) => (m === n ? (k.startsWith("-") ? "-" : "") + picker.value : k)), n, "select") });
      return h("div", { class: "view-sort-row" }, selectBox(picker),
        segmentedControl("Order", [{ value: "-", words: "Descending" }, { value: "", words: "Ascending" }], key.startsWith("-") ? "-" : "",
          (way) => set(sort.map((k, m) => (m === n ? way + property : k)), n, '[aria-pressed="true"]'), { size: "s" }),
        iconButton("x", "Remove this sort", { onclick: () => set(sort.filter((k, m) => m !== n), n, ".icon-button") }));
    }), ghostButton("Add sort", { size: "xs", glyph: "plus", disabled: sort.length >= 3, onclick: () => set([...sort, "-" + ["priority", "updated", "created", "status", "estimate"].concat(offered).find((p) => !used.includes(p))], sort.length, "select") }));
  };
  draw();
  return [rows, note];
}

// propertyItems are Properties' items: what the table or a card shows of each issue, each checked while the view
// holds it, though a group's name may say it instead, but not what every issue has alike. The last one checked is locked, since a view that names none shows the default ones.
function propertyItems(v) {
  const offered = offeredProperties(v, shownProperties);
  const rows = offered.map((p) => menuItem(propertyWords[p], { checked: false, several: true, onclick: () => {
    change(v, { ...v.shown, properties: toggledProperty(v.shown.properties, p) });
    mark();
  } }));
  const mark = () => rows.forEach((row, i) => {
    const isShown = v.shown.properties.includes(offered[i]);
    showChecked(row, isShown);
    lockItem(row, isShown && v.shown.properties.length === 1 ? "A view shows at least one" : null);
  });
  mark();
  return [rows, v.shown.layout === "board" ? null : [menuDivider(), menuNote("Drag a column's header to move it, and its edge to resize it.")]];
}

// editActions are what can be done about a changed view: Save, for a viewer who may change it, Save as new view, and Reset,
// which shows it as saved. A visitor saves nothing. A phone's quick choice is no part of what is saved, and stays.
function editActions(v) {
  const reset = ghostButton("Reset", { size: "xs", onclick: () => go(viewAddress(v.path, v.issueKey)) });
  if (!me || visiting(v.org)) return [reset];
  const saveNew = ghostButton("Save as new view", { size: "xs", onclick: () => saveDialog(v) });
  const save = ghostButton("Save", { size: "xs", onclick: async () => {
    showBusy(save);
    try {
      await api("PATCH", "/orgs/" + v.org.slug + "/issue-views/" + encodeURIComponent(v.view.id), { definition: patchOf(v.saved, v.shown) },
        { "Content-Type": "application/merge-patch+json", "If-Match": v.viewTag });
      go(addressOf(v, v.shown, v.choiceID, v.shown), true);
    } catch (err) {
      v.error.fail(err);
      showReady(save);
    }
  } });
  return editsView(v) ? [save, saveNew, reset] : [saveNew, reset];
}

// saveDialog saves the view as the address shows it as a new view, by the name the viewer gives it, over what it will list:
// shared with the organization, for a viewer with issues.write on any of its repositories who leaves it ticked, or their own.
function saveDialog(v) {
  const name = textField({ size: "l", name: "name", required: true, maxlength: 100, value: v.view.builtIn ? "" : v.view.name + " (copy)", autocomplete: "off" });
  const sharing = holdsIssues(v.org, "issues.write");
  const shared = checkbox({ name: "shared", checked: sharing });
  const words = viewWords(v.shown, v.choices, { meID: me?.id, inEpic: Boolean(v.epic) });
  openDialog({ title: "Save as a new view", action: "Save view",
    body: [formField("Name", name), h("div", { class: "view-saved" }, icon("list-filter"), h("div", {}, h("p", { class: "view-saved-issues" }, words.issues), h("p", { class: "view-saved-layout" }, words.layout))), sharing ? option(shared, "Share it with everyone in " + v.org.name,
      "A shared view belongs to the organization: its members read it and pin it.") : null],
    submit: async () => {
      const view = await api("POST", "/orgs/" + v.org.slug + "/issue-views", { name: name.value.trim(), shared: sharing && shared.checked, definition: v.shown });
      go(viewHref(v.org, v, view.id));
    } });
}
