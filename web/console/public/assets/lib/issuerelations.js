// The relations of an issue to the organization's other issues that the viewer reads: on its page a row each (Figma "Issue",
// Relations), in the side panel a Side line each, and the dialog that adds one. Both follow the relations, which change with the
// issues they name, so no status here is read by itself.

import { api } from "./api.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { plural } from "./format.js";
import { issueSection, sectionNote } from "./issuesections.js";
import { closedStatuses, exampleOf, issuePath, issueStatuses, issueStatusGlyph, otherNumber } from "./issues.js";
import { relationKinds } from "./sentences/issueevents.js";
import { base } from "./state.js";
import { subjectLine } from "./subjectline.js";
import { ghostButton, iconButton, showBusy, showReady } from "./ui/actions.js";
import { sideLine, sideLines, sideSection } from "./ui/containers.js";
import { formField, select, textField } from "./ui/forms.js";

const relatedHref = (org, r) => base + issuePath(org, r.issue).slice(1);
// blocks is whether relation r holds its issue back: the other one blocks it, and is open.
const blocks = (r) => r.kind === "blocked_by" && !closedStatuses.includes(r.issue.status);
const issueCount = (relations) => (relations.length ? plural(relations.length, "issue") : null);

// removeButton takes relation r off page's issue at once, for a viewer with issues.write; attrs are its own.
function removeButton({ can, path, refresh, fail }, r, attrs) {
  if (!can("issues.write")) return null;
  const button = iconButton("x", "Remove the relation to " + r.issue.identifier, { title: "Remove", ...attrs, onclick: () => {
    showBusy(button);
    api("DELETE", path + "/relations/" + r.kind + "/" + r.issue.number).then(() => refresh()).catch((err) => { showReady(button); fail(err); });
  } });
  return button;
}

// relationsOnPage is Relations on the page of page's issue: each after how it relates, in danger's ink while it blocks this one,
// the other issue's status, its key, its subject line, which opens it, and the status in words. On a phone those stand under the
// subject line. A viewer with issues.write adds one and takes one off; a reader sees no section while there is none.
export function relationsOnPage(page, relations) {
  const { org } = page, isWriter = page.can("issues.write");
  if (!isWriter && !relations.length) return null;
  const row = (r) => h("li", { class: "issue-relation" + (blocks(r) ? " issue-relation-blocks" : "") }, h("span", { class: "issue-relation-kind" }, relationKinds[r.kind].word), " ",
    issueStatusGlyph(r.issue.status), " ", h("code", { class: "issue-relation-key" }, r.issue.identifier), " ",
    h("a", { class: "issue-relation-subject", href: relatedHref(org, r), "data-nav": "" }, subjectLine(r.issue.title)), " ",
    h("span", { class: "issue-relation-status" }, issueStatuses[r.issue.status].word), removeButton(page, r, { class: "issue-row-action" }));
  return issueSection({ title: "Relations", meta: issueCount(relations), action: isWriter ? ghostButton("Add a relation", { size: "s", glyph: "plus", onclick: () => relateDialog(page) }) : null },
    relations.length ? h("ul", { class: "issue-relations" }, relations.map(row))
      : sectionNote("No relation yet. A relation links another issue: one this one blocks, one that blocks it, one it duplicates, or one about the same thing."));
}

// relationsInPanel is the same in the side panel.
export function relationsInPanel(page, relations) {
  const isWriter = page.can("issues.write");
  if (!isWriter && !relations.length) return null;
  const line = (r) => sideLine(issueStatusGlyph(r.issue.status), subjectLine(r.issue.title, "small"), { before: relationKinds[r.kind].word, danger: blocks(r),
    key: r.issue.identifier, href: relatedHref(page.org, r), more: removeButton(page, r) });
  return sideSection({ title: "Relations", meta: issueCount(relations),
    action: isWriter ? ghostButton("Add relation", { size: "xs", glyph: "plus", onclick: () => relateDialog(page) }) : null }, relations.length ? sideLines(relations.map(line)) : null);
}

// relationChoices are the relations that relateDialog offers, in the words of the issue it relates.
const relationChoices = ["related", "blocks", "blocked_by", "duplicates", "duplicated_by"];

// relateDialog relates page's issue to another of the organization's issues: how it relates, then the other issue by its key
// and number. Duplicates makes it a duplicate of the other.
function relateDialog({ issue, path, refresh }) {
  const kind = select(relationChoices.map((k) => [k, relationKinds[k].word]), { name: "kind", size: "l" });
  const other = textField({ name: "other", size: "l", required: true, autocomplete: "off", autofocus: true });
  openDialog({ title: "Relate " + issue.identifier, action: "Relate",
    body: [formField("Relation", kind, "How " + issue.identifier + " relates to the other issue."),
      formField("Issue", other, "Its key and number, such as " + exampleOf(issue) + ". Two issues have one relation at most.")],
    submit: () => api("PUT", path + "/relations/" + kind.value + "/" + otherNumber(other.value, exampleOf(issue))).then(() => refresh()) });
}
