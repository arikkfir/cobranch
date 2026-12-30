// Tests of what an agent's Setup says of its roles, its permissions and its secrets (lib/sentences/agentsetup.js). Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";

const { permissionsSaid, rolesSaid, secretsSaid } = await import("../public/assets/lib/sentences/agentsetup.js");

const cases = (t, says, rows) => Promise.all(rows.map(([name, asked, want]) => t.test(name, () => assert.equal([says(...asked)].flat().join(""), want))));
const at = (roleName, repositorySlug) => ({ roleName, repositorySlug });

test("rolesSaid", (t) => cases(t, rolesSaid, [
  ["one in the organization", [[at("Guest")]], "a Guest may in the whole organization"],
  ["one on a repository", [[at("Owner", "web")]], "an Owner may in web"],
  ["the repositories first", [[at("Guest"), at("Developer", "web")]], "a Developer may in web, and a Guest in the whole organization"],
  ["one role in several places", [[at("Developer"), at("Developer", "web"), at("Developer", "cli")]], "a Developer may in web, cli and the whole organization"],
  ["several roles", [[at("Admin"), at("Developer", "web"), at("Developer", "cli"), at("Triager", "docs")]], "a Developer may in web and cli, a Triager in docs, and an Admin in the whole organization"],
  ["with words of the page's own", [[at("Guest"), at("Developer", "web")], { role: (name) => `[${name}]`, place: (slug) => `<${slug}>` }], "a [Developer] may in <web>, and a [Guest] in the whole organization"],
]));

test("permissionsSaid", (t) => {
  const labels = [{ id: "repo.read", label: "Read code" }, { id: "repo.push", label: "Push branches" }];
  return cases(t, permissionsSaid, [
    ["as people read them", [["repo.read", "repo.push"], labels], "read code and push branches"], ["one that has no words", [["repo.read", "chat.post"], labels], "read code and chat.post"],
  ]);
});

test("secretsSaid", (t) => cases(t, secretsSaid, [
  ["none", [[]], "no secrets"], ["one", [["NPM"]], "the secret NPM, and no other"], ["several", [["GO", "NPM", "PYPI"]], "the secrets GO, NPM and PYPI, and no others"],
  ["none, as the page's own word", [[], (words) => `[${words}]`], "[no secrets]"],
]));
