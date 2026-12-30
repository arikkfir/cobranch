// Tests of what a repository's General settings say above where their reader is once they have drawn the page again: that it was
// saved (pages/repo/settings/index.js). It comes into view, but not on another page that its reader opened meanwhile. Run
// with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, app, hold, sent, settled } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/web/settings");
const { orgPages, repoPages, tabPages } = await import("../public/assets/lib/assets.js");
const { show } = await import("../public/assets/lib/router.js");
const { setConfig, setMe } = await import("../public/assets/lib/state.js");
orgPages.set("", await import("../public/assets/pages/org/index.js"));
for (const page of ["", "settings"]) repoPages.set(page, await import("../public/assets/pages/repo/" + (page || "index") + ".js"));
tabPages.set("repo/settings", new Map([["", await import("../public/assets/pages/repo/settings/index.js")]]));
setConfig({ restURL: "", authURL: "https://cobranch.test/auth" });
setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [] });

const revealed = []; // the words of each element that the page brought into view, in order
Object.assign(document.body.constructor.prototype, { getClientRects() { return this.closest(".app-pending") || this.hidden ? [] : [{}]; }, scrollIntoView() { if (this.getClientRects().length) revealed.push(this.textContent); } });
const all = ["org.read", "org.manage", "repo.read", "repo.manage"];
beforeEach(() => {
  revealed.length = sent.length = 0;
  Object.assign(answers, { "/installation": { publicAccess: "allowed" }, "/orgs/acme/roles": { roles: [] }, "/orgs/acme/agents": { agents: [] }, "/orgs/acme": { id: "o1", slug: "acme", name: "Acme", visibility: "private", viewerPermissions: all } });
  for (const slug of ["web", "docs"]) {
    const path = "/orgs/acme/repos/" + slug;
    Object.assign(answers, { [path]: { id: slug, slug, name: slug, description: "", visibility: "private", viewerPermissions: all }, [path + "/standing"]: { main: { state: "none", environments: [] }, branches: {}, issues: {} }, [path + "/mirrors"]: { mirrors: [] } });
  }
});

const drawn = async () => { for (let i = 0; i < 12; i++) await settled(); };
async function opened(path) {
  location.href = "https://cobranch.test" + path;
  show("route");
  await drawn();
}
const saves = () => app.querySelector("form.repo-general").dispatchEvent({ type: "submit", preventDefault() {} });

test("a repository's settings say that they were saved, in view once the page has drawn again", async (t) => {
  await t.test("to a reader who is still there", async () => {
    await opened("/acme/web/settings");
    saves();
    await drawn();
    assert.deepEqual([sent.length, revealed], [1, ["Saved."]]);
  });
  // Another repository's page has a notice of its own, hidden: that it was saved.
  for (const isRead of [true, false]) {
    await t.test("but not once its reader left for a page that " + (isRead ? "shows" : "still loads"), async () => {
      await opened("/acme/web/settings");
      const release = hold("/installation", 1), releaseNext = hold("/orgs/acme/repos/docs", isRead ? 0 : 1);
      saves();
      await drawn();
      await opened("/acme/docs/settings");
      release();
      await drawn();
      assert.deepEqual(revealed, []);
      releaseNext();
      await drawn();
      assert.deepEqual([revealed, app.querySelector(".app-page-heading h1").textContent, app.querySelector("main .notice-success").hidden], [[], "docs", true]);
    });
  }
});
