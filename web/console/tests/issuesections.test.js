// Tests of the side panel's sections about an issue (lib/issuesections.js): the branches that fix it, and its relations,
// with what adds one and takes one off. Its files are in issuefiles.test.js, what happened to it in issuerelations.test.js
// and an epic's issues in issuepanel.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

const { body } = document;
globalThis.window = globalThis;
globalThis.location = new URL("http://console.test/acme/issues");
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;
const calls = []; // the REST API's calls: their methods and paths
globalThis.fetch = async (url, { method = "GET" } = {}) => {
  calls.push([method, new URL(url, "http://console.test").pathname]);
  return { status: 204, ok: true, headers: { get: () => null }, json: async () => ({}) };
};
const { fixedBySection, relationsSection } = await import("../public/assets/lib/issuesections.js");
const { setMe } = await import("../public/assets/lib/state.js");
setMe({ id: "u1", displayName: "Noa Levi" });

const issue = { id: "i2", identifier: "ACME-2", number: 2, title: "Fix the footer", status: "todo", repository: { id: "r1", slug: "website" } };
const writer = ["issues.read", "issues.write"], reader = ["issues.read"];
const page = (permissions, viewerPermissions = ["org.read"], refresh = () => {}) => ({ org: { id: "o1", slug: "acme", name: "Acme", viewerPermissions }, issue, can: (p) => permissions.includes(p), path: "/orgs/acme/issues/2",
  refresh, fail: (err) => assert.fail(err) });
const textsOf = (el, selector) => el.querySelectorAll(selector).map((x) => x.textContent);
const buttonNamed = (el, name) => el.querySelectorAll("button").find((x) => (x.getAttribute("aria-label") || x.textContent) === name);
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test("Fixed by names each branch after its number, its repository too where that is another, and says how it stands", async (t) => {
  const branch = (changes) => ({ number: 12, name: "acme-2-footer", repository: { id: "r1", slug: "website" }, verb: "fixes", linkOrigin: "name", linkedAt: "2026-12-29T10:00:00Z", stage: "active", status: "ready", ...changes });
  const cases = [
    { name: "one of the issue's repository", branches: [branch()], meta: ["1 branch"], keys: ["#12"], href: "/acme/website/branches/acme-2-footer", ends: ["Ready"] },
    { name: "one of another", branches: [branch({ repository: { id: "r2", slug: "infra" } })], meta: ["1 branch"], keys: ["infra#12"], href: "/acme/infra/branches/acme-2-footer", ends: ["Ready"] },
    { name: "one archived", branches: [branch({ number: 8, name: "acme-2-first", deleted: true, status: undefined })], meta: ["1 branch"], keys: ["#8"], href: "/acme/website/8", ends: ["Archived"] },
    { name: "two, one archived", branches: [branch(), branch({ number: 8, name: "acme-2-first", deleted: true, status: undefined })], meta: ["2 branches"], keys: ["#12", "#8"], href: "/acme/website/branches/acme-2-footer", ends: ["Ready", "Archived"] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const section = fixedBySection(page(reader), c.branches);
      assert.deepEqual([textsOf(section, ".side-section-title"), textsOf(section, ".side-section-meta"), textsOf(section, ".side-line-key"), textsOf(section, ".pill")], [["Fixed by"], c.meta, c.keys, c.ends]);
      assert.equal(section.querySelector(".side-line-name").getAttribute("href"), c.href);
    });
  }
  await t.test("none says how to link one, to whoever works here", () => {
    assert.deepEqual(textsOf(fixedBySection(page(writer), []), ".side-note"), ["No branch yet. Push one whose name holds acme-2."]);
    assert.deepEqual(textsOf(fixedBySection(page(reader, []), []), ".side-note"), ["No branch yet."]);
  });
});

test("Relations says how each issue relates, in red while it blocks this one", async (t) => {
  const relation = (kind, status) => ({ kind, issue: { id: "i5", identifier: "ACME-5", number: 5, title: "Write docs", status } });
  const cases = [
    { name: "blocked by an open one", relation: relation("blocked_by", "in_progress"), before: "Blocked by", danger: true, status: "In progress" },
    { name: "blocked by one that closed", relation: relation("blocked_by", "delivered"), before: "Blocked by", danger: false, status: "Delivered" },
    { name: "blocks", relation: relation("blocks", "todo"), before: "Blocks", danger: false, status: "Todo" },
    { name: "duplicated by", relation: relation("duplicated_by", "duplicate"), before: "Duplicated by", danger: false, status: "Duplicate" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const [line] = relationsSection(page(writer), [c.relation]).querySelectorAll(".side-line"), before = line.querySelector(".side-line-before"), name = line.querySelector(".side-line-name");
      assert.deepEqual([before.textContent, before.classList.contains("side-line-danger")], [c.before, c.danger]);
      assert.deepEqual([name.textContent, name.getAttribute("href")], ["ACME-5 Write docs", "/acme/issues/ACME-5"]);
      assert.ok(line.querySelectorAll("[aria-label]").some((x) => x.getAttribute("aria-label") === c.status), "its status, by the icon's name");
    });
  }
  await t.test("a writer adds one and takes one off, and a reader does neither", async () => {
    let refreshedCount = 0;
    const section = relationsSection(page(writer, ["org.read"], () => { refreshedCount++; }), [relation("blocks", "todo")]);
    buttonNamed(section, "Remove the relation to ACME-5").click();
    await settled();
    assert.deepEqual([calls.at(-1), refreshedCount], [["DELETE", "/v1/orgs/acme/issues/2/relations/blocks/5"], 1]);
    buttonNamed(section, "Add relation").click();
    assert.ok(body.querySelector("dialog [name=other]"));
    assert.deepEqual(relationsSection(page(reader), [relation("blocks", "todo")]).querySelectorAll("button"), []);
  });
  await t.test("without one, a writer adds the first, and a reader sees no section", () => {
    assert.deepEqual(textsOf(relationsSection(page(writer), []), "button"), ["Add relation"]);
    assert.equal(relationsSection(page(reader), []), null);
  });
});
