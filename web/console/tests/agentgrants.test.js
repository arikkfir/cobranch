// Tests of lib/agentgrants.js, which says what the Console makes of an agent's grants: the roles at the organization a
// viewer may give it, and the paths that give and take a role at the organization or on a repository. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { grantableRoles, grantPath, revokePath } from "../public/assets/lib/agentgrants.js";

const guest = { id: "r-guest", name: "Guest", permissions: ["org.view", "org.read"] };
const member = { id: "r-member", name: "Member", permissions: ["org.view", "org.read", "repo.write"] };
const owner = { id: "r-owner", name: "Owner", permissions: ["org.view", "org.read", "repo.write", "org.grants.manage"] };
const roles = [guest, member, owner];

test("grantableRoles offers the organization's roles whose every permission the viewer holds", () => {
  const cases = [
    { name: "an owner", viewer: owner.permissions, want: ["Guest", "Member", "Owner"] },
    { name: "one who lacks repo.write", viewer: ["org.view", "org.read", "org.grants.manage"], want: ["Guest"] },
    { name: "one who holds nothing", viewer: [], want: [] },
  ];
  for (const c of cases) {
    assert.deepEqual(grantableRoles(roles, c.viewer).map((r) => r.name), c.want, c.name);
  }
});

test("grantPath and revokePath name the organization's agent roles or a repository's access", () => {
  const cases = [
    { name: "at the organization", repo: "", grant: "/orgs/acme/agents/a-1/roles", revoke: "/orgs/acme/agents/a-1/roles/r-member" },
    { name: "on a repository", repo: "website", grant: "/orgs/acme/repos/website/access/a-1/roles", revoke: "/orgs/acme/repos/website/access/a-1/roles/r-member" },
  ];
  for (const c of cases) {
    assert.equal(grantPath("acme", "a-1", c.repo), c.grant, c.name);
    assert.equal(revokePath("acme", "a-1", { roleID: "r-member", repositorySlug: c.repo || undefined }), c.revoke, c.name);
  }
});
