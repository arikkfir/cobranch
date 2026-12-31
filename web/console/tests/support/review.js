// The page that reviews a branch's change (lib/change.js) on the stand-in page (./dom.js), for the tests of its parts: api
// holds what the API answers and what was asked of it, branchOf and fileOf make a branch and a file of its change, and
// reviewPage draws the page.
import "./dom.js";
import { ScrolledPage } from "./scrolledpage.js";

// kept is what a storage of the browser keeps, as localStorage and sessionStorage answer it.
class Storage {
  kept = new Map();
  get length() { return this.kept.size; }
  key(i) { return [...this.kept.keys()][i]; }
  getItem(key) { return this.kept.get(key) ?? null; }
  setItem(key, value) { this.kept.set(key, String(value)); }
  removeItem(key) { this.kept.delete(key); }
  clear() { this.kept.clear(); }
}
new ScrolledPage();
document.createTextNode = (text) => text;
Object.getPrototypeOf(document.body).scrollIntoView = () => {};
Object.assign(globalThis, { window: globalThis, localStorage: new Storage(), sessionStorage: new Storage(), matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: () => ({ getPropertyValue: () => "", colorScheme: "light", display: "block" }),
  IntersectionObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} disconnect() {} }, addEventListener() {}, removeEventListener() {}, requestAnimationFrame: () => 0, getSelection: () => null,
  setInterval: () => 0, // lib/router.js reports page views every 30 seconds, and the timer would keep the tests running
  HTMLTextAreaElement: class { get value() { return this.typed ?? this.defaultValue; } set value(text) { this.typed = text; } setRangeText() {} } });
globalThis.location = { href: "https://console.test/acme/web/branches/x?tab=changes", pathname: "/acme/web/branches/x", origin: "https://console.test", search: "?tab=changes", hash: "" };
globalThis.history = { state: null, replaceState(state, title, url) { api.address = url; } };

// api is the fake REST API. answers are what it answers, by the end of a path, the longest that fits: a body, or an Error, whose words, code and
// status, or 503, refuse the request; what it has no answer for waits for good. marks are the viewer's, by path, or null for none it may
// keep; sent is each change asked of it, as { path, body }, with its method and the version it names (ifMatch) where it names one; and address is what the page's address was last given.
export const api = { answers: {}, marks: {}, sent: [], reads: [], address: "" };
const respond = (body) => (body instanceof Error ? { status: body.status ?? 503, ok: false, headers: { get: () => null }, json: async () => ({ detail: body.message, code: body.code }) }
  : { status: 200, ok: true, headers: { get: () => null }, json: async () => body });
globalThis.fetch = async (url, { method = "GET", body, headers } = {}) => {
  const { pathname, search } = new URL(url, "https://console.test"), named = Object.keys(api.answers).filter((path) => pathname.endsWith(path)).sort((a, b) => a.length - b.length).at(-1);
  if (method === "GET") api.reads.push(pathname + search);
  else api.sent.push({ path: pathname, body: body && JSON.parse(body), ...(headers?.["If-Match"] ? { method, ifMatch: headers["If-Match"] } : null) });
  if (named) return respond(api.answers[named]);
  if (!pathname.endsWith("/viewed")) return method === "GET" ? new Promise(() => {}) : respond({});
  if (method === "PATCH") for (const [path, mark] of Object.entries(JSON.parse(body).files)) { if (mark) api.marks[path] = mark; else delete api.marks[path]; }
  return respond({ files: { ...api.marks } });
};
// isDrawnAgain says whether the page asked the router to draw it again, which reads its organization.
export const isDrawnAgain = () => api.reads.some((path) => path.endsWith("/orgs/acme"));

const { changePage } = await import("../../public/assets/lib/change.js");
const { h } = await import("../../public/assets/lib/dom.js");
const { arrive } = await import("../../public/assets/lib/place.js");
const { setMe } = await import("../../public/assets/lib/state.js");

// settled lets what the page asked of its API arrive.
export const settled = async () => { for (let i = 0; i < 12; i++) await new Promise(setImmediate); };

// noa is the viewer; omer wrote the change.
export const noa = { id: "p1", displayName: "Noa Levi", username: "noa" }, omer = { id: "p2", displayName: "Omer Katz", username: "omer" }, dana = { id: "p3", displayName: "Dana Paz", username: "dana" };
const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, repo = { slug: "web", name: "Web" };
const at = { blob: (ref, path) => `/acme/web/blob/${ref}/${path}`, commit: (sha) => "/acme/web/commit/" + sha, branchPage: (name, tab) => "/acme/web/branches/" + name + (tab ? "?tab=" + tab : ""), changes: (name) => "/acme/web/branches/" + name + "?tab=changes" };

// approvals is the check that asks for required approvals, of which there are count, and reviewer the one that asks for
// person's, which stands as reviewerState; check is one that a job sets.
export const approvals = (count, required = 1) => ({ kind: "approvals", count, required, met: count >= required });
export const reviewer = (person, reviewerState = "unreviewed") => ({ kind: "reviewer", principalID: person.id, name: person.username, reviewerKind: "user", reviewerState, met: reviewerState === "approved" });
export const check = (name, status) => ({ kind: "annotation", name, status, met: status === "successful" });
export const reviewOf = (person, state) => ({ id: "r-" + person.id + state, state, body: "", reviewer: person });

// branchOf is a branch, two commits ahead of main, that waits for one approval; its head has reviews.
export const branchOf = ({ reviews = [], ...extra } = {}) => ({ name: "x", number: 7, base: "main", head: "h1h1h1h1h1", ahead: 2, status: "blocked", checks: [approvals(0)], issues: [], ...extra,
  commit: { sha: "h1h1h1h1h1", author: { name: "Omer Katz", principal: omer }, reviews } });

// fileOf is a file that the change adds at path, one line long.
export const fileOf = (path, extra = {}) => ({ path, status: "added", additions: 1, deletions: 0, object: "o:" + path, hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, lines: [{ kind: "added", newLine: 1, text: "line 1" }] }], ...extra });

// threadOn is a thread of the branch's conversation on the line that fileOf gives path.
export const threadOn = (id, path, extra = {}) => {
  const anchor = { sha: "h1h1h1h1h1", path, startLine: 1, endLine: 1 }, createdAt = "2026-12-18T09:00:00Z";
  return { id, version: 1, createdAt, anchor, position: { side: "head", ...anchor }, messages: [{ id: id + "m1", version: 1, body: "Why?", author: omer, createdAt }], ...extra };
};

// reviewPage draws the page of branch b, whose change is files, for viewer, null for a visitor, who may do what allowed
// names. read are the paths of the files they read, threads the conversation's, answers what the API answers beside them,
// and hash and search what the address names. again draws the page once more, as after an action on it, and not anew.
export async function reviewPage(files, { b = branchOf(), viewer = noa, allowed = ["reviews.submit", "messages.post"], read = [], threads = [], answers = {}, hash = "", search = "?tab=changes", pusher = omer, again = false } = {}) {
  setMe(viewer);
  if (!again) arrive();
  Object.assign(location, { hash, search });
  Object.assign(api, { marks: Object.fromEntries(files.filter((f) => read.includes(f.path)).map((f) => [f.path, { object: f.object }])), sent: [], reads: [], address: "",
    answers: { "/diff": { base: "b0", head: b.head, additions: files.length, deletions: 0, filesLeftOut: 0, files }, "/timeline": { entries: threads.map((thread) => ({ type: "review_comment", thread })), updatesCursor: "c" }, "/environments": { environments: [] }, ["/commits/" + b.head]: { sha: b.head, push: { pusher } }, ...answers } });
  let crumbs = [];
  const ctx = { org, repo, path: "/orgs/acme/repos/web", at, root: "/acme/web", can: (p) => allowed.includes(p), recrumb: (steps) => { crumbs = steps; } };
  const page = h("main", {}, await changePage(ctx, b));
  document.body.replaceChildren(page);
  await settled();
  return { page, crumbs, ...readingOf(page) };
}

// readingOf is what a test reads and presses of page.
export function readingOf(page) {
  const wordsOf = (el) => el.getAttribute("aria-label") || el.textContent;
  const button = (words) => page.querySelectorAll("button, a.button").find((one) => !one.closest("[hidden]") && wordsOf(one) === words);
  const rows = () => page.querySelectorAll(".changed-file");
  const press = async (words) => { button(words).click(); await settled(); };
  return {
    button, rows, press,
    // shown is the path of the file that shows, or null.
    shown: () => page.querySelector(".change-file-holder .diff-card-path")?.textContent ?? null,
    // listed are the list's headings and its files, in order, and chosen the file that it says shows.
    listed: () => page.querySelectorAll(".changed-files-heading, .changed-file").map((el) => (el.matches(".changed-file") ? el.querySelector(".changed-file-name").textContent : "[" + el.textContent + "]")),
    chosen: () => rows().filter((el) => el.hasAttribute("aria-current")).map((el) => el.querySelector(".changed-file-name").textContent),
    count: () => page.querySelector(".change-files-count")?.textContent ?? null,
    review: () => page.querySelector(".change-review"),
    // pick opens the menu of the control named words, and picks its row.
    async pick(words, row) {
      await press(words);
      document.body.querySelectorAll("[role^=menuitem]").findLast((one) => one.textContent.startsWith(row)).click();
      await settled();
    },
  };
}
