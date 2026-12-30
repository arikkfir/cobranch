// A branch's page (pages/repo/branches.js) on the stand-in page of ./review.js, for the tests of its parts: stoppedAt makes a
// branch with its stops, and branchPageOf draws the page that an address names.
import { api, approvals, dana, noa, omer, readingOf, settled } from "./review.js";

// The browser's parser answers the paragraphs of HTML that holds nothing else.
globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 };
globalThis.DOMParser = class {
  parseFromString(html) {
    const childNodes = [...html.matchAll(/<p>(.*?)<\/p>/g)].map(([, words]) => ({ nodeType: 1, tagName: "P", childNodes: [{ nodeType: 3, data: words }] }));
    return { body: { childNodes } };
  }
};
const { default: branchesPage } = await import("../../public/assets/pages/repo/branches.js");
const { h } = await import("../../public/assets/lib/dom.js");
const { arrive } = await import("../../public/assets/lib/place.js");
const { setMe } = await import("../../public/assets/lib/state.js");

export const head = "9f3c2e1".padEnd(40, "0"), merge = "050b646".padEnd(40, "0"), since = "2026-12-28T10:00:00Z";
const stops = {
  push: { state: "done", commitCount: 2, issueMissing: false }, checks: { state: "done", count: 1, passedCount: 1, runningCount: 0, requiredCount: 1, requiredPassedCount: 1, failedNames: [] },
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
  history: (ref) => "commits/" + ref, run: (number) => "runs/" + number, environment: (id) => "environments/" + id, delivery: (id, number) => `environments/${id}/deliveries/${number}`, archived: (id) => "archived/" + id }).map(([name, path]) => [name, (...of) => "/acme/web/" + path(...of)]));

// branchPageOf draws the page at the address of b, or of the branch called name that no live one is, with search and hash, for viewer.
// answers are what the API answers beside b and an empty list of each of what a page reads. again draws it once more, as when
// the branch changes. followed are the paths that the page follows, and failures what it failed with.
export async function branchPageOf(b, { name = b?.name, search = "", hash = "", viewer = member, answers = {}, again = false } = {}) {
  setMe(viewer.viewer);
  if (!again) arrive();
  Object.assign(location, { pathname: "/acme/web/branches/" + name, hash, search });
  const missing = Object.assign(new Error("No such branch"), { status: 404 }), encoded = "/branches/" + encodeURIComponent(name);
  Object.assign(api, { sent: [], reads: [], address: "", answers: { [encoded]: b ?? missing, "/runs": { runs: [] }, "/environments": { environments: [] }, "/commits": { commits: [] }, "/diff-counts": { fileCount: 3, additions: 40, deletions: 2 }, "/diff": { files: [] },
    "/chat": { threads: [], updatesCursor: "c" }, "/archived-branches": { branches: [] }, ["/commits/" + head]: { sha: head, push: { pusher: omer } }, ...answers } });
  const followed = new Set(), failures = [];
  const org = { id: "o1", slug: "acme", name: "Acme", issueKey: "ACME", viewerPermissions: viewer.permissions, viewerIssuePermissions: viewer.issuePermissions };
  const ctx = { org, repo: { slug: "web", name: "Web" }, path: "/orgs/acme/repos/web", at, root: "/acme/web", rest: name.split("/"), can: (p) => viewer.allowed.includes(p), follow: (path) => followed.add(path), fail: (err) => failures.push(err.message), recrumb() {} };
  const page = h("main", {}, await branchesPage(ctx));
  document.body.replaceChildren(page);
  await settled();
  const reading = readingOf(page), texts = (selector) => page.querySelectorAll(selector).map((el) => el.textContent);
  return { page, followed: [...followed], failures, texts, ...reading,
    // title is the part that shows, and rows are its rows.
    title: () => page.querySelector(".branch-part h2")?.textContent ?? null, note: () => page.querySelector(".branch-part-note")?.textContent ?? null, rows: () => texts(".list-row"),
    says: () => page.querySelector(".branch-way-words")?.textContent ?? null,
    tools: () => page.querySelector(".branch-tools").querySelectorAll("button, a.button").map((el) => el.getAttribute("aria-label") || el.textContent),
    // menu is the words of the branch's menu, and dialogOf the dialog that its row opens.
    async menu() { await reading.press("More"); return document.body.querySelectorAll("[role=menuitem]").map((el) => el.textContent); },
    async dialogOf(row) { await reading.pick("More", row); return document.body.querySelectorAll("dialog").at(-1); } };
}
export { dana, noa, omer };
