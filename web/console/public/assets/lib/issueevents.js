// What happened to an issue as its activity shows it (lib/activity.js): each event a line, in the words of
// lib/sentences/issueevents.js.

import { h } from "./dom.js";
import { ago, monthDay, whenExactly } from "./format.js";
import { issueBranchHref } from "./issues.js";
import { principalParts } from "./principal.js";
import { eventMark, eventParts, whoDid } from "./sentences/issueevents.js";
import { base } from "./state.js";
import { subjectLine } from "./subjectline.js";
import { link } from "./ui/actions.js";
import { activityLine } from "./ui/activity.js";

// drawnBranch is a branch that an event names, by its number, a link to its page, where branches holds it, and else by its
// name.
function drawnBranch(org, { repository, name }, branches) {
  const b = branches.find((known) => known.name === name && known.repository.slug === repository);
  return b ? link("#" + b.number, issueBranchHref(org, b), { "data-nav": "", title: repository + "/" + name }) : h("code", {}, repository + "/" + name);
}
// drawn is a sentence's part as it shows, another issue's key a link to its page.
const drawn = (org, branches) => (part) => (part.strong ? h("b", {}, part.strong) : part.branch ? drawnBranch(org, part.branch, branches) : part.code ? h("code", {}, part.code) : part.subject ? subjectLine(part.subject, "small")
  : part.issue ? link(part.issue, base + org.slug + "/issues/" + part.issue, { "data-nav": "" }) : part);

// eventLine is the line of e, an entry of the activity of one of org's issues: who did it first, unless the event says
// itself what moved the issue, and through which app. branches are those of the issue.
export function eventLine(org, { event, actor, app, at }, branches = []) {
  const e = { ...event, actor, app, at }, who = whoDid(e);
  const name = who && (who.principal ? principalParts(who.principal).name : h("b", {}, who.name));
  return activityLine({ ...eventMark(e), words: [name, who ? (app ? " via " + app.name : "") + " " : null, eventParts(e).map(drawn(org, branches))],
    when: h("time", { datetime: at, title: whenExactly(at) }, ago(at, monthDay)) });
}
