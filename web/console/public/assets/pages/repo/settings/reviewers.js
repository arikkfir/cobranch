// Settings · Reviewers of a repository (Figma "Settings", Reviewers): the agents that review its pushes without being asked,
// the organization's and then those of main's /cobranch.yaml, each with what it reviews, what it is told and a link to where
// it is set, which is where it changes.

import { h } from "../../../lib/dom.js";
import { readTagged } from "../../../lib/live.js";
import { principalParts } from "../../../lib/principal.js";
import { filteredList } from "../../../lib/rowsearch.js";
import { reviewerHereLine } from "../../../lib/sentences/reviewers.js";
import { base } from "../../../lib/state.js";
import { link } from "../../../lib/ui/actions.js";
import { listRow, rowAside, settingsCard, statusSentence } from "../../../lib/ui/containers.js";
import { statusWord } from "../../../lib/ui/status.js";

export const tab = { label: "Reviewers", order: 37, glyph: "eye" };

export default async ({ org, path, root, follow }) => {
  const listPath = path + "/reviewers", { data: { reviewers }, tag } = await readTagged(listPath);
  follow(listPath, tag);
  const { listing, search } = filteredList(reviewers.map((r) => reviewerRow(org, root, r)), "Filter reviewers", "No reviewer matches.", "Look for another agent, or what it is told.");
  return [settingsCard({ title: "Reviewers", about: "Who reviews each push to a branch here, by themselves.", actions: [search],
    foot: [org.name + "’s reviewers change in ", link("its settings", reviewersHref(org), { "data-nav": "" }), ", and this repository’s own under ", h("code", {}, "reviewers"), " in cobranch.yaml on main."] },
  ...(reviewers.length ? listing : [statusSentence("neutral", "eye", "No reviewers yet.", "Nothing reviews a push here by itself. " + org.name + " adds one for every repository, and cobranch.yaml one for this repository alone.")]))];
};

const reviewersHref = (org) => base + org.slug + "/settings/reviewers";

// reviewerRow is a reviewer: its agent, over the pushes it reviews, what it is told and where that is set, and whether a merge
// waits for it. A line of the file may name an agent that there isn't, which reviews nothing.
function reviewerRow(org, root, r) {
  const { avatar, name } = r.agent ? principalParts(r.agent, { agent: true, org, size: 32 }) : { name: r.agentName };
  const line = r.agent ? reviewerHereLine(r) : "No agent of the repository or of " + org.name + " has this name, so nothing reviews for it";
  const setIn = r.level === "organization" ? link(org.name, reviewersHref(org), { "data-nav": "" }) : link("line " + r.line + " of cobranch.yaml", root + "/blob/main/cobranch.yaml#L" + r.line, { "data-nav": "" });
  return listRow({ lead: avatar, glyph: avatar ? undefined : "circle-alert", title: name, meta: [line, " · from ", setIn], wrapped: true, "data-filter": [r.agent?.displayName, r.agentName, line].filter(Boolean).join(" ").toLowerCase() },
    r.agent ? rowAside(r.required ? "Its approval is required" : "Its approval counts") : statusWord("warning", "triangle-alert", "No such agent"));
}
