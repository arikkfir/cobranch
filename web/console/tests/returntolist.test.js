// Tests of the list that a page is one of, to which Escape returns: what each page's module names (its list export), and what
// the shell makes of it (lib/layout.js shownList). The way back there is in place.test.js. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";

const { frame, recrumb, showMove, shownList } = await import("../public/assets/lib/layout.js");

test("what each page's module names as its list", async (t) => {
  const root = "/acme/web", at = { branchPage: (name) => root + "/branches/" + name, archived: (id) => root + "/archived/" + id, environment: (id) => root + "/environments/" + id };
  const agentID = "01a28a9e-b417-7cba-861e-79f68693e7b9";
  const cases = [
    { page: "repo/branches", rest: [], want: null }, { page: "repo/branches", rest: ["feature", "x"], want: root + "/branches" }, { page: "repo/branches", rest: ["x"], search: "?tab=checks", want: root + "/branches" },
    { page: "repo/branches", rest: ["feature", "x"], search: "?tab=changes", want: root + "/branches/feature/x" },
    { page: "repo/archived", rest: ["b7"], want: root + "/branches?state=archived" }, { page: "repo/archived", rest: ["b7"], search: "?tab=changes", want: root + "/archived/b7" },
    { page: "repo/runs", rest: [], want: null }, { page: "repo/runs", rest: ["12"], want: root + "/runs" },
    { page: "repo/environments", rest: [], want: null }, { page: "repo/environments", rest: ["e1"], want: root + "/environments" }, { page: "repo/environments", rest: ["e1", "3"], want: root + "/environments/e1" },
    { page: "repo/commit", rest: ["c0"], want: root + "/commits" },
    ...["", "new", "labels", "views"].map((sub) => ({ page: "org/issues", sub, want: false })), { page: "org/issues", sub: "ACME-7", want: "above" },
    { page: "org/artifacts", sub: "", want: false }, { page: "org/artifacts", sub: "a1", want: "above" },
    { page: "org/agents", sub: "", want: false }, { page: "org/agents", sub: "tasks", want: false }, { page: "org/agents", sub: agentID, want: "above" },
  ];
  for (const { page, rest = [], sub, search = "", want } of cases) {
    await t.test(page + " at " + (sub ?? rest.join("/")) + search, async () => {
      const { list } = await import("../public/assets/pages/" + page + ".js");
      Object.assign(location, { search });
      assert.equal(list({ root, at, rest, sub }), want);
      Object.assign(location, { search: "" });
    });
  }
});

test("an artifact's page is under the organization's artifacts, which a visitor's doesn't name", async () => {
  const { crumbs } = await import("../public/assets/pages/org/artifacts.js");
  const above = (viewerPermissions) => crumbs({ org: { slug: "acme", viewerPermissions }, root: "/acme", sub: "a1" }).slice(0, -1).map(({ href }) => href);
  assert.deepEqual([above(["org.read"]), above([])], [["/acme/artifacts"], []]);
});

test("the list of the page shown", async (t) => {
  const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read"] };
  const issues = [{ label: "Acme", href: "/acme" }, { label: "Issues", href: "/acme/issues" }, { label: "ACME-7" }];
  const epics = [...issues.slice(0, 2), { label: "Epics", href: "/acme/issues/views/epics" }, { label: "ACME-7" }];
  const draw = (page) => frame({ org, can: () => true, subject: null, crumbs: issues, ...page });
  const cases = [
    { name: "none", draw: () => draw({}), want: null },
    { name: "the one it names", draw: () => draw({ list: "/acme/web/runs" }), want: "/acme/web/runs" },
    { name: "the page above it", draw: () => draw({ list: "above" }), want: "/acme/issues" },
    { name: "the one above it once it read what it shows", draw: () => recrumb(draw({ list: "above" }), epics), want: "/acme/issues/views/epics" },
    { name: "none where nothing above it leads anywhere", draw: () => draw({ list: "above", crumbs: [{ label: "Acme" }, { label: "ACME-7" }] }), want: null },
    { name: "none where only its organization is above it", draw: () => draw({ list: "above", crumbs: [issues[0], { label: "ACME-7" }] }), want: null },
    { name: "none once the viewer moves on", draw: () => { draw({ list: "above" }); showMove(); }, want: null },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      c.draw();
      assert.equal(shownList(), c.want);
    });
  }
});
