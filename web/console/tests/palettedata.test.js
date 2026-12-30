// Tests of what the palette finds by name, in which order, and what it says of the rest (lib/palettedata.js). Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

const { distanceOf, inPlace, isIdentifier, isMeant, jumpRows, latelyRows, notesOf, saidOf, stillFound, wordsOf, workRows } = await import("../public/assets/lib/palettedata.js");

const thing = (kind, name, more = {}) => ({ kind, key: name, name, href: "/acme/" + name, ...more });
const branch = (number, name, more) => thing("branch", name, { aliases: ["#" + number, String(number)], ...more });
const issue = (number, title, more) => thing("issue", title, { key: "ACME-" + number, aliases: ["ACME-" + number], ...more });
const named = (kind, count, name = kind) => Array.from({ length: count }, (_, i) => thing(kind, name + "-" + (i + 1)));
const names = (rows) => rows.map((row) => row.name);

test("distanceOf says how far a thing's names are from what is typed", async (t) => {
  const website = thing("repository", "website", { aliases: ["The public site"] }), push = branch(412, "feature/push-worker"), rotate = issue(57, "Rotate API keys");
  const cases = [
    { typed: "website", of: website, want: 0 }, { typed: "WebSite", of: website, want: 0 }, { typed: "web", of: website, want: 1 },
    { typed: "site", of: website, want: 2 }, // a word of its other name
    { typed: "sit", of: thing("repository", "website"), want: 3 }, { typed: "wbst", of: website, want: null }, { typed: "website docs", of: website, want: null },
    { typed: "#412", of: push, want: 0 }, { typed: "412", of: push, want: 0 }, { typed: "#41", of: push, want: 1 },
    { typed: "worker", of: push, want: 2 }, { typed: "push-worker", of: push, want: 2 }, { typed: "worker push", of: push, want: 2 }, { typed: "orker", of: push, want: 3 },
    { typed: "acme-57", of: rotate, want: 0 }, { typed: "rotate api", of: rotate, want: 1 }, { typed: "keys rot", of: rotate, want: 2 }, { typed: "keys tate", of: rotate, want: 3 },
    { typed: "élan", of: thing("artifact", "Notre Élan"), want: 2 },
  ];
  for (const { typed, of, want } of cases) await t.test(`${typed} and ${of.name}`, () => assert.equal(distanceOf(of, wordsOf(typed)), want));
});

test("isIdentifier tells an issue's whole identifier from what is still being typed", () => {
  for (const [typed, want] of [["ACME-42", true], ["acme-4", true], [" kf-1 ", true], ["ACME-", false], ["ACME-0", false], ["ACME-42 keys", false], ["#42", false], ["push-worker", false], ["4-2", false]]) assert.equal(isIdentifier(typed), want, typed);
});

test("isIdentifier knows the organization's own key, where its viewer is told it", () => {
  for (const [typed, want] of [["acme-42", true], ["sprint-5", false], ["acme-42x", false]]) assert.equal(isIdentifier(typed, "ACME"), want, typed);
});

test("isMeant is whether an Enter that waited for a row meant the one that came", () => {
  const push = branch(412, "feature/push-worker"), pictures = thing("artifact", "ACME-88 in pictures"), other = issue(9, "After ACME-88"), meant = issue(88, "Push events reach the console late");
  const cases = [[push, "worker", true], [push, "", true], [push, "queue", false], [meant, "acme-88", true], [pictures, "acme-88", false], [other, "acme-88", false], [thing("artifact", "Sprint-5 notes"), "sprint-5", true], [{ ...meant, kind: "epic" }, "acme-88", true], [thing("artifact", "ACME-88"), "acme-88", false]];
  for (const [of, typed, want] of cases) assert.equal(isMeant(of, typed, "ACME"), want, `${typed} and ${of.name}`);
  assert.ok(isMeant(thing("repository", "sprint-5"), "sprint-5", undefined), "a visitor, who isn't told the organization's key, may mean any thing of that name");
});

test("inPlace keeps the rows that show where they are", async (t) => {
  const [a, b, c, d] = named("branch", 4, "x");
  const cases = [
    { name: "one that came before them goes under them", rows: [d, a, b], shown: [a, b], want: [a, b, d] },
    { name: "one that isn't found any more stays, for as long as the words do", rows: [b, c], shown: [a, b], want: [a, b, c] },
    { name: "one that has no room is left out", rows: [d, ...named("agent", 8)], shown: named("agent", 8), want: named("agent", 8) },
    { name: "nothing showed", rows: [a, b], shown: [], want: [a, b] },
  ];
  for (const { name, rows, shown, want } of cases) await t.test(name, () => assert.deepEqual(names(inPlace(rows, shown)), names(want)));
  await t.test("each as it is by now", () => assert.equal(inPlace([{ ...a, status: "ready" }], [{ ...a, status: "blocked" }])[0].status, "ready"));
});

test("jumpRows puts the nearest first", async (t) => {
  const cases = [
    { name: "a whole name, one that starts so, one with a word that does, then any other", things: [thing("view", "Blog drafts"), thing("agent", "Weblog"), thing("artifact", "The log of May"), thing("repository", "logs"), thing("branch", "log")], typed: "log", want: ["log", "logs", "The log of May", "Blog drafts", "Weblog"] },
    { name: "the repository on screen before others as near", things: [thing("repository", "api-docs"), thing("repository", "api-web", { isHere: true })], typed: "api", want: ["api-web", "api-docs"] },
    { name: "what the viewer opened last before the rest", things: [thing("agent", "Plan A"), thing("agent", "Plan B", { visitRank: 1 }), thing("agent", "Plan C", { visitRank: 0 })], typed: "plan", want: ["Plan C", "Plan B", "Plan A"] },
    { name: "a branch, a repository, a view, an agent and an artifact, among equals", things: ["artifact", "agent", "view", "repository", "branch"].map((kind) => thing(kind, "x " + kind)), typed: "x", want: ["x branch", "x repository", "x view", "x agent", "x artifact"] },
    { name: "each list in its own order", things: named("branch", 3), typed: "branch", want: ["branch-1", "branch-2", "branch-3"] },
    { name: "eight of one kind", things: named("branch", 12), typed: "branch", want: names(named("branch", 8)) },
    { name: "four of a kind where another has some", things: [...named("branch", 6, "x"), ...named("agent", 6, "x-a")], typed: "x", want: ["x-1", "x-2", "x-3", "x-4", "x-a-1", "x-a-2", "x-a-3", "x-a-4"] },
    { name: "nothing where no name holds it", things: named("branch", 3), typed: "queue", want: [] },
  ];
  for (const { name, things, typed, want } of cases) await t.test(name, () => assert.deepEqual(names(jumpRows(things, typed)), want));
});

test("the issues go under the names, and move none of those that show", async (t) => {
  const found = [issue(1, "Keys in the docs"), issue(2, "Rotate a key"), issue(3, "Nothing of it"), issue(4, "A key"), issue(5, "Key order")];
  const cases = [
    { name: "with no name", things: [], issues: found, want: ["Keys in the docs", "Key order", "Rotate a key", "A key", "Nothing of it"], why: "one found by its description alone comes last" },
    { name: "with one name", things: [thing("agent", "Keymaster")], issues: found, want: ["Keymaster", "Keys in the docs", "Key order", "Rotate a key", "A key"] },
    { name: "with more names than there is room for", things: [...named("branch", 6, "key"), ...named("view", 6, "key-v")], issues: found, want: ["key-1", "key-2", "key-3", "key-4", "key-v-1", "Keys in the docs", "Key order", "Rotate a key"] },
    { name: "with few issues", things: [...named("branch", 6, "key"), ...named("view", 6, "key-v")], issues: found.slice(0, 1), want: ["key-1", "key-2", "key-3", "key-4", "key-v-1", "key-v-2", "key-v-3", "Keys in the docs"] },
    { name: "with none", things: named("branch", 8, "key"), issues: [], want: names(named("branch", 8, "key")) },
  ];
  for (const { name, things, issues, want, why } of cases) {
    await t.test(name, () => {
      const before = names(jumpRows(things, "key", { isSearching: true })), after = names(jumpRows(things, "key", { issues }));
      assert.deepEqual(after, want, why);
      assert.deepEqual(after.slice(0, before.length), before, "what showed while they were searched stays where it was");
      assert.ok(before.length <= 5);
    });
  }
});

test("four of one kind show while the issues are on their way, which may be of another", () => {
  assert.equal(jumpRows(named("branch", 8, "key"), "key", { isSearching: true }).length, 4);
});

test("issues found for the words before stay where they are as nearer ones come", () => {
  const things = named("branch", 7, "key"), kept = issue(2, "Rotate a key"), issues = [issue(1, "Keys in the docs"), kept, issue(5, "Key order")];
  const shown = jumpRows(things, "key", { issues: [kept], isSearching: true });
  assert.deepEqual(names(shown), ["key-1", "key-2", "key-3", "key-4", "Rotate a key"]);
  assert.deepEqual(names(jumpRows(things, "key", { issues, shown })), ["key-1", "key-2", "key-3", "key-4", "Rotate a key", "Keys in the docs", "Key order"]);
});

test("an issue whose identifier is typed whole comes first of all, unless the viewer moved by then", () => {
  const things = [thing("artifact", "ACME-4 and after")], issues = [issue(42, "Rotate API keys"), issue(4, "Show pushes")];
  assert.deepEqual(names(jumpRows(things, "acme-4", { issues })), ["Show pushes", "ACME-4 and after", "Rotate API keys"]);
  assert.deepEqual(names(jumpRows(things, "acme-4", { issues, isMoved: true })), ["ACME-4 and after", "Show pushes", "Rotate API keys"]);
  assert.deepEqual(names(jumpRows(things, "acme-4", { issues, shown: things })), ["Show pushes", "ACME-4 and after", "Rotate API keys"], "over what shows already");
  const sprint = [thing("repository", "sprint-5")], sprintIssues = [issue(7, "sprint-5")];
  const kinds = (options) => jumpRows(sprint, "sprint-5", { issues: sprintIssues, ...options }).map(({ kind }) => kind);
  assert.deepEqual(kinds({ issueKey: "ACME" }), ["repository", "issue"], "a name that only looks like an identifier");
});

test("stillFound keeps the issues whose names hold what is typed now", () => {
  assert.deepEqual(names(stillFound([issue(1, "Rotate a key"), issue(2, "Keep a log")], "rota")), ["Rotate a key"]);
});

test("latelyRows are what the viewer had to do with last", async (t) => {
  const at = (day) => ({ updatedAt: `2026-12-${day}T09:00:00Z` });
  const branches = [branch(1, "main", at(29)), branch(2, "old", at(10)), branch(3, "new", at(28)), branch(4, "newer", at(29)), branch(5, "older", at(1))];
  const lists = { branches, issues: named("issue", 3), agents: named("agent", 3), artifacts: named("artifact", 3), repositories: named("repository", 9) };
  const cases = [
    { name: "three branches but main, then two of each, eight in all", lists, want: ["newer", "new", "old", "issue-1", "issue-2", "agent-1", "agent-2", "artifact-1"] },
    { name: "without the page on screen", lists: { ...lists, branches: [] }, at: "/acme/agent-1", want: ["issue-1", "issue-2", "agent-2", "agent-3", "artifact-1", "artifact-2"] },
    { name: "or else the repositories", lists: { repositories: lists.repositories }, want: names(named("repository", 8)) },
    { name: "or nothing", lists: {}, want: [] },
  ];
  for (const { name, lists: held, at: pathname, want } of cases) await t.test(name, () => assert.deepEqual(names(latelyRows(held, pathname)), want));
});

test("notesOf says what doesn't show, and never too soon that there is nothing", async (t) => {
  const nothing = "Nothing here is called “queue times”. Jump to finds names, not code, messages or logs.";
  const cases = [
    { name: "rows", of: { typed: "x", hasRows: true }, want: [] },
    { name: "still reading", of: { typed: "", isReading: true }, want: ["Reading…"] },
    { name: "the issues on their way, with rows", of: { typed: "x", hasRows: true, isSearching: true }, want: ["Searching issues…"] },
    { name: "the issues on their way, without", of: { typed: "x", isSearching: true }, want: ["Searching issues…"] },
    { name: "nothing of that name", of: { typed: " queue times " }, want: [nothing] },
    { name: "nothing at all", of: { typed: "" }, want: ["Nothing here yet. Type a name to jump to it."] },
    { name: "a list that didn't come", of: { typed: "x", hasRows: true, unread: ["artifacts"] }, want: ["Couldn’t read the artifacts."] },
    { name: "three that didn't", of: { typed: "queue times", unread: ["agents", "artifacts", "issues"] }, want: ["Couldn’t read the agents, the artifacts and the issues.", nothing] },
  ];
  for (const { name, of, want } of cases) await t.test(name, () => assert.deepEqual(notesOf({ hasRows: false, ...of }), want));
});

test("workRows says which agents to give work to, and what", async (t) => {
  const agent = (name, more) => thing("work", name, { aliases: [name.toLowerCase() + "-bot"], isBusy: false, ...more });
  const agents = [agent("Builder", { isBusy: true }), agent("Critic"), agent("Planner"), agent("Researcher"), agent("Scribe", { repositoryID: "r1", visitRank: 0 })];
  const cases = [
    { name: "nothing typed: the free ones first, those opened last before the others", typed: " ", want: ["Scribe", "Critic", "Planner"] },
    { name: "a busy one, where no three are free", typed: "", of: agents.slice(0, 3), want: ["Critic", "Planner", "Builder"] },
    { name: "one not known to be free counts as one that is", typed: "", of: [agent("Builder", { isBusy: true }), agent("Critic", { isBusy: undefined })], want: ["Critic", "Builder"] },
    { name: "on the pages of another repository than its own, not it", typed: "", options: { repositoryID: "r2" }, want: ["Critic", "Planner", "Researcher"] },
    { name: "on those of its own, it too", typed: "", options: { repositoryID: "r1" }, want: ["Scribe", "Critic", "Planner"] },
    { name: "a name, whatever else has it", typed: "crit", options: { hasNames: true, isSearching: true }, want: ["Critic"] },
    { name: "a name of its own, on another repository's page", typed: "scribe", options: { repositoryID: "r2" }, want: ["Scribe"] },
    { name: "a username", typed: "planner-b", want: ["Planner"] },
    { name: "letters within a name are none", typed: "ild", options: { hasNames: true }, want: [] },
    { name: "a word that names something else", typed: "push", options: { hasNames: true }, want: [] },
    { name: "a word that may still name an issue", typed: "push", options: { isSearching: true }, want: [] },
    { name: "a word that names nothing", typed: "push", want: ["Scribe", "Critic", "Planner"], title: "push" },
    { name: "more words than one, whatever they name", typed: " Queue  times ", options: { hasNames: true, isSearching: true }, want: ["Scribe", "Critic", "Planner"], title: "Queue  times" },
    { name: "an issue's identifier", typed: "acme-7", options: { issueKey: "ACME" }, want: [] },
    { name: "another's isn't one", typed: "utf-8", options: { issueKey: "ACME" }, want: ["Scribe", "Critic", "Planner"], title: "utf-8" },
    { name: "those that show stay where they are, as they are by now", typed: "", options: { shown: [agent("Builder", { isBusy: undefined })] }, of: agents.slice(0, 3), want: ["Builder", "Critic", "Planner"] },
  ];
  for (const { name, typed, of = agents, options, want, title = "" } of cases) {
    await t.test(name, () => {
      const rows = workRows(of, typed, options);
      assert.deepEqual(names(rows), want);
      assert.ok(rows.every((row) => row.kind === "work" && row.title === title && row.isBusy === of.find((one) => one.name === row.name).isBusy));
    });
  }
  assert.deepEqual(workRows([], "queue times"), []);
  assert.deepEqual(names(workRows(agents, "", { shown: [agent("Gone")] })), ["Gone", "Scribe", "Critic"], "three at most, with one that shows and is gone by now");
});

test("saidOf counts the rows, and says what the notes do", () => {
  assert.equal(saidOf(1, []), "One result");
  assert.equal(saidOf(8, ["Couldn’t read the artifacts."]), "Eight results. Couldn’t read the artifacts.");
  assert.equal(saidOf(0, ["Reading…"]), "Reading…");
  assert.equal(saidOf(2, [], 3), "Two results. Three agents to give work to");
  assert.equal(saidOf(0, ["Searching issues…"], 1), "Searching issues… One agent to give work to");
});
