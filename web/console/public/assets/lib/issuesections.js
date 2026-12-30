// The sections of the side panel about an issue (Figma "Issue panel"): the branches that fix it, its relations and what
// happened to it, each a Side section on the panel's own ground. Its page has them as cards (lib/issue.js), its files are
// lib/issuefiles.js's in both, and an epic's issues lib/epic.js's.

import { branchPill } from "./branches.js";
import { copyBranchName } from "./code.js";
import { h } from "./dom.js";
import { plural, whenExactly } from "./format.js";
import { issueEvents, relateDialog, relationKinds, removeRelation } from "./issue.js";
import { closedStatuses, issueBranchHref, issuePath, issueStatusGlyph, linkOrigins, linkVerbs } from "./issues.js";
import { visiting } from "./organization.js";
import { base } from "./state.js";
import { issueBranchIcon } from "./statusicons.js";
import { subjectLine } from "./subjectline.js";
import { ghostButton, iconButton } from "./ui/actions.js";
import { sideLine, sideLines, sideNote, sideSection } from "./ui/containers.js";
import { pill } from "./ui/status.js";

// fixedBySection is Fixed by: the branches linked to page's issue, each its number, after its repository's slug where the
// issue is of another, and its name, which open its page, or the archived branch's, with its status as a request to merge, or
// that it is archived. A line's tooltip says what the link does and what made it. With none, it says how a member links one.
export function fixedBySection({ org, issue }, branches) {
  const line = (b) => sideLine(issueBranchIcon(b), h("code", {}, b.name), { key: (b.repository.id === issue.repository?.id ? "" : b.repository.slug) + "#" + b.number, href: issueBranchHref(org, b),
    title: b.repository.slug + " · " + linkVerbs[b.verb] + " · linked " + linkOrigins[b.linkOrigin] + ", " + whenExactly(b.linkedAt),
    more: copyBranchName(b.name), end: b.deleted ? pill("Archived", { glyph: "archive" }) : b.status ? branchPill(b.status) : null });
  return sideSection({ title: "Fixed by", meta: branches.length ? branches.length + (branches.length === 1 ? " branch" : " branches") : null }, branches.length ? sideLines(branches.map(line))
    : sideNote("No branch yet." + (visiting(org) ? "" : " Push one whose name holds " + issue.identifier.toLowerCase() + ".")));
}

// relationsSection is Relations: the issues that page's issue relates to, among those the viewer reads, each after how it
// relates, in red while it blocks this one, with its status, its key and its subject line, which open it. A viewer with
// issues.write adds one and takes one off; a reader sees no section while there is none. The panel follows the relations,
// which change with the issues they name, so no status here is read by itself.
export function relationsSection(page, relations) {
  const { org } = page, write = page.can("issues.write");
  if (!write && !relations.length) return null;
  const line = (r) => sideLine(issueStatusGlyph(r.issue.status), subjectLine(r.issue.title, "small"), { before: relationKinds[r.kind].word, danger: r.kind === "blocked_by" && !closedStatuses.includes(r.issue.status),
    key: r.issue.identifier, href: base + issuePath(org, r.issue).slice(1),
    more: write ? iconButton("x", "Remove the relation to " + r.issue.identifier, { title: "Remove", onclick: () => removeRelation(page, r) }) : null });
  return sideSection({ title: "Relations", meta: relations.length ? plural(relations.length, "issue") : null,
    action: write ? ghostButton("Add relation", { size: "xs", glyph: "plus", onclick: () => relateDialog(page) }) : null }, relations.length ? sideLines(relations.map(line)) : null);
}

// happenedSection is What happened: the events of issue, newest first.
export const happenedSection = (issue, events) => sideSection({ title: "What happened" }, issueEvents(issue, events));
