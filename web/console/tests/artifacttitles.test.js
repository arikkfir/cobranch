// Tests of the titles that the breadcrumbs give artifacts before their page reads them (lib/artifacts.js): whichever read
// of an artifact came last names it, that of a list, of a card or of its own page. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boardOf, noa, said, settled, threadOf } from "./support/threads.js";

// titles are the artifacts' titles by ID, as the API has them. It answers an artifact at its own path, and at any other
// an issue with every list of the artifacts, and of nothing else.
const titles = {};
globalThis.fetch = async (url) => {
  const path = new URL(url, "https://cobranch.test").pathname.replace(/^\/v1/, ""), id = path.split("/artifacts/")[1];
  const artifacts = Object.entries(titles).map(([id, title]) => ({ id, title, kind: "document", permissions: ["artifacts.read"], audience: "private", updatedAt: "2026-12-18T09:00:00Z" }));
  const body = id ? artifacts.find((a) => a.id === id) : { number: 2, identifier: "ACME-2", artifacts, repositories: [], entries: [], relations: [], branches: [] };
  return { status: body ? 200 : 404, ok: !!body, statusText: "", headers: { get: () => '"1"' }, json: async () => body || { title: "Not found" } };
};
const { readIssue } = await import("../public/assets/lib/issue.js");
const { filesOnPage } = await import("../public/assets/lib/issuefiles.js");
const organization = await import("../public/assets/pages/org/artifacts.js");
const repository = await import("../public/assets/pages/repo/artifacts.js");

const org = { slug: "acme", name: "Acme", viewerPermissions: ["org.read"] };
const nobody = () => false;
const crumbs = (id) => organization.crumbs({ root: "/acme", sub: id }).map((c) => c.label);
// offered opens the artifacts that an issue without files may take, from the files on its page.
async function offered() {
  const press = (words) => document.body.querySelectorAll("button").find((button) => button.textContent === words).click();
  const section = filesOnPage({ org, issue: { number: 2 }, can: () => true, fail: assert.ifError }, []);
  document.body.append(section);
  press("Add a file");
  press("An artifact that exists");
  await settled();
  section.remove();
}

test("an artifact's title in the breadcrumbs", async (t) => {
  const cases = [
    { name: "is unknown before any read of it", read: () => {}, want: "Artifact" },
    { name: "comes from the island's Artifacts", read: () => organization.nav.items({ org }) },
    { name: "comes from the organization's artifacts", read: () => organization.default({ org, main: document.createElement("main"), can: nobody }) },
    { name: "comes from a repository's artifacts", read: () => repository.default({ org, repo: { slug: "web" }, path: "/orgs/acme/repos/web", orgCan: nobody, follow() {} }) },
    { name: "comes from an issue's files", read: () => readIssue(org, 2) },
    { name: "comes from the artifacts an issue may take", read: offered },
    { name: "comes from its card in a conversation", read: (id) => boardOf(threadOf([said("m1", noa, { artifact: { id, title: "As it was posted", kind: "document" } })])) },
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
