// The menu in which issues' labels are picked (Figma "Its labels, and a new one"): it finds the labels of the issues'
// repository by name, checks any of them, and makes one of a name that it has none of. New issue, an issue's page and its
// side panel, and the issues' table open it. Where labels are changed and deleted is a repository's settings
// (pages/repo/settings/labels.js).

import { api } from "./api.js";
import { h } from "./dom.js";
import { labelPill } from "./issues.js";
import { isNamed, labelsOf, labelsRepositoryID } from "./issueviews.js";
import { opens } from "./menu.js";
import { clearSearch, searchField } from "./ui/forms.js";
import { menuDivider, menuItem, menuNote, searchMenu, showChecked, showSaving } from "./ui/overlay.js";

// createLabel makes a gray label of name in the repository of ID repositoryID.
export const createLabel = (org, repositoryID, name) => api("POST", "/orgs/" + org.slug + "/labels", { repositoryID, name, color: "gray", description: "" });

// labelsMenu makes button open the menu, as menuOf answers it each time. offered answers the labels that it shows, checkedOf
// whether one is checked, or "mixed", and toggle checks it or no longer does. make makes and checks a label of the name
// typed, or is null for who may make none, and none is what the menu says in place of labels, where there can be none.
// onClose hears it close, with true where Escape did.
export function labelsMenu(button, menuOf, onClose) {
  button.setAttribute("aria-haspopup", "dialog");
  return opens(button, () => {
    const { offered, checkedOf, toggle, make, none } = menuOf();
    const rowOf = (l) => {
      const row = menuItem(labelPill(l), { role: "checkbox", checked: checkedOf(l), onclick: () => {
        toggle(l);
        showChecked(row, checkedOf(l));
      } });
      return row;
    };
    const rows = h("div", { role: "group", "aria-label": "Labels" });
    const makeTyped = async (name) => {
      try {
        await make(name);
        clearSearch(search);
        search.querySelector("input").focus();
      } catch (err) {
        rows.replaceChildren(menuNote(err.message));
      }
    };
    const draw = (typed) => rows.replaceChildren(...labelsFound(offered(), typed.trim(), { rowOf, make: make && makeTyped, none }));
    const search = searchField("Find a label", draw, { maxlength: 50 });
    draw("");
    return searchMenu("Labels", search, rows);
  }, { onClose });
}

// labelsFound are what the menu shows of labels for typed: a row for each whose name holds it, then the way to make one of
// that name, where there is none and the viewer may.
function labelsFound(labels, typed, { rowOf, make, none }) {
  if (none) return [menuNote(none)];
  if (!labels.length && !typed) return [menuNote("No labels yet." + (make ? " Type a name to make the first." : ""))];
  const found = labels.filter((l) => l.name.toLowerCase().includes(typed.toLowerCase())).map(rowOf);
  if (!typed || labels.some(isNamed(typed))) return found;
  if (typed.includes(",")) return [menuNote("A label’s name holds no comma.")];
  if (make) return [...found, ...(found.length ? [menuDivider()] : []), menuItem("New label “" + typed + "”", { glyph: "plus", keepsOpen: true, onclick: () => make(typed) })];
  return found.length ? found : [menuNote("No label is named “" + typed + "”.")];
}

// issueLabelsMenu makes button open the menu for issues of page, which holds org, can as issueCan answers it, and choices as
// issueChoices does. Issues of several repositories are offered the names that each of those has, and each then takes its
// own repository's label; a name that only some of them carry is mixed, and stays as each has it until it is picked. None is
// offered for an issue whose repository can't be told (labelsRepositoryID). Once it
// closes, save takes patchOf, which answers the patch of each issue, or null for one that stays as it is, while button shows
// what shown answers, given the labels then checked.
export function issueLabelsMenu(button, issues, { org, can, choices: { labels } }, save, shown) {
  const repositoryIDs = [...new Set(issues.map((i) => labelsRepositoryID(i, labels)))], [repositoryID] = repositoryIDs, picks = new Map();
  const offered = () => labelsOf(labels, repositoryID).filter((l) => repositoryIDs.every((id) => labelsOf(labels, id).some(isNamed(l.name))));
  const carriedBy = (l) => {
    const count = issues.filter((i) => i.labels.some(isNamed(l.name))).length;
    return count === issues.length || (count > 0 && "mixed");
  };
  const checkedOf = (l) => picks.get(l) ?? carriedBy(l);
  const mayMake = repositoryIDs.length === 1 && repositoryID && can("issues.write", { repository: { id: repositoryID } });
  const none = repositoryIDs.includes(undefined) ? "Only who reads its repository can pick its first label." : null;
  const onClose = (escaped) => {
    const named = (checked) => [...picks].filter(([l, picked]) => picked === checked && carriedBy(l) !== checked).map(([l]) => l);
    const added = named(true), removed = named(false), picked = offered().filter((l) => checkedOf(l) === true);
    picks.clear();
    if (escaped || !(added.length + removed.length)) return;
    const patchOf = (i) => labelsPatch(i.labels.map((l) => l.id), labelsOf(labels, labelsRepositoryID(i, labels)).filter((l) => added.some(isNamed(l.name))).map((l) => l.id),
      i.labels.filter((l) => removed.some(isNamed(l.name))).map((l) => l.id));
    showSaving(button, shown(picked), save(patchOf));
  };
  const make = mayMake ? async (name) => {
    const label = await createLabel(org, repositoryID, name);
    labels.push(label);
    picks.set(label, true);
  } : null;
  return labelsMenu(button, () => ({ offered, checkedOf, make, none, toggle: (l) => picks.set(l, checkedOf(l) !== true) }), onClose);
}

// labelsPatch is the patch that gives an issue with labelIDs those added and takes off those removed, null when it
// changes nothing.
export function labelsPatch(labelIDs, added, removed) {
  const changed = [...labelIDs.filter((id) => !removed.includes(id)), ...added.filter((id) => !labelIDs.includes(id))];
  return changed.length === labelIDs.length && changed.every((id) => labelIDs.includes(id)) ? null : { labelIDs: changed };
}
