import { tabPages } from "../../lib/assets.js";
import { h } from "../../lib/dom.js";
import { byDay, feed } from "../../lib/feed.js";
import { clock, plural, shortSHA, whenExactly } from "../../lib/format.js";
import { branchHref } from "../../lib/issues.js";
import { drawAgain, followLists, readPages } from "../../lib/live.js";
import { keepPageCount, keptPageCount } from "../../lib/place.js";
import { principalParts } from "../../lib/principal.js";
import { repoLinks } from "../../lib/repository.js";
import { activityNow, deedOf, reasonOf } from "../../lib/sentences/activity.js";
import { showMoreButton } from "../../lib/showmore.js";
import { base } from "../../lib/state.js";
import { segmentedControl } from "../../lib/ui/actions.js";
import { eventRow, eventSubject, failure, hero, rowAside } from "../../lib/ui/containers.js";
import { statusDisc } from "../../lib/ui/status.js";

// nav puts Activity in the menu of the organization's name.
export const nav = { label: "Activity", order: 5, icon: "history", inMenu: "always" };
// allowed keeps the activity to members: a visitor reads no agent, task or member.
export const allowed = (can) => can("org.read");
// pageUnder is the module of the page under Activity's own address at a part of the route, such as the month in numbers, if
// one is there (pages/org/activity/).
const pageUnder = (part) => tabPages.get("org/activity")?.get(part);
export const crumbs = ({ sub }) => pageUnder(sub)?.crumbs ?? [{ label: "Activity" }];
export const view = ([part]) => pageUnder(part)?.view ?? "organization.activity";
export const hint = ({ sub }) => pageUnder(sub) ? pageUnder(sub).hint : "Ask what happened: \u201cwho merged the login page?\u201d";

// choices are what the viewer may keep of what happened, by the kind of its events.
const choices = [["", "All"], ["merged", "Merges"], ["reviewed", "Reviews"], ["delivered", "Deliveries"], ["pushed", "Pushes"]].map(([value, words]) => ({ value, words }));

// The page under Activity that the route names, or the organization's Activity itself: all that happened in the repositories
// that the viewer reads, newest first, by day, under a sentence on how today went. The field and the choice beside it keep
// some of it, and Show more reads on. It follows what happens while it shows. shown is what every draw of the page shares:
// pageCount, how many pages of it the viewer asked for, which Back brings again, and kind, what they chose to keep.
export default async function show({ org, main, sub }, shown) {
  if (pageUnder(sub)) return pageUnder(sub).default({ org, main });
  const path = "/orgs/" + org.slug + "/activity?limit=100";
  shown ??= { pageCount: keptPageCount(path) || 1, kind: "" };
  const again = () => show({ org, main, sub }, shown), { pageCount } = shown;
  const { pages, hasMore, follow } = await readPages(path, pageCount);
  // The viewer asked for more meanwhile, which a draw that began before would take away.
  if (pageCount < shown.pageCount) return again();
  keepPageCount(path, pageCount);
  const events = pages.flatMap(({ activity }) => activity), [now, rest, waits] = activityNow(events, hasMore), { el: failed, fail } = failure();
  main.replaceChildren(h("div", { class: "activity" }, hero(now, rest, { waits }), events.length ? listOfWhat(org, events, shown) : null, failed, hasMore ? h("div", {}, showMoreButton(shown, again, fail)) : null));
  const drawn = main.firstElementChild, still = () => drawn.isConnected;
  // Only the newest page changes: what happened stays as it was.
  followLists(follow.slice(0, 1), still, () => drawAgain(again, still));
}

// listOfWhat is events by day, under what keeps some of them, and how many of them show.
function listOfWhat(org, events, shown) {
  const all = plural(events.length, "event");
  return feed(byDay(events.map((event) => ({ event, row: rowOf(org, event) }))), { find: "Filter what happened", picks: ({ kind }) => !shown.kind || kind === shown.kind,
    pickerOf: (keep) => segmentedControl("What", choices, shown.kind, (kind) => { shown.kind = kind; keep(); }, { size: "s" }), countWords: (shownCount) => (shownCount === events.length ? all : shownCount + " of " + all) });
}

// rowOf is an event as an Event on a line: the icon of what it was, who did it, through which app if one acted as them, what
// they did, in which repository and when. Its data-filter holds its words, to search.
function rowOf(org, event) {
  const { actor, app, at, repository } = event, deed = deedOf(event), reason = reasonOf(event), via = app ? " via " + app.name : "";
  const row = eventRow({ face: statusDisc(...lookOf(event), { size: 28 }), name: actor.kind ? principalParts(actor).name : "Someone since gone", when: { at, words: clock(at), exactly: whenExactly(at) }, more: reason,
    aside: rowAside(h("a", { href: base + org.slug + "/" + repository, "data-nav": "" }, repository), { code: true }) }, via + " ", deed.map((part) => (typeof part === "string" ? part : subjectOf(org, repository, part))));
  row.dataset.filter = [actor.kind ? actor.displayName : "someone since gone", via, deed.map((part) => (typeof part === "string" ? part : Object.values(part)[0])).join(""), repository, reason].filter(Boolean).join(" ").toLowerCase();
  return row;
}

// subjectOf is what an event's words name: a branch and a commit lead to their pages.
function subjectOf(org, repository, { branch, commit, ...named }) {
  if (branch) return eventSubject(branch, { code: true, href: branchHref(org, repository, branch), "data-nav": "" });
  if (commit) return eventSubject(shortSHA(commit), { code: true, href: repoLinks(org, { slug: repository }).commit(commit), title: commit, "data-nav": "" });
  return eventSubject(Object.values(named)[0], { code: true });
}

// lookOf is the tone and the icon of an event, by what it did and how that ended.
function lookOf({ kind, refs, restoredBranchID, reviewState, delivery, mirror }) {
  switch (kind) {
    case "merged": return ["merged", "git-merge"];
    case "reviewed": return { approved: ["success", "check"], changes_requested: ["warning", "x"], neutral: ["neutral", "message-square"] }[reviewState];
    case "delivered": return delivery.state !== "succeeded" ? ["danger", "circle-x"] : delivery.kind === "teardown" ? ["neutral", "archive"] : ["success", "rocket"];
    case "mirror_drifted": return [mirror.syncResult === "synced" ? "neutral" : "warning", "refresh-cw"];
    case "mirror_failed": return ["danger", "refresh-cw"];
    case "branch_deleted": return ["neutral", "trash-2"];
    case "created": return ["neutral", "folder-git-2"];
    default: return ["neutral", restoredBranchID ? "archive-restore" : pushIcon(refs ?? [])];
  }
}
// pushIcon is the icon of a push: of tags, of a branch that it archived, or of commits.
const pushIcon = (refs) => (refs.length && refs.every(({ name }) => name.startsWith("refs/tags/")) ? "tag" : refs.length && refs.every(({ newSHA }) => /^0+$/.test(newSHA)) ? "archive" : "git-commit-horizontal");
