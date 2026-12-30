// Tests of the branches linked to an issue (lib/issuebranches.js): on its page, where each says how far it got and is taken off,
// in the side panel, and the dialog that links one. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, hold, sent, settled, statuses } from "./support/shell.js";

globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
const { branchesInPanel, branchesOnPage } = await import("../public/assets/lib/issuebranches.js");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { setMe } = await import("../public/assets/lib/state.js");
setMe({ id: "u1", displayName: "Noa Levi" });

const { body } = document, website = { id: "r1", slug: "website" }, infra = { id: "r2", slug: "infra" };
const issue = { id: "i2", identifier: "ACME-2", number: 2, title: "Fix the footer", status: "todo", repository: website };
const writer = ["issues.read", "issues.write"], reader = ["issues.read"];
// page is what the issue's page hands its branches, for a viewer who holds permissions, a member unless isMember is false.
function page(permissions, { isMember = true, repositories = [infra, website], ...changes } = {}) {
  const heard = { refreshedCount: 0, failures: [] };
  return { heard, org: { id: "o1", slug: "acme", name: "Acme", viewerPermissions: isMember ? ["org.read"] : [] }, issue: { ...issue, ...changes }, can: (p) => permissions.includes(p), choices: { repositories },
    path: "/orgs/acme/issues/2", refresh: () => { heard.refreshedCount++; }, fail: (err) => heard.failures.push(err.message) };
}
const stops = (review) => ({ at: "review", push: { state: "done" }, checks: { state: "done", passedCount: 1, requiredCount: 1, requiredPassedCount: 1, failedNames: [] }, preview: { state: "skipped" }, review: { approvalCount: 0, requiredCount: 1, openThreadCount: 0, ...review },
  queue: { state: "not_started" }, live: { state: "not_started", environments: [] } });
const branch = (changes) => ({ number: 12, name: "acme-2-footer", repository: website, verb: "fixes", linkOrigin: "name", verbOrigin: "text", linkedAt: "2026-12-29T10:00:00Z", stage: "active", status: "ready", stops: stops({ state: "waiting" }), ...changes });
const dropped = branch({ number: 8, name: "acme-2-first", stage: "abandoned", deleted: true, status: undefined });
const textsOf = (el, selector) => el.querySelectorAll(selector).map((x) => x.textContent);
const buttonNamed = (el, name) => el.querySelectorAll("button").find((x) => (x.getAttribute("aria-label") || x.textContent) === name);

beforeEach(() => {
  closeMenu();
  body.querySelectorAll("dialog").forEach((el) => el.close());
  sent.length = 0;
  for (const all of [answers, statuses]) for (const path of Object.keys(all)) delete all[path];
});

test("the page says how many branches there are, and of each its number, what it does, its repository and how far it got", async (t) => {
  const cases = [
    { name: "one that fixes it", branches: [branch()], title: "Fixed by 1 branch", hrefs: ["/acme/website/branches/acme-2-footer"], codes: ["#12", "website"], says: ["fixes"] },
    { name: "one that is only a part of it", branches: [branch({ verb: "part-of" })], title: "Worked on by 1 branch", hrefs: ["/acme/website/branches/acme-2-footer"], codes: ["#12", "website"], says: ["part of"] },
    { name: "two, one archived without a merge", branches: [branch({ repository: infra }), dropped], title: "Fixed by 2 branches", hrefs: ["/acme/infra/branches/acme-2-footer", "/acme/website/8"], codes: ["#12", "infra", "#8", "website"], says: ["fixes", "fixes", "Archived"] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const el = branchesOnPage(page(reader), c.branches), rows = el.querySelectorAll(".issue-branch");
      assert.equal(el.querySelector("h2").textContent, c.title);
      assert.deepEqual(rows.map((row) => row.querySelector("a").getAttribute("href")), c.hrefs);
      assert.deepEqual([textsOf(el, ".issue-branch-code"), textsOf(el, ".pill")], [c.codes, c.says]);
      assert.deepEqual(rows.map((row) => row.querySelectorAll(".issue-branch-stops").length), c.branches.map((b) => (b.stage === "abandoned" ? 0 : 1)), "what was archived has no stops");
      assert.deepEqual(el.querySelectorAll("button"), [], "a reader changes nothing");
    });
  }
  const pill = branchesOnPage(page(reader), [branch()]).querySelector(".pill");
  assert.match(pill.getAttribute("title"), /^Linked by its name, Dec 29, 2026/);
});

test("without a branch, the page says how one is linked", async (t) => {
  const cases = [
    { name: "a writer", page: page(writer), says: "No branch yet. Push one whose name holds acme-2, write “Part of ACME-2” in a branch’s description, or link one here." },
    { name: "a reader", page: page(reader), says: "No branch yet. Push one whose name holds acme-2, or write “Part of ACME-2” in a branch’s description." },
    { name: "a writer of the issue alone, who reads no repository", page: page(writer, { repositories: [], repository: null }), says: "No branch yet. Push one whose name holds acme-2, or write “Part of ACME-2” in a branch’s description." },
    { name: "a visitor", page: page(reader, { isMember: false }), says: "No branch yet." },
    { name: "one that closed", page: page(writer, { status: "canceled" }), says: "No branch." },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const el = branchesOnPage(c.page, []);
      assert.deepEqual(textsOf(el, ".issue-branches-none"), [c.says]);
      assert.equal(!!buttonNamed(el, "Link a branch"), c.page.can("issues.write") && c.page.choices.repositories.length > 0);
    });
  }
});

test("a writer takes a branch off, and hears why it stays", async () => {
  const link = "/orgs/acme/repos/website/branches/feature%2Ffooter/issues/2", b = branch({ name: "feature/footer" });
  answers[link] = {};
  const gone = page(writer);
  buttonNamed(branchesOnPage(gone, [b]), "Unlink feature/footer").click();
  await settled();
  assert.deepEqual([sent, gone.heard], [[["DELETE", link, undefined]], { refreshedCount: 1, failures: [] }]);
  statuses[link] = 403;
  const kept = page(writer), button = buttonNamed(branchesOnPage(kept, [b]), "Unlink feature/footer");
  button.click();
  assert.equal(button.getAttribute("aria-busy"), "true");
  await settled();
  assert.deepEqual([button.getAttribute("aria-busy"), kept.heard.refreshedCount, kept.heard.failures.length], [null, 0, 1]);
});

test("the dialog offers the open branches of a repository that the issue doesn't have, and links the one picked", async () => {
  const repos = "/orgs/acme/repos/";
  Object.assign(answers, { [repos + "website/branches"]: { branches: [{ name: "main", number: 1 }, { name: "acme-2-footer", number: 12, status: "ready" }, { name: "links/open", number: 14, status: "blocked" }, { name: "typo", number: 15, status: "ready" }] },
    [repos + "infra/branches"]: { branches: [{ name: "main", number: 1 }] }, [repos + "website/branches/links%2Fopen/issues/2"]: {} });
  const p = page(writer);
  buttonNamed(branchesOnPage(p, [branch()]), "Link a branch").click();
  const el = body.querySelector("dialog"), action = el.querySelector(".dialog-actions [type=submit]");
  assert.deepEqual([el.querySelector(".dialog-title").textContent, action.disabled], ["Link a branch to ACME-2", true]);
  await settled();
  el.querySelectorAll("button").find((x) => x.getAttribute("aria-haspopup")).click();
  const rows = () => body.querySelectorAll(".menu .menu-item").filter((row) => !row.hidden);
  assert.deepEqual(rows().map((row) => row.textContent), ["links/open#14", "typo#15"]);
  const search = body.querySelector(".menu input");
  search.value = "#15";
  search.dispatchEvent({ type: "input" });
  assert.deepEqual(rows().map((row) => row.textContent), ["typo#15"]);
  search.value = "OPEN";
  search.dispatchEvent({ type: "input" });
  rows()[0].click();
  assert.equal(action.disabled, false);
  el.querySelector("[name=verb][value=fixes]").checked = false;
  el.querySelector("[name=verb][value=part-of]").checked = true;
  el.querySelector("form").requestSubmit();
  await settled();
  assert.deepEqual([sent, p.heard.refreshedCount], [[["PUT", repos + "website/branches/links%2Fopen/issues/2", { verb: "part-of" }]], 1]);
});

test("the dialog says when a repository has no branch to link, or can't be read, and reads the one picked last", async () => {
  const repos = "/orgs/acme/repos/";
  Object.assign(answers, { [repos + "website/branches"]: { branches: [{ name: "links", number: 14, status: "ready" }] }, [repos + "infra/branches"]: { branches: [{ name: "main", number: 1 }] } });
  const release = hold(repos + "website/branches", 1);
  buttonNamed(branchesOnPage(page(writer), []), "Link a branch").click();
  const el = body.querySelector("dialog"), place = el.querySelector("select"), action = el.querySelector(".dialog-actions [type=submit]");
  const goTo = async (id) => {
    place.value = id;
    place.dispatchEvent({ type: "change" });
    await settled();
  };
  await goTo("r2");
  assert.ok(el.textContent.includes("infra has no other branch that is open. Push one, and pick it here."), el.textContent);
  release();
  await settled();
  assert.ok(el.textContent.includes("infra has no other branch"), "the answer about the repository left behind changes nothing");
  statuses[repos + "website/branches"] = 500;
  await goTo("r1");
  assert.ok(el.textContent.includes("Its branches could not be read."), el.textContent);
  assert.equal(action.disabled, true);
});

test("the side panel names each branch after its number, its repository too where that is another, and says how it stands", async (t) => {
  const cases = [
    { name: "one of the issue's repository", branches: [branch()], title: "Fixed by", keys: ["#12"], href: "/acme/website/branches/acme-2-footer", ends: ["Ready"] },
    { name: "one of another", branches: [branch({ repository: infra })], title: "Fixed by", keys: ["infra#12"], href: "/acme/infra/branches/acme-2-footer", ends: ["Ready"] },
    { name: "one that is only a part of it", branches: [branch({ verb: "part-of" })], title: "Worked on by", keys: ["#12"], href: "/acme/website/branches/acme-2-footer", ends: ["Ready"] },
    { name: "two, one archived", branches: [branch(), dropped], title: "Fixed by", keys: ["#12", "#8"], href: "/acme/website/branches/acme-2-footer", ends: ["Ready", "Archived"] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const section = branchesInPanel(page(reader), c.branches);
      assert.deepEqual([textsOf(section, ".side-section-title"), textsOf(section, ".side-section-meta"), textsOf(section, ".side-line-key"), textsOf(section, ".pill")],
        [[c.title], [c.branches.length + (c.branches.length === 1 ? " branch" : " branches")], c.keys, c.ends]);
      assert.equal(section.querySelector(".side-line-name").getAttribute("href"), c.href);
    });
  }
  assert.deepEqual(textsOf(branchesInPanel(page(writer), []), ".side-note"), ["No branch yet. Push one whose name holds acme-2."]);
  assert.deepEqual(textsOf(branchesInPanel(page(reader, { isMember: false }), []), ".side-note"), ["No branch yet."]);
});
