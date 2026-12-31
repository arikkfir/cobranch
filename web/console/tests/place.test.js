// Tests of lib/place.js, which brings the part of a page that its address names by a fragment, such as a branch's reviews
// (#reviews) or a file's changes (#file-2), into view: once each time the reader arrives at the address, and in place,
// without drawing the page again, for a link to a part of the page shown; and of the way back to a page's list (lib/router.js returnToList). A page without one opens where its reader left
// it, on Back, Forward and a reload, and at its top by a link. Each test opens its pages through the router and the shell,
// as a browser does. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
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
// The browser's history: its entries, each an address and its state, and the index of the one shown.
let entries = [{ address: "/", state: null }], shownIndex = 0;
globalThis.history = {
  get state() { return entries[shownIndex].state; },
  replaceState(state, title, address = entries[shownIndex].address) {
    entries[shownIndex] = { address, state };
    addressing(address);
  },
  pushState(state, title, address) {
    entries = [...entries.slice(0, ++shownIndex), { address, state }];
    addressing(address);
  },
};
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
const hides = (el) => el.hidden || el.matches(".app-pending") || (el.matches(".diff-card") && !!el.closest(".diff-only-commented") && !el.matches(".diff-file-commented, .diff-file-linked"));
const shows = (el) => el.isConnected && !hides(el) && (!el.parentElement || shows(el.parentElement));
Object.assign(document.body.constructor.prototype, {
  getClientRects() { return shows(this) ? [{}] : []; },
  getBoundingClientRect() { return { top: (this.top ?? 0) - scrolled.scrollTop }; },
  scrollIntoView({ block }) {
    assert.equal(block, this.matches(".code-line, .notice") ? "center" : "start");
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
// answers are what the API answers, by path under /v1; a read of anything else waits for good.
const branch = "/orgs/acme/repos/web/branches/x";
const answers = {
  "/orgs/acme": () => ({ slug: "acme", name: "Acme", visibility: "public", viewerPermissions: [] }),
  "/orgs/acme/repos/web": () => ({ id: "r1", slug: "web", name: "Web", description: "", visibility: "public", viewerPermissions: ["repo.read"] }),
  "/orgs/nobody": () => ({ status: 404 }), "/auth/providers": () => ({ providers: [], seeded: [] }),
  [branch + "/diff"]: () => diffOf("a.go", "b.go"), [branch + "/timeline"]: () => ({ entries: [], updatesCursor: "c1" }),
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
const { repositoryFiles } = await import("../public/assets/lib/code.js");
const { commitChanges } = await import("../public/assets/lib/commitchanges.js");
const { keepPageCount, keptPageCount, readsEnd, settle } = await import("../public/assets/lib/place.js");
const { go, redirect, render, returnToList, show } = await import("../public/assets/lib/router.js");
const { setCarried } = await import("../public/assets/lib/state.js");
let sections; // answers what a branch's page shows, each time it draws
let drawnCount = 0; // how many times a branch's page drew
let heldSections = null; // what a page waits for to draw, once the shell has it
const { list } = await import("../public/assets/pages/repo/branches.js");
repoPages.set("branches", { nav: { label: "Branches", order: 1 }, list, default: async () => { drawnCount++; await heldSections; return sections(); } });
repoPages.set("commits", { nav: { label: "Commits", order: 2 }, default: async () => { await heldSections; return [part("commits")]; } });

// part is a part of a page, top pixels down it.
function part(id, { top = 900, hidden = false } = {}) {
  return Object.assign(document.createElement("section"), { id, top, hidden });
}
const main = () => app.querySelector("main");
// loaded is the Console's load at address, whose page shows what drawnSections answers: its first, or a reload, which the
// browser's history has state for.
async function loaded(address, drawnSections, state = null) {
  app.replaceChildren();
  observers.clear();
  scrolled = new ScrolledPage({ height: 3000 });
  sections = drawnSections;
  delete history.scrollRestoration;
  history.replaceState(state, "", address);
  show("load");
  await drawn();
}
// linked is a link followed to address; cameTo an address new to the reader that the browser goes to by itself, as it does
// for a link to a fragment, and stepped so many entries of its history back or forward: it says both with popstate.
async function linked(address) {
  go(address);
  await drawn();
}
async function cameTo(address) {
  history.pushState(null, "", address);
  listeners.popstate();
  await drawn();
}
async function stepped(count) {
  shownIndex += count;
  addressing(entries[shownIndex].address);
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

// A page draws itself again after an action on it, such as a description's Save.
test("a page drawn again at the address shown stays where its reader is, and goes to its part no more", async (t) => {
  const reviewed = "/acme/web/branches/x#reviews";
  const cases = [
    { name: "once its reader scrolled", first: () => loaded(reviewed, sections), then: () => scrolled.scrollTo({ top: 300 }), want: 300 },
    { name: "once its reader scrolled to its top", first: () => loaded(reviewed, sections), then: () => scrolled.scrollTo({ top: 0 }), want: 0 },
    { name: "once it has long been drawn, though its part is elsewhere by then", first: () => loaded(reviewed, sections), then() { mock.timers.tick(5000); sections = () => [part("reviews", { top: 1400 })]; }, want: 900 },
    { name: "after a link to the part, in place", first: () => loaded("/acme/web/branches/x", sections).then(() => cameTo(reviewed)), then: () => scrolled.scrollTo({ top: 300 }), want: 300 },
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

test("a page drawn again that is shorter at first takes its reader back as it grows, wherever they read meanwhile", async (t) => {
  const cases = [
    { name: "where they were", meanwhile() {}, want: 700 },
    { name: "where they scrolled before it showed", meanwhile: () => scrolled.scrollTo({ top: 1000 }), want: 1000 },
    { name: "but not once they scroll it themselves", meanwhile() {}, then: () => scrolled.scrollTo({ top: 50 }), want: 50 },
  ];
  for (const { name, meanwhile, then = () => {}, want } of cases) {
    await t.test(name, async (t) => {
      t.after(() => { heldSections = null; });
      await loaded("/acme/web/branches/x", () => [part("reviews")]);
      scrolled.scrollTo({ top: 700 });
      const { promise, resolve } = Promise.withResolvers();
      heldSections = promise;
      render();
      for (let i = 0; i < 30; i++) await new Promise(setImmediate);
      meanwhile();
      scrolled.scrollHeight = 800;
      resolve();
      await drawn();
      then();
      scrolled.scrollHeight = 3000;
      await drawn();
      assert.equal(scrolled.scrollTop, want);
    });
  }
});

test("a page drawn again shows what went wrong at its top, and stays there as it grows", async () => {
  await loaded("/acme/web/branches/x", () => [part("reviews")]);
  scrolled.scrollTo({ top: 700 });
  setCarried(new Error("Merged, but the branch was kept"));
  render();
  await drawn();
  await drawn();
  assert.deepEqual([main().querySelector(".notice").textContent, scrolled.scrollTop], ["Merged, but the branch was kept", 0]);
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
      await cameTo(c.to);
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
  await cameTo("/acme/web/branches/x#reviews");
  resolve();
  held = null;
  await drawn();
  assert.deepEqual({ reviews: !!document.getElementById("reviews"), commits: !!document.getElementById("commits"), top: scrolled.scrollTop }, { reviews: true, commits: false, top: 900 });
});

test("the browser leaves its reader's place to the Console, which has pages to draw first", async () => {
  await loaded("/acme/web/branches/x", () => []);
  assert.equal(history.scrollRestoration, "manual");
});

test("a page opens where its reader left it", async (t) => {
  const page = "/acme/web/branches/x", next = "/acme/web/commits";
  // rested has the page stand still at top until its place is kept.
  const rested = (top) => {
    scrolled.scrollTo({ top });
    mock.timers.tick(400);
  };
  // reloaded is a reload, which the browser tells the page of before it leaves it.
  const reloaded = () => {
    listeners.beforeunload();
    return loaded(location.pathname + location.search + location.hash, sections, history.state);
  };
  // scrolledBefore has the reader move to another page by move, and scroll the one before it, which shows until the other
  // has read its repository and drawn.
  const scrolledBefore = async (move) => {
    const reads = Promise.withResolvers(), draws = Promise.withResolvers();
    [held, heldSections] = [reads.promise, draws.promise];
    await move();
    rested(500);
    reads.resolve();
    await drawn();
    rested(400);
    draws.resolve();
    held = heldSections = null;
    await drawn();
  };
  const cases = [
    { name: "on Back from a link, clicked as soon as it scrolled", moves: [() => scrolled.scrollTo({ top: 700 }), () => linked(next), () => stepped(-1)], want: 700 },
    { name: "on Forward", moves: [() => linked(next), () => rested(400), () => stepped(-1), () => stepped(1)], want: 400 },
    { name: "at its top, below which it had been", moves: [() => rested(700), () => rested(0), () => linked(next), () => scrolled.scrollTo({ top: 300 }), () => stepped(-1)], want: 0 },
    { name: "on Back to its first tab", moves: [() => rested(700), () => linked(page + "?tab=changes"), () => stepped(-1)], want: 700 },
    { name: "on Back while it scrolls on, but for the last of it", want: 700,
      moves: [() => rested(100), () => [250, 400, 550, 700].forEach((top) => { scrolled.scrollTo({ top }); mock.timers.tick(100); }), () => cameTo(next), () => stepped(-1)] },
    { name: "on a reload, as soon as it scrolled", moves: [() => scrolled.scrollTo({ top: 700 }), reloaded], want: 700 },
    { name: "on a reload of a page that couldn't go back there", want: 700,
      moves: [() => rested(700), () => linked(next), () => { scrolled.scrollHeight = 600; }, () => stepped(-1), () => mock.timers.tick(5000), reloaded] },
    { name: "beside a message that its conversation opens", from: page + "#message-m1", moves: [() => rested(700), () => linked(next), () => stepped(-1)], want: 700 },
    { name: "at an address that leads on to its new one", moves: [() => rested(700), () => linked(next), () => stepped(-1), async () => { redirect("/acme/web/branches/y"); await drawn(); }], want: 700 },
    { name: "whatever its reader did to the page before it, which still showed", moves: [() => rested(700), () => linked(next), () => scrolledBefore(() => stepped(-1))], want: 700 },
    { name: "but at its top by a link", moves: [() => rested(700), () => linked(next), () => linked(page)], want: 0 },
    { name: "at its top on Forward, though the page before it was scrolled while it still showed", moves: [() => scrolledBefore(() => linked(next)), () => stepped(-1), () => stepped(1)], want: 0 },
    { name: "but at its top once a list with another filter takes its place", moves: [() => rested(700), async () => { go(page + "?q=late", true); await drawn(); }], want: 0 },
    { name: "but at the part its address names, which wins", from: page + "#reviews", moves: [() => rested(300), () => linked(next), () => stepped(-1)], want: 900 },
    { name: "at an address whose part it no longer has", from: page + "#file-9", moves: [() => rested(700), () => linked(next), () => stepped(-1)], want: 700 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      await loaded(c.from ?? page, () => [part("reviews"), part("message-m1")]);
      for (const move of c.moves) await move();
      assert.equal(scrolled.scrollTop, c.want);
    });
  }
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

// The place is in the state of the address's entry, which a change of the address in place would otherwise drop. Only go
// drops it, since the page it puts in the place of the one shown opens at its top.
test("whoever writes over the address shown keeps its state", () => {
  const assets = new URL("../public/assets/", import.meta.url);
  const modules = readdirSync(assets, { recursive: true }).filter((path) => path.endsWith(".js") && !path.startsWith("vendor/"));
  const written = modules.flatMap((path) => [...readFileSync(new URL(path, assets), "utf8").matchAll(/history(?:\.replaceState\(|\[).*/g)].map(([call]) => ({ path, call })));
  assert.ok(written.length > 0);
  assert.deepEqual(written.filter(({ call }) => !/^history\.replaceState\((history\.state,|\{ \.\.\.history\.state,)/.test(call)),
    [{ path: "lib/router.js", call: 'history.replaceState(null, "", addressAt(path));' }]);
});

test("Escape on a branch's page returns to the branches as its viewer left them", async (t) => {
  const list = "/acme/web/branches", x = list + "/x", review = x + "?tab=changes";
  // returned presses Escape, and says that the page had a list to go to.
  const returned = async () => {
    assert.equal(returnToList(), true);
    await drawn();
  };
  const scrolledTo = (top) => () => { scrolled.scrollTo({ top }); mock.timers.tick(400); };
  // wantIndex is which of the history's entries shows, from the one that the test opens at.
  const cases = [
    { name: "with their filters, at their place", from: list + "?status=ready", moves: [scrolledTo(700), () => linked(x), returned], want: list + "?status=ready", wantIndex: 0, wantTop: 700 },
    { name: "from one of its stops", from: list + "?status=ready", moves: [() => linked(x), () => linked(x + "?tab=checks"), returned], want: list + "?status=ready", wantIndex: 0 },
    { name: "from another branch, which the first one led to", from: list + "?status=ready", moves: [() => linked(x), () => linked(list + "/y"), returned], want: list + "?status=ready", wantIndex: 0 },
    { name: "after a reload", from: list + "?status=ready", moves: [() => linked(x), () => loaded(x, sections, history.state), returned], want: list + "?status=ready", wantIndex: 0 },
    { name: "all of them, from a link to the branch", from: x, moves: [returned], want: list, wantIndex: 1 },
    { name: "all of them, when another page led to it since", from: list + "?status=ready", moves: [() => linked("/acme/web/commits"), () => linked(x), returned], want: list, wantIndex: 3 },
    { name: "by way of the branch, from the review of its change", from: list + "?status=ready", moves: [() => linked(x), () => linked(review), returned], want: x, wantIndex: 1 },
    { name: "from the review in two steps", from: list + "?status=ready", moves: [() => linked(x), () => linked(review), returned, returned], want: list + "?status=ready", wantIndex: 0 },
  ];
  history.go = stepped;
  for (const { name, from, moves, want, wantIndex, wantTop = 0 } of cases) {
    await t.test(name, async () => {
      await loaded(from, () => [part("reviews")]);
      const firstIndex = shownIndex;
      for (const move of moves) await move();
      assert.deepEqual([location.pathname + location.search, shownIndex - firstIndex, scrolled.scrollTop], [want, wantIndex, wantTop]);
    });
  }
  await t.test("and does nothing on the list, nor before the page moved to shows", async () => {
    await loaded(list, () => [part("reviews")]);
    assert.equal(returnToList(), false);
    await loaded(x, () => [part("reviews")]);
    go(list + "/y");
    assert.deepEqual([returnToList(), location.pathname], [false, list + "/y"]);
    await drawn();
  });
});

// filePage draws a.go, a file of 40 lines, or, while isDown, that it can't be read.
let isDown = false;
const filePage = () => repositoryFiles({ org: { slug: "acme" }, repo: { slug: "web", name: "Web" }, path: "/orgs/acme/repos/web",
  at: { blob: () => "/blob", tree: () => "/tree", raw: () => "/raw", history: () => "/history", commit: () => "/commit" }, rest: ["c0", "a.go"], can: () => false, follow() {}, recrumb() {}, again: false }, true);
Object.assign(answers, { "/orgs/acme/repos/web/branches": () => ({ branches: [{ name: "main" }] }), "/orgs/acme/repos/web/tags": () => ({ tags: [] }), "/orgs/acme/repos/web/commits": () => ({ commits: [] }),
  "/orgs/acme/repos/web/blob": () => isDown ? { status: 500 } : { kind: "blob", name: "a.go", path: "a.go", commitSHA: "c0", text: "a\n".repeat(40), size: 80, mode: "100644" } });

test("Try again, on a file that Back couldn't read, takes the reader back to their place in it", async () => {
  await loaded("/acme/web/branches/x", filePage);
  scrolled.scrollTo({ top: 250 });
  await linked("/acme/web/commits");
  // The page that says so is short, and stands for longer than a page goes back to its place.
  isDown = true;
  scrolled.scrollHeight = 600;
  await stepped(-1);
  mock.timers.tick(5000);
  isDown = false;
  scrolled.scrollHeight = 3000;
  main().querySelectorAll("button").find(({ textContent }) => textContent.includes("Try again")).click();
  await drawn();
  assert.equal(scrolled.scrollTop, 250);
});

test("the lines that an address names win over the place their file was left at", async () => {
  await loaded("/acme/web/branches/x#L30", filePage);
  scrolled.scrollTo({ top: 700 });
  await linked("/acme/web/commits");
  const frames = [], { requestAnimationFrame } = globalThis, { dispatchEvent } = document;
  globalThis.requestAnimationFrame = (frame) => frames.push(frame);
  await stepped(-1);
  assert.equal(scrolled.scrollTop, 700);
  main().querySelectorAll(".code-line")[29].top = 1200;
  // A browser tells of the sizes that a frame's work made in that frame, and of its scroll in the next one.
  document.dispatchEvent = () => {};
  frames.forEach((frame) => frame());
  await drawn();
  Object.assign(document, { dispatchEvent });
  globalThis.requestAnimationFrame = requestAnimationFrame;
  assert.equal(scrolled.scrollTop, 1200);
});

test("a page that goes back to its place goes to the part its address names once that shows", async (t) => {
  const cases = [
    { name: "though it draws late", meanwhile() {}, want: 900 },
    { name: "unless its reader scrolled", meanwhile: () => scrolled.scrollTo({ top: 200 }), want: 200 },
    { name: "and stays at it as the parts above it draw", meanwhile() {}, then: async () => { document.getElementById("reviews").top = 1400; await drawn(); }, want: 1400 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      await loaded("/acme/web/branches/x#reviews", () => [part("description", { top: 100 })]);
      scrolled.scrollTo({ top: 700 });
      await linked("/acme/web/commits");
      await stepped(-1);
      assert.equal(scrolled.scrollTop, 700);
      c.meanwhile();
      main().append(part("reviews"));
      await drawn();
      await c.then?.();
      assert.equal(scrolled.scrollTop, c.want);
      assert.equal(scrolled.style.overflowAnchor, "", "the browser holds still what shows");
    });
  }
});

// A list that reads on as it scrolls asks how far its reader had read it, before it shows (lib/issuegroups.js).
test("a page that goes back to its place knows how much its reader had read of its lists", async (t) => {
  const page = "/acme/web/branches/x", away = () => linked("/acme/web/commits");
  const cases = [
    { name: "on Back", moves: [away, () => stepped(-1)], want: 3 },
    { name: "read once the page stood still", moves: [() => mock.timers.tick(400), () => keepPageCount("/issues", 4), () => mock.timers.tick(400), () => cameTo("/acme/web/commits"), () => stepped(-1)], want: 4 },
    { name: "after a move to a part of it, which draws nothing", moves: [() => cameTo(page + "#reviews"), settle, away, () => stepped(-1)], want: 3 },
    { name: "but not by a link to it", moves: [away, () => linked(page)], want: 0 },
    { name: "nor as it draws again once it is back", moves: [away, () => stepped(-1), settle, async () => { render(); await drawn(); }], want: 0 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      let count = null;
      await loaded(page, () => {
        count = keptPageCount("/issues");
        return [part("reviews")];
      });
      keepPageCount("/issues", 3);
      scrolled.scrollTo({ top: 700 });
      for (const move of c.moves) await move();
      assert.equal(count, c.want);
    });
  }
});

// A page that draws in steps is shorter at first than it was, and what draws above its reader's place moves it.
test("a page goes back to its place as it draws", async (t) => {
  // Each page shows 600 of its pixels, so one of 800 is scrolled to 200 at most.
  const cases = [
    { name: "as far as it is tall", then() {}, want: 200 },
    { name: "once it is tall enough", then: () => grown(3000), want: 700 },
    { name: "again as the parts above it draw", then: async () => { await grown(3000); scrolled.scrollTop = 1100; await drawn(); }, want: 700 },
    { name: "though it gets shorter meanwhile", then: async () => { scrolled.scrollHeight = 700; scrolled.scrollTo({ top: 200 }); await grown(3000); }, want: 700 },
    { name: "unless its reader scrolled", then: async () => { scrolled.scrollTo({ top: 90 }); await grown(3000); }, want: 90 },
    { name: "unless it has long been drawn", then: async () => { mock.timers.tick(5000); await grown(3000); }, want: 200 },
    { name: "and keeps that place, though its reader left before it was as tall", then: async () => { await linked("/acme/web/commits"); scrolled.scrollHeight = 3000; await stepped(-1); }, want: 700 },
  ];
  const grown = async (height) => {
    scrolled.scrollHeight = height;
    await drawn();
  };
  for (const c of cases) {
    await t.test(c.name, async () => {
      await loaded("/acme/web/branches/x", () => [part("reviews")]);
      scrolled.scrollTo({ top: 700 });
      await linked("/acme/web/commits");
      scrolled.scrollHeight = 800;
      await stepped(-1);
      await c.then();
      assert.equal(scrolled.scrollTop, c.want);
    });
  }
});

test("a page's scroll anchoring is off only while it goes back to its place", async () => {
  await loaded("/acme/web/branches/x#reviews", () => [part("reviews")]);
  assert.equal(scrolled.style.overflowAnchor, "");
  await loaded("/acme/web/branches/x", () => [part("reviews")]);
  scrolled.scrollTo({ top: 700 });
  await linked("/acme/web/commits");
  assert.equal(scrolled.style.overflowAnchor, "");
  await stepped(-1);
  assert.equal(scrolled.style.overflowAnchor, "none");
  scrolled.scrollTo({ top: 500 });
  assert.equal(scrolled.style.overflowAnchor, "");
});

// A log that grows keeps whoever reads the page's end there (lib/logview.js).
test("readsEnd", async (t) => {
  t.after(() => { heldSections = null; });
  // drawnAgain draws the page again, whose reader scrolls to top before it shows.
  const drawnAgain = async (top) => {
    const { promise, resolve } = Promise.withResolvers();
    heldSections = promise;
    render();
    for (let i = 0; i < 30; i++) await new Promise(setImmediate);
    scrolled.scrollTo({ top });
    resolve();
    await drawn();
  };
  const cases = [
    { name: "a page drawn again, whose reader scrolled to its end before it showed", top: 700, moves: [() => drawnAgain(2400)], want: true },
    { name: "a page drawn again, whose reader scrolled up from its end before it showed", top: 2400, moves: [() => drawnAgain(700)], want: false },
    { name: "a page opened by a link, short until its log fills", moves: [() => linked("/acme/web/commits")], want: true },
    { name: "a page on its way back to a place above its end", top: 700, moves: [() => linked("/acme/web/commits"), () => stepped(-1)], want: false },
    { name: "a page on its way back to its end", top: 2400, moves: [() => linked("/acme/web/commits"), () => stepped(-1)], want: true },
    { name: "a page back at its place, whose reader scrolled on to its end", top: 700, moves: [() => linked("/acme/web/commits"), () => stepped(-1), () => scrolled.scrollTo({ top: 100 }), () => scrolled.scrollTo({ top: 200 })], want: true },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      await loaded("/acme/web/branches/x", () => [part("reviews")]);
      if (c.top) scrolled.scrollTo({ top: c.top });
      scrolled.scrollHeight = c.top ? 3000 : 800;
      const [leave, ...others] = c.moves;
      await leave();
      scrolled.scrollHeight = 800;
      scrolled.scrollTo({ top: 200 });
      for (const move of others) await move();
      assert.equal(readsEnd(), c.want);
    });
  }
});

test("a file its reader collapsed on a commit expands at a link to it, as its button says", async (t) => {
  const path = "/orgs/acme/repos/web", key = "cobranch.diff.folded:" + path + "/commits/c1";
  answers[path + "/commits/c1/diff"] = answers[branch + "/diff"];
  stored.set(key, '["b.go"]');
  t.after(() => stored.delete(key));
  await loaded("/acme/web/branches/x#file-2", async () => [await commitChanges({ path, at: { blob: () => "/acme/web/blob" } }, "c1")]);
  const card = document.getElementById("file-2"), button = card.querySelector("button");
  assert.deepEqual({ folded: card.classList.contains("diff-card-folded"), says: button.getAttribute("aria-label"), expanded: button.getAttribute("aria-expanded") },
    { folded: false, says: "Collapse b.go", expanded: "true" });
});
