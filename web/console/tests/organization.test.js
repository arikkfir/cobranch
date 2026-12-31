// Tests of a move to an organization's page (lib/organization.js showOrganization): what it reads of the organization's
// agents, and whom it leaves the other modules (lib/state.js); and that the page of an issue, an agent or an artifact
// has the browser remember it (lib/sections.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, asked, hold, settled } from "./support/shell.js";

const { orgPages } = await import("../public/assets/lib/assets.js");
const { readAgents } = await import("../public/assets/lib/agents.js");
const { showOrganization } = await import("../public/assets/lib/organization.js");
const state = await import("../public/assets/lib/state.js");
orgPages.set("things", { default: ({ main }) => main.replaceChildren(document.createElement("p")) });

const agentsPath = (org) => "/orgs/" + org.slug + "/agents";
const move = (org, page = "things", sub = "") => showOrganization(org.slug, page, sub, []);
// organization is an organization of its own for a test, with agents of these names.
let orgCount = 0;
function organization(...names) {
  const slug = "org" + ++orgCount, org = { id: slug, slug, name: slug, viewerPermissions: ["org.read"] };
  Object.assign(answers, { ["/orgs/" + slug]: org, ["/orgs/" + slug + "/roles"]: { roles: [] }, [agentsPath(org)]: { agents: names.map((name) => ({ id: name, name })) } });
  return org;
}

test("the agents known after a move to an organization's page", async (t) => {
  const cases = [
    { name: "are its own, read as it moves", act: move, want: { known: ["builder"], readCount: 1 } },
    { name: "are read again by each move, however soon", act: async (org) => {
      await move(org);
      answers[agentsPath(org)] = { agents: [{ id: "critic", name: "critic" }] };
      await move(org);
    }, want: { known: ["critic"], readCount: 2 } },
    { name: "are the newest read's, though the move's answers last", act: async (org) => {
      await move(org);
      const release = hold(agentsPath(org), 1), moving = move(org);
      await settled();
      answers[agentsPath(org)] = { agents: [{ id: "critic", name: "critic" }] };
      await readAgents(org, true);
      release();
      await moving;
    }, want: { known: ["critic"], readCount: 3 } },
    { name: "are the organization's it moved to, not those of the one before", act: async (org) => {
      await move(organization("critic"));
      await move(org);
    }, want: { known: ["builder"], readCount: 1 } },
    { name: "are none once they can't be read", act: async (org) => {
      await move(org);
      delete answers[agentsPath(org)];
      await move(org);
    }, want: { known: [], readCount: 2 } },
    { name: "are none for a visitor, who reads none", act: async (org) => {
      await move(org);
      org.viewerPermissions = [];
      await move(org);
    }, want: { known: [], readCount: 1 } },
  ];
  for (const { name, act, want } of cases) {
    await t.test(name, async () => {
      const org = organization("builder");
      await act(org);
      assert.deepEqual({ known: [...state.agents.keys()], readCount: asked.filter((path) => path === agentsPath(org)).length, org: state.agentsOrg.slug }, { ...want, org: org.slug });
    });
  }
});

test("this browser remembers what a page showed", async (t) => {
  for (const page of ["issues", "agents", "artifacts"]) orgPages.set(page, await import("../public/assets/pages/org/" + page + ".js"));
  state.setMe({ id: "u1", displayName: "Noa Levi" });
  const agentID = "0197a1f2-0000-7000-8000-00000000000a", agent = { id: agentID, name: "Builder", secrets: {}, permissions: [] };
  const issue = { number: 2, identifier: "ORG-2", title: "Search", status: "todo", priority: "none", estimate: "none", labels: [], createdAt: "2026-12-18T09:00:00Z", updatedAt: "2026-12-18T09:00:00Z" };
  const artifact = { id: "f1", title: "The plan", kind: "document", permissions: ["artifacts.read"], head: 1 }, version = { number: 1, mediaType: "text/plain", createdAt: "2026-12-18T09:00:00Z" };
  const cases = [
    { name: "an issue", page: "issues", sub: "ORG-2", want: { identifier: "ORG-2", title: "Search", status: "todo" } },
    { name: "an agent", page: "agents", sub: agentID, want: { name: "Builder" } },
    { name: "no agent that is retired", page: "agents", sub: agentID, changes: { ["/agents/" + agentID]: { ...agent, retiredAt: "2026-12-18T09:00:00Z", repositorySlug: "web" } } },
    { name: "an artifact", page: "artifacts", sub: "f1", want: { title: "The plan" } },
    { name: "no issue that a visitor read", page: "issues", sub: "ORG-2", visiting: true },
    { name: "no artifact that a visitor read", page: "artifacts", sub: "f1", visiting: true },
  ];
  for (const { name, page, sub, changes, visiting, want } of cases) {
    await t.test(name, async () => {
      const org = organization();
      if (visiting) org.viewerPermissions = [];
      const parts = { ["/agents/" + agentID]: agent, "/tasks": { tasks: [] }, "/model-providers": { modelProviders: [] }, "/spend": { agents: [] }, "/artifacts/f1": artifact, "/artifacts/f1/versions/0": version, "/artifacts/f1/versions": { versions: [version] }, "/artifacts/f1/access": { grants: [] }, "/repos": { repositories: [] }, "/members": { members: [] },
        "/labels": { labels: [] }, "/issues": { issues: [] }, "/issues/2": issue, "/issues/2/timeline": { entries: [], updatesCursor: "1", counts: { types: [], authors: [], keptCount: 0 } }, "/issues/2/relations": { relations: [] }, "/issues/2/branches": { branches: [] }, "/issues/2/artifacts": { artifacts: [] },
        "/issues/2/access": { grants: [] }, ...changes };
      for (const [path, body] of Object.entries(parts)) answers["/orgs/" + org.slug + path] = body;
      await move(org, page, sub);
      state.unfollow();
      const remembered = JSON.parse(localStorage.getItem("cobranch.recent.2." + org.id + "." + page) ?? "[]");
      assert.partialDeepStrictEqual(remembered, want ? [want] : []);
      assert.equal(remembered.length, want ? 1 : 0);
    });
  }
});
