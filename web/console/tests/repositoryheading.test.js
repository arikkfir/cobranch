// Tests of the heading of a repository's pages (lib/repositoryheading.js): its Tiles and what each says, the gear that
// opens Settings, the line that says how main stands, and how they change in place. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, asked, settled, statuses } from "./support/shell.js";

const { repositoryHeading, standingReader } = await import("../public/assets/lib/repositoryheading.js");
const partsInOrder = ["index", "branches", "tree", "runs", "environments", "issues", "agents", "artifacts", "settings"];
const pages = await Promise.all(partsInOrder.map(async (file) => [file === "index" ? "" : file, await import("../public/assets/pages/repo/" + file + ".js")]));

const commit = "8d10c4e5f60718293a4b5c6d7e8f901234567890", failedCommit = "b0c4d1e2f30415263748596a7b8c9d0e1f203142";
const environmentOf = (state, of = {}) => ({ id: "e1", target: { displayName: "production", username: "production" }, state, commit, health: "healthy", paused: false, ...of });
const mainOf = (state, ...environments) => ({ commit, state, environments });
const busy = { main: mainOf("live", environmentOf("live")), branches: { openCount: 12, movingCount: 7 }, runningRunCount: 2, issues: { openCount: 6, blockedCount: 1 } };
const failed = { main: mainOf("failed", environmentOf("failed", { delivery: { commit: failedCommit, endedAt: new Date().toISOString() } })), branches: { openCount: 3, movingCount: 0 }, runningRunCount: 0, issues: { openCount: 1 } };
const quiet = { main: mainOf("undelivered"), branches: { openCount: 0, movingCount: 0 }, runningRunCount: 0, issues: { openCount: 0 } };

let repositoryCount = 0; // what a Tile said last is kept by its address, so each heading here has a repository of its own

// headingOf is the heading of a repository that stands as standing says, or that nothing says how it stands when that is
// null, with agentCount agents and artifactCount artifacts, on its page current, once it has read all it says.
async function headingOf(standing, { agentCount = 0, artifactCount = 0, current = "" } = {}) {
  const slug = "web" + ++repositoryCount, path = "/orgs/acme/repos/" + slug, repo = { id: slug, slug, name: "Web", description: "The site", visibility: "private" };
  if (standing) answers[path + "/standing"] = standing;
  else statuses[path + "/standing"] = 500;
  answers["/orgs/acme/agents"] = { agents: Array.from({ length: agentCount }, () => ({ repositoryID: slug })).concat({ repositoryID: "another" }, { repositoryID: slug, retiredAt: "2026-12-01T00:00:00Z" }) };
  answers[path + "/artifacts"] = { artifacts: Array.from({ length: artifactCount }, () => ({})) };
  const ctx = { org: { slug: "acme", viewerPermissions: ["org.read"] }, repo, path, root: "/acme/" + slug, can: () => true, standing: standingReader(path) };
  const heading = repositoryHeading(ctx, pages, current);
  await Promise.all(heading.reads);
  await settled();
  return { ...heading, ctx, standingPath: path + "/standing" };
}
const tilesOf = ({ el }) => el.querySelector(".tiles").children;
// saidBy is what each Tile says: its words, its note, and its count, null for none.
const saidBy = (heading) => tilesOf(heading).map((tile) => [tile.firstChild.textContent, tile.querySelector(".tile-note").textContent, tile.querySelector(".tile-count")?.textContent ?? null]);
const lineOf = ({ el }) => el.querySelector(".page-header-standing");

test("a repository's heading says on each Tile how its part stands, and how main does", async (t) => {
  const cases = [
    { name: "a busy one, whose main is live", standing: busy, agentCount: 3, artifactCount: 1, line: /^main is live\. 8d10c4e runs in production\.$/, tone: "tone-success",
      want: [["Overview", "How it stands", null], ["Branches", "7 moving · 5 quiet", "7"], ["Files", "main at 8d10c4e", null], ["Jobs", "2 running now", "2"], ["Delivery", "Production is live", null],
        ["Issues", "6 open", "6"], ["Agents", "3 agents", null], ["Artifacts", "1 artifact", null]] },
    { name: "one whose last delivery failed", standing: failed, agentCount: 1, line: /^main is not live\. The delivery of b0c4d1e failed .+\.$/, tone: "tone-danger",
      want: [["Overview", "How it stands", null], ["Branches", "3 quiet", null], ["Files", "main at 8d10c4e", null], ["Jobs", "None running", null], ["Delivery", "Production failed", null],
        ["Issues", "1 open", "1"], ["Agents", "1 agent", null], ["Artifacts", "None yet", null]] },
    { name: "one that no environment follows, which has no line on main", standing: quiet, line: /^$/,
      want: [["Overview", "How it stands", null], ["Branches", "Only main", null], ["Files", "main at 8d10c4e", null], ["Jobs", "None running", null], ["Delivery", "None yet", null],
        ["Issues", "None open", null], ["Agents", "None yet", null], ["Artifacts", "None yet", null]] },
    { name: "one that can't say how it stands, whose counts still show", standing: null, agentCount: 2, artifactCount: 4, line: /^$/,
      want: [["Overview", "", null], ["Branches", "", null], ["Files", "", null], ["Jobs", "", null], ["Delivery", "", null], ["Issues", "", null], ["Agents", "2 agents", null], ["Artifacts", "4 artifacts", null]] },
  ];
  for (const { name, standing, line, tone, want, ...holds } of cases) {
    await t.test(name, async () => {
      const heading = await headingOf(standing, holds);
      assert.deepEqual(saidBy(heading), want);
      assert.match(lineOf(heading).textContent, line);
      assert.equal(lineOf(heading).querySelector("strong")?.className, tone);
      assert.equal(asked.filter((path) => path === heading.standingPath).length, 1, "the Tiles and the line read the standing once");
    });
  }
});

test("a repository's heading leads to its pages, and marks the one shown", async (t) => {
  const cases = [
    { name: "its home", current: "", chosen: "Overview" },
    { name: "a page with a Tile", current: "runs", chosen: "Jobs" },
    { name: "Settings, which is a gear beside Clone, and no Tile", current: "settings", chosen: undefined, gear: "page" },
  ];
  for (const { name, current, chosen, gear = null } of cases) {
    await t.test(name, async () => {
      const heading = await headingOf(busy, { current }), { root } = heading.ctx, tiles = tilesOf(heading);
      assert.deepEqual(tiles.map((tile) => tile.getAttribute("href")), [root, ...partsInOrder.slice(1, -1).map((part) => root + "/" + part)]);
      assert.deepEqual(tiles.filter((tile) => tile.getAttribute("aria-current") === "page").map((tile) => tile.firstChild.textContent), chosen ? [chosen] : []);
      const settings = heading.el.querySelectorAll("a").filter((link) => link.getAttribute("href") === root + "/settings");
      assert.deepEqual(settings.map((link) => [link.getAttribute("aria-label"), link.getAttribute("aria-current")]), [["Settings", gear]]);
    });
  }
});

test("a repository's heading changes in place", async (t) => {
  const cases = [
    { name: "as the page that follows the standing says it, without a read", change: (heading) => heading.say(failed), readCount: 1 },
    { name: "as it reads all of it again", change: (heading) => {
      answers[heading.standingPath] = failed;
      heading.ctx.standing.forget();
      heading.readAgain();
    }, readCount: 2 },
  ];
  for (const { name, change, readCount } of cases) {
    await t.test(name, async () => {
      const heading = await headingOf(busy, { agentCount: 3 }), tiles = [...tilesOf(heading)];
      change(heading);
      await settled();
      assert.deepEqual(saidBy(heading).map(([, note]) => note), ["How it stands", "3 quiet", "main at 8d10c4e", "None running", "Production failed", "1 open", "3 agents", "None yet"]);
      assert.match(lineOf(heading).textContent, /^main is not live\./);
      assert.ok(tilesOf(heading).every((tile, i) => tile === tiles[i]), "the Tiles were drawn anew");
      assert.equal(asked.filter((path) => path === heading.standingPath).length, readCount);
    });
  }
});
