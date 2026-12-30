// Settings · Reviewers of an organization (Figma "Settings", Reviewers): the agents that review its pushes without being
// asked, each with the pushes it reviews, what it is told and whether a merge waits for it. Whoever manages the organization
// adds, changes and deletes one.

import { api } from "../../../lib/api.js";
import { openDialog } from "../../../lib/dialog.js";
import { h } from "../../../lib/dom.js";
import { drawAgain, followLists, readTagged } from "../../../lib/live.js";
import { principalParts } from "../../../lib/principal.js";
import { patternText, reviewerBody } from "../../../lib/reviewerdata.js";
import { filteredList } from "../../../lib/rowsearch.js";
import { goneWords, reviewerLine } from "../../../lib/sentences/reviewers.js";
import { primaryButton } from "../../../lib/ui/actions.js";
import { failure, listRow, rowAside, settingsCard, statusSentence } from "../../../lib/ui/containers.js";
import { checkbox, fieldRow, formField, option, select, textArea, textField } from "../../../lib/ui/forms.js";
import { menuItem, moreButton } from "../../../lib/ui/overlay.js";
import { statusWord } from "../../../lib/ui/status.js";

export const tab = { label: "Reviewers", order: 60, glyph: "eye" };
export const view = "organization.settings";
export default ({ org, main, can }) => showReviewers(org, main, can);

// showReviewers draws the page from the reviewers, which it follows while it shows, and again once they change, here or
// elsewhere.
async function showReviewers(org, main, can) {
  const path = "/orgs/" + org.slug + "/reviewers", manages = can("org.manage"), seesAll = can("repo.read");
  const error = failure(), refresh = () => showReviewers(org, main, can);
  const list = await readTagged(path), { reviewers } = list.data;
  const edit = (r) => editReviewer(org, path, r, refresh).catch(error.fail);
  const rows = reviewers.map((r) => reviewerRow(org, r, { manages, seesAll }, () => edit(r), () => remove(path, r, seesAll, refresh)));
  const { listing, search } = filteredList(rows, "Filter reviewers", "No reviewer matches.", "Look for another agent, a repository or what it is told.");
  main.replaceChildren(error.el, settingsCard({ title: "Reviewers", about: "Agents that review a push without being asked, in every repository or the ones you name.",
    actions: [search, manages ? primaryButton("Add a reviewer", { size: "l", glyph: "plus", onclick: () => edit(null) }) : null],
    foot: "A repository adds its own reviewers in cobranch.yaml. They are listed in its settings." },
  ...(rows.length ? listing : [statusSentence("neutral", "eye", "No reviewers yet.", "Nothing reviews a push by itself until " + (manages ? "you add one here" : "somebody adds one here") + ", or a repository does in its cobranch.yaml.")])));
  const still = () => error.el.isConnected;
  followLists([[path, list.tag]], still, () => drawAgain(refresh, still));
}

// reviewerRow is a reviewer: its agent, over the pushes it reviews and what it is told, and whether a merge waits for it. One
// whose patterns take no repository today says so to a viewer who reads every repository of the organization (seesAll).
function reviewerRow(org, r, { manages, seesAll }, change, remove) {
  const { avatar, name } = principalParts(r.agent, { agent: true, org, size: 32 }), line = reviewerLine(r, seesAll);
  return listRow({ lead: avatar, title: name, meta: line, wrapped: true, "data-filter": [r.agent.displayName, r.agent.username, line, ...r.takes, r.instructions].filter(Boolean).join(" ").toLowerCase() },
    seesAll && !r.takes.length ? statusWord("warning", "triangle-alert", "Nothing to review") : null,
    r.required ? statusWord("warning", null, "Required") : rowAside("Optional"),
    manages ? moreButton("More for the reviewer " + r.agent.displayName, () => [menuItem("Change it", { glyph: "pencil", onclick: change }), menuItem("Delete it", { glyph: "trash-2", danger: true, onclick: remove })]) : null);
}

// remove asks before it deletes reviewer r, at the version that the page shows.
const remove = (path, r, seesAll, refresh) => openDialog({ title: "Delete this reviewer?", action: "Delete", danger: true, body: h("p", {}, goneWords(r, seesAll)),
  submit: () => api("DELETE", path + "/" + r.id, undefined, { "If-Match": '"' + r.version + '"' }).then(refresh) });

// editReviewer asks who reviews, one of the organization's own agents, which pushes, by patterns, what it is told and whether a
// merge waits for it, and adds a reviewer, or changes r from the version that the page shows.
async function editReviewer(org, path, r, refresh) {
  const agents = (await api("GET", "/orgs/" + org.slug + "/agents")).agents.filter((a) => !a.repositoryID && !a.retiredAt);
  const agent = select(agents.map((a) => [a.username, a.name]), { name: "agent", size: "l", required: true, value: r?.agent.username });
  const list = (name, value, placeholder) => textArea({ name, value, placeholder, size: "l", code: true, rows: 2, spellcheck: false });
  const repositories = list("repositories", patternText(r?.repositories), "Every repository"), branches = list("branches", patternText(r?.branches), "Every branch"), paths = list("paths", patternText(r?.paths), "Every file");
  const instructions = textArea({ name: "instructions", size: "l", value: r?.instructions, maxlength: 20000, rows: 3, placeholder: "What to look for" });
  const include = list("include", (r?.include ?? []).join("\n"), "docs/review.md");
  const maxDiffLines = textField({ name: "maxDiffLines", type: "number", size: "l", min: 1, max: 20000, placeholder: "5000", value: r ? r.maxDiffLines : null });
  const required = checkbox({ name: "required", checked: !!r?.required });
  const send = () => {
    const body = reviewerBody({ agent: agent.value, required: required.checked, repositories: repositories.value, branches: branches.value, paths: paths.value, instructions: instructions.value, include: include.value, maxDiffLines: maxDiffLines.value }, !!r);
    return r ? api("PATCH", path + "/" + r.id, body, { "If-Match": '"' + r.version + '"', "Content-Type": "application/merge-patch+json" }) : api("POST", path, body);
  };
  openDialog({ title: r ? "Change this reviewer" : "Add a reviewer", action: r ? "Save" : "Add reviewer", submit: () => send().then(refresh), body: [
    formField("Agent", agent, "Its model, instructions and secrets are its own."),
    fieldRow([formField("Repositories", repositories), formField("Branches", branches)]),
    formField("Paths", paths, "One a line. * matches within a name, ** across slashes, and a line that starts with ! leaves out what it matches. An empty one takes everything."),
    formField("Instructions", instructions, "Added to the agent’s own instructions for these reviews, in Markdown."),
    fieldRow([formField("Also reads", include), formField("Most lines of a change", maxDiffLines)], "It reads the files from each repository’s main, one a line. Of a larger change, it says so and leaves it."),
    option(required, "A merge waits for its review", "Its approval counts like a person’s.")] });
}
