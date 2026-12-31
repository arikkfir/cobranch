// Tests of a file's page (lib/file.js, lib/filethreads.js): what it says of each kind of file, its blame, the lines its
// reader picks, the commits that changed it and its threads; and of what it shares with a directory's: the ref picker, the
// way to a file (lib/filecrumbs.js) and Go to file (lib/gotofile.js). fileagain.test.js draws one again. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { ScrolledPage } from "./support/scrolledpage.js";

new ScrolledPage();
document.createTextNode = (text) => text;
globalThis.window = globalThis;
globalThis.location = { href: "https://console.test/acme/web/blob/main/a.go", pathname: "/acme/web/blob/main/a.go", origin: "https://console.test", search: "", hash: "" };
let address = ""; // what the page's address was last given
globalThis.history = { replaceState: (state, title, url) => { address = url; }, pushState: (state, title, url) => { address = url; } };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.ResizeObserver = class { observe() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;
globalThis.HTMLTextAreaElement = class { get value() { return this.typed ?? ""; } set value(text) { this.typed = text; } };
let revealed = null; // what the page last brought into view
Object.getPrototypeOf(document.body).scrollIntoView = function () { revealed = this; };
globalThis.setInterval = () => 0; // lib/router.js reports page views every 30 seconds, and the timer would keep this test running

// answers are what the fake REST API answers, by the end of a path: a body, or { status, code, detail } for a refusal. What
// it has no answer for waits for good. posted are the bodies of the changes asked of it.
let answers = {};
const posted = [];
globalThis.fetch = async (url, { method, body } = {}) => {
  const { pathname, search } = new URL(url, "https://console.test"), found = Object.keys(answers).find((path) => (pathname + search).endsWith(path) || pathname.endsWith(path));
  if (method === "POST") posted.push(JSON.parse(body));
  if (!found) return new Promise(() => {});
  const answer = await answers[found], status = answer.status ?? 200;
  return { status, ok: status < 400, headers: { get: (name) => (name === "Link" ? answer.link ?? null : null) }, json: async () => answer };
};
const { h } = await import("../public/assets/lib/dom.js");
const { refPicker, repositoryFiles } = await import("../public/assets/lib/code.js");
const { crumbTrail } = await import("../public/assets/lib/ui/shell.js");

// settled lets what the page asked its API arrive.
const settled = async () => { for (let i = 0; i < 8; i++) await new Promise(setImmediate); };
const at = { blob: (ref, path) => `/acme/web/blob/${ref}/${path}`, tree: (ref, path) => `/acme/web/tree/${ref}/${path}`, raw: () => "/raw", history: (ref, first, path) => `/acme/web/commits/${ref}?path=${path}`,
  commit: (sha) => "/acme/web/commit/" + sha, branchPage: (name) => "/acme/web/branches/" + name, archived: (id) => "/acme/web/archived/" + id, branchIcon: () => h("span", { class: "icon" }) };
const hoursAgo = (hours) => new Date(Date.now() - hours * 3600_000).toISOString();
const noa = { name: "Noa Levi", email: "noa@acme.test" };
const newest = { sha: "c1c1c1c1c1", message: "fix(web): say why\n\nBody", branch: { id: "b1", name: "kfirs-1-why" }, author: { ...noa, at: hoursAgo(2) } };
const middle = { sha: "c2c2c2c2c2", message: "Say it twice", branch: { id: "b2", name: "twice", archived: true }, author: { ...noa, at: hoursAgo(4) } };
const oldest = { sha: "c3c3c3c3c3", message: "Start", author: { ...noa, at: hoursAgo(5) } };
const goFile = { kind: "blob", name: "a.go", path: "a.go", commitSHA: "c0", text: "a\nb\nc\nd\ne\n", size: 10, mode: "100644" };
const repository = { "/branches": { branches: [{ name: "main", head: "c0c0c0c0c0" }] }, "/tags": { tags: [] }, "/commits": { commits: [newest, middle, oldest] }, "/timeline": { entries: [] },
  "/blame": { commits: [newest, oldest], ranges: [{ sha: newest.sha, start: 1, lines: 3 }, { sha: oldest.sha, start: 4, lines: 1 }, { sha: "c4f00d5c4f00d5", start: 5, lines: 1 }] } };

// filePage is the page of the file at path of ref, which the API answers as f, with others beside it: its page and the
// crumbs over it.
async function filePage(f = goFile, { ref = "main", path = f.path ?? "a.go", others = {}, search = "", hash = "", mayPost = false, again = false } = {}) {
  answers = { ...repository, "/blob": f, ...others };
  Object.assign(location, { search, hash });
  let crumbs = [];
  const ctx = { org: { slug: "acme" }, repo: { slug: "web", name: "Web" }, root: "/acme/web", path: "/orgs/acme/repos/web", at, rest: [ref, ...path.split("/")], can: () => mayPost, follow() {}, again, recrumb: (steps) => { crumbs = steps; } };
  const page = h("main", {}, await repositoryFiles(ctx, true));
  if (!again) document.body.replaceChildren(page);
  await settled();
  return { page, crumbs, tools: h("div", {}, crumbs.at(-1)?.tools), tile: (words) => page.querySelectorAll(".tile").find((tile) => tile.firstChild.textContent === words) };
}

test("what a file's page says of it, by what it is", async (t) => {
  const file = { ...goFile, text: undefined };
  const cases = [
    { name: "text", f: goFile, kind: "5 lines of Go", facts: "5 lines · 10 B · Go", tiles: ["File", "Blame", "Commits"], actions: ["Copy", "Copy link", "Raw"] },
    { name: "a program", f: { ...goFile, name: "run.sh", path: "run.sh", mode: "100755" }, kind: "5 lines of Shell", facts: "5 lines · 10 B · Shell · executable", tiles: ["File", "Blame", "Commits"], actions: ["Copy", "Copy link", "Raw"] },
    { name: "one with nothing in it", f: { ...goFile, name: ".keep", path: ".keep", text: "", size: 0 }, kind: "Empty", facts: "0 lines · 0 B", tiles: ["File", "Commits"], actions: ["Copy link", "Raw"], body: "This file is empty." },
    { name: "a document", f: { ...goFile, name: "a.md", path: "a.md", html: "<p>a</p>" }, kind: "5 lines of Markdown", facts: "5 lines · 10 B · Markdown", tiles: ["File", "Blame", "Commits"], actions: ["Preview", "Source", "Copy", "Copy link", "Raw"] },
    { name: "a picture", f: { ...file, name: "a.png", path: "a.png", size: 2048 }, kind: "A picture, 2.0 KiB", facts: "2.0 KiB · PNG", tiles: ["File", "Commits"], actions: ["Copy link", "Download"] },
    { name: "a binary file", f: { ...file, name: "a.wasm", path: "a.wasm", size: 2048, binary: true }, kind: "2.0 KiB", facts: "2.0 KiB · binary", tiles: ["File", "Commits"], actions: ["Copy link"], body: "Not shown" },
    { name: "a large one", f: { ...file, name: "a.sql", path: "a.sql", size: 2 << 20, truncated: true }, kind: "2.0 MiB of SQL", facts: "2.0 MiB · SQL", tiles: ["File", "Commits"], actions: ["Copy link"], body: "Not shown" },
    { name: "a link", f: { ...goFile, kind: "symlink", name: "latest", path: "docs/latest", text: "../a.go", size: 7 }, kind: "A link to another file", facts: "symlink · 7 bytes", tiles: ["File", "Commits"], actions: ["Copy its target", "Copy link"], body: "../a.go" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const { page, tile } = await filePage(c.f);
      assert.equal(page.querySelector("h1").textContent, c.f.name + " changed 2 hours ago. Noa Levi: say why.");
      assert.deepEqual(page.querySelectorAll(".tile").map((el) => el.firstChild.textContent), c.tiles);
      assert.equal(tile("File").querySelector(".tile-note").textContent, c.kind);
      assert.equal(page.querySelector(".file-card-facts").textContent, c.facts);
      assert.deepEqual(page.querySelectorAll(".file-card-actions :is(a, button)").map((el) => el.textContent), c.actions);
      if (c.body) assert.ok(page.querySelector(".file-card").textContent.includes(c.body));
      if (c.f.kind === "symlink") assert.equal(page.querySelector(".file-card-link a").getAttribute("href"), "/acme/web/blob/c0/a.go");
    });
  }
});

test("what can't be read says why, and the way on", async (t) => {
  const cases = [
    { name: "no such path", err: { status: 404, code: "path.not_found" }, title: "Nothing here", action: ["See what changed there", "/acme/web/commits/main?path=a.go"] },
    { name: "no such ref", err: { status: 404, code: "ref.not_found" }, title: "No such branch, tag or commit", action: ["Open main", "/acme/web/tree/main/"] },
    { name: "a submodule", err: { status: 400, code: "path.submodule" }, title: "A submodule" },
    { name: "no Git server", err: { status: 503, code: "git.unavailable" }, title: "No Git server" },
    { name: "any other failure", err: { status: 502, code: "" }, title: "Can’t read this file", action: ["Try again", null] },
  ];
  for (const { name, err, title, action } of cases) {
    await t.test(name, async () => {
      const { page } = await filePage({ ...err, detail: "It failed." }), button = page.querySelector(".empty-state-action .button");
      assert.equal(page.querySelector("h1").textContent, title);
      assert.deepEqual(button && [button.textContent, button.getAttribute("href")], action ?? null);
      assert.equal(page.querySelector(".tiles"), null);
    });
  }
});

test("a file's blame", async () => {
  const { page, tile } = await filePage(), rows = page.querySelectorAll(".code-line");
  tile("Blame").click();
  await settled();
  const cells = rows.map((row) => row.firstChild);
  const saysOf = (cell) => [cell.className, cell.querySelector(".blame-title")?.textContent ?? "", cell.querySelector(".blame-branch")?.textContent.trim() ?? ""];
  assert.deepEqual(cells.map(saysOf), [
    ["blame blame-first", "fix(web): say why", ""], // a run's first line has its commit
    ["blame", "", "kfirs-1-why"], // its second the branch that brought it
    ["blame", "", ""],
    ["blame blame-first", "Start", ""],
    ["blame blame-first", "c4f00d5", ""], // a commit no push recorded has its short name
  ]);
  assert.deepEqual(cells.map((cell) => cell.querySelector(".blame-age").getAttribute("style")), ["1.00", "1.00", "1.00", "0.15", "0.15"].map((strength) => "opacity: " + strength));
  assert.deepEqual([tile("File"), tile("Blame")].map((el) => el.getAttribute("aria-pressed")), ["false", "true"]);
  assert.equal(address, "/acme/web/blob/main/a.go?blame");
  tile("File").click();
  await settled();
  assert.deepEqual(page.querySelectorAll(".blame"), []);
  assert.equal(address, "/acme/web/blob/main/a.go");
});

test("a file's blame, by its address and where it can't be read", async (t) => {
  const document = { ...goFile, name: "a.md", path: "a.md", html: "<p>a</p>" };
  await t.test("?blame shows it, over a document's lines", async () => {
    const { page, tile } = await filePage(document, { search: "?blame" });
    assert.equal(page.querySelectorAll(".blame-first").length, 3);
    assert.equal(tile("Blame").getAttribute("aria-pressed"), "true");
    assert.equal(page.querySelector(".code-lines").hidden, false);
  });
  await t.test("one that fails says why, and goes back to the file", async () => {
    const { page, tile } = await filePage(goFile, { others: { "/blame": { status: 502, detail: "The Git server is away." } } });
    tile("Blame").click();
    await settled();
    assert.equal(page.querySelector(".notice:not([hidden])").textContent, "The Git server is away.");
    assert.equal(tile("File").getAttribute("aria-pressed"), "true");
  });
  await t.test("one that its reader left before it came shows nothing", async () => {
    let answer;
    const { page, tile } = await filePage(goFile, { others: { "/blame": new Promise((resolve) => { answer = resolve; }) } });
    tile("Blame").click();
    tile("File").click();
    answer(repository["/blame"]);
    await settled();
    assert.deepEqual(page.querySelectorAll(".blame"), []);
  });
});

test("picking lines of a file", async (t) => {
  // Each case presses the numbers of lines in turn, with or without Shift.
  const cases = [
    { name: "one line", pressed: [[2, false]], picked: [2], wantAddress: "#L2", says: "line 2" },
    { name: "Shift takes the lines from the one before", pressed: [[2, false], [4, true]], picked: [2, 3, 4], wantAddress: "#L2-L4", says: "lines 2 to 4" },
    { name: "Shift takes them backwards too, from the same line", pressed: [[3, false], [5, true], [1, true]], picked: [1, 2, 3], wantAddress: "#L1-L3", says: "lines 1 to 3" },
    { name: "a press without Shift starts again", pressed: [[2, false], [4, true], [5, false]], picked: [5], wantAddress: "#L5", says: "line 5" },
    { name: "the address names some already", hash: "#L4-L3", pressed: [], picked: [3, 4], wantAddress: "", says: "lines 3 to 4" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      address = "";
      const { page } = await filePage(goFile, { mayPost: true, hash: c.hash }), rows = page.querySelectorAll(".code-line");
      for (const [n, shiftKey] of c.pressed) rows[0].parentElement.dispatchEvent({ type: "click", target: rows[n - 1].firstChild, shiftKey });
      assert.deepEqual(rows.flatMap((row, i) => (row.className.includes("code-line-picked") ? [i + 1] : [])), c.picked);
      assert.equal(address, c.wantAddress);
      assert.equal(page.querySelectorAll(".file-card-actions .button")[1].textContent, "Copy a link to " + c.says);
      assert.equal(page.querySelector(".file-thread").hidden, false);
      assert.equal(page.querySelector(".file-thread-about").textContent, "About " + c.says);
    });
  }
});

test("the commits that changed a file", async (t) => {
  const stopsOf = (page) => page.querySelectorAll(".commit-stop"), titlesOf = (page) => page.querySelectorAll(".commit-stop-title");
  const said = (page) => page.querySelector(".file-aside [role=status]").textContent;
  const notesOf = (page) => stopsOf(page).map((stop) => stop.querySelectorAll(".commit-stop-by").at(-1).textContent);
  const broughtIn = (page) => page.querySelectorAll(".code-line").flatMap((row, i) => (row.className.includes("code-line-brought") ? [i + 1] : []));

  await t.test("each by its title, who wrote it and when, and how it came in", async () => {
    const { page } = await filePage();
    assert.deepEqual(titlesOf(page).map((title) => title.textContent), ["fix(web): say why", "Say it twice", "Start"]);
    assert.equal(stopsOf(page)[0].querySelector(".commit-stop-by").textContent, "Noa Levi · 2 hours ago · c1c1c1c");
    assert.deepEqual(notesOf(page), ["In kfirs-1-why", "In twice", "Where the file began"]);
    assert.deepEqual(stopsOf(page).flatMap((stop) => stop.querySelectorAll(".commit-stop-by").at(-1).querySelectorAll("a")).map((a) => a.getAttribute("href")), ["/acme/web/branches/kfirs-1-why", "/acme/web/archived/b2"]);
    assert.equal(page.querySelector(".file-commits > .button"), null);
  });
  await t.test("the latest of many, over the way to all of them", async () => {
    const { page } = await filePage(goFile, { others: { "/commits": { ...repository["/commits"], link: '</v1/next>; rel="next"' } } });
    assert.deepEqual(notesOf(page), ["In kfirs-1-why", "In twice", ""]);
    assert.equal(page.querySelector(".file-commits > .button").getAttribute("href"), "/acme/web/commits/main?path=a.go");
  });
  await t.test("picking one marks the lines it brought, and says which were replaced since", async () => {
    const { page } = await filePage();
    titlesOf(page)[0].click();
    await settled();
    assert.deepEqual([broughtIn(page), said(page)], [[1, 2, 3], "3 lines came with it"]);
    assert.equal(revealed, page.querySelector(".code-line"));
    assert.deepEqual(notesOf(page), ["In kfirs-1-why", "In twice. Its lines were replaced since", "Where the file began"]);
    titlesOf(page)[1].click();
    await settled();
    assert.deepEqual([broughtIn(page), said(page)], [[], "None of its lines are left"]);
    assert.deepEqual(titlesOf(page).map((title) => title.getAttribute("aria-pressed")), ["false", "true", "false"]);
    titlesOf(page)[1].click();
    await settled();
    assert.deepEqual([broughtIn(page), said(page)], [[], "Pick a commit to see its lines"]);
  });
  await t.test("the page drawn again keeps the one picked", async () => {
    titlesOf((await filePage()).page)[2].click();
    await settled();
    const { page } = await filePage(goFile, { again: true });
    assert.deepEqual([broughtIn(page), said(page)], [[4], "1 line came with it"]);
  });
  await t.test("where the lines can't be read, it says why and picks none", async () => {
    const { page } = await filePage(goFile, { others: { "/blame": { status: 502, detail: "The Git server is away." } } });
    titlesOf(page)[0].click();
    await settled();
    assert.equal(page.querySelector(".file-aside .notice:not([hidden])").textContent, "The Git server is away.");
    assert.equal(titlesOf(page)[0].getAttribute("aria-pressed"), "false");
  });
  await t.test("a file without lines leads to each", async () => {
    const { page } = await filePage({ ...goFile, name: "a.png", path: "a.png" });
    assert.deepEqual(titlesOf(page).map((title) => title.getAttribute("href")), [newest, middle, oldest].map(({ sha }) => "/acme/web/commit/" + sha));
  });
  await t.test("commits that can't be read leave the file as it is, and say why", async () => {
    const { page } = await filePage(goFile, { others: { "/commits": { status: 502, detail: "The walk failed." } } });
    assert.equal(page.querySelector("h1").textContent, "a.go. 5 lines of Go.");
    assert.equal(page.querySelector(".file-commits").textContent, "Its commits can’t be read: The walk failed.Try again");
  });
  await t.test("a file without any has no line", async () => {
    const { page } = await filePage(goFile, { others: { "/commits": { commits: [] } } });
    assert.equal(page.querySelector(".file-aside").hidden, true);
  });
  await t.test("commits that take long come once they are read", async () => {
    let answer;
    const { page } = await filePage(goFile, { others: { "/commits": new Promise((resolve) => { answer = resolve; }) } });
    assert.deepEqual([page.querySelector("h1").textContent, page.querySelector(".file-commits").textContent], ["a.go. 5 lines of Go.", "Reading its commits"]);
    answer(repository["/commits"]);
    await settled();
    assert.deepEqual([page.querySelector("h1").textContent, stopsOf(page).length], ["a.go changed 2 hours ago. Noa Levi: say why.", 3]);
  });
});

test("the threads on a file", async (t) => {
  const commentsOf = (...threads) => ({ entries: threads.map((thread) => ({ type: "review_comment", thread })) });
  const thread = { id: "t1", createdAt: hoursAgo(1), messages: [{ body: "Why?\nReally" }], anchor: { path: "a.go", sha: "c0", startLine: 2, endLine: 4 } };
  const elsewhere = { ...thread, id: "t2", anchor: { ...thread.anchor, path: "b.go" } }, older = { ...thread, id: "t3", resolvedAt: hoursAgo(1), anchor: { path: "a.go", sha: "c9c9c9c9c9", startLine: 5, endLine: 5 } };
  const threadsIn = (page) => page.querySelector(".file-column > .card");

  await t.test("each by its lines, with the commit of another", async () => {
    const { page } = await filePage(goFile, { others: { "/timeline": commentsOf(thread, elsewhere, older) } });
    assert.deepEqual(threadsIn(page).querySelectorAll(".list-row").map((row) => row.querySelector("a").getAttribute("href")), ["/acme/web/branches/main#thread-t1", "/acme/web/branches/main#thread-t3"]);
    assert.deepEqual(threadsIn(page).querySelectorAll(".list-row").map((row) => row.textContent), ["L2-L4Why?1 hour ago", "L5Why?at c9c9c9cResolved1 hour ago"]);
    assert.equal(threadsIn(page).querySelector(".card-meta").textContent, "2");
    assert.equal(page.querySelector(".file-thread"), null);
  });
  await t.test("none, for a viewer who may not post, and on a file of a commit", async () => {
    assert.equal(threadsIn((await filePage()).page), null);
    assert.equal(threadsIn((await filePage(goFile, { ref: "c0", mayPost: true })).page), null);
  });
  await t.test("those on a file that has no lines any more, which starts none", async () => {
    const emptied = { ...goFile, text: "", size: 0 };
    const { page } = await filePage(emptied, { mayPost: true, others: { "/timeline": commentsOf(older) } });
    assert.deepEqual([threadsIn(page).querySelectorAll(".list-row").length, page.querySelector(".file-thread")], [1, null]);
    assert.equal(threadsIn((await filePage(emptied, { mayPost: true })).page), null);
  });
  await t.test("a viewer who may starts one on the lines they picked, and what they typed stays meanwhile", async () => {
    const { page } = await filePage(goFile, { mayPost: true });
    assert.equal(threadsIn(page).querySelector(".card-meta").textContent, "Pick a line by its number to start one");
    assert.equal(page.querySelector(".file-thread").hidden, true);
    page.querySelectorAll(".code-line-number")[1].parentElement.parentElement.dispatchEvent({ type: "click", target: page.querySelectorAll(".code-line-number")[1] });
    const text = page.querySelector(".file-thread textarea");
    text.value = "Say more";
    text.dispatchEvent({ type: "input" });
    const { page: next } = await filePage(goFile, { mayPost: true, hash: "#L2" });
    assert.equal(next.querySelector(".file-thread textarea").value, "Say more");
    answers["/chat/threads"] = { id: "t9" };
    next.querySelector(".file-thread").dispatchEvent({ type: "submit" });
    await settled();
    assert.deepEqual(posted.pop(), { body: "Say more", anchor: { sha: "c0", path: "a.go", startLine: 2, endLine: 2 } });
    assert.equal(address, "/acme/web/branches/main#thread-t9");
    assert.equal((await filePage(goFile, { mayPost: true })).page.querySelector(".file-thread textarea").value, "");
  });
});

test("the way to a file, and what lies beside each step", async (t) => {
  const file = { ...goFile, name: "a.go", path: "cmd/web/a.go" };
  const { crumbs } = await filePage(file);
  assert.deepEqual(crumbs.map(({ label, href, beside }) => [label, href, beside?.name]), [
    ["web", "/acme/web", "Repositories beside web"], ["Files", "/acme/web/tree/main/", undefined], ["cmd", "/acme/web/tree/main/cmd", "Files beside cmd"],
    ["web", "/acme/web/tree/main/cmd/web", "Files beside web"], ["a.go", "/acme/web/tree/main/cmd/web/a.go", "Files beside a.go"],
  ]);
  const rowsOf = async (step) => h("div", {}, await crumbs[step].beside.rows()).querySelectorAll(".menu-item").map((row) => [row.querySelector(".menu-item-words").textContent, row.getAttribute("href"), row.getAttribute("aria-current")]);
  answers["/tree?ref=main&path=cmd%2Fweb"] = { entries: [{ kind: "blob", name: "b.go", path: "cmd/web/b.go" }, { kind: "blob", name: "a.go", path: "cmd/web/a.go" }, { kind: "submodule", name: "vendor", path: "cmd/web/vendor" }, { kind: "tree", name: "sub", path: "cmd/web/sub" }] };
  await t.test("a directory's entries, directories first, the file shown the current one", async () => {
    assert.deepEqual(await rowsOf(4), [["sub", "/acme/web/tree/main/cmd/web/sub", null], ["vendor", null, null], ["a.go", "/acme/web/blob/main/cmd/web/a.go", "true"], ["b.go", "/acme/web/blob/main/cmd/web/b.go", null]]);
  });
  await t.test("the organization's repositories", async () => {
    answers["/orgs/acme/repos"] = { repositories: [{ slug: "api" }, { slug: "web" }] };
    assert.deepEqual(await rowsOf(0), [["api", "/acme/api", null], ["web", "/acme/web", "true"]]);
  });
  await t.test("one that can't be read says why, and is read again next time", async () => {
    answers["/tree?ref=main&path="] = { status: 502, detail: "The Git server is away." };
    const failed = h("div", {}, await crumbs[2].beside.rows());
    assert.equal(failed.textContent, "What lies here can’t be read: The Git server is away.");
    answers["/tree?ref=main&path="] = { entries: [{ kind: "tree", name: "cmd", path: "cmd" }] };
    assert.deepEqual(await rowsOf(2), [["cmd", "/acme/web/tree/main/cmd", "true"]]);
  });
  await t.test("drawn, the last step is a button and the others lead on", () => {
    assert.deepEqual(crumbTrail(crumbs).querySelectorAll(".crumbs-step").map((step) => [step.tagName, step.getAttribute("aria-haspopup")]), [["A", "menu"], ["A", null], ["A", "menu"], ["A", "menu"], ["BUTTON", "menu"]]);
  });
});

test("the ref picker", async (t) => {
  const branches = [{ name: "main", head: "abcdef0123" }, { name: "faster", head: "b1", status: "ready" }], tags = [{ name: "v1" }];
  const sha = "0123456789012345678901234567890123456789";
  const cases = [
    { name: "a branch", ref: "faster", shows: "faster", checked: ["faster"], copies: "Copy “faster”" },
    { name: "a tag", ref: "v1", shows: "v1", checked: ["v1"], copies: "Copy “v1”" },
    { name: "a commit", ref: sha, shows: "0123456", checked: [], copies: "Copy “0123456”" },
  ];
  for (const { name, ref, shows, checked, copies } of cases) {
    await t.test(name, async () => {
      const picker = refPicker(branches, tags, ref, (to) => "/to/" + to);
      document.body.replaceChildren(picker);
      assert.equal(picker.textContent, shows);
      picker.click();
      await settled();
      const rows = document.body.querySelectorAll(".menu .menu-item"), wordsOf = (row) => row.querySelector(".menu-item-words").textContent;
      assert.deepEqual(rows.map((row) => [wordsOf(row), row.querySelector(".menu-item-tail")?.textContent ?? "", row.getAttribute("href")]),
        [["main", "abcdef0", "/to/main"], ["faster", "Ready", "/to/faster"], ["v1", "", "/to/v1"], [copies, "", null]]);
      assert.deepEqual(rows.filter((row) => row.getAttribute("aria-checked") === "true").map(wordsOf), checked);
      picker.click();
    });
  }
});

test("Go to file", async (t) => {
  const others = { "/paths": { paths: ["docs/a.md", "docs/branch.md", "web/tokens.css"], truncated: false } };
  // typing is the box with words typed in it, and list what it lists under it, if anything.
  const list = () => document.body.querySelector(".menu-files");
  async function typing(words) {
    const box = (await filePage(goFile, { ref: "c0", others })).tools.querySelector(".goto input");
    document.body.replaceChildren(box.parentElement);
    Object.assign(box.parentElement, { left: 900, top: 100, offsetWidth: 240, offsetHeight: 32 });
    box.value = words;
    box.dispatchEvent({ type: "input" });
    await settled();
    return box;
  }
  const rows = () => list().querySelectorAll(".menu-item");
  const typedOf = (row) => row.querySelectorAll(".menu-item-typed").map((part) => part.textContent);

  await t.test("lists the files that hold the letters typed, the best first, and marks the letters", async () => {
    await typing("ocs");
    assert.deepEqual(rows().map((row) => [row.querySelector(".menu-item-path").textContent, typedOf(row), row.getAttribute("href"), row.getAttribute("aria-selected")]), [
      ["docs/a.md", ["ocs"], "/acme/web/blob/c0/docs/a.md", "true"],
      ["docs/branch.md", ["ocs"], "/acme/web/blob/c0/docs/branch.md", "false"],
      ["web/tokens.css", ["o", "cs"], "/acme/web/blob/c0/web/tokens.css", "false"],
    ]);
  });
  await t.test("lists them under its box, their ends in line", async () => {
    Object.assign(document.documentElement, { clientWidth: 1440 });
    globalThis.innerHeight = 900;
    const box = await typing("md");
    list().offsetWidth = 480;
    box.dispatchEvent({ type: "input" });
    await settled();
    assert.deepEqual([list().style.left, list().style.top], ["660px", "136px"]);
  });
  const press = (box, key) => box.dispatchEvent({ type: "keydown", key, preventDefault() {} });
  const ways = [
    { name: "Enter goes to the file that the arrows reached", act: (box) => { press(box, "ArrowDown"); press(box, "Enter"); }, wantAddress: "/acme/web/blob/c0/docs/branch.md" },
    { name: "a press on a file goes to it", act: () => rows()[1].click(), wantAddress: "/acme/web/blob/c0/docs/branch.md" },
    { name: "Escape leaves the page", act: (box) => press(box, "Escape"), wantAddress: "" },
    { name: "a press elsewhere does too", act: () => document.body.dispatchEvent({ type: "pointerdown", bubbles: true }), wantAddress: "" },
    { name: "and so does an empty box", act: (box) => { box.value = " "; box.dispatchEvent({ type: "input" }); }, wantAddress: "" },
  ];
  for (const { name, act, wantAddress } of ways) {
    await t.test(name + ", and closes the list", async () => {
      const box = await typing("md");
      address = "";
      assert.deepEqual([rows().length, box.getAttribute("aria-expanded")], [2, "true"]);
      act(box);
      assert.deepEqual([list(), box.getAttribute("aria-expanded"), address], [null, "false", wantAddress]);
    });
  }
});
