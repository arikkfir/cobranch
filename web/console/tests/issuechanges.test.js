// Test of the changes an issue's page reads from its activity (lib/issue.js readIssue), which say when it took each status.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers } from "./support/shell.js";

const { readIssue } = await import("../public/assets/lib/issue.js");
const { statusHistory } = await import("../public/assets/lib/sentences/issue.js");

test("readIssue reads every page of the issue's changes, oldest first", async () => {
  const path = "/orgs/acme/issues/2", asked = [], noa = { id: "u1", displayName: "Noa Levi" };
  const moved = (from, to, day) => ({ id: "e" + day, type: "change", at: `2026-12-0${day}T10:00:00Z`, actor: noa, event: { kind: "issue.updated", changes: [{ field: "status", from, to }] } });
  const pages = { "": [moved("in_progress", "in_review", 4), moved("todo", "in_progress", 3)], second: [{ id: "e2", type: "change", at: "2026-12-02T10:00:00Z", event: { kind: "issue.relation_added" } }, moved("backlog", "todo", 1)] };
  const issue = { number: 2, identifier: "ACME-2", kind: "issue", status: "in_review", createdAt: "2026-12-01T09:00:00Z" };
  Object.assign(answers, { [path]: issue, [path + "/relations"]: { relations: [] }, [path + "/branches"]: { branches: [] }, [path + "/artifacts"]: { artifacts: [] } });
  const { fetch } = globalThis;
  globalThis.fetch = async (url, options) => {
    const { pathname, searchParams } = new URL(url, "https://console.test");
    if (!pathname.endsWith("/timeline")) return fetch(url, options);
    asked.push(searchParams.get("types"));
    const cursor = searchParams.get("cursor") ?? "";
    return { status: 200, ok: true, headers: { get: (name) => (name === "Link" && !cursor ? '<?types=change&limit=100&cursor=second>; rel="next"' : null) }, json: async () => ({ entries: pages[cursor], updatesCursor: "1" }) };
  };
  const { events, lists } = await readIssue({ slug: "acme" }, 2);
  assert.deepEqual(asked, ["change", "change"]);
  assert.deepEqual(statusHistory(issue, events).map(({ status, at, move }) => [status, at.slice(8, 10), move?.actor.displayName]),
    [["backlog", "01", undefined], ["todo", "01", "Noa Levi"], ["in_progress", "03", "Noa Levi"], ["in_review", "04", "Noa Levi"]]);
  assert.equal(lists.some(([list]) => list.includes("/timeline")), false, "the page follows the issue, not its changes");
});
