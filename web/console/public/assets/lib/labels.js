// Labels (Figma "What Labels shows"): a dialog over a page of issues that lists the organization's labels. Each opens its
// issues, and whoever holds issues.manage adds, changes and deletes them there. A list, a board, an epic and a
// repository's Issues tab each open it over themselves; its own address, /<org>/issues/labels, opens it over the list
// (pages/org/issues.js).

import { api } from "./api.js";
import { ask, dialogLink, openDialog, showDialog } from "./dialog.js";
import { h } from "./dom.js";
import { plural } from "./format.js";
import { labelPill, labelTones } from "./issues.js";
import { conditionOf, filterParams } from "./issueviews.js";
import { replaceKeeping } from "./keepstate.js";
import { opening } from "./sentences/words.js";
import { base } from "./state.js";
import { primaryButton, showBusy, showReady } from "./ui/actions.js";
import { formField, groupField, pickedSwatch, showHelp, swatches, textField } from "./ui/forms.js";
import { dialog, dialogAdd, dialogAddName, dialogRow, dialogRows, menuDivider, menuItem, moreButton } from "./ui/overlay.js";
import { viewHref } from "./viewchange.js";

// colorWords are the names of a label's colours, and what a label of each reads as.
const colorWords = { gray: ["Gray", "Gray reads as a name and no more."], blue: ["Blue", "Blue reads as a topic."], green: ["Green", "Green reads as done."],
  yellow: ["Yellow", "Yellow reads as a warning."], red: ["Red", "Red reads as a bug."] };

// colorSwatches are the Swatches of a label's colours, of which color is picked.
const colorSwatches = (color, attrs) => swatches("color", Object.entries(colorWords).map(([value, [name]]) => [value, name, labelTones[value]]), color, attrs);

// labelsLink are the attributes of a link to the labels on page, which holds org, can as issueCan answers it, and choices
// as issueChoices does: pressed, it opens them over the page, and its address is for another tab. changed hears each change
// that the viewer makes there, which choices then has.
export const labelsLink = (page, changed) => dialogLink(base + page.org.slug + "/issues/labels", () => openLabels(page, changed));

// readCount numbers the reads of an organization's labels as they begin, and shownRead is the last of them to be shown:
// the answer of one that began before it is older, and shows no more.
let readCount = 0, shownRead = 0;

// openLabels opens the dialog over page (labelsLink), with the labels that its choices hold, then as they are now.
export function openLabels({ org, can, choices }, changed = () => {}) {
  const path = "/orgs/" + org.slug + "/labels", isManager = can("issues.manage", null), { labels } = choices; // of the organization, not of an issue
  const words = h("p", {}), rows = dialogRows("Labels", []);
  const draw = () => {
    words.replaceChildren(labelsSaid(labels.length, isManager));
    rows.hidden = !labels.length;
    replaceKeeping(rows, labels.map(rowOf));
  };
  const read = async () => {
    const n = ++readCount, now = await api("GET", path);
    if (n < shownRead) return;
    shownRead = n;
    labels.splice(0, labels.length, ...now.labels);
    draw();
  };
  const change = async (method, l, body) => {
    await api(method, path + "/" + l.id, body, { "If-Match": '"' + l.version + '"', ...(body ? { "Content-Type": "application/merge-patch+json" } : {}) });
    await read();
    changed();
  };
  const adding = isManager ? addingRow(async (label) => {
    const { id } = await api("POST", path, label);
    await read();
    rows.children[labels.findIndex((l) => l.id === id)]?.scrollIntoView({ block: "nearest" });
    changed();
  }, (err) => (err ? refusal.fail(err) : refusal.el.hidden = true)) : null;
  // returnTo gives the focus to the More button of l, or of the label that took its place, once a dialog over this one
  // closes: the rows were drawn again meanwhile.
  const returnTo = (l, at) => (rows.children[labels.findIndex(({ id }) => id === l.id)] ?? rows.children[Math.min(at, labels.length - 1)] ?? adding).querySelector("button, input").focus();
  const rowOf = (l, at) => dialogRow({ key: l.id, tag: labelPill(l), words: l.description, aside: plural(l.issues ?? 0, "issue"),
    href: base + viewHref(org, {}, "all").slice(1) + "?" + filterParams([conditionOf("labels", "is", [l.id])]), onclick: (e) => { if (!e.metaKey && !e.ctrlKey) el.close(); },
    more: isManager ? moreButton("More for " + l.name, () => [
      menuItem("Edit", { glyph: "pencil", onclick: () => editLabel(l, (body) => change("PATCH", l, body)).addEventListener("close", () => returnTo(l, at)) }), menuDivider(),
      menuItem("Delete", { glyph: "x", danger: true, onclick: () => ask("Delete " + l.name + "?", comesOff(l.issues), "Delete", () => change("DELETE", l)).then(() => returnTo(l, at)) })]) : null });
  const { el, refusal } = dialog({ title: "Labels of " + org.name, body: [words, rows], foot: adding });
  draw();
  showDialog(el);
  read().catch(refusal.fail);
  return el;
}

// labelsSaid is what the dialog says over count labels, or in their place, to whom may make one or not.
function labelsSaid(count, isManager) {
  if (!count) return isManager ? "No labels yet. A label tags issues to find them by: make the first." : "Nobody has made a label yet.";
  return opening(count, "label") + ", shared by every repository. Click " + (count === 1 ? "it" : "one") + " to see its issues.";
}

// comesOff says what deleting a label that issueCount issues carry does to them.
const comesOff = (issueCount) => (issueCount ? "It comes off " + (issueCount === 1 ? "its issue." : "its " + plural(issueCount, "issue") + ".") : "No issue carries it.");

// inOwnWords is what the server said against a label, err, as the dialogs say it.
const inOwnWords = (err) => (err.code === "label.taken" ? new Error("There is a label of that name already.") : err);

// nameTyped has control, in which a label's name is typed, hold it in lower case, as labels are.
function nameTyped(control) {
  control.addEventListener("input", () => {
    const at = control.selectionStart;
    control.value = control.value.toLowerCase();
    control.setSelectionRange(at, at);
  });
  return control;
}

// addingRow is the row at the dialog's foot in which a label is made: add makes it, and says hears why it wasn't, or null
// once another try begins. What was typed stays until it is made.
function addingRow(add, says) {
  const name = nameTyped(dialogAddName({ placeholder: "New label", "aria-label": "Name of a new label", maxlength: 50 }));
  const colors = colorSwatches("blue", { role: "radiogroup", "aria-label": "Its colour" }), button = primaryButton("Add label", { size: "l", type: "submit" });
  return dialogAdd({ name, onsubmit: async (e) => {
    e.preventDefault();
    if (button.disabled) return;
    says(null);
    showBusy(button);
    try {
      if (!name.value.trim()) throw new Error("Write the name of the label.");
      await add({ name: name.value.trim(), color: pickedSwatch(colors), description: "" });
      name.value = "";
    } catch (err) {
      says(inOwnWords(err));
    } finally {
      showReady(button);
      name.focus();
    }
  } }, colors, button);
}

// editLabel opens a dialog over the labels' that changes l with save: its name, its colour and its description.
function editLabel(l, save) {
  const name = nameTyped(textField({ size: "l", name: "name", required: true, maxlength: 50, value: l.name, autocomplete: "off" }));
  const description = textField({ size: "l", name: "description", maxlength: 200, value: l.description });
  const colors = colorSwatches(l.color), color = groupField("Colour", colors, colorWords[l.color][1], { role: "radiogroup" });
  colors.addEventListener("change", () => showHelp(color, colorWords[pickedSwatch(colors)][1]));
  return openDialog({ title: "Edit label", action: "Save", body: [formField("Name", name, "Lower case. It shows as a tag on the issue."), color,
    formField("Description", description, "It shows here, and when somebody points at the tag.")],
  submit: () => save({ name: name.value, color: pickedSwatch(colors), description: description.value }).catch((err) => { throw inOwnWords(err); }) });
}
