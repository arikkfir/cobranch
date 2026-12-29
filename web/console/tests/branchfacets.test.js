// Tests of the Facets of a branch's page and an archived branch's (pages/repo/branches.js): which tabs they lead to, at
// which addresses, and which reads count them. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, location: new URL("https://cobranch.test/acme/web"), addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
  localStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0 });
// answers is what the API answers, by the path it is asked at.
const answers = new Map();
globalThis.fetch = async (url) => {
  const body = answers.get(url.replace(/^.*\/v1/, ""));
  return { status: body ? 200 : 500, ok: !!body, statusText: "", headers: { get: () => null }, json: async () => body || { title: "Broken" } };
};
const { branchFacets } = await import("../public/assets/pages/repo/branches.js");

const path = "/orgs/acme/repos/web";
const cases = [
  { name: "a branch counts the files it changes and its head's runs", hasChanges: true, branchPath: path + "/branches/fix%2Fheader", runFilter: { sha: "f00d" },
    counts: { [path + "/branches/fix%2Fheader/diff-counts"]: { fileCount: 3 }, [path + "/runs?sha=f00d&limit=1"]: { total: 2 } },
    want: ["Overview", "Files changed3", "Jobs2", "Environment"] },
  { name: "an archived branch counts every run it had", hasChanges: true, branchPath: path + "/archived-branches/b1", runFilter: { branchID: "b1" },
    counts: { [path + "/archived-branches/b1/diff-counts"]: { fileCount: 1 }, [path + "/runs?branchID=b1&limit=1"]: { total: 5 } },
    want: ["Overview", "Files changed1", "Jobs5", "Environment"] },
  { name: "a branch without changes to show has no Files changed, and none for no run", hasChanges: false, branchPath: path + "/branches/main", runFilter: { sha: "beef" },
    counts: { [path + "/runs?sha=beef&limit=1"]: { total: 0 } }, want: ["Overview", "Jobs", "Environment"] },
];
for (const [i, c] of cases.entries()) test(c.name, async () => {
  for (const [at, body] of Object.entries(c.counts)) answers.set(at, body);
  const el = branchFacets({ path }, { name: "fix", shown: "jobs", hasChanges: c.hasChanges, hrefOf: (tab) => "/page" + i + (tab && "?tab=" + tab), branchPath: c.branchPath, runFilter: c.runFilter });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(el.children.map((facet) => facet.textContent), c.want);
  const tabs = ["", "changes", "jobs", "environment"].filter((tab) => c.hasChanges || tab !== "changes");
  assert.deepEqual(el.children.map((facet) => facet.getAttribute("href")), tabs.map((tab) => "/page" + i + (tab && "?tab=" + tab)));
  assert.deepEqual(el.children.filter((facet) => facet.getAttribute("aria-current") === "page").map((facet) => facet.getAttribute("href")), ["/page" + i + "?tab=jobs"]);
});
