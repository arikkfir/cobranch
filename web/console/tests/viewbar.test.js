// Tests of the view bar and the filters over an organization's issues (lib/viewbar.js), where they use what opens over a
// page: the editor of a condition, which draws its own chip anew under it, and the menu of a view's properties. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";

const { body } = document;
globalThis.window = globalThis;
globalThis.innerHeight = 900;
globalThis.location = new URL("https://console.test/acme/issues");
globalThis.history = { replaceState() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;
let definition; // of the view that the API answers, in which no issue is
const answerTo = (path) => (path.endsWith("/issue-views") ? { views: [] } : path.includes("/issue-views/") ? { id: "v1", name: "Mine", builtIn: true, definition } : { groups: [], issues: [], count: 0 });
// A read that waits for a change gets no answer.
globalThis.fetch = (url) => (String(url).includes("waitSeconds") ? new Promise(() => {}) : Promise.resolve({ status: 200, ok: true, headers: { get: () => '"1"' }, json: async () => answerTo(String(url)) }));
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { setMe } = await import("../public/assets/lib/state.js");
const { issuesView } = await import("../public/assets/lib/viewbar.js");
setMe({ id: "u1", displayName: "Noa Levi" });

// show puts a view on the page, of the properties shown and the filter's conditions given.
const choices = { members: [], agents: [], labels: [], epics: [], repositories: [] };
async function show({ properties = ["status"], conditions = [] } = {}) {
  definition = { layout: "table", filter: { match: "all", conditions }, groupBy: [], sort: [], properties, groupLayout: "grids", emptyGroupsShown: false };
  body.replaceChildren(...await issuesView({ org: { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, can: () => true, choicesRead: Promise.resolve(choices), viewID: "v1" }));
}
beforeEach(() => closeMenu());
const buttonOf = (words) => body.querySelectorAll("button").find((button) => button.textContent === words);
const rowOf = (words) => body.querySelector(".app-popover").querySelectorAll(".menu-item").find((row) => row.querySelector(".menu-item-words").textContent === words);
const pressEscape = () => document.activeElement.dispatchEvent({ type: "keydown", key: "Escape", bubbles: true });
const opener = () => body.querySelectorAll('[aria-expanded="true"]').map((button) => button.textContent);

test("the editor of a condition goes on from what stands in its chip's place, and hands it the focus back", async (t) => {
  const conditions = [{ property: "status", operator: "any_of", values: ["todo"] }, { property: "priority", operator: "any_of", values: ["high"] }];
  const cases = [
    { name: "nothing changed", picks: [], want: "Status is Todo" },
    { name: "a value more", picks: ["In progress"], want: "Status is Todo, In progress" },
    { name: "its only value taken away, and its chip with it", picks: ["Todo"], want: "Filter" },
    { name: "another value in its place", picks: ["Todo", "Blocked"], want: "Status is Blocked" },
  ];
  for (const { name, picks, want } of cases) {
    await t.test(name, async () => {
      await show({ conditions });
      buttonOf("Status is Todo").click();
      assert.equal(body.querySelector(".app-popover").getAttribute("aria-label"), "Filter");
      picks.forEach((words) => rowOf(words).click());
      assert.deepEqual(opener(), [want]);
      pressEscape();
      assert.deepEqual([document.activeElement.textContent, opener()], [want, []]);
    });
  }
});

test("a new condition's editor stays by Filter", async () => {
  await show();
  buttonOf("Filter").click();
  rowOf("Status").click();
  rowOf("Todo").click();
  assert.deepEqual([opener(), !!buttonOf("Status is Todo")], [["Filter"], true]);
  pressEscape();
  assert.equal(document.activeElement.textContent, "Filter");
});

test("the last property that a view shows is locked, and says why", async () => {
  await show({ properties: ["status", "priority"] });
  buttonOf("Properties").click();
  const why = (words) => rowOf(words).querySelector(".menu-item-why")?.textContent ?? null;
  assert.equal(why("Status"), null);
  rowOf("Priority").click();
  assert.equal(why("Status"), "A view shows at least one");
  rowOf("Status").click();
  assert.equal(rowOf("Status").getAttribute("aria-checked"), "true");
  rowOf("Priority").click();
  assert.equal(why("Status"), null);
});
