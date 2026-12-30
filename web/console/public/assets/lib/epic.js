// What an epic's page and the side panel beside a view of issues show over an epic's issues (Figma "Epic" and "Issue
// panel"): how many are delivered, and Add issue; and the panel's list of them, which reads and follows them as a view of
// issues does (lib/issuegroups.js), a page at a time. The page shows them in such a view (lib/viewbar.js).

import { api } from "./api.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { plural } from "./format.js";
import { changeIssue, createGroups, leafOf, placeLeaves, showGroups, stopGroups } from "./issuegroups.js";
import { agentMark, exampleOf, holdsIssues, issuePath, issueStatusGlyph, otherNumber, progressMeter, progressWords } from "./issues.js";
import { newIssueLink } from "./newissue.js";
import { base } from "./state.js";
import { subjectLine } from "./subjectline.js";
import { ghostButton } from "./ui/actions.js";
import { sectionHeader, sideHeader, sideLine, sideLines, sideNote, sideSection } from "./ui/containers.js";
import { selectedRowClass } from "./ui/data.js";
import { formField, textField } from "./ui/forms.js";
import { menuButton, menuItem } from "./ui/overlay.js";

// everyIssue is the definition of the list of an epic's issues: every one, in the epic's own order.
const everyIssue = { filter: { match: "all", conditions: [] }, groupBy: [], sort: [], properties: ["identifier"] };

// issueLine is an issue of org's as a Side line: its status's icon, then its key and its subject line, which open it, and
// where its agent stands, if one works on it.
export const issueLine = (org, i) => sideLine(issueStatusGlyph(i.status), subjectLine(i.title, "small"), { key: i.identifier, href: base + issuePath(org, i).slice(1), end: agentMark(i),
  "data-number": String(i.number) });

// epicHead is what stands over an epic's issues, those of page's issue: their heading, how many are delivered, or words
// for an epic whose issues have no progress, Add issue for a viewer with issues.write on any repository, and the meter of
// the progress. An epic whose every issue is Canceled or Duplicate has none. kind is the header it draws: section, or side
// for a Side section's.
export function epicHead(page, kind, words = null) {
  const { progress } = page.issue;
  const meta = progress ? progressWords(progress) + " delivered" : words;
  const action = holdsIssues(page.org, "issues.write") ? addIssueButton(page) : null;
  return [kind === "section" ? sectionHeader("Issues", meta, action) : sideHeader({ title: "Issues", meta, action }),
    ...(progress ? [progressMeter(progress, null, { class: "epic-meter" })] : [])];
}

// epicIssues is the Issues section of page's issue, an epic (lib/issue.js issueContext), in the side panel, scroller, which
// scrolls it: its issues as Side lines, in the epic's order. show(page) draws the epic's progress as page has it, and
// answers once the issues show, the first time it is called; the section follows them from then on, until stop() or the
// Console draws another page.
export function epicIssues({ org, can, choices, issue: { number } }, scroller) {
  const head = h("div", {});
  const t = createGroups({ org, can, choices, epic: { number }, fail: (err) => page.fail(err), scroller, followKind: "epic", root: h("div", { class: "epic-issues" }), box: () => sideLines([]),
    itemOf: (_, i) => issueLine(org, i), selectedClass: selectedRowClass, sync: (_, first) => sync(first) });
  const el = sideSection({}, head, t.root);
  let page = null;

  // sync draws the section as the count of its issues says, keeping those it shows already.
  async function sync(first = false) {
    const { count } = t.answer;
    const wanted = new Map();
    const box = count ? leafOf(t, wanted, [], count).box : null;
    if (!box) t.root.replaceChildren(sideNote(holdsIssues(org, "issues.write") ? "No issue yet. The epic takes its status from those it gets." : "No issue yet."));
    else if (!t.root.contains(box)) t.root.replaceChildren(box);
    drawHead();
    await placeLeaves(t, wanted, first);
  }

  const drawHead = () => head.replaceChildren(...epicHead(page, "side", t.answer.count ? plural(t.answer.count, "issue") : null));

  return { el, number, stop: () => stopGroups(t), show: async (now) => {
    page = now;
    if (t.answer) drawHead(); else await showGroups(t, everyIssue, "");
  } };
}

// addIssueButton is Add issue, which opens a menu: a new issue in the epic of page, or one that exists.
const addIssueButton = (page) => menuButton(ghostButton("Add issue", { size: "xs", glyph: "plus" }), () => [
  menuItem("New issue", { glyph: "plus", ...newIssueLink(page, { epicNumber: page.issue.number }) }),
  menuItem("Existing issue", { glyph: "circle-dot", onclick: () => addIssueDialog(page) })], { align: "end" });

// addIssueDialog puts an issue that exists in the epic of page, asking for it by its key and number, from the version
// it has then.
function addIssueDialog({ org, issue: epic, refresh }) {
  const named = textField({ name: "issue", required: true, autocomplete: "off" });
  openDialog({ title: "Add an issue to " + epic.identifier, action: "Add issue",
    body: [formField("Issue", named, "Its key and number, such as " + exampleOf(epic) + ". An issue in another epic moves to this one.")],
    submit: async () => {
      const issue = await api("GET", "/orgs/" + org.slug + "/issues/" + otherNumber(named.value, exampleOf(epic)));
      await changeIssue({ org }, issue, { epicNumber: epic.number });
      refresh();
    } });
}
