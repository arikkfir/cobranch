import { workingTask } from "../../lib/agent.js";
import { tabPages } from "../../lib/assets.js";
import { branchPill, reviewingCheck } from "../../lib/branches.js";
import { copyBranchName } from "../../lib/code.js";
import { h } from "../../lib/dom.js";
import { ago, capitalized, commitLink, plural, separated, shownTask, since, whenExactly } from "../../lib/format.js";
import { icon } from "../../lib/icons.js";
import { pageHeading } from "../../lib/layout.js";
import { drawAgain, followLists, readTagged } from "../../lib/live.js";
import { visibilityPill } from "../../lib/organization.js";
import { authorFace, authorParts, principalParts } from "../../lib/principal.js";
import { repoLinks } from "../../lib/repository.js";
import { reviewerState, reviewingShort, reviewsWhat } from "../../lib/reviewerdata.js";
import { base } from "../../lib/state.js";
import { link, primaryButton, secondaryButton } from "../../lib/ui/actions.js";
import { card, cardNote, emptyState, eventRow, eventsOf, listOf, listRow, rowAside } from "../../lib/ui/containers.js";
import { unclaimedAvatar } from "../../lib/ui/people.js";
import { pill } from "../../lib/ui/status.js";

// nav puts Activity in the menu of the organization's name.
export const nav = { label: "Activity", order: 5, icon: "history", inMenu: "always" };
// allowed keeps the activity to members: a visitor reads no agent, task or member.
export const allowed = (can) => can("org.read");
// pageUnder is the module of the page under Activity's own address at a part of the route, such as the month in numbers, if
// one is there (pages/org/activity/).
const pageUnder = (part) => tabPages.get("org/activity")?.get(part);
export const crumbs = ({ sub }) => pageUnder(sub)?.crumbs ?? [{ label: "Activity" }];
export const view = ([part]) => pageUnder(part)?.view ?? "organization.activity";
export const hint = ({ sub }) => pageUnder(sub)?.hint;

export const heading = ({ sub }) => pageUnder(sub) ? null : pageHeading({ title: "Activity", description: "What needs you, what the agents are doing, and what happened" });

// How many repositories the page shows, and how much of what happened.
const shownRepositories = 3;
const shownActivity = 10;

// The page under Activity that the route names, or the organization's Activity itself: the branches that need the viewer and the repositories pushed to last in its main
// column, and beside them its agents at work, with what its reviewers have them review, and what happened last in the
// repositories the viewer reads. It follows them all while it shows. Tasks and reviewers that fail to arrive leave no
// agent working or reviewing.
export default async function show({ org, main, can, sub }) {
  if (pageUnder(sub)) return pageUnder(sub).default({ org, main });
  const path = "/orgs/" + org.slug;
  const paths = [path + "/attention", path + "/repos", path + "/agents", path + "/tasks?state=running&state=waiting&limit=100",
    path + "/activity?limit=" + shownActivity, path + "/reviewers"];
  const answers = await Promise.all(paths.map((p, i) => i === 3 || i === 5 ? readTagged(p).catch(() => null) : readTagged(p)));
  const [attention, repositories, agents, working, activity, reviewers] = [answers[0].data.branches, answers[1].data.repositories, answers[2].data.agents,
    answers[3] ? answers[3].data.tasks.map((t) => shownTask(t)).filter(workingTask) : [], answers[4].data.activity, answers[5] ? answers[5].data.reviewers : []];
  main.replaceChildren(h("div", { class: "activity-columns" },
    h("div", { class: "activity-main" }, attentionCard(org, attention), repositoriesCard(org, repositories, can)),
    h("div", { class: "activity-side" }, agentsCard(org, agents.filter((a) => !a.retiredAt), working, reviewers, can), activityCard(org, activity))));
  const drawn = main.firstElementChild;
  const still = () => drawn.isConnected;
  followLists(paths.map((p, i) => [p, answers[i]?.tag]), still, () => drawAgain(() => show({ org, main, can, sub }), still));
}

// branches is how many branches n is, as a count says it.
const branches = (n) => n + (n === 1 ? " branch" : " branches");

// attentionCard is Needs your attention: each branch that needs the viewer as a row, its name linked to its
// page over its repository, its base and why it needs them, then its status and its head's author.
// Copy branch name follows each name.
function attentionCard(org, list) {
  const row = ({ repository, branch: b, need }) => listRow({ glyph: "git-branch", title: b.name, href: base + org.slug + "/" + repository + "/branches/" + b.name.split("/").map(encodeURIComponent).join("/"), code: true,
    mark: copyBranchName(b.name), meta: separated([repository, "into " + (b.base || "main"), ...why(repoLinks(org, { slug: repository }), b, need)]) },
  b.status ? branchPill(b.status) : null, author(b));
  return card({ title: "Needs your attention", meta: list.length ? branches(list.length) : null }, list.length ? listOf(list.map(row)) : cardNote("Nothing needs you right now."));
}

// author is the avatar of whoever wrote a branch's head, opening their card: an agent's, or a person's.
const author = (b) => b.commit ? authorFace(b.commit.author) : null;

// why says why a branch needs the viewer, in the parts its row's meta joins: who opened it and what it waits for
// from them, or what holds it back, or what it waits for. at links its repository's pages.
function why(at, b, need) {
  const by = ["opened by ", b.commit ? authorParts(b.commit.author).name : "someone"];
  switch (need) {
  case "review": return [by, "waiting for your review"];
  case "merge": return [by, "waiting for your merge"];
  case "fix": return [blocker(b.checks.find((c) => !c.met))];
  default: return [waiting(at, b)];
  }
}

// blocker says what an unmet check holds a Blocked branch back with.
function blocker(c) {
  if (!c) return "blocked";
  switch (c.kind) {
  case "reviewer": return reviewerState(c.reviewerState).short(c.name);
  case "annotation": return c.status === "failed" ? c.name + " failed" : "waiting for " + c.name;
  case "approvals": return "needs " + plural(Math.max(c.required - c.count, 1), "more approval");
  case "threads": return plural(c.count, "review comment") + " open";
  case "issue": return "no issue linked";
  default: return "blocked";
  }
}

// waiting says what a Processing branch of the viewer's waits for: its jobs, an agent's review (a required reviewer's,
// or one whose approval would count toward approvals that fall short), or Cobranch working out its last push. Its
// head links its commit's page through at.
function waiting(at, b) {
  const running = b.checks.find((c) => c.kind === "annotation" && ["pending", "in_progress"].includes(c.status));
  if (running) return [running.name + (running.status === "pending" ? " pending on " : " running on "), commitLink(at, b.head)];
  const reviewing = reviewingCheck(b);
  return reviewing ? reviewingShort(b, reviewing) : ["jobs running on ", commitLink(at, b.head)];
}

// repositoriesCard is Repositories: those pushed to last as Repository rows, each linked to its page over its
// description, its branches and when it was last pushed to, and its visibility, with View all for the rest.
function repositoriesCard(org, list, can) {
  const last = (r) => (r.summary?.lastPushAt ? Date.parse(r.summary.lastPushAt) : 0);
  const shownRepos = [...list].sort((a, b) => last(b) - last(a) || a.slug.localeCompare(b.slug)).slice(0, shownRepositories);
  const meta = (s) => [branches(s?.openBranches || 0), s?.readyBranches ? s.readyBranches + " ready to merge" : null,
    s?.lastPushAt ? "updated " + since(s.lastPushAt) : "no pushes yet"].filter(Boolean).join(" · ");
  const row = (r) => listRow({ glyph: "folder-git-2", title: r.slug, href: base + org.slug + "/" + r.slug, meta: r.description }, rowAside(meta(r.summary)), visibilityPill(r.visibility));
  return card({ title: "Repositories", actions: list.length ? link("View all", base + org.slug + "/repos", { "data-nav": "" }) : null },
    list.length ? listOf(shownRepos.map(row)) : emptyState("folder-git-2", "No repository yet",
      can("repos.create") ? "Make " + org.name + "'s first repository and push to it." : "None of " + org.name + "'s repositories is shared with you yet.",
      can("repos.create") ? primaryButton("New repository", { size: "m", glyph: "plus", href: base + org.slug + "/new", "data-nav": "" }) : null));
}

// The states an agent at work shows, as its Pill says them and its avatar shows them, in the order the card lists them.
const agentStates = [{ word: "Working", icon: "loader-circle", tone: "ai", avatarState: "working" }, { word: "Watching", icon: "eye", tone: "ai", avatarState: "present" },
  { word: "Idle", icon: "circle", tone: "neutral", avatarState: "free" }];

// agentsCard is Agents at work: each agent as an Agent row, its name linked to its page over what it does now, and
// whether it works on a task (running, or waiting for an answer, as its own page counts it; a running one is named
// first), watches pushes (an agent the organization's reviewers name, while they take a repository), or waits for a
// task.
function agentsCard(org, agents, working, reviewers, can) {
  const tasks = new Map();
  for (const t of working) if (!tasks.has(t.agent.id) || (t.state === "running" && tasks.get(t.agent.id).state !== "running")) tasks.set(t.agent.id, t);
  const at = (a) => {
    const t = tasks.get(a.id);
    if (t) return { state: agentStates[0], does: t.title ? t.title + (t.branch ? " on " + t.branch : "") : "Working on a private task" };
    const reviews = reviewsWhat(reviewers, a.id);
    return reviews ? { state: agentStates[1], does: reviews } : { state: agentStates[2], does: "Waiting for a task" };
  };
  const rows = agents.map((a) => ({ a, ...at(a) })).sort((x, y) => agentStates.indexOf(x.state) - agentStates.indexOf(y.state) || x.a.name.localeCompare(y.a.name));
  const row = ({ a, state, does }) => {
    const named = principalParts(a, { agent: true, org, size: 24, state: state.avatarState });
    return listRow({ lead: named.avatar, title: named.name, meta: does, wrapped: true }, pill(state.word, { tone: state.tone, glyph: state.icon }));
  };
  return card({ title: "Agents at work" }, rows.length ? listOf(rows.map(row)) : cardNote(["No agent yet.",
    can("agents.create") ? secondaryButton("Make an agent", { size: "xs", href: base + org.slug + "/agents", "data-nav": "" }) : null], "activity-none"));
}

// activityCard is Recent activity: what happened last, newest first, each an Event of whoever did it, through
// which app if one acted as them, what they did and how long ago.
const activityCard = (org, list) => card({ title: "Recent activity" }, list.length ? eventsOf(list.map((x) => {
  const who = x.actor.kind ? principalParts(x.actor) : { avatar: unclaimedAvatar(), name: "Someone since gone" };
  return eventRow({ face: who.avatar, name: who.name, when: { at: x.at, words: capitalized(ago(x.at)), exactly: whenExactly(x.at) }, title: "In " + x.repository },
    (x.app ? " via " + x.app.name : "") + " ", happened(repoLinks(org, { slug: x.repository }), x));
})) : cardNote("Nothing has happened yet."));

// refName is a ref's name as people say it: a branch's or a tag's without its prefix.
const refName = (ref) => ref.replace(/^refs\/(heads|tags)\//, "");

// zero is the object ID Git names a ref's absence with.
const zero = /^0+$/;

// happened says what x did, after whoever did it, in parts: a commit it names links its page through at.
function happened(at, x) {
  switch (x.kind) {
  case "pushed": {
    const refs = x.refs || [];
    const target = refs.length === 1 ? refName(refs[0].name) : refs.length + " refs";
    // A push that restored an archived branch created its ref again.
    if (x.restoredBranchID && refs.length === 1) return "restored " + target;
    // A branch whose ref a push removes is archived; a tag is gone.
    if (refs.length === 1 && zero.test(refs[0].newSHA)) return (refs[0].name.startsWith("refs/heads/") ? "archived " : "deleted ") + target;
    return x.commits ? "pushed " + plural(x.commits, "commit") + " to " + target : "pushed to " + target;
  }
  case "merged": return "merged " + ((x.mergedHeads || []).map((m) => m.branch).join(", ") || "a branch") + " into main";
  case "reviewed": return { approved: ["approved ", commitLink(at, x.sha), x.branch ? " on " + x.branch : ""],
    changes_requested: ["requested changes on ", x.branch || commitLink(at, x.sha)], neutral: ["commented on ", x.branch || commitLink(at, x.sha)] }[x.reviewState];
  case "branch_deleted": return "deleted " + x.branch + " for good";
  case "delivered": return deliveryPhrase(at, x.delivery, x.sha);
  case "mirror_drifted": {
    const them = x.mirror.driftedRefCount === 1 ? "it" : "them";
    return "found " + plural(x.mirror.driftedRefCount, "ref") + " someone else wrote and " + ({ synced: "put " + them + " back",
      waiting: "waits for its repair to be confirmed" }[x.mirror.syncResult] || "couldn't put " + them + " back");
  }
  case "mirror_failed": return "stopped mirroring: " + x.mirror.reason;
  default: return "created " + x.repository;
  }
}

// deliveryPhrase says what a delivery that ended did to its environment, which it names by its branch, or by the tag
// it delivered; a teardown of an environment no tag reached names neither. The commit it synced to links its page
// through at.
export function deliveryPhrase(at, d, sha) {
  const failed = d.state !== "succeeded";
  const environment = d.environmentBranch ? "environment " + d.environmentBranch : d.tag ? "the environment of tag " + d.tag : "an environment of tags";
  if (d.kind === "teardown") return (failed ? "failed to tear down " : "tore down ") + environment;
  return [(failed ? "failed to sync " : "synced ") + environment, sha ? [" to ", commitLink(at, sha)] : ""];
}
