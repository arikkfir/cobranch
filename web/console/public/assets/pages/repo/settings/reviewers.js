import { h } from "../../../lib/dom.js";
import { readTagged } from "../../../lib/live.js";
import { principal } from "../../../lib/principal.js";
import { instructionsLine } from "../../../lib/reviewerdata.js";
import { reviewerCell, reviewsCell, sectionHeader } from "../../../lib/reviewers.js";
import { base } from "../../../lib/state.js";
import { link } from "../../../lib/ui/actions.js";
import { emptyState } from "../../../lib/ui/containers.js";
import { pill } from "../../../lib/ui/status.js";

export const tab = { label: "Reviewers", order: 37 };

// Every reviewer of the repository's pushes, the organization's first and then those of main's /cobranch.yaml, as
// Repository · Settings · Reviewers draws them: each one's agent, whether its approval is required, its instructions,
// what it reviews, and a link to where it is defined, where it changes. A file's entry that names no agent says so. It
// follows them.
export default async ({ org, repo, path, follow }) => {
  const { data, tag } = await readTagged(path + "/reviewers");
  follow(path + "/reviewers", tag);
  const list = data.reviewers;
  const header = sectionHeader("Reviewers", "Every reviewer of this repository’s pushes: the organization’s, from its Settings, and the repository’s own, " +
    "from main’s /cobranch.yaml. Change each where it is defined.");
  if (!list.length) {
    return [header, emptyState("badge-check", "No reviewers",
      "Nothing reviews this repository’s pushes. The organization adds reviewers in its Settings › Reviewers, " +
        "and the repository adds its own under reviewers in main’s /cobranch.yaml.")];
  }
  const defined = (r) => r.level === "organization"
    ? link("Organization · Settings › Reviewers", base + org.slug + "/settings/reviewers", { "data-nav": "" })
    : link("main’s /cobranch.yaml · line " + r.line, base + org.slug + "/" + repo.slug + "/blob/main/cobranch.yaml#L" + r.line, { "data-nav": "" });
  const row = (r) => {
    const name = r.agent ? principal(r.agent, { agent: true, org }) : r.agentName;
    const marks = [r.required ? pill("Required") : null, r.agent ? null : pill("No such agent", { tone: "warning", glyph: "triangle-alert" })];
    const line = r.agent ? instructionsLine(r) : "No agent of the repository or the organization is named " + r.agentName + ", so nothing reviews for it.";
    return h("tr", {}, reviewerCell(name, marks, line), reviewsCell(r), h("td", {}, defined(r)));
  };
  return [header, h("table", { class: "table reviewers-table reviewers-table-repo" },
    h("thead", {}, h("tr", {}, h("th", {}, "Reviewer"), h("th", {}, "Reviews"), h("th", {}, "Defined in"))), h("tbody", {}, list.map(row)))];
};
