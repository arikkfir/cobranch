// Tests of the titles that the breadcrumbs give artifacts before their page reads them (lib/artifact.js): whichever read
// of an artifact came last names it, a list's or its own page's. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, location: new URL("https://cobranch.test/acme"), addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
  localStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0 });

// titles are the artifacts' titles by ID, as the API has them.
const titles = {};
globalThis.fetch = async (url) => {
  const path = new URL(url, "https://cobranch.test").pathname.replace(/^\/v1/, ""), id = path.split("/artifacts/")[1];
  const artifacts = Object.entries(titles).map(([id, title]) => ({ id, title, kind: "document", permissions: ["artifacts.read"], audience: "private" }));
  const body = id ? artifacts.find((a) => a.id === id) : { artifacts, repositories: [] };
  return { status: body ? 200 : 404, ok: !!body, statusText: "", headers: { get: () => '"1"' }, json: async () => body || { title: "Not found" } };
};
const organization = await import("../public/assets/pages/org/artifacts.js");
const repository = await import("../public/assets/pages/repo/artifacts.js");

const org = { slug: "acme", name: "Acme", viewerPermissions: ["org.read"] };
const nobody = () => false;
const crumbs = (id) => organization.crumbs({ root: "/acme", sub: id }).map((c) => c.label);

test("an artifact's title in the breadcrumbs", async (t) => {
  const cases = [
    { name: "is unknown before any read of it", read: () => {}, want: "Artifact" },
    { name: "comes from the sidebar's Artifacts", read: () => organization.nav.items({ org }) },
    { name: "comes from the organization's artifacts", read: () => organization.default({ org, main: document.createElement("main"), can: nobody }) },
    { name: "comes from a repository's artifacts", read: () => repository.default({ org, repo: { slug: "web" }, path: "/orgs/acme/repos/web", orgCan: nobody, follow() {} }) },
    // The page reads the artifact's versions next, which this API has none of.
    { name: "comes from its own page", read: (id) => assert.rejects(organization.default({ org, main: document.createElement("main"), can: nobody, sub: id }), { status: 404 }) },
  ];
  for (const [n, { name, read, want }] of cases.entries()) {
    await t.test(name, async () => {
      const id = "f" + n;
      titles[id] = "The plan";
      await read(id);
      assert.deepEqual(crumbs(id), ["Artifacts", want || "The plan"]);
      titles[id] = "The new plan";
      await read(id);
      assert.deepEqual(crumbs(id), ["Artifacts", want || "The new plan"]);
      delete titles[id];
    });
  }
});
