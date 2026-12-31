// A branch's page (pages/repo/branches.js), or an archived one's (pages/repo/archived.js), on the stand-in page of ./review.js, for the tests of its parts: stoppedAt makes a
// branch with its stops, archivedFrom has it archived, and branchPageOf and archivedPageOf draw the page that an address names.
import { api, approvals, dana, noa, omer, readingOf, settled } from "./review.js";

// The browser's parser answers the paragraphs of HTML that holds nothing else.
globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 };
globalThis.DOMParser = class {
  parseFromString(html) {
    const childNodes = [...html.matchAll(/<p>(.*?)<\/p>/g)].map(([, words]) => ({ nodeType: 1, tagName: "P", childNodes: [{ nodeType: 3, data: words }] }));
    return { body: { childNodes } };
  }
};
const branchesPage = await import("../../public/assets/pages/repo/branches.js");
const archivedPage = await import("../../public/assets/pages/repo/archived.js");
const { h } = await import("../../public/assets/lib/dom.js");
const { arrive } = await import("../../public/assets/lib/place.js");
const { setMe, unfollow } = await import("../../public/assets/lib/state.js");

export const head = "9f3c2e1".padEnd(40, "0"), merge = "050b646".padEnd(40, "0"), since = "2026-12-28T10:00:00Z";
const stops = {
  push: { state: "done", commitCount: 2, issueMissing: false, conflicting: false }, checks: { state: "done", count: 1, passedCount: 1, runningCount: 0, requiredCount: 1, requiredPassedCount: 1, failedNames: [] },
  preview: { state: "skipped", environments: [], paused: false, tornDown: false }, review: { state: "waiting", approvalCount: 0, requiredCount: 1, openThreadCount: 0 },
  queue: { state: "not_started", autoMergeOn: false, testing: false }, live: { state: "not_started", environments: [{ name: "production" }], paused: false } };

// stoppedAt is a branch, two commits ahead of main, that stands at the stop called at, with changed over its stops' fields and
// fields over its own; reviews are those of its head.
export const stoppedAt = (at, { stops: changed = {}, reviews = [], ...fields } = {}) => ({ id: "b7", name: "feature/x", number: 7, head, base: "main", status: "blocked", checks: [approvals(0)], ahead: 2, behind: 0, issues: [], reviewTasks: [], manualJobs: [],
  createdAt: since, updatedAt: since, description: { version: 3, description: "It packs a note.", descriptionHTML: "<p>It packs a note.</p>" }, archivePolicy: { mergedAfterSeconds: 86400 },
  commit: { sha: head, author: { name: "Omer Katz", principal: omer }, committedAt: since, parents: ["p"], annotations: [], reviews }, ...fields,
  stops: { ...Object.fromEntries(Object.entries(stops).map(([name, stop]) => [name, { ...stop, ...changed[name] }])), at } });
export const readyBranch = (fields) => stoppedAt("queue", { status: "ready", checks: [approvals(1)], ...fields, stops: { review: { state: "done", approvalCount: 1 }, queue: { state: "waiting" }, ...fields?.stops } });
// mainOf is the default branch, which has neither a base nor stops.
export const mainOf = (fields) => ({ id: "b1", name: "main", number: 1, head, createdAt: since, updatedAt: since, manualJobs: [], commit: { sha: head, author: { name: "Omer Katz", principal: omer }, committedAt: since, parents: ["a", "b"], annotations: [], reviews: [] },
  requirements: { annotations: ["ci/test"], resolvedThreads: true, linkedIssue: false, reviews: { approvals: 1, reviewers: [] }, mergeQueue: { timeoutSeconds: 3600 } }, ...fields });

export const commitOf = (sha, subject) => ({ sha: sha.padEnd(40, "0"), subject, message: subject, author: { name: "Omer Katz", principal: omer }, committer: { name: "Omer Katz", at: since }, parents: ["p"], annotations: [], reviews: [] });
export const runOf = (number, name, state, sha = head) => ({ number, sha, state, reason: "", createdAt: since, startedAt: since, endedAt: state === "running" ? undefined : "2026-12-28T10:01:00Z", definition: { kind: "job" }, job: { id: "j-" + name, name, displayName: name } });
export const environmentOf = (name, fields) => ({ id: "e-" + name, target: { displayName: name }, state: "ready", sync: "synced", health: "healthy", revision: head, url: "https://" + name + ".test/", ...fields });

// member is what a member may do, and visitor what one who holds nothing in the organization may.
export const member = { viewer: noa, permissions: ["org.read"], issuePermissions: ["issues.write"], allowed: ["repo.push", "repo.merge", "jobs.run", "delivery.run", "reviews.submit", "messages.post"] };
export const visitor = { viewer: null, permissions: [], issuePermissions: [], allowed: [] };

const at = Object.fromEntries(Object.entries({ blob: (ref, path) => `blob/${ref}/${path}`, commit: (sha) => "commit/" + sha, branchPage: (name, tab) => "branches/" + name + (tab ? "?tab=" + tab : ""), changes: (name) => "branches/" + name + "?tab=changes",
  history: (ref) => "commits/" + ref, run: (number) => "runs/" + number, environment: (id) => "environments/" + id, delivery: (id, number) => `environments/${id}/deliveries/${number}`, archived: (id, tab) => "archived/" + id + (tab ? "?tab=" + tab : "") }).map(([name, path]) => [name, (...of) => "/acme/web/" + path(...of)]));

// branchPageOf draws the page at the address of b, or of the branch called name that no live one is, with search and hash, for viewer.
// answers are what the API answers beside b and an empty list of each of what a page reads. again draws it once more, as when
// the branch changes. followed are the paths that the page follows, and failures what it failed with.
export const branchPageOf = (b, { name = b?.name, answers, ...options } = {}) => {
  const missing = Object.assign(new Error("No such branch"), { status: 404 });
  return pageOf(branchesPage, "/branches/", name.split("/"), { ...options, answers: { ["/branches/" + encodeURIComponent(name)]: b ?? missing, ...answers } });
};

// archivedFrom is b, a branch (stoppedAt), as the API answers it once Dana archived it, with fields over its own. archivedPageOf
// draws its page, or that of an ID that no archived branch has, as branchPageOf does a live one's.
export const archivedFrom = ({ base, status, checks, ahead, behind, reviewTasks, manualJobs, updatedAt, archivePolicy, ...b }, fields) => ({ ...b, archivedAt: since, archivedBy: dana, cause: "request", merged: false, base: merge, aheadCount: ahead, ...fields,
  stops: { ...b.stops, queue: { state: "skipped", autoMergeOn: false, testing: false }, live: { state: "skipped", environments: [], paused: false }, ...fields?.stops } });
export const archivedPageOf = (b, { answers, ...options } = {}) => pageOf(archivedPage, "/archived/", [b?.id ?? "gone"], { ...options,
  answers: { ["/archived-branches/" + (b?.id ?? "gone")]: b ?? Object.assign(new Error("No such archived branch"), { status: 404 }), "/deliveries": { deliveries: [] }, ...answers } });

async function pageOf(page, place, rest, { search = "", hash = "", viewer = member, answers, again = false }) {
  setMe(viewer.viewer);
  if (!again) {
    document.body.replaceChildren();
    unfollow();
    arrive();
  }
  Object.assign(location, { pathname: "/acme/web" + place + rest.join("/"), hash, search });
  Object.assign(api, { sent: [], reads: [], address: "", answers: { "/runs": { runs: [] }, "/environments": { environments: [] }, "/commits": { commits: [] }, "/diff-counts": { fileCount: 3, additions: 40, deletions: 2 }, "/diff": { files: [] },
    "/chat": { threads: [], updatesCursor: "c" }, "/timeline": { entries: [], updatesCursor: "c", counts: { types: [], authors: [], keptCount: 0, openCommentCount: 0 } }, "/archived-branches": { branches: [] }, ["/commits/" + head]: { sha: head, push: { pusher: omer } }, ...answers } });
  const followed = new Set(), failures = [], named = { crumbs: null, last: null };
  const org = { id: "o1", slug: "acme", name: "Acme", issueKey: "ACME", viewerPermissions: viewer.permissions, viewerIssuePermissions: viewer.issuePermissions };
  const main = h("main", { class: "page" }), ctx = { org, main, repo: { slug: "web", name: "Web" }, path: "/orgs/acme/repos/web", at, root: "/acme/web", rest, can: (p) => viewer.allowed.includes(p), orgCan: (p) => viewer.permissions.includes(p), follow: (path) => followed.add(path), fail: (err) => failures.push(err.message), recrumb: (crumbs) => { named.crumbs = crumbs; }, nameCrumb: (last) => { named.last = last; } };
  const subject = page.hasActivity(ctx) ? null : await page.subject(ctx); // the page and its conversation read what they are about once, together
  main.append(...(await page.default(ctx)).filter(Boolean));
  const drawn = main;
  document.body.replaceChildren(drawn);
  await settled();
  const reading = readingOf(drawn), texts = (selector) => drawn.querySelectorAll(selector).map((el) => el.textContent);
  return { page: drawn, followed: [...followed], failures, named, subject, texts, ...reading,
    // title is the part that shows, and rows are its rows.
    title: () => drawn.querySelector(".branch-part h2")?.textContent ?? null, note: () => drawn.querySelector(".branch-part-note")?.textContent ?? null, rows: () => texts(".list-row"),
    says: () => drawn.querySelector(".branch-way-words")?.textContent ?? null,
    tools: () => drawn.querySelector(".branch-tools").querySelectorAll("button, a.button").map((el) => el.getAttribute("aria-label") || el.textContent),
    // menu is the words of the branch's menu, and dialogOf the dialog that its row opens.
    async menu() { await reading.press("More"); return document.body.querySelectorAll("[role=menuitem]").map((el) => el.textContent); },
    async dialogOf(row) { await reading.pick("More", row); return document.body.querySelectorAll("dialog").at(-1); } };
}
export { dana, noa, omer };
