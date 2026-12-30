// Tests of an organization's Settings · Reviewers (pages/org/settings/reviewers.js): what each reviewer's row says and offers,
// to whoever manages the organization and to whoever reads it; and what adding, changing and deleting one send. What a line
// says is in reviewerlistsentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, change, sent, settled } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/settings/reviewers");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { h } = await import("../public/assets/lib/dom.js");
const { setConfig } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/org/settings/reviewers.js");

setConfig({ restURL: "" });
const acme = { id: "o1", slug: "acme", name: "Acme" }, path = "/orgs/acme/reviewers", every = ["**"];
const reviewer = (id, displayName, more) => ({ id, agent: { id: "a-" + id, kind: "agent", displayName, username: displayName.toLowerCase() }, repositories: every, branches: every, paths: every, takes: ["api", "web"], include: [], maxDiffLines: 5000, required: false, version: 4, ...more });
const critic = reviewer("r1", "Critic", { required: true, instructions: "Look for races." });
const linker = reviewer("r2", "Linker", { repositories: ["web"], paths: ["docs/**", "*.md"], takes: ["web"], include: ["docs/style.md"], maxDiffLines: 800 });
const idle = reviewer("r3", "Idle", { repositories: ["old"], takes: [] });
const agents = [{ id: "a-r1", name: "Critic", username: "critic" }, { id: "a-r2", name: "Linker", username: "linker" }, { id: "a9", name: "Of a repository", username: "web-bot", repositoryID: "x" }, { id: "a8", name: "Old", username: "old", retiredAt: "2026-12-01T00:00:00Z" }];
beforeEach(() => {
  sent.length = 0;
  Object.assign(answers, { [path]: { reviewers: [critic, linker, idle] }, [path + "/r1"]: {}, [path + "/r2"]: {}, "/orgs/acme/agents": { agents } });
});

// reviewers draws the page for a viewer who holds permissions at the organization: one who manages it and reads its
// repositories, unless it is given others.
async function reviewers(permissions = ["org.manage", "repo.read"]) {
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  await show({ org: acme, main, can: (permission) => permissions.includes(permission) });
  const button = (name) => main.querySelectorAll("button").find((el) => (el.getAttribute("aria-label") ?? el.textContent).startsWith(name));
  return { main, rows: () => main.querySelectorAll(".list-row").map(says), button };
}
const says = (row) => [row.querySelector(".list-row-title").textContent, row.querySelector(".list-row-meta").textContent, ...row.querySelector(".list-row-ends").children.map((el) => el.getAttribute("title") === "More" ? el.getAttribute("aria-label") : el.textContent)];
const pick = (button, words) => { closeMenu(); button.click(); document.body.querySelectorAll(".menu-item").find((item) => item.querySelector(".menu-item-words").textContent === words).click(); };
const dialog = () => document.querySelector("dialog");
const field = (name) => dialog().querySelector("[name=" + name + "]");
const drawnAgain = async () => { for (let i = 0; i < 6; i++) await settled(); };
const confirm = () => { dialog().querySelector("form").dispatchEvent({ type: "submit" }); return drawnAgain(); };

test("a reviewer's row says what it reviews and whether a merge waits for it", async (t) => {
  const criticSays = ["Critic", "Every push, in every repository · “Look for races.”", "Required"];
  const linkerSays = ["Linker", "Pushes that touch docs/** or *.md, in web · no instructions beyond its own · also reads docs/style.md of main · a change of up to 800 lines", "Optional"];
  const [idleSays, idleSaysToday] = ["", ", which is no repository today"].map((today) => ["Idle", "Every push, in old" + today + " · no instructions beyond its own"]);
  await t.test("to whoever manages the organization", async () => {
    const { rows } = await reviewers();
    assert.deepEqual(rows(), [[...criticSays, "More for the reviewer Critic"], [...linkerSays, "More for the reviewer Linker"],
      [...idleSaysToday, "Nothing to review", "Optional", "More for the reviewer Idle"]]);
  });
  // The API names only the repositories that the viewer reads, so a reviewer of none of those may still have some to review.
  await t.test("to whoever reads it, with nothing about repositories they may not see", async () => {
    const { rows, button } = await reviewers([]);
    assert.deepEqual([rows(), button("Add a reviewer")], [[criticSays, linkerSays, [...idleSays, "Optional"]], undefined]);
  });
  await t.test("to whoever reads every repository, but manages nothing", async () => {
    const { rows } = await reviewers(["repo.read"]);
    assert.deepEqual(rows(), [criticSays, linkerSays, [...idleSaysToday, "Nothing to review", "Optional"]]);
  });
  await t.test("to whoever manages the organization, but may not read its repositories", async () => {
    const { rows, button } = await reviewers(["org.manage"]);
    assert.deepEqual(rows()[2], [...idleSays, "Optional", "More for the reviewer Idle"]);
    pick(button("More for the reviewer Idle"), "Delete it");
    assert.ok(dialog().textContent.includes("Idle stops reviewing the pushes of the repositories that its patterns take."));
    dialog().remove();
  });
});

test("without a reviewer, the page says who may have one", async () => {
  answers[path] = { reviewers: [] };
  const words = async (permissions) => (await reviewers(permissions)).main.querySelector(".status-sentence").textContent;
  assert.deepEqual([await words(["org.manage"]), await words([])], ["you add one here", "somebody adds one here"].map((who) => "No reviewers yet. Nothing reviews a push by itself until " + who + ", or a repository does in its cobranch.yaml."));
});

test("a new reviewer is one of the organization's own agents, and what is left empty is left out", async () => {
  const { button } = await reviewers();
  button("Add a reviewer").click();
  await drawnAgain();
  assert.deepEqual([dialog().querySelector(".dialog-title").textContent, field("agent").querySelectorAll("option").map((el) => el.textContent)], ["Add a reviewer", ["Critic", "Linker"]]);
  field("agent").value = "linker";
  field("branches").value = "release/*\n\n hotfix/* ";
  field("instructions").value = " Check the links. ";
  field("required").checked = true;
  await confirm();
  assert.deepEqual(sent, [["POST", path, { agent: "linker", required: true, instructions: "Check the links.", branches: ["release/*", "hotfix/*"] }]]);
});

test("a changed reviewer starts from what it is, and an emptied list takes everything", async () => {
  const { button } = await reviewers();
  pick(button("More for the reviewer Linker"), "Change it");
  await drawnAgain();
  // A browser's text area answers what it was drawn with until somebody types, which the stand-in for one doesn't.
  for (const area of dialog().querySelectorAll("textarea")) area.value = area.defaultValue;
  assert.deepEqual(["agent", "repositories", "branches", "paths", "include", "maxDiffLines"].map((name) => String(field(name).value)), ["linker", "web", "", "docs/**\n*.md", "docs/style.md", "800"]);
  field("paths").value = "";
  await confirm();
  assert.deepEqual(sent, [["PATCH", path + "/r2", { agent: "linker", required: false, instructions: "", repositories: ["web"], branches: null, paths: null, include: ["docs/style.md"], maxDiffLines: 800 }]]);
});

test("deleting a reviewer says what stops, and takes it off the page", async () => {
  const { rows, button } = await reviewers();
  pick(button("More for the reviewer Critic"), "Delete it");
  assert.deepEqual([dialog().querySelector(".dialog-title").textContent, dialog().querySelector(".dialog-body p").textContent],
    ["Delete this reviewer?", "Critic stops reviewing the pushes of every repository, and no merge there waits for it. Its reviews so far stay, and so does the agent."]);
  answers[path] = { reviewers: [linker] };
  await confirm();
  assert.deepEqual([sent, rows().map(([name]) => name)], [[["DELETE", path + "/r1", undefined]], ["Linker"]]);
});

test("a page that shows follows its reviewers", async () => {
  await reviewers();
  await drawnAgain();
  assert.ok(change(path), "a read waits for the reviewers to change");
});
