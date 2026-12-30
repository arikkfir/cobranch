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
globalThis.IntersectionObserver = globalThis.ResizeObserver = class { observe() {} disconnect() {} };
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;
let definition; // of the view that the API answers, in which no issue is
let labels = []; // the organization's, as the API answers them
const answerTo = (path) => (path.endsWith("/labels") ? { labels } : path.endsWith("/issue-views") ? { views: [] } : path.includes("/issue-views/") ? { id: "v1", name: "Mine", builtIn: true, definition } : { groups: [], issues: [], count: 0 });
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

// choose picks value in the select named, as a reader does: the select has the focus, and says that it changed.
const selectOf = (name) => body.querySelector(".app-popover").querySelector(`select[aria-label="${name}"]`);
function choose(name, value) {
  const select = selectOf(name);
  select.focus();
  select.value = value;
  select.dispatchEvent({ type: "change", bubbles: true });
}
const focused = () => [document.activeElement.tagName, document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent];

test("a condition's editor keeps the focus on the select that drew it again", async () => {
  await show({ conditions: [{ property: "status", operator: "any_of", values: ["todo"] }] });
  buttonOf("Status is Todo").click();
  choose("Operator", "none_of");
  assert.deepEqual([focused(), document.activeElement.isConnected], [["SELECT", "Operator"], true]);
  choose("Property", "priority");
  assert.deepEqual([focused(), document.activeElement.isConnected, !!body.querySelector(".app-popover")], [["SELECT", "Property"], true, true]);
});

test("Sort's panel keeps the focus in the row that drew it again, or on Add sort once the row is gone", async () => {
  await show();
  buttonOf("Sort Newest first").click();
  const panel = () => body.querySelector(".app-popover");
  buttonOf("Add sort").click();
  assert.deepEqual(focused(), ["SELECT", "Sort by"]);
  choose("Sort by", "status");
  assert.deepEqual([focused(), document.activeElement.isConnected], [["SELECT", "Sort by"], true]);
  panel().querySelectorAll(".segment").find((segment) => segment.textContent === "Ascending").click();
  assert.deepEqual([focused(), document.activeElement.isConnected], [["BUTTON", "Ascending"], true]);
  panel().querySelector('[aria-label="Remove this sort"]').click();
  assert.deepEqual([focused(), !!panel()], [["BUTTON", "Add sort"], true]);
});

test("the last property that a view shows is locked, and says why", async () => {
  await show({ properties: ["status", "priority"] });
  body.querySelector('[aria-label="Properties"]').click();
  const why = (words) => rowOf(words).querySelector(".menu-item-why")?.textContent ?? null;
  assert.equal(why("Status"), null);
  rowOf("Priority").click();
  assert.equal(why("Status"), "A view shows at least one");
  rowOf("Status").click();
  assert.equal(rowOf("Status").getAttribute("aria-checked"), "true");
  rowOf("Priority").click();
  assert.equal(why("Status"), null);
});

test("Labels opens over the view, whose filter then says a label by its new name", async (t) => {
  const bug = { id: "l1", name: "bug", color: "red", description: "", version: 1, issues: 2 }, settled = () => new Promise((resolve) => setTimeout(resolve, 5));
  [labels, choices.labels] = [[bug], [bug]];
  t.after(() => { [labels, choices.labels] = [[], []]; });
  await show({ conditions: [{ property: "labels", operator: "any_of", values: ["l1"] }] });
  assert.equal(!!buttonOf("Labels is bug"), true);
  body.querySelectorAll("a").find((a) => a.getAttribute("aria-label") === "Labels").click();
  const dialog = body.querySelector("dialog");
  assert.deepEqual([dialog.querySelector(".dialog-title").textContent, !!buttonOf("Labels is bug"), location.pathname], ["Labels of Acme", true, "/acme/issues"]);
  await settled();
  dialog.querySelectorAll("button").find((button) => button.getAttribute("aria-label") === "More for bug").click();
  body.querySelector(".menu").querySelectorAll(".menu-item").find((row) => row.textContent === "Edit").click();
  labels = [{ ...bug, name: "defect", version: 2 }];
  body.querySelectorAll("dialog").at(-1).querySelector("form").dispatchEvent({ type: "submit", preventDefault() {} });
  await settled();
  assert.deepEqual([!!buttonOf("Labels is defect"), !!buttonOf("Labels is bug")], [true, false]);
});
