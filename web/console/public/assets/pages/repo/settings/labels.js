// Settings · Labels of a repository (Figma "Settings", Labels): what its issues are tagged with. A label leads to its issues.
// Whoever writes issues here adds one, and whoever manages them changes and deletes them.

import { api } from "../../../lib/api.js";
import { ask, openDialog } from "../../../lib/dialog.js";
import { plural } from "../../../lib/format.js";
import { labelPill, labelTones } from "../../../lib/issues.js";
import { conditionOf, filterParams } from "../../../lib/issueviews.js";
import { readTagged } from "../../../lib/live.js";
import { render } from "../../../lib/router.js";
import { filteredList } from "../../../lib/rowsearch.js";
import { base } from "../../../lib/state.js";
import { primaryButton } from "../../../lib/ui/actions.js";
import { listRow, rowAside, settingsCard, statusSentence } from "../../../lib/ui/containers.js";
import { formField, groupField, pickedSwatch, showHelp, swatches, textField } from "../../../lib/ui/forms.js";
import { menuDivider, menuItem, moreButton } from "../../../lib/ui/overlay.js";
import { viewHref } from "../../../lib/viewchange.js";

export const tab = { label: "Labels", order: 38, glyph: "tag" };
export const allowed = (can) => can("issues.read");

export default async ({ org, repo, can, follow }) => {
  const path = "/orgs/" + org.slug + "/labels", listPath = path + "?repository=" + repo.id, { data: { labels }, tag } = await readTagged(listPath);
  follow(listPath, tag);
  const change = (method, l, body) => api(method, path + "/" + l.id, body, { "If-Match": '"' + l.version + '"', ...(body ? { "Content-Type": "application/merge-patch+json" } : {}) }).then(render);
  const rows = labels.map((l) => labelRow(l, base + viewHref(org, { repository: repo }, "all").slice(1) + "?" + filterParams([conditionOf("labels", "is", [l.name.toLowerCase()])]),
    can("issues.manage") ? moreButton("More for " + l.name, () => [menuItem("Edit", { glyph: "pencil", onclick: () => editLabel(l, (body) => change("PATCH", l, body)) }), menuDivider(),
      menuItem("Delete", { glyph: "trash-2", danger: true, onclick: () => ask("Delete " + l.name + "?", comesOff(l.issues), "Delete", () => change("DELETE", l)) })]) : null));
  const { listing, search } = filteredList(rows, "Filter labels", "No label matches.", "Look for another name, or what it is for.");
  const add = can("issues.write") ? primaryButton("New label", { size: "l", glyph: "plus", onclick: () => editLabel(null, (body) => api("POST", path, { ...body, repositoryID: repo.id }).then(render)) }) : null;
  return [settingsCard({ title: "Labels", about: "What this repository’s issues are tagged with.", actions: [search, add] },
    ...(labels.length ? listing : [statusSentence("neutral", "tag", "No labels yet.", "A label tags issues, to find them by.")]))];
};

// labelRow is a label: what it is for, how many issues carry it, which href leads to, and more, the button of what can be
// done with it.
const labelRow = (l, href, more) => listRow({ title: labelPill(l), href, meta: l.description, wrapped: true, "data-filter": (l.name + " " + l.description).toLowerCase() },
  rowAside(plural(l.issues ?? 0, "issue")), more);

// comesOff says what deleting a label that issueCount issues carry does to them.
const comesOff = (issueCount) => (issueCount ? "It comes off " + (issueCount === 1 ? "its issue." : "its " + plural(issueCount, "issue") + ".") : "No issue carries it.");

// colorWord is the name of a label's colour.
const colorWord = (color) => color.charAt(0).toUpperCase() + color.slice(1);

// editLabel opens the dialog that changes the label l with save, or makes one without l: its name, its colour and its
// description.
function editLabel(l, save) {
  const name = textField({ size: "l", name: "name", required: true, maxlength: 50, value: l?.name, autocomplete: "off" });
  const description = textField({ size: "l", name: "description", maxlength: 200, value: l?.description });
  const colors = swatches("color", Object.entries(labelTones).map(([color, tone]) => [color, colorWord(color), tone]), l?.color ?? "gray");
  const color = groupField("Colour", colors, colorWord(l?.color ?? "gray"), { role: "radiogroup" });
  colors.addEventListener("change", () => showHelp(color, colorWord(pickedSwatch(colors))));
  openDialog({ title: l ? "Edit label" : "New label", action: l ? "Save" : "Add label", body: [formField("Name", name, "It shows as a tag on the issue."), color,
    formField("Description", description, "It shows in these settings, and when somebody points at the tag.")],
  submit: () => save({ name: name.value.trim(), color: pickedSwatch(colors), description: description.value.trim() })
    .catch((err) => { throw err.code === "label.taken" ? new Error("There is a label of that name already.") : err; }) });
}
