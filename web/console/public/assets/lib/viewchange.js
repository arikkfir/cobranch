// How a view of issues changes under its reader (lib/viewbar.js): a change lives in the address (lib/issueviews.js) until
// Save keeps it in the view, Save as new view keeps it as a new one, or Reset drops it. The view's head (lib/viewhead.js)
// and its bar both change it, here, on the view that they share, v (issuesView).

import { filterIn, filterParams, showInAddress } from "./activityfilter.js";
import { holdsIssues, issuePath } from "./issues.js";
import { chosenFilter, offeredChoices, quickChoices } from "./sentences/issues.js";
import { alikeProperties, changesOf, viewAddress } from "./issueviews.js";
import { visiting } from "./organization.js";
import { base, me } from "./state.js";

// viewIcons are the icons of the built-in views, in the views menu and the island's; a saved view shows a pin once the
// viewer pinned it.
export const viewIcons = { all: "layers", board: "kanban", mine: "user", epics: "boxes" };
// viewHref is the path of a view on the organization's Issues, on a repository's tab, or on an epic's page.
export const viewHref = (org, { repository, epic }, id) => (epic ? issuePath(org, epic) : "/" + org.slug + (repository ? "/" + repository.slug : "") + "/issues") + (id === "all" ? "" : "/views/" + encodeURIComponent(id));

// phoneWidth is whether the window is as narrow as a phone's, where quick choices narrow a list (lib/sentences/issues.js).
// Paper isn't, however narrow.
export const phoneWidth = matchMedia("screen and (max-width: 767px)");
// besideWidth is whether the window has the room for the side panel beside a view, which it then narrows, rather than over it
// (pages/org/issues.css).
export const besideWidth = matchMedia("screen and (min-width: 1101px)");
// offeredOn are the quick choices that the definition shown leaves to make in a view saved as saved, for someone who works
// in the organization: none where they could only widen the list.
export const offeredOn = (v, shown = v.shown, saved = v.saved) => (me && !visiting(v.org) && chosenFilter(shown.filter, quickChoices[0]) ? offeredChoices(saved.filter) : []);
// pickedChoice is the quick choice that the viewer made on a phone, of v's choiceID, or null. It is no part of the definition
// that v shows, which the counts over the list are of and which Save keeps, and listedDefinition is that with it: what the
// list asks for.
export const pickedChoice = (v, shown = v.shown, choiceID = v.choiceID, saved = v.saved) => (phoneWidth.matches && offeredOn(v, shown, saved).find(({ id }) => id === choiceID)) || null;
export function listedDefinition(v) {
  const picked = pickedChoice(v);
  return picked ? { ...v.shown, filter: chosenFilter(v.shown.filter, picked) } : v.shown;
}
// widen makes a condition of the quick choice of v, which its address names, once the window is a wide one, which has no
// choices, and writes the address so, since a link copied there is to say what the viewer sees. Paper is as wide, and
// leaves the choice for the phone that prints.
export function widen(v) {
  if (v.choiceID === null || phoneWidth.matches || matchMedia("print").matches) return;
  const picked = offeredOn(v).find(({ id }) => id === v.choiceID);
  if (picked) v.shown = { ...v.shown, filter: chosenFilter(v.shown.filter, picked) };
  v.choiceID = null;
  keepAddress(v, location.hash);
}

// addressOf is the address of v with the definition shown and the quick choice of choiceID, as what the viewer changed of
// saved, and keepAddress writes v to the address. It holds the issue that v's side panel shows too, and the filter of the
// activity in view: that issue's, or on an epic's page the epic's.
export function addressOf(v, shown, choiceID = v.choiceID, saved = v.saved) {
  const params = changesOf(saved, shown, v.q);
  if (pickedChoice(v, shown, choiceID, saved)) params.set("choice", choiceID);
  if (v.issueKey || v.epic) filterParams(filterIn(location.search)).forEach(([name, value]) => params.set(name, value));
  return viewAddress(v.path, v.issueKey, params);
}
export const keepAddress = (v, hash = "") => history.replaceState(history.state, "", base + addressOf(v, v.shown).slice(1) + hash);

// showIssueKey has the address of v name the issue of issueKey, which its side panel shows, or none. On an epic's page the panel
// takes the place of the epic's activity, whose filter, epicActivityFilter, waits for it to close.
export function showIssueKey(v, issueKey) {
  if (v.epic && Boolean(v.issueKey) !== Boolean(issueKey)) {
    const epicActivityFilter = v.epicActivityFilter;
    v.epicActivityFilter = filterIn(location.search);
    showInAddress(issueKey ? { types: null, authors: [] } : epicActivityFilter);
  }
  v.issueKey = issueKey;
  keepAddress(v, location.hash);
}

// change shows v with the definition shown and the quick choice of choiceID, writing both to the address in place of the
// ones before. A choice that can't narrow what shows is over.
export function change(v, shown, choiceID = v.choiceID) {
  v.error.el.hidden = true;
  v.choiceID = pickedChoice(v, shown, choiceID)?.id ?? null;
  v.shown = shown;
  keepAddress(v);
  v.head.refresh();
  v.bar.refresh();
  v.head.read();
  return v.body.show(listedDefinition(v), v.q);
}

// withConditions is the definition v shows with the filter's conditions in place of its own.
export const withConditions = (v, conditions) => ({ ...v.shown, filter: { ...v.shown.filter, conditions } });

// offeredProperties are those of properties that a menu offers: without those every issue of the list has alike, unless the
// view uses one, in used.
export const offeredProperties = (v, properties, used = []) => properties.filter((p) => !alikeProperties(v).includes(p) || used.includes(p));

// editsView is whether the viewer may change v's view and delete it: a personal view is its owner's alone, a shared one
// takes issues.write on any repository for its owner and issues.manage at the organization for anyone else, and nobody
// changes a built-in view.
export function editsView(v) {
  const { view } = v;
  if (view.builtIn || !me || visiting(v.org)) return false;
  if (!view.shared) return view.owner?.id === me.id;
  return view.owner?.id === me.id ? holdsIssues(v.org, "issues.write") : v.orgCan("issues.manage");
}
