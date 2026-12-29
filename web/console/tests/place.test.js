// Tests of lib/place.js, which brings the part of a page that its address names by a fragment, such as a branch's reviews
// (#reviews) or a file's changes (#file-2), into view: once each time the reader arrives at the address, and in place,
// without drawing the page again, for a link to a part of the page shown. Each test opens its pages through the router and
// the shell, as a browser does. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import "./support/dom.js";
import { ScrolledPage } from "./support/scrolledpage.js";

mock.timers.enable({ apis: ["setTimeout"] });
const app = document.createElement("div");
document.body.append(app);
const withID = (el, id) => el.id === id ? el : el.children.map((child) => withID(child, id)).find(Boolean) ?? null;
document.getElementById = (id) => id === "app" ? app : withID(document.body, id);
const listeners = {}; // what the router hears of the window, by the event's type
globalThis.window = globalThis;
globalThis.addEventListener = (type, listener) => { listeners[type] = listener; };
globalThis.location = { origin: "https://console.test" };
const addressing = (to) => {
  const { href, pathname, search, hash } = new URL(to, "https://console.test");
  Object.assign(location, { href, pathname, search, hash });
};
addressing("/");
globalThis.history = { state: null, replaceState: (state, title, to) => addressing(to), pushState: (state, title, to) => addressing(to) };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const stored = new Map(); // what this browser keeps, by key
globalThis.localStorage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.requestAnimationFrame = () => 0;
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;

// The page as a browser lays it out: an element is where its top says, in pixels down the page, unless a class or its
// own hidden hides it.
let scrolled; // what scrolls the page
const hides = (el) => el.hidden || el.matches(".app-pending") || (el.matches(".diff-file-viewed") && !!el.closest(".diff-hide-viewed"))
  || (el.matches(".diff-card") && !!el.closest(".diff-only-commented") && !el.matches(".diff-file-commented, .diff-file-linked"));
const shows = (el) => el.isConnected && !hides(el) && (!el.parentElement || shows(el.parentElement));
Object.assign(document.body.constructor.prototype, {
  getClientRects() { return shows(this) ? [{}] : []; },
  getBoundingClientRect() { return { top: (this.top ?? 0) - scrolled.scrollTop }; },
  scrollIntoView({ block }) {
    assert.equal(block, "start");
    scrolled.scrollTo({ top: this.top ?? 0 });
  },
});
const observers = new Set(); // the observers at work, each with what it watches
class Observer {
  constructor(callback) { Object.assign(this, { callback, watched: [] }); }
  observe(el) { this.watched.push(el); observers.add(this); }
  disconnect() { observers.delete(this); }
}
globalThis.MutationObserver = class extends Observer {};
globalThis.ResizeObserver = class extends Observer {};
// drawn waits until the page has drawn what it read, and has the observers hear of it, as a browser does before it
// paints: of a change to the page first, then of what it makes of the sizes of what shows.
async function drawn() {
  for (let i = 0; i < 30; i++) await new Promise(setImmediate);
  for (const kind of [MutationObserver, ResizeObserver]) {
    for (const o of [...observers]) if (o instanceof kind && (kind === MutationObserver || o.watched.some(shows))) o.callback();
  }
}

const diffOf = (...paths) => ({ base: "b0", head: "h1", additions: 1, deletions: 0, filesLeftOut: 0, files: paths.map((path) => ({ path, status: "modified", additions: 1, deletions: 0, object: path,
  hunks: [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 1, lines: [{ kind: "added", text: "x", newLine: 1 }] }] })) });
let viewedFiles = {}; // the viewer's Viewed marks
// answers are what the API answers, by path under /v1; a read of anything else waits for good.
const branch = "/orgs/acme/repos/web/branches/x";
const answers = {
  "/orgs/acme": () => ({ slug: "acme", name: "Acme", visibility: "public", viewerPermissions: [] }),
  "/orgs/acme/repos/web": () => ({ id: "r1", slug: "web", name: "Web", description: "", visibility: "public", viewerPermissions: ["repo.read"] }),
  "/orgs/nobody": () => ({ status: 404 }), "/auth/providers": () => ({ providers: [], seeded: [] }),
  [branch + "/diff"]: () => diffOf("a.go", "b.go"), [branch + "/viewed"]: () => ({ files: viewedFiles }), [branch + "/chat"]: () => ({ threads: [], updatesCursor: "c1" }),
};
let held = null; // what the API's answers wait for
globalThis.fetch = async (url) => {
  const answer = answers[new URL(url, "https://console.test").pathname.replace(/^\/v1/, "")];
  if (!answer) return new Promise(() => {});
  await held;
  const body = answer(), status = body.status || 200;
  return { status, ok: status < 400, headers: { get: () => null }, json: async () => body };
};

const { repoPages } = await import("../public/assets/lib/assets.js");
const { diffView } = await import("../public/assets/lib/diff.js");
const { foldedFiles } = await import("../public/assets/lib/folds.js");
const { go, render, show } = await import("../public/assets/lib/router.js");
let sections; // answers what a branch's page shows, each time it draws
let drawnCount = 0; // how many times a branch's page drew
repoPages.set("branches", { nav: { label: "Branches", order: 1 }, default: () => { drawnCount++; return sections(); } });
repoPages.set("commits", { nav: { label: "Commits", order: 2 }, default: () => [part("commits")] });

// part is a part of a page, top pixels down it.
function part(id, { top = 900, hidden = false } = {}) {
  return Object.assign(document.createElement("section"), { id, top, hidden });
}
const main = () => app.querySelector("main");
// loaded is the Console's first load at address, whose page shows what drawnSections answers.
async function loaded(address, drawnSections) {
  app.replaceChildren();
  observers.clear();
  scrolled = new ScrolledPage({ height: 3000 });
  sections = drawnSections;
  addressing(address);
  show("load");
  await drawn();
}
// linked is a link followed to address, and cameBack Back or Forward to it, or a link to a fragment, each of which the
// browser follows by itself and says so with popstate.
async function linked(address) {
  go(address);
  await drawn();
}
async function cameBack(address) {
  addressing(address);
  listeners.popstate();
  await drawn();
}
// The first page builds the shell, which names what scrolls it; each test puts a page of its own in its place.
await loaded("/acme/web/branches/x", () => []);

test("a page opens at the part its address names", async (t) => {
  const cases = [
    { name: "a part of the page", address: "/acme/web/branches/x#reviews", parts: [["reviews"]], want: 900 },
    { name: "a file's changes, on a tab", address: "/acme/web/branches/x?tab=changes#file-2", parts: [["file-1", { top: 200 }], ["file-2"]], want: 900 },
    { name: "no fragment", address: "/acme/web/branches/x", parts: [["reviews"]], want: 0 },
    { name: "a part the page doesn't have", address: "/acme/web/branches/x#nothing", parts: [["reviews"]], want: 0 },
    { name: "a part that doesn't show", address: "/acme/web/branches/x#reviews", parts: [["reviews", { hidden: true }]], want: 0 },
    { name: "a part of the shell, not of the page", address: "/acme/web/branches/x#outside", parts: [["reviews"]], want: 0 },
    { name: "a message, which the conversation opens", address: "/acme/web/branches/x#message-m1", parts: [["message-m1"]], want: 0 },
    { name: "a thread, which the conversation opens", address: "/acme/web/branches/x#thread-t1", parts: [["thread-t1"]], want: 0 },
  ];
  const outside = part("outside");
  document.body.append(outside);
  for (const c of cases) {
    const drawnSections = () => c.parts.map((args) => part(...args));
    await t.test(c.name + ", as the Console loads", async () => {
      await loaded(c.address, drawnSections);
      assert.equal(scrolled.scrollTop, c.want);
    });
    await t.test(c.name + ", by a link from another page", async () => {
      await loaded("/acme/web/commits", drawnSections);
      scrolled.scrollTo({ top: 300 });
      await linked(c.address);
      assert.equal(scrolled.scrollTop, c.want);
    });
  }
  outside.remove();
});

test("a page goes to a part that draws after it", async (t) => {
  const cases = [
    { name: "while its reader waits at its top", meanwhile() {}, want: 900 },
    { name: "unless its reader scrolled", meanwhile: () => scrolled.scrollTo({ top: 200 }), want: 200 },
    { name: "unless its reader scrolled, and came back up", meanwhile: () => [200, 0].forEach((top) => scrolled.scrollTo({ top })), want: 0 },
    { name: "unless it has long been drawn", meanwhile: () => mock.timers.tick(5000), want: 0 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      await loaded("/acme/web/branches/x#reviews", () => [part("description", { top: 100 })]);
      c.meanwhile();
      main().append(part("reviews"));
      await drawn();
      assert.equal(scrolled.scrollTop, c.want);
    });
  }
});

test("a page stays at its place as the parts above it draw", async (t) => {
  const cases = [
    { name: "until they have", then() {}, want: 1400 },
    { name: "unless its reader scrolls", then: () => scrolled.scrollTo({ top: 880 }), want: 880 },
    { name: "unless it has long been drawn", then: () => mock.timers.tick(5000), want: 900 },
    { name: "unless another page opens", then: () => linked("/acme/web/commits"), want: 0 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      await loaded("/acme/web/branches/x#reviews", () => [part("reviews")]);
      const reviews = document.getElementById("reviews");
      await c.then();
      reviews.top = 1400;
      await drawn();
      assert.equal(scrolled.scrollTop, c.want);
    });
  }
});

// A page draws itself again after an action on it, such as a description's Save, and shows its top then.
test("a page drawn again at the address shown goes to its part no more", async (t) => {
  const reviewed = "/acme/web/branches/x#reviews";
  const cases = [
    { name: "once its reader scrolled", first: () => loaded(reviewed, sections), then: () => scrolled.scrollTo({ top: 300 }), want: 0 },
    { name: "once it has long been drawn", first: () => loaded(reviewed, sections), then: () => mock.timers.tick(5000), want: 0 },
    { name: "after a link to the part, in place", first: () => loaded("/acme/web/branches/x", sections).then(() => cameBack(reviewed)), then: () => scrolled.scrollTo({ top: 300 }), want: 0 },
    { name: "but for one still opening", first: () => loaded(reviewed, sections), then() {}, want: 900 },
    { name: "but for a link to its address, which arrives there again", first: () => loaded(reviewed, sections), then: () => scrolled.scrollTo({ top: 300 }), again: () => linked(reviewed), want: 900 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      sections = () => [part("reviews")];
      await c.first();
      assert.equal(scrolled.scrollTop, 900);
      c.then();
      if (c.again) await c.again();
      else {
        render();
        await drawn();
      }
      assert.equal(scrolled.scrollTop, c.want);
    });
  }
});

test("a move to a part of the page shown brings it into view and draws nothing", async (t) => {
  const cases = [
    { name: "a part of the page", to: "/acme/web/branches/x?tab=changes#reviews", want: { drawnCount: 0, top: 900 } },
    { name: "a part the page doesn't have", to: "/acme/web/branches/x?tab=changes#nothing", want: { drawnCount: 1, top: 0 } },
    { name: "the page itself", to: "/acme/web/branches/x?tab=changes", want: { drawnCount: 1, top: 0 } },
    { name: "a message of its conversation", to: "/acme/web/branches/x?tab=changes#message-m1", want: { drawnCount: 1, top: 0 } },
    { name: "another of its tabs, with a part of that name", to: "/acme/web/branches/x#reviews", want: { drawnCount: 1, top: 900 } },
    { name: "another page, with a part of that name", to: "/acme/web/branches/y?tab=changes#reviews", want: { drawnCount: 1, top: 900 } },
    { name: "a page that a panel took the place of", before: () => linked("/nobody"), to: "/acme/web/branches/x?tab=changes#reviews", want: { drawnCount: 1, top: 900 } },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      await loaded("/acme/web/branches/x?tab=changes", () => [part("reviews"), part("message-m1")]);
      scrolled.scrollTo({ top: 40 });
      await c.before?.();
      drawnCount = 0;
      await cameBack(c.to);
      assert.deepEqual({ drawnCount, top: scrolled.scrollTop }, c.want);
    });
  }
});

test("Back to a part of the page left draws that page, though the next one still loads", async () => {
  const { promise, resolve } = Promise.withResolvers();
  await loaded("/acme/web/branches/x#reviews", () => [part("reviews")]);
  held = promise;
  await linked("/acme/web/commits");
  assert.ok(document.getElementById("reviews"), "the page left shows until the next one draws");
  await cameBack("/acme/web/branches/x#reviews");
  resolve();
  held = null;
  await drawn();
  assert.deepEqual({ reviews: !!document.getElementById("reviews"), commits: !!document.getElementById("commits"), top: scrolled.scrollTop }, { reviews: true, commits: false, top: 900 });
});

test("a page outside the shell opens at its top, and stays where it is read as it draws again", async () => {
  await loaded("/acme/web/branches/x", () => [part("reviews")]);
  scrolled.scrollTo({ top: 700 });
  await linked("/nobody");
  assert.equal(scrolled.scrollTop, 0);
  scrolled.scrollTo({ top: 120 });
  render();
  await drawn();
  assert.equal(scrolled.scrollTop, 120);
});

test("a file's changes show, unfolded, each time the reader arrives at them", async (t) => {
  const changes = "/acme/web/branches/x?tab=changes", secondFile = changes + "#file-2";
  // The changes of a.go and b.go, with their conversation and the viewer's Viewed marks.
  const changed = async () => {
    const parts = await diffView(branch + "/diff", { blob: () => "/acme/web/blob" }, null, { key: "branch:x", chat: branch + "/chat" }, branch + "/viewed");
    Object.assign(withID(parts[0], "file-2"), { top: 900 });
    return parts;
  };
  const secondViewed = { "b.go": { object: "b.go" } };
  const read = () => {
    const card = document.getElementById("file-2");
    return { showing: shows(card), folded: card.classList.contains("diff-file-viewed"), top: scrolled.scrollTop };
  };
  const atIt = { showing: true, folded: false, top: 900 };
  const cases = [
    { name: "a file Not viewed hides", shown: "not-viewed", viewed: secondViewed, moves: [], want: atIt },
    { name: "a file With comments leaves out", shown: "with-comments", viewed: {}, moves: [], want: atIt },
    { name: "a file viewed, which its page folds", shown: "all", viewed: secondViewed, moves: [], want: atIt },
    { name: "on Back from another page", shown: "not-viewed", viewed: secondViewed, moves: [() => linked("/acme/web/commits"), () => cameBack(secondFile)], want: atIt },
    { name: "by another link to them", shown: "not-viewed", viewed: secondViewed, moves: [() => linked("/acme/web/commits"), () => linked(secondFile)], want: atIt },
    { name: "in place, by a link to a file hidden", from: changes, shown: "not-viewed", viewed: secondViewed, moves: [() => cameBack(secondFile)], want: atIt, drawnCount: 1 },
    { name: "in place, by a link to a file folded", from: changes, shown: "all", viewed: secondViewed, moves: [() => cameBack(secondFile)], want: atIt, drawnCount: 1 },
    { name: "but not as the page draws again once it is read", shown: "not-viewed", viewed: secondViewed,
      moves: [() => mock.timers.tick(5000), async () => { render(); await drawn(); }], want: { showing: false, folded: true, top: 0 } },
    { name: "but not for another file", from: changes + "#file-1", shown: "not-viewed", viewed: secondViewed, moves: [], want: { showing: false, folded: true, top: 0 } },
    { name: "but not for a file the changes don't have", from: changes + "#file-3", shown: "not-viewed", viewed: secondViewed, moves: [], want: { showing: false, folded: true, top: 0 } },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      stored.set("cobranch.diff.shown", c.shown);
      viewedFiles = c.viewed;
      drawnCount = 0;
      await loaded(c.from ?? secondFile, changed);
      for (const move of c.moves) await move();
      assert.deepEqual(read(), c.want);
      if (c.drawnCount) assert.equal(drawnCount, c.drawnCount, "how many times the page drew");
    });
  }
});

test("a file its reader collapsed on a commit expands at a link to it, as its button says", async () => {
  const folds = foldedFiles("collapsed", { getItem: () => '["b.go"]', setItem() {}, removeItem() {} });
  await loaded("/acme/web/branches/x#file-2", () => diffView(branch + "/diff", { blob: () => "/acme/web/blob" }, null, null, null, null, folds));
  const card = document.getElementById("file-2"), button = card.querySelector("button");
  assert.deepEqual({ folded: card.classList.contains("diff-card-folded"), says: button.getAttribute("aria-label"), expanded: button.getAttribute("aria-expanded") },
    { folded: false, says: "Collapse b.go", expanded: "true" });
});
