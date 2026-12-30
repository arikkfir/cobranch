// What waits for the viewer in an organization, on Today (pages/org/index.js): each thing, a branch to fix, review or merge
// or an issue whose agent needs them, as a Waiting card (lib/ui/containers.js), or as a row where there are many. What one
// press settles, a merge, a plan's yes, is pressed there; anything else leads to where it is done. The words are
// lib/sentences/today.js's.

import { issueHref } from "./agentfeed.js";
import { api } from "./api.js";
import { h } from "./dom.js";
import { ago } from "./format.js";
import { isTakenOut } from "./mergequeue.js";
import { authorFace, principalFace } from "./principal.js";
import { repoLinks } from "./repository.js";
import { branchNeed, broughtWords, issueNeed } from "./sentences/today.js";
import { branchStops, issueStops } from "./stops.js";
import { subjectLine } from "./subjectline.js";
import { primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { listRow, rowAside, rowStanding, waitingCard } from "./ui/containers.js";
import { statusDisc } from "./ui/status.js";

// diffCounts are the counts of the diffs that this page load read, by the branch and the head they are of (diffOf), null for
// one that can't be read, which isn't asked for again.
const diffCounts = new Map();
const diffOf = (org, repository, b) => [org.slug, repository, b.name, b.head].join("/");

// broughtBy says what branch b of org's repository brings, and in how many lines and files once its diff is counted, which takes
// the Git server a while: a card shows before that, and one whose count can't be read goes on saying its commits alone.
function broughtBy(org, repository, b) {
  const diff = diffOf(org, repository, b), says = h("span", {}, broughtWords(b.stops, diffCounts.get(diff)));
  if (!diffCounts.has(diff)) {
    api("GET", "/orgs/" + org.slug + "/repos/" + repository + "/branches/" + encodeURIComponent(b.name) + "/diff-counts").then((counts) => {
      diffCounts.set(diff, counts);
      says.textContent = broughtWords(b.stops, counts);
    }, () => diffCounts.set(diff, null));
  }
  return says;
}

// tabOf is the tab of a branch's page that a need of it leads to: a review, the viewer's or one that asked them for changes,
// to its changes, and a check that failed to its runs.
const tabOf = (need, at) => (need === "review" || (need === "fix" && at === "review") ? "changes" : need === "fix" && at === "checks" ? "jobs" : undefined);

// waitingBranch is a branch that waits for the viewer, as GET /today answers it, and waitingIssue an issue whose agent does,
// which it lists only for one who may answer it:
// what a card and a row say of it, where its name leads (href) and where its button does (lead), and what one press does
// about it (press): its words, its icon and send, which answers the API's promise. A branch has its number and its
// repository beside its name, and an issue its subject.
export function waitingBranch(org, { repository, branch, need }) {
  const { needs, tone, more, act } = branchNeed(branch, need, diffCounts.get(diffOf(org, repository, branch))), number = "#" + branch.number, links = repoLinks(org, { slug: repository }), isMerge = need === "merge" && !isTakenOut(branch.stops);
  const autoMerge = "/orgs/" + org.slug + "/repos/" + repository + "/branches/" + encodeURIComponent(branch.name) + "/auto-merge";
  return {
    name: branch.name, href: links.branchPage(branch.name), number, repository, needs, tone, brief: more, more: need === "review" ? () => broughtBy(org, repository, branch) : () => more, at: branch.updatedAt,
    glyph: isMerge ? "git-merge" : need === "review" ? "eye" : "octagon-alert", face: (size) => (branch.commit ? authorFace(branch.commit.author, { size }) : null), stops: (size) => branchStops(number, branch.stops, { size }),
    lead: isMerge ? null : { words: act, href: links.branchPage(branch.name, tabOf(need, branch.stops.at)) },
    press: isMerge ? { words: act, glyph: "git-merge", send: () => api("PUT", autoMerge, {}, { "If-None-Match": "*" }) } : null,
  };
}
export function waitingIssue(org, waiting) {
  const { issue } = waiting, { needs, waitingPlan } = issue.drive, { act, ...says } = issueNeed(waiting), href = issueHref(org, issue), drive = "/orgs/" + org.slug + "/issues/" + issue.number + "/drive";
  const press = needs === "approval" && waitingPlan ? { words: "Approve", glyph: "check", send: () => api("POST", drive + "/plans/" + waitingPlan + "/approve") }
    : needs === "resume" ? { words: "Resume", glyph: "play", send: () => api("POST", drive + "/resume") } : null;
  return {
    name: issue.identifier, href, subject: issue.title, ...says, brief: says.more, more: () => says.more, at: issue.updatedAt, glyph: { approval: "file-text", answer: "message-square" }[needs] ?? "circle-pause",
    face: (size) => (issue.assignee ? principalFace(issue.assignee, { size }) : null), stops: (size) => (size === "slim" ? issueStops(issue) : null), lead: { words: act, href }, press,
  };
}

// pressButton does what press says at once: settled follows, once Cobranch did it, and fail says why it couldn't.
function pressButton({ words, glyph, send }, build, size, settled, fail) {
  const button = build(words, { size, glyph, onclick: () => {
    showBusy(button);
    send().then(settled).catch((err) => { showReady(button); fail(err); });
  } });
  return button;
}

// actionsOf are the buttons of a thing that waits: what one press settles, the page's one primary button for the first of them,
// and what leads to where it is done.
export const actionsOf = ({ press, lead }, isFirst, settled, fail, { size = "l" } = {}) => [press ? pressButton(press, isFirst ? primaryButton : secondaryButton, size, settled, fail) : null,
  lead ? secondaryButton(lead.words, { size, href: lead.href, "data-nav": "" }) : null].filter(Boolean);

// cardsOf are the Waiting cards of things: the first that a press settles has the page's one primary button.
export function cardsOf(things, settled, fail) {
  const first = things.find(({ press }) => press);
  return things.map((thing) => {
    const { name, href, number, repository, subject, needs, tone } = thing;
    return waitingCard({ face: thing.face(36), name, href, about: number ? [h("code", {}, number), h("code", {}, repository)] : [subjectLine(subject)], needs, tone, more: thing.more(), stops: thing.stops("slim"), "data-key": href,
      actions: actionsOf(thing, thing === first, settled, fail) });
  });
}

// waitingRow is one of things in a row, for those that the cards leave no room for: it says the more that needs no read.
export const waitingRow = ({ name, href, number, repository, subject, needs, tone, brief, glyph, face, at, stops }) => listRow({ lead: statusDisc(tone, glyph), title: name, number, code: true, href,
  mark: number ? rowAside(repository, { code: true }) : rowAside(subjectLine(subject)), meta: rowStanding(tone, needs.replace(/[.:]$/, ""), brief), dots: stops("mini") }, face(24), rowAside(ago(at), { width: "time" }));
