// The page of an organization's labels, and the dialog that makes one or changes it (pages/org/issues.js showIssues).

import { api } from "./api.js";
import { ask, openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { labelPill, labelTones } from "./issues.js";
import { conditionOf, filterParams } from "./issueviews.js";
import { base } from "./state.js";
import { ghostButton, link, primaryButton } from "./ui/actions.js";
import { emptyCard, failure } from "./ui/containers.js";
import { actionsCell, actionsColumn, cell, mutedCell, numberCell, table, tableBody, tableRow } from "./ui/data.js";
import { formField, groupField, textField } from "./ui/forms.js";
import { pill } from "./ui/status.js";
import { viewHref } from "./viewchange.js";

// A label's colour, by the names the label dialog offers.
const labelColors = { gray: "Gray", blue: "Blue", green: "Green", yellow: "Yellow", red: "Red" };

// showLabels lists the organization's labels by name, each with what it is for and how many issues carry it, which
// opens them; for a viewer with issues.manage, New label and each row's Edit and Delete, from the version shown, in
// dialogs.
export async function showLabels(org, main, can, head) {
  const path = "/orgs/" + org.slug + "/labels";
  const labels = (await api("GET", path)).labels;
  const manage = can("issues.manage");
  const error = failure();
  const refresh = () => showLabels(org, main, can, head);
  const remove = (l) => ask("Delete " + l.name + "?", l.issues ? "It comes off " + (l.issues === 1 ? "its issue." : "its " + l.issues + " issues.") : "No issue carries it.", "Delete",
    () => api("DELETE", path + "/" + l.id, undefined, { "If-Match": '"' + l.version + '"' }).then(refresh));
  const actions = head?.querySelector(".page-header-actions");
  if (actions) actions.replaceChildren(manage ? primaryButton("New label", { size: "m", glyph: "plus", onclick: () => labelDialog(path, null, refresh) }) : "");
  const row = (l) => tableRow([cell(labelPill(l)), mutedCell(l.description),
    numberCell(link(String(l.issues), base + viewHref(org, {}, "all").slice(1) + "?" + filterParams([conditionOf("labels", "is", [l.id])]), { "data-nav": "", title: l.issues === 1 ? "1 issue" : l.issues + " issues" })),
    manage ? actionsCell([ghostButton("Edit", { size: "xs", onclick: () => labelDialog(path, l, refresh) }),
      ghostButton("Delete", { size: "xs", onclick: () => remove(l) })]) : null]);
  main.replaceChildren(error.el, labels.length
    ? table("Labels", ["Label", "Description", { name: "Issues", number: true }, manage ? actionsColumn : null], tableBody(labels.map(row)), { fixed: true, class: "labels-table" })
    : emptyCard("circle-dot", "No labels yet",
      manage ? "A label tags issues to find them by. Make the first." : "Nobody has made a label yet.",
      manage ? primaryButton("New label", { size: "m", glyph: "plus", onclick: () => labelDialog(path, null, refresh) }) : null));
}

// labelDialog makes a label, or changes l from the version shown, in a dialog: its name, in lower case, its colour
// picked from Swatches that show the name as each colour's Pill, and its description; then refresh.
function labelDialog(path, l, refresh) {
  const name = textField({ name: "name", required: true, maxlength: 50, value: l ? l.name : "", autocomplete: "off" });
  const description = textField({ name: "description", maxlength: 200, value: l ? l.description : "" });
  const shownNames = [];
  const swatches = h("div", { class: "swatches" }, Object.keys(labelTones).map((c) => {
    const shownName = h("span", {}, name.value || "label");
    shownNames.push(shownName);
    const chosen = c === (l ? l.color : "blue");
    return h("label", { class: "swatch" + (chosen ? " is-chosen" : ""), title: labelColors[c] }, h("input", { type: "radio", name: "color", value: c, checked: chosen, "aria-label": labelColors[c] }), pill(shownName, { tone: labelTones[c], glyph: "check" }));
  }));
  swatches.addEventListener("change", () => {
    for (const s of swatches.children) s.classList.toggle("is-chosen", s.firstChild.checked);
  });
  name.addEventListener("input", () => {
    const at = name.selectionStart;
    name.value = name.value.toLowerCase();
    name.setSelectionRange(at, at);
    for (const shownName of shownNames) shownName.textContent = name.value || "label";
  });
  const body = () => ({ name: name.value, color: swatches.querySelector("input:checked").value, description: description.value });
  openDialog({ title: l ? "Edit label" : "New label", action: l ? "Save" : "Create label",
    body: [formField("Name", name, "Lower case; shown as a tag on the issue."),
      groupField("Colour", swatches, "Blue reads as a topic, green as done, yellow as a warning, red as a bug.", { role: "radiogroup" }),
      formField("Description", description, "Optional; shown on the Labels page and as the tag's tooltip.")],
    submit: () => (l ? api("PATCH", path + "/" + l.id, body(), { "Content-Type": "application/merge-patch+json", "If-Match": '"' + l.version + '"' })
      : api("POST", path, body())).then(refresh) });
}
