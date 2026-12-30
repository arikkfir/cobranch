// Tests of a page that its reader leaves before it drew (lib/router.js unlessLeft): however late what it reads answers,
// the page on screen is the one that they opened after it. Where such a page would have led them is in redirects.test.js.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, app, hold, statuses } from "./support/shell.js";

const { consolePages, orgPages, repoPages } = await import("../public/assets/lib/assets.js");
const { h } = await import("../public/assets/lib/dom.js");
const { go } = await import("../public/assets/lib/router.js");
const state = await import("../public/assets/lib/state.js");

const drawsTitle = (title) => ({ crumbs: [{ label: title }], default: ({ main }) => main.replaceChildren(h("h1", {}, title)) });
orgPages.set("", drawsTitle("Overview")).set("repos", drawsTitle("Repositories"));
consolePages.set("help", drawsTitle("Help"));
repoPages.set("", { nav: { label: "Overview", order: 0 }, heading: false, default: () => [h("h1", {}, "A repository")] });
state.setConfig({ restURL: "", authURL: "/auth", gitURL: "", gitSSHURL: "" });
state.setOrgs([{ slug: "acme", name: "Acme" }]);
Object.assign(answers, {
  "/me": { username: "noa" }, "/orgs/acme": { slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, "/orgs/acme/roles": { roles: [] }, "/orgs/acme/agents": { agents: [] },
  "/orgs/acme/repos/web": { id: "r1", slug: "web", name: "Web", description: "", viewerPermissions: ["repo.read"] },
  "/home": { yours: { repositories: [] }, public: { repositories: [] } }, "/principals/dana": { kind: "user", username: "dana", displayName: "Dana", organizations: [] },
  "/me/invitations": { invitations: [] }, "/me/join-requests": { joinRequests: [] }, "/auth/providers": { providers: [], seeded: [] }, "/auth/authorizations/t1": { client: { id: "https://app.test/client", name: "App" }, redirectURI: "https://app.test/back" },
});

// moveTo moves to path, and answers once all that does without waiting for a timer is done, as turns does.
const turns = async () => { for (let turn = 0; turn < 30; turn++) await new Promise((resolve) => setImmediate(resolve)); };
async function moveTo(path) {
  location.href = "https://cobranch.test" + path;
  go(path);
  await turns();
}
const shown = () => [app.querySelectorAll("h1").filter((el) => !el.closest(".app-pending")).map((el) => el.textContent), document.title];

test("a page that its reader left before it drew never shows over the one they opened after it", async (t) => {
  const noa = { id: "u1", username: "noa", displayName: "Noa Levi", emails: [], permissions: [] };
  const cases = [
    { name: "an organization", at: "/acme", late: "/orgs/acme" },
    { name: "an organization whose roles are late", at: "/acme", late: "/orgs/acme/roles" },
    { name: "an organization that doesn't answer", at: "/acme", late: "/orgs/acme", status: 503 },
    { name: "an organization that isn't there", at: "/nowhere", late: "/orgs/nowhere" },
    { name: "one that isn't there, whose reader's session is read late", at: "/nowhere", late: "/me" },
    { name: "one that isn't there, under the organization shown last", at: "/nowhere", late: "/orgs/acme" },
    { name: "one that asks who is signed out to sign in", at: "/nowhere", late: "/orgs/nowhere", me: null },
    { name: "a repository", at: "/acme/web", late: "/orgs/acme/repos/web" },
    { name: "a repository that isn't there", at: "/acme/gone", late: "/orgs/acme/repos/gone" },
    { name: "Home", at: "/", late: "/home" },
    { name: "Home, under the organization shown last", at: "/", late: "/orgs/acme" },
    { name: "a page of the Console's own", at: "/help", late: "/orgs/acme" },
    { name: "a person", at: "/@dana", late: "/orgs/acme" },
    { name: "the way to an organization", at: "/new", late: "/me/invitations" },
    { name: "the sign-in page", at: "/sign-in", late: "/auth/providers", me: null },
    { name: "an app that asks to act for the reader", at: "/authorize/t1", late: "/auth/authorizations/t1" },
  ];
  for (const { name, at, late, status, me = noa } of cases) {
    await t.test(name, async () => {
      state.setMe(me);
      const release = hold(late, 1);
      await moveTo(at);
      await moveTo("/acme/repos");
      const opened = [["Repositories"], "Repositories · Cobranch"];
      assert.deepEqual(shown(), opened);
      if (status) statuses[late] = status;
      release();
      await turns();
      delete statuses[late];
      assert.deepEqual(shown(), opened);
    });
  }
});
