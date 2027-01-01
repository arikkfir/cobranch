// Tests of the menu in which issues' labels are picked (lib/labels.js): which labels it offers, what it says in their place,
// what picking them saves, for one issue and for several, and making one there. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, problemCodes, sent, settled, statuses } from "./support/shell.js";

const { issueLabelsMenu, labelsPatch } = await import("../public/assets/lib/labels.js");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { ghostButton } = await import("../public/assets/lib/ui/actions.js");

const { body } = document, path = "/orgs/acme/labels", web = { id: "r1", slug: "web" }, docs = { id: "r2", slug: "docs" };
const label = (id, name, { id: repositoryID }) => ({ id, name, color: "gray", description: "", repositoryID });
const bug = label("l1", "Bug", web), speed = label("l2", "Performance", web), bugOfDocs = label("l3", "bug", docs), pages = label("l4", "Pages", docs), gifts = label("l9", "Gifts", web);
const issueOf = (number, repository, ...labels) => ({ number, repository, labels });
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
const rows = () => body.querySelectorAll(".menu .menu-item");
const marks = () => rows().map((row) => [wordsOf(row), row.getAttribute("aria-checked")]);
const notes = () => body.querySelectorAll(".menu .menu-note").map(wordsOf);
const pick = async (words) => { rows().find((row) => wordsOf(row) === words).click(); await settled(); };
function type(words) {
  const search = body.querySelector(".menu input[type=search]");
  search.value = words;
  search.dispatchEvent({ type: "input" });
}
// opened opens the menu of issues, for a viewer who writes the issues of the repositories of writableIDs. It answers the
// patches that it saved, one of each issue, and the labels that the page knows.
function opened(issues, { labels = [bug, speed, bugOfDocs, pages], writableIDs = ["r1", "r2"] } = {}) {
  const button = ghostButton("Labels"), saved = [], known = [...labels];
  issueLabelsMenu(button, issues, { org: { slug: "acme" }, can: (p, about) => p === "issues.write" && writableIDs.includes(about?.repository?.id), choices: { labels: known } },
    async (patchOf) => { saved.push(...issues.map(patchOf)); }, (picked) => picked.map((l) => l.name).join());
  body.replaceChildren(button);
  button.click();
  return { button, saved, known };
}

beforeEach(() => {
  closeMenu();
  sent.length = 0;
  for (const known of [statuses, problemCodes]) for (const refused of Object.keys(known)) delete known[refused];
  answers[path] = gifts;
});

test("the labels that the menu offers, and what it says of them", async (t) => {
  const reader = { writableIDs: [] };
  const cases = [
    { name: "those of the issue's repository, with those it carries checked", issues: [issueOf(1, web, bug)], marks: [["Bug", "true"], ["Performance", "false"]] },
    { name: "found by a part of their names, in any case", issues: [issueOf(1, web)], typed: "PERF", ...reader, marks: [["Performance", "false"]] },
    { name: "one of the name typed: none to make", issues: [issueOf(1, web)], typed: "bug", marks: [["Bug", "false"]] },
    { name: "none of the name typed: one to make, after those that hold it", issues: [issueOf(1, web)], typed: " per ", marks: [["Performance", "false"], ["New label “per”", null]] },
    { name: "none of the name typed, to whom may make none", issues: [issueOf(1, web)], typed: "gifts", ...reader, marks: [], notes: ["No label is named “gifts”."] },
    { name: "a name with a comma, which separates names in a filter", issues: [issueOf(1, web)], typed: "a, b", marks: [], notes: ["A label’s name holds no comma."] },
    { name: "no label yet, to whom may make one", issues: [issueOf(1, web)], labels: [], marks: [], notes: ["No labels yet. Type a name to make the first."] },
    { name: "no label yet, to whom may make none", issues: [issueOf(1, web)], labels: [], ...reader, marks: [], notes: ["No labels yet."] },
    { name: "of two repositories, the names that both have, and none to make", issues: [issueOf(1, web, bug), issueOf(2, docs)], marks: [["Bug", "mixed"]] },
    { name: "of two repositories, a label that both carry", issues: [issueOf(1, web, bug), issueOf(2, docs, bugOfDocs)], typed: "b", marks: [["Bug", "true"]] },
    { name: "of an issue read alone, those of the repository whose labels it carries", issues: [issueOf(1, undefined, bug)], ...reader, marks: [["Bug", "true"], ["Performance", "false"]] },
    { name: "of an issue read alone that carries none: none", issues: [issueOf(1, undefined)], ...reader, marks: [], notes: ["Only who reads its repository can pick its first label."] },
  ];
  for (const { name, issues, typed, marks: wantMarks, notes: wantNotes = [], ...options } of cases) {
    await t.test(name, () => {
      opened(issues, options);
      if (typed) type(typed);
      assert.deepEqual([marks(), notes()], [wantMarks, wantNotes]);
    });
  }
});

test("what is picked is saved once, as the menu closes, with each issue's own repository's labels", async (t) => {
  const cases = [
    { name: "one for another", issues: [issueOf(1, web, bug)], picks: ["Bug", "Performance"], saved: [{ labelIDs: ["l2"] }] },
    { name: "one for another on an issue read alone", issues: [issueOf(1, undefined, bug)], picks: ["Bug", "Performance"], saved: [{ labelIDs: ["l2"] }] },
    { name: "picked and let go again: nothing", issues: [issueOf(1, web)], picks: ["Bug", "Bug"], saved: [] },
    { name: "a mixed one goes to every issue", issues: [issueOf(1, web, bug), issueOf(2, docs, pages)], picks: ["Bug"], saved: [null, { labelIDs: ["l4", "l3"] }] },
    { name: "a mixed one, then none", issues: [issueOf(1, web, speed, bug), issueOf(2, docs)], picks: ["Bug", "Bug"], saved: [{ labelIDs: ["l2"] }, null] },
  ];
  for (const { name, issues, picks, saved: want } of cases) {
    await t.test(name, async () => {
      const { saved } = opened(issues);
      for (const words of picks) await pick(words);
      assert.deepEqual(saved, []);
      closeMenu();
      await settled();
      assert.deepEqual(saved, want);
    });
  }
});

test("Escape saves nothing", async () => {
  const { saved } = opened([issueOf(1, web)]);
  await pick("Bug");
  body.querySelector(".menu input[type=search]").dispatchEvent({ type: "keydown", key: "Escape", bubbles: true, preventDefault() {} });
  await settled();
  assert.deepEqual([saved, body.querySelector(".menu")], [[], null]);
});

test("a name that no label has makes one, checked, which the issue then takes", async () => {
  const { saved, known } = opened([issueOf(1, web, bug)]);
  type("Gifts");
  await pick("New label “Gifts”");
  await settled();
  assert.deepEqual([sent, marks(), known.at(-1)], [[["POST", path, { repositoryID: "r1", name: "Gifts", color: "gray", description: "" }]], [["Bug", "true"], ["Performance", "false"], ["Gifts", "true"]], gifts]);
  closeMenu();
  await settled();
  assert.deepEqual(saved, [{ labelIDs: ["l1", "l9"] }]);
});

test("the menu says why a label couldn't be made", async () => {
  statuses[path] = 403;
  const { saved } = opened([issueOf(1, web)]);
  type("Gifts");
  await pick("New label “Gifts”");
  await settled();
  assert.deepEqual([rows().length, notes().length, saved], [0, 1, []]);
});

test("labelsPatch", async (t) => {
  const cases = [
    { name: "adds after those the issue has", labelIDs: ["a"], added: ["b"], removed: [], want: { labelIDs: ["a", "b"] } },
    { name: "removes", labelIDs: ["a", "b"], added: [], removed: ["a"], want: { labelIDs: ["b"] } },
    { name: "one for another", labelIDs: ["a"], added: ["b"], removed: ["a"], want: { labelIDs: ["b"] } },
    { name: "changes nothing where the issue has it already", labelIDs: ["a"], added: ["a"], removed: ["b"], want: null },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(labelsPatch(c.labelIDs, c.added, c.removed), c.want));
});
