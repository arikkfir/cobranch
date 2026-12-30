// What the Console makes of an agent's grants, apart from the dialogs that change them (lib/agentchanges.js): the roles that
// a viewer may give, and the paths that give and take a role at the organization or on one of its repositories.

// grantableRoles is those of roles, the organization's, whose every permission the viewer holds at the organization.
export const grantableRoles = (roles, viewerPermissions) => roles.filter((r) => r.permissions.every((p) => viewerPermissions.includes(p)));

// grantPath is where a role goes to give it to the agent: at the organization when repoSlug is empty, else on that
// repository.
export const grantPath = (orgSlug, agentID, repoSlug) => repoSlug
  ? "/orgs/" + orgSlug + "/repos/" + repoSlug + "/access/" + agentID + "/roles"
  : "/orgs/" + orgSlug + "/agents/" + agentID + "/roles";

// revokePath is the path that takes grant g away from the agent, where g was given.
export const revokePath = (orgSlug, agentID, g) => grantPath(orgSlug, agentID, g.repositorySlug) + "/" + g.roleID;
