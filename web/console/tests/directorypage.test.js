// Tests of a directory's page (lib/code.js, lib/directory.js): its bar, with the way to it and the latest commit that
// changed it, its entries beside its README, and what it says of a directory that can't be read. What it shares with a
// file's page, the ref picker and Go to file, is in filepage.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, problemCodes, settled, statuses } from "./support/shell.js";

globalThis.ResizeObserver = class { observe() {} };
const { h } = await import("../public/assets/lib/dom.js");
const { repositoryFiles } = await import("../public/assets/lib/code.js");

const path = "/orgs/acme/repos/web";
const at = { blob: (ref, file) => `/acme/web/blob/${ref}/${file}`, tree: (ref, dir) => `/acme/web/tree/${ref}/${dir}`, history: (ref, first, of) => `/acme/web/commits/${ref}?path=${of}`,
  commit: (sha) => "/acme/web/commit/" + sha };
const hoursAgo = (hours) => new Date(Date.now() - hours * 3600_000).toISOString();
const byNoa = (sha, message, hours) => ({ sha, message, author: { name: "Noa Levi", email: "noa@acme.test", at: hoursAgo(hours) } });
const newest = byNoa("c1c1c1c1c1", "fix(web): say why\n\nBody", 2), older = byNoa("c2c2c2c2c2", "Start", 5);
const entries = [{ kind: "blob", name: "main.go", path: "cmd/main.go" }, { kind: "tree", name: "web", path: "cmd/web" }, { kind: "submodule", name: "vendor", path: "cmd/vendor", sha: "5ab5ab5ab5" },
  { kind: "symlink", name: "latest", path: "cmd/latest" }, { kind: "tree", name: "API", path: "cmd/API" }];
const last = { latestSHA: newest.sha, count: 1234, commits: [newest, older], entries: { "main.go": newest.sha, web: older.sha, "README.md": older.sha } };
const readme = { name: "README.md", path: "cmd/README.md", html: "<h1>Web</h1>" };

beforeEach(() => {
  for (const read of [statuses, problemCodes]) Object.keys(read).forEach((key) => delete read[key]);
  Object.assign(answers, { [path + "/branches"]: { branches: [{ name: "main", head: "c0c0c0c0c0" }, { name: "faster", head: "b1b1b1b1b1" }] }, [path + "/tags"]: { tags: [] }, [path + "/tree/commits"]: last });
});

// directoryPage is the page of the directory at dir of main, which the API answers with these entries and this README.
async function directoryPage({ dir = "cmd", listed = entries, readme: shownReadme } = {}) {
  answers[path + "/tree"] = { commitSHA: "c0c0c0c0c0", path: dir, entries: listed, readme: shownReadme };
  const ctx = { org: { slug: "acme" }, repo: { slug: "web", name: "Web" }, path, at, rest: ["main", ...(dir ? dir.split("/") : [])], can: () => false, follow() {}, recrumb() { assert.fail("only a file's page names its way over it"); } };
  const page = h("main", {}, await repositoryFiles(ctx, false));
  document.body.replaceChildren(page);
  await settled();
  return page;
}
const linkOf = (el) => el && [el.textContent, el.getAttribute("href")];

test("a directory's bar says where it is and what changed it last", async (t) => {
  const cases = [
    { name: "the latest commit, and how many there are", links: [["fix(web): say why", "/acme/web/commit/c1c1c1c1c1"], ["c1c1c1c", "/acme/web/commit/c1c1c1c1c1"]], when: "2 hours ago", count: "1,234 commits" },
    { name: "one commit alone", read: { ...last, count: 1 }, links: [["fix(web): say why", "/acme/web/commit/c1c1c1c1c1"], ["c1c1c1c", "/acme/web/commit/c1c1c1c1c1"]], when: "2 hours ago", count: "1 commit" },
    { name: "a latest commit that no push recorded", read: { ...last, commits: [older] }, links: [["c0c0c0c", "/acme/web/commit/c0c0c0c0c0"]], count: "1,234 commits" },
    { name: "a walk that names none", read: { count: 0, commits: [], entries: {} }, links: [["c0c0c0c", "/acme/web/commit/c0c0c0c0c0"]], count: "0 commits" },
    { name: "a walk that failed", status: 502, links: [["c0c0c0c", "/acme/web/commit/c0c0c0c0c0"]], count: "History" },
  ];
  for (const { name, read = last, status, links, when, count } of cases) {
    await t.test(name, async () => {
      answers[path + "/tree/commits"] = read;
      if (status) statuses[path + "/tree/commits"] = status;
      const bar = (await directoryPage()).querySelector(".files-bar"), shown = bar.querySelector(".files-latest");
      assert.deepEqual(shown.querySelectorAll("a").map(linkOf), links);
      assert.equal(shown.querySelector(".files-latest-when")?.textContent, when);
      if (!when) assert.equal(shown.textContent, "At commit c0c0c0c");
      assert.deepEqual(linkOf(bar.children.find((el) => el.className.includes("button-ghost"))), [count, "/acme/web/commits/main?path=cmd"]);
      assert.equal(bar.querySelector(".ref-picker").textContent, "main");
      assert.equal(bar.querySelector(".goto input").getAttribute("placeholder"), "Go to file");
    });
  }
});

test("the way to a directory, and what lies beside it", async (t) => {
  const crumbsOf = (page) => page.querySelector(".files-bar").querySelectorAll(".crumbs-step");
  await t.test("each step leads to its directory, but the last, which is this one", async () => {
    const steps = crumbsOf(await directoryPage({ dir: "cmd/web" }));
    assert.deepEqual(steps.map((step) => [step.textContent, step.tagName, step.getAttribute("href")]), [["web", "A", "/acme/web/tree/main/"], ["cmd", "A", "/acme/web/tree/main/cmd"], ["web", "BUTTON", null]]);
  });
  await t.test("its last step opens the directories and files beside it, itself the current one", async () => {
    const steps = crumbsOf(await directoryPage({ dir: "cmd/web" }));
    steps.at(-1).click();
    await settled();
    const rows = document.body.querySelectorAll(".menu .menu-item").map((row) => [row.querySelector(".menu-item-words").textContent, row.getAttribute("href"), row.getAttribute("aria-current")]);
    assert.deepEqual(rows, [["API", "/acme/web/tree/main/cmd/API", null], ["vendor", null, null], ["web", "/acme/web/tree/main/cmd/web", "true"], ["latest", "/acme/web/blob/main/cmd/latest", null], ["main.go", "/acme/web/blob/main/cmd/main.go", null]]);
    steps.at(-1).click();
  });
});

test("a directory's entries, beside its README", async (t) => {
  const partsOf = (page) => page.querySelector(".files-columns").children.map((el) => el.className.split(" ")[0]);
  const rowsOf = (page) => page.querySelectorAll(".tree-row").map((row) => [linkOf(row.querySelector(".tree-row-name")), row.querySelector(".tree-row-message").textContent, row.querySelector(".tree-row-when").textContent]);
  const own = [[["API", "/acme/web/tree/main/cmd/API"], "", ""], [["vendor @ 5ab5ab5", null], "", ""], [["web", "/acme/web/tree/main/cmd/web"], "Start", "5 hours ago"],
    [["latest", "/acme/web/blob/main/cmd/latest"], "", ""], [["main.go", "/acme/web/blob/main/cmd/main.go"], "fix(web): say why", "2 hours ago"]];
  const cases = [
    { name: "a directory, under the way up", parts: ["files-entries"], rows: [[["..", "/acme/web/tree/main/"], "", ""], ...own] },
    { name: "one inside another goes up to that", dir: "a/b", parts: ["files-entries"], rows: [[["..", "/acme/web/tree/main/a"], "", ""], ...own] },
    { name: "the repository itself has no way up", dir: "", parts: ["files-entries"], rows: own },
    { name: "one with a README has it beside them", readme, parts: ["files-entries", "file-card"], rows: [[["..", "/acme/web/tree/main/"], "", ""], ...own] },
    { name: "an empty repository says so", dir: "", listed: [], parts: ["card-note"], rows: [] },
  ];
  for (const { name, parts, rows, ...directory } of cases) {
    await t.test(name, async () => {
      const page = await directoryPage(directory);
      assert.deepEqual(partsOf(page), parts);
      assert.deepEqual(rowsOf(page), rows);
      if (!rows.length) assert.equal(page.querySelector(".files-columns").textContent, "This directory is empty.");
    });
  }
});

test("a directory's README", async (t) => {
  const cases = [
    { name: "a document, with who edited it last", readme, facts: "Noa Levi edited it 5 hours ago", body: "IFRAME" },
    { name: "one that isn't Markdown, as text", readme: { name: "README", path: "cmd/README", text: "Web\n" }, facts: "", body: "Web" },
    { name: "one longer than what shows", readme: { ...readme, truncated: true }, facts: "Noa Levi edited it 5 hours ago · Its first 1 MiB", body: "IFRAME" },
    { name: "one longer than what shows, that nobody is known to have edited", readme: { name: "README", path: "cmd/README", text: "Web\n", truncated: true }, facts: "Its first 1 MiB", body: "Web" },
  ];
  for (const { name, readme: shownReadme, facts, body } of cases) {
    await t.test(name, async () => {
      const file = (await directoryPage({ readme: shownReadme })).querySelector(".file-card");
      assert.deepEqual(linkOf(file.querySelector("a")), [shownReadme.name, "/acme/web/blob/main/" + shownReadme.path]);
      assert.equal(file.querySelector(".file-card-facts").textContent, facts);
      assert.ok(body === "IFRAME" ? file.querySelector("iframe") : file.textContent.includes(body));
    });
  }
});

test("a directory that can't be read says why under its bar, and the way on", async (t) => {
  const cases = [
    { name: "no such path", status: 404, code: "path.not_found", title: "Nothing here", action: ["See what changed there", "/acme/web/commits/main?path=cmd"] },
    { name: "no such ref", status: 404, code: "ref.not_found", title: "No such branch, tag or commit", action: ["Open main", "/acme/web/tree/main/"] },
    { name: "a submodule", status: 400, code: "path.submodule", title: "A submodule" },
    { name: "no Git server", status: 503, code: "git.unavailable", title: "No Git server" },
    { name: "any other failure", status: 502, title: "Can’t read this directory", says: "web/cmd couldn’t be read", action: ["Try again", null] },
  ];
  for (const { name, status, code, title, says, action } of cases) {
    await t.test(name, async () => {
      Object.assign(statuses, { [path + "/tree"]: status });
      Object.assign(problemCodes, { [path + "/tree"]: code });
      const page = await directoryPage(), button = page.querySelector(".empty-state-action .button");
      assert.deepEqual(page.children.map((el) => el.className.split(" ")[0]), ["files-bar", "card"]);
      assert.equal(page.querySelector(".files-latest"), null);
      assert.equal(page.querySelector(".ref-picker").textContent, "main");
      assert.equal(page.querySelector("h2").textContent, title);
      assert.ok(page.querySelector(".card").textContent.includes(says ?? ""));
      assert.deepEqual(button && linkOf(button), action ?? null);
    });
  }
});
