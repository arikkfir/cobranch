// Tests of lib/listpath.js isSameList: which addresses show one list, to which Escape returns from a page of it
// (lib/router.js returnToList). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

globalThis.location = { origin: "https://console.test", pathname: "/", search: "" };
const { isSameList } = await import("../public/assets/lib/listpath.js");
const { setBase } = await import("../public/assets/lib/state.js");

test("isSameList", () => {
  const cases = [
    { name: "a list and itself, filtered", address: "/acme/web/branches?status=ready", list: "/acme/web/branches", want: true },
    { name: "a page of the list", address: "/acme/web/branches/x", list: "/acme/web/branches", want: false },
    { name: "another repository's branches", address: "/acme/api/branches", list: "/acme/web/branches", want: false },
    { name: "a view of the issues", address: "/acme/issues/views/board", list: "/acme/issues", want: true },
    { name: "the issues, for an epic", address: "/acme/issues?q=late", list: "/acme/issues/views/epics", want: true },
    { name: "a repository's issues", address: "/acme/web/issues", list: "/acme/issues", want: true },
    { name: "a view of a repository's issues", address: "/acme/web/issues/views/mine", list: "/acme/issues", want: true },
    { name: "another issue", address: "/acme/issues/ACME-7", list: "/acme/issues", want: false },
    { name: "another organization's issues", address: "/beta/issues", list: "/acme/issues", want: false },
    { name: "a repository's artifacts", address: "/acme/web/artifacts", list: "/acme/artifacts", want: true },
    { name: "a repository's agents", address: "/acme/web/agents", list: "/acme/agents", want: true },
    { name: "the agents, for a task of one", address: "/acme/agents", list: "/acme/agents/a1", want: false },
    { name: "the commits of a branch", address: "/acme/web/commits/feature/x?q=fix", list: "/acme/web/commits", want: true },
    { name: "a commit", address: "/acme/web/commit/c0", list: "/acme/web/commits", want: false },
    { name: "a branch at one of its stops", address: "/acme/web/branches/x?tab=checks", list: "/acme/web/branches/x", want: true },
    { name: "the review of a branch's change", address: "/acme/web/branches/x?tab=changes", list: "/acme/web/branches/x", want: false },
  ];
  for (const root of ["/", "/console/"]) {
    setBase(root);
    for (const { name, address, list, want } of cases) assert.equal(isSameList(root + address.slice(1), root + list.slice(1)), want, name + ", under " + root);
  }
});
