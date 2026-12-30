// Where an issue is, as its page says it under its head (Figma "Where this issue is"): how it stands, in a sentence, its six
// stops from the backlog to where main runs, and the branches that work on it (lib/issuebranches.js). An epic, on which no
// branch works, has none of it.

import { h } from "./dom.js";
import { branchesOnPage } from "./issuebranches.js";
import { issueBranchHref } from "./issues.js";
import { issueSentence, issueStops, statusHistory } from "./sentences/issue.js";
import { base } from "./state.js";
import { card, statusSentence } from "./ui/containers.js";
import { lineOfStops } from "./ui/data.js";

// standingCard is the card of where page's issue is, from what was read of it (lib/issue.js readIssue): its events, its
// relations and its branches.
export function standingCard(page, { events, relations, branches }) {
  const { org, issue } = page, history = statusHistory(issue, events);
  const { tone, lead, rest } = issueSentence(issue, { history, branches, relations }), partOf = (part) => sentencePart(org, part);
  return card({}, h("div", { class: "issue-standing" }, statusSentence(tone, null, lead.map(partOf), rest.map(partOf)),
    lineOfStops("How far it is", issueStops(issue, history, branches), { class: "issue-stops" }), branchesOnPage(page, branches)));
}

// sentencePart is a part of the sentence as issueSentence answers it: words, or the link to the issue or the branch that they
// name, in danger's ink for what blocks this one.
function sentencePart(org, part) {
  const { words = part, issue: key, branch, isBlocking } = part, href = key ? base + org.slug + "/issues/" + key : branch ? issueBranchHref(org, branch) : null;
  const said = href ? h("a", { class: "issue-standing-link", href, "data-nav": "", title: branch?.name }, words) : words;
  return isBlocking ? h("strong", { class: "issue-standing-blocker" }, said) : said;
}
