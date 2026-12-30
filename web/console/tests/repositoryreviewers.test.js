// Tests of the Reviewers of a repository's Settings (pages/repo/settings/reviewers.js): the reviewers of its pushes, each with
// where it is set, one whose agent there isn't, and none. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers } from "./support/shell.js";

const { setConfig } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/repo/settings/reviewers.js");

setConfig({ restURL: "" });
const acme = { slug: "acme", name: "Acme" }, path = "/orgs/acme/repos/web", every = ["**"];
const reviewer = (agentName, more) => ({ level: "repository", agentName, agent: { id: agentName, kind: "agent", displayName: agentName[0].toUpperCase() + agentName.slice(1), username: agentName }, required: false, branches: every, paths: every, instructions: "", include: [], maxDiffLines: 5000, ...more });
async function drawn(reviewers) {
  answers[path + "/reviewers"] = { reviewers };
  const [card] = await show({ org: acme, repo: { slug: "web" }, path, root: "/acme/web", follow() {} });
  return card;
}

test("each reviewer says what it reviews, where it is set and whether a merge waits for it", async () => {
  const card = await drawn([reviewer("critic", { level: "organization", reviewerID: "v1", required: true, repositories: every, instructions: "Look for races." }),
    reviewer("scribe", { line: 212, paths: ["docs/**"] }), reviewer("auditor", { line: 218, agent: undefined })]);
  assert.deepEqual(card.querySelectorAll(".list-row").map((row) => [".list-row-title", ".list-row-meta", ".list-row-ends"].map((part) => row.querySelector(part).textContent)), [
    ["Critic", "Every push · “Look for races.” · from Acme", "Its approval is required"],
    ["Scribe", "Pushes that touch docs/** · no instructions beyond its own · from line 212 of cobranch.yaml", "Its approval counts"],
    ["auditor", "No agent of the repository or of Acme has this name, so nothing reviews for it · from line 218 of cobranch.yaml", "No such agent"],
  ]);
  assert.deepEqual(card.querySelectorAll(".list-row-meta a").map((el) => el.getAttribute("href")), ["/acme/settings/reviewers", "/acme/web/blob/main/cobranch.yaml#L212", "/acme/web/blob/main/cobranch.yaml#L218"]);
});

test("a repository that nothing reviews says who may add a reviewer", async () => {
  assert.match((await drawn([])).textContent, /No reviewers yet\. Nothing reviews a push here by itself\. Acme adds one for every repository, and cobranch\.yaml one for this repository alone\./);
});
