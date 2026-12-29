// Tests of a move to an organization's page (lib/organization.js showOrganization): what it reads of the organization's
// agents, and whom it leaves the other modules (lib/state.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, asked, hold, settled } from "./support/shell.js";

const { orgPages } = await import("../public/assets/lib/assets.js");
const { readAgents } = await import("../public/assets/lib/agents.js");
const { showOrganization } = await import("../public/assets/lib/organization.js");
const state = await import("../public/assets/lib/state.js");
orgPages.set("things", { default: ({ main }) => main.replaceChildren(document.createElement("p")) });

const agentsPath = (org) => "/orgs/" + org.slug + "/agents";
const move = (org) => showOrganization(org.slug, "things", "", []);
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
