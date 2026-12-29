// How a view of issues changes under its reader (lib/viewbar.js): a change lives in the address (lib/issueviews.js) until
// Save keeps it in the view, Save as new view keeps it as a new one, or Reset drops it. The view's head (lib/viewhead.js)
// and its bar both change it, here, on the view that they share, v (issuesView).

import { holdsIssues, issuePath } from "./issues.js";
import { quickChoiceOf, withoutChoice } from "./sentences/issues.js";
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
// choiceOn is the quick choice of id that the definition shown makes of saved there, or null: a wide window has none, so its
// address names none, and a phone that opens it shows as a condition what it asks for.
const choiceOn = (saved, shown, id) => (phoneWidth.matches ? quickChoiceOf(saved.filter, shown.filter, id) : null);
// pickedChoice is the quick choice that the viewer made there, v's choiceID, or null, and unpicked the definition v shows
// without it: what they would keep of their changes, and what the counts over the list are of.
export const pickedChoice = (v) => choiceOn(v.saved, v.shown, v.choiceID);
export const unpicked = (v) => (phoneWidth.matches ? { ...v.shown, filter: withoutChoice(v.saved.filter, v.shown.filter, v.choiceID) } : v.shown);

// addressOf is the address of v with the definition shown and the quick choice of choiceID, as what the viewer changed of
// saved, and keepAddress writes v to the address. It holds the issue that v's side panel shows too.
export function addressOf(v, shown, choiceID = v.choiceID, saved = v.saved) {
  const params = changesOf(saved, shown, v.q);
  if (choiceOn(saved, shown, choiceID)) params.set("choice", choiceID);
  return viewAddress(v.path, v.issueKey, params);
}
export const keepAddress = (v, hash = "") => history.replaceState(history.state, "", base + addressOf(v, v.shown).slice(1) + hash);

// change shows v with the definition shown and the quick choice of choiceID, writing both to the address in place of the
// ones before. A choice that the filter no longer asks for is over.
export function change(v, shown, choiceID = v.choiceID) {
  v.error.el.hidden = true;
  v.choiceID = choiceOn(v.saved, shown, choiceID)?.id ?? null;
  v.shown = shown;
  keepAddress(v);
  v.head.refresh();
  v.bar.refresh();
  v.head.read();
  return v.body.show(shown, v.q);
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
