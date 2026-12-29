// Tests of an organization's Overview (pages/org/index.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0 });
const { nothingYet } = await import("../public/assets/pages/org/index.js");

test("an organization with nothing to count offers the ways forward its viewer may take", async (t) => {
  const code = ["Bring code", "New repository", "/acme/new"], people = ["Bring people", "Invite people", "/acme/settings/members"], agents = ["Bring agents", "New agent", "/acme/agents"];
  const cases = [
    { name: "all of them, for an owner", holds: ["repos.create", "org.members.manage", "agents.create"], want: [code, people, agents] },
    { name: "one, for whoever may only make repositories", holds: ["repos.create"], want: [code] },
    { name: "none, for a reader, who learns why there is nothing", holds: [], want: [["Nothing to count yet"]] },
  ];
  for (const { name, holds, want } of cases) {
    await t.test(name, () => {
      const states = nothingYet({ slug: "acme" }, (permission) => holds.includes(permission)).querySelectorAll(".empty-state");
      const shown = states.map((state) => [state.querySelector(".empty-state-title").textContent, ...state.querySelectorAll("a").flatMap((a) => [a.textContent, a.getAttribute("href")])]);
      assert.deepEqual(shown, want);
    });
  }
});
