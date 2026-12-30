// Tests of the lists of artifacts (lib/artifactlist.js), an organization's and a repository's: which artifacts each filter
// leaves, that the page's address keeps the filters and brings them back, what clears them, and what a list says of an
// artifact that its viewer may only list. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/shell.js";
import { setMe } from "../public/assets/lib/state.js";

const { h } = await import("../public/assets/lib/dom.js");
const { audienceOf, audienceWord, filteredArtifacts, taskOf } = await import("../public/assets/lib/artifactlist.js");
const organization = await import("../public/assets/pages/org/artifacts.js");
const repository = await import("../public/assets/pages/repo/artifacts.js");

const noa = { id: "noa", username: "noa", displayName: "Noa Levi" }, builder = { id: "builder", name: "builder", displayName: "Builder" };
const web = { id: "web", slug: "web", visibility: "public" };
const artifact = (title, attrs) => ({ id: title, title, summary: "", kind: "document", permissions: ["artifacts.read"], audience: "organization", owner: builder, createdBy: builder, createdAt: "2026-12-18T09:00:00Z", updatedAt: "2026-12-18T09:00:00Z", head: 1, ...attrs });
const plan = artifact("The plan", { owner: noa, createdBy: noa, audience: "private", summary: "What ships in January" });
const load = artifact("Load test", { kind: "report", agent: builder, repository: web, publicAccess: "view", summary: "By the hour" });
const queue = artifact("The queue", { repository: web, audience: "repository" });
const costs = { id: "Costs", title: "Costs", kind: "report", owner: builder };
const artifacts = [plan, load, queue, costs];
const menus = [{ name: "repository", label: "Repository", any: "Any repository", choices: [{ value: "web", words: "web" }] }, { name: "mine", label: "Whose", any: "Anyone\u2019s", choices: [{ value: "1", words: "Mine" }] },
  { name: "access", label: "Access", any: "Any access", choices: [{ value: "public", words: "Public" }, { value: "repository", words: "Repository" }, { value: "private", words: "Private" }] }];

// listAt is the list that the page at search shows; shownIn are the titles it leaves, or what it says where it leaves none.
const listAt = (search) => {
  location.search = search;
  const list = document.createElement("section");
  list.append(...filteredArtifacts(artifacts, { audience: (a) => audienceOf(a, a.repository), menus, draw: (left) => h("ul", {}, left.map((a) => h("li", {}, a.title))) }));
  document.body.replaceChildren(list);
  return list;
};
const shownIn = (list) => {
  const none = list.querySelector(".empty-state-description");
  return none ? none.textContent : list.querySelectorAll("li").map((el) => el.textContent);
};
const button = (list, words) => list.querySelectorAll("button").find((el) => el.textContent.startsWith(words));

beforeEach(() => {
  setMe(noa);
  history.replaceState = (state, title, address) => { location.href = new URL(address, location).href; };
});

test("a filter in the page's address leaves the artifacts that pass it", async (t) => {
  const cases = [
    { name: "none", search: "", want: ["The plan", "Load test", "The queue", "Costs"] },
    { name: "a kind", search: "?kind=report", want: ["Load test", "Costs"] },
    { name: "by agents", search: "?by=agents", want: ["Load test"] },
    { name: "the viewer's own", search: "?mine=1", want: ["The plan"] },
    { name: "a repository's", search: "?repository=web", want: ["Load test", "The queue"] },
    { name: "public, which wins over the organization's readers", search: "?access=public", want: ["Load test"] },
    { name: "read by a repository's readers", search: "?access=repository", want: ["The queue"] },
    { name: "private", search: "?access=private", want: ["The plan"] },
    { name: "two at once", search: "?kind=document&repository=web", want: ["The queue"] },
    { name: "a kind that none is of", search: "?kind=file", want: "There is no file here." },
    { name: "two that no artifact passes", search: "?kind=report&mine=1&repository=web", want: "There is no report of yours in web." },
    { name: "words, in either case", search: "?q=JANUARY", want: ["The plan"] },
    { name: "words that no artifact holds", search: "?q=yearly", want: "No artifact says \u201cyearly\u201d." },
    { name: "filters without a value, which are none", search: "?kind=&by=&repository=&mine=&access=&q=", want: ["The plan", "Load test", "The queue", "Costs"] },
    { name: "a kind, beside filters without a value", search: "?by=&mine=&kind=report", want: ["Load test", "Costs"] },
    { name: "values that no control offers, which are none", search: "?kind=poem&repository=gone&mine=true&access=listed", want: ["The plan", "Load test", "The queue", "Costs"] },
    { name: "by agents beside a kind, of which only one can be chosen", search: "?kind=document&by=agents", want: ["Load test"] },
    { name: "a parameter that is no filter", search: "?thread=7", want: ["The plan", "Load test", "The queue", "Costs"] },
  ];
  for (const { name, search, want } of cases) await t.test(name, () => assert.deepEqual(shownIn(listAt(search)), want));
});

test("a choice shows at once and goes to the page's address, whose other parameters stay", () => {
  const list = listAt("?thread=7");
  button(list, "Reports").click();
  assert.deepEqual([location.search, shownIn(list)], ["?thread=7&kind=report", ["Load test", "Costs"]]);
  button(list, "By agents").click();
  assert.deepEqual([location.search, shownIn(list)], ["?thread=7&by=agents", ["Load test"]]);
  button(list, "Any repository").click();
  document.body.querySelectorAll(".menu button").find((el) => el.textContent === "web").click();
  assert.deepEqual([location.search, button(list, "web").getAttribute("aria-label")], ["?thread=7&by=agents&repository=web", "Repository: web"]);
  button(list, "All").click();
  assert.deepEqual([location.search, shownIn(list)], ["?thread=7&repository=web", ["Load test", "The queue"]]);
});

test("each kind says how many it holds, and one with none shows only while it is chosen", () => {
  const segments = (search) => listAt(search).querySelectorAll(".segment").map((el) => el.textContent);
  assert.deepEqual(segments(""), ["All4", "Documents2", "Reports2", "By agents1"]);
  assert.deepEqual(segments("?kind=diagram"), ["All4", "Documents2", "Diagrams0", "Reports2", "By agents1"]);
});

test("a search looks in titles and summaries and goes to the page's address, and clearing the filters clears it too", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const list = listAt("?kind=document");
  const input = list.querySelector("input"), type = (words) => { input.value = words; input.dispatchEvent({ type: "input", bubbles: true }); };
  type("jan");
  type("january");
  assert.deepEqual([location.search, shownIn(list)], ["?kind=document", ["The plan"]], "the words show at once, and the address waits for their typing to pause");
  t.mock.timers.tick(250);
  assert.equal(location.search, "?kind=document&q=january");
  type("hour");
  assert.equal(shownIn(list), "No document says \u201chour\u201d.");
  button(list, "Clear the filters").click();
  assert.deepEqual([location.search, input.value, shownIn(list), document.activeElement === input], ["", "", ["The plan", "Load test", "The queue", "Costs"], true]);
  assert.equal(listAt("?q=january").querySelector("input").value, "january");
});

test("words whose typing hasn't paused when the reader leaves the list don't go to the next page's address", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const input = listAt("").querySelector("input");
  input.value = "january";
  input.dispatchEvent({ type: "input", bubbles: true });
  document.body.replaceChildren();
  t.mock.timers.tick(250);
  assert.equal(location.search, "");
});

test("an artifact that its viewer may only list says so and opens nothing, on either page", async (t) => {
  globalThis.fetch = async (url) => {
    const list = new URL(url, "https://cobranch.test").pathname.endsWith("/artifacts") ? { artifacts: [costs, load] } : { repositories: [web] };
    return { status: 200, ok: true, statusText: "", headers: { get: () => '"1"' }, json: async () => list };
  };
  location.search = "";
  const org = { slug: "acme", name: "Acme" }, can = () => false, main = document.createElement("main");
  await organization.default({ org, main, can });
  document.body.append(...await repository.default({ org, repo: web, path: "/orgs/acme/repos/web", orgCan: can, follow() {} }));
  const pages = [["the organization's", main.querySelectorAll(".cover-card"), ".cover-card-name"], ["a repository's", document.body.querySelectorAll(".list-row"), "a.list-row-name"]];
  for (const [name, [listed, readable], link] of pages) {
    await t.test(name, () => {
      assert.match(listed.textContent, /Costs.*You may see that it exists, not open it\..*/s);
      assert.deepEqual([listed.querySelector(link), readable.querySelector(link).getAttribute("href")], [null, "/acme/artifacts/Load test"]);
    });
  }
});

test("an artifact's task leads to it, and a visitor, who can't open it, reads the artifact's branch alone", () => {
  const written = { ...load, taskNumber: 16, branch: "hourly" }, org = { slug: "acme" };
  assert.equal(taskOf(org, written).getAttribute("href"), "/acme/agents/builder/tasks/16");
  assert.deepEqual([taskOf(org, written, { visitor: true }).tagName, taskOf(org, { ...load, taskNumber: 16 }, { visitor: true })], ["SPAN", null]);
});

test("a list says who reads each artifact, and how many hold a role on one that is kept to them", async (t) => {
  const cases = [
    { name: "everyone", of: load, want: "Public" },
    { name: "a repository's readers", of: queue, want: "Repository" },
    { name: "the viewer, whose it is, alone", of: { ...plan, grantCount: 1 }, want: "Only you" },
    { name: "the viewer, whose it is, and another", of: { ...plan, grantCount: 2 }, want: "You and 1 other" },
    { name: "the viewer, whose it is, and others", of: { ...plan, grantCount: 3 }, want: "You and 2 others" },
    { name: "the viewer, among those it is shared with", of: { ...plan, owner: builder, grantCount: 3 }, want: "Shared with you" },
    { name: "nobody that the viewer may know of", of: costs, want: "Listed" },
  ];
  for (const { name, of, want } of cases) await t.test(name, () => assert.equal(audienceWord(of, audienceOf(of, of.repository)).textContent, want));
});
