// Tests of a repository's Delivery (pages/repo/environments.js): the order of its environments, what stands without any or
// without targets, and what it follows. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers } from "./support/shell.js";

const { default: page } = await import("../public/assets/pages/repo/environments.js");
const { h } = await import("../public/assets/lib/dom.js");
const { setConfig } = await import("../public/assets/lib/state.js");
setConfig({ restURL: "https://api.test" });

const path = "/orgs/acme/repos/web", root = "/acme/web";
const at = { environment: (id) => root + "/environments/" + id, delivery: (id, number) => root + "/environments/" + id + "/" + number, commit: null, blob: (ref, file) => root + "/blob/" + ref + "/" + file,
  branchPage: (name) => root + "/branches/" + name, history: (ref) => root + "/commits/" + ref, branchIcon: () => h("i") };
const environment = (id, target, branch) => ({ id, target: { id: "t-" + target, displayName: target }, branch, branchNumber: 7, revision: "e41b6a2".padEnd(40, "0"), state: "sync", sync: "synced", health: "healthy", renders: [] });
const target = (name) => ({ name, branches: ["*"], tags: [], namespace: "acme-" + name });
beforeEach(() => { for (const key of Object.keys(answers)) delete answers[key]; });

test("a repository's Delivery", async (t) => {
  const cases = [
    { name: "main's environments, then the others, each in the order of their targets", targets: ["preview", "staging", "production"],
      environments: [environment("a", "staging", "fix/a"), environment("b", "preview", "fix/b"), environment("production", "production", "main"), environment("staging", "staging", "main")],
      rows: ["staging", "production", "b", "a"], says: /^Staging runs e41b6a2/ },
    { name: "those whose target main dropped last, main's own among them", targets: ["preview", "production"],
      environments: [environment("old", "gone", "main"), environment("a", "gone", "fix/a"), environment("b", "preview", "fix/b"), environment("production", "production", "main")],
      rows: ["production", "b", "old", "a"], says: /^Production runs e41b6a2/ },
    { name: "environments and no target", targets: [], environments: [environment("old", "gone", "main")], rows: ["old"], says: /^Gone runs e41b6a2/ },
    { name: "targets and no environment", targets: ["preview"], environments: [], rows: [], says: /^Nothing is delivered yet\./, follows: ["/environments", "/targets"] },
    { name: "neither", targets: [], environments: [], rows: [], follows: ["/environments", "/targets"] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      Object.assign(answers, { [path + "/environments"]: { environments: c.environments }, [path + "/targets"]: { targets: c.targets.map(target) } });
      const followed = [];
      const [el] = await page({ path, root, at, rest: [], orgCan: () => true, can: () => true, fail: assert.fail, follow: (followedPath) => followed.push(followedPath.replace(path, "")) });
      document.body.replaceChildren(el);
      assert.deepEqual([...el.querySelectorAll(".list-row-title a")].map((a) => a.getAttribute("href").split("/").pop()), c.rows);
      assert.match(el.querySelector("h2.lead-sentence")?.textContent || "", c.says || /^$/);
      assert.equal(el.querySelectorAll(".targets-card").length, c.targets.length ? 1 : 0);
      assert.equal(el.textContent.includes("No targets yet"), !c.targets.length);
      assert.deepEqual(followed, c.follows || ["/environments"]);
    });
  }
});
