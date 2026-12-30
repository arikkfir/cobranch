// Tests of what an action in the Settings has the page say above where its reader is, once it has drawn the page again: a
// webhook's new signing secret (lib/webhooks.js), and that a repository was saved (pages/repo/settings/index.js). It
// comes into view, but not on another page that its reader opened meanwhile. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, app, hold, sent, settled } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/settings/webhooks");
const { orgPages, repoPages, tabPages } = await import("../public/assets/lib/assets.js");
const { show } = await import("../public/assets/lib/router.js");
const { setConfig, setMe } = await import("../public/assets/lib/state.js");
for (const page of ["", "settings"]) orgPages.set(page, await import("../public/assets/pages/org/" + (page || "index") + ".js"));
for (const page of ["", "settings"]) repoPages.set(page, await import("../public/assets/pages/repo/" + (page || "index") + ".js"));
for (const of of ["org/settings", "repo/settings"]) {
  tabPages.set(of, new Map(await Promise.all(["", "webhooks"].map(async (part) => [part, await import("../public/assets/pages/" + of + "/" + (part || "index") + ".js")]))));
}
setConfig({ restURL: "", authURL: "https://cobranch.test/auth" });
setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [] });

const revealed = []; // the words of each element that the page brought into view, in order
Object.assign(document.body.constructor.prototype, { getClientRects() { return this.closest(".app-pending") || this.hidden ? [] : [{}]; }, scrollIntoView() { if (this.getClientRects().length) revealed.push(this.textContent); } });
const all = ["org.read", "org.manage", "repo.read", "repo.manage", "webhooks.manage", "issues.read"];
const hook = { id: "w1", url: "https://hooks.example.com/fire", events: ["push"], branches: [], issues: [], headerNames: [], bodyFormat: "event", version: 1 };
beforeEach(() => {
  revealed.length = sent.length = 0;
  Object.assign(answers, { "/installation": { publicAccess: "allowed" }, "/orgs/acme/roles": { roles: [] }, "/orgs/acme/agents": { agents: [] }, "/orgs/acme": { id: "o1", slug: "acme", name: "Acme", visibility: "private", viewerPermissions: all },
    "/orgs/acme/webhooks/w1/deliveries": { deliveries: [] }, "/orgs/acme/webhooks/w1/signing-secret": { webhook: hook, signingSecret: "whsec_1" } });
  for (const slug of ["web", "docs"]) {
    const path = "/orgs/acme/repos/" + slug;
    Object.assign(answers, { [path]: { id: slug, slug, name: slug, description: "", visibility: "private", viewerPermissions: all }, [path + "/standing"]: { main: { state: "none", environments: [] }, branches: {}, issues: {} }, [path + "/mirrors"]: { mirrors: [] } });
  }
  // A webhook's page answers its list, and what adding one answers.
  for (const path of ["/orgs/acme/webhooks", "/orgs/acme/repos/web/webhooks"]) answers[path] = { webhooks: [hook], webhook: hook, signingSecret: "whsec_1" };
});

const drawn = async () => { for (let i = 0; i < 12; i++) await settled(); };
async function opened(path) {
  location.href = "https://cobranch.test" + path;
  show("route");
  await drawn();
}
const button = (el, words) => el.querySelectorAll("button").find((one) => one.textContent === words);
const dialog = () => document.querySelector("dialog");
const submitted = () => dialog().querySelector("form").dispatchEvent({ type: "submit", preventDefault() {} });

const addsWebhook = () => {
  button(app, "Add webhook").click();
  dialog().querySelector("input[name=url]").value = hook.url;
  dialog().querySelectorAll("input[type=checkbox]")[0].checked = true;
  submitted();
};
const makesSecret = () => {
  button(app, "Change").click();
  button(dialog(), "New signing secret").click();
  submitted();
};
const saves = () => app.querySelector("form.repo-general").dispatchEvent({ type: "submit", preventDefault() {} });

test("what an action in the Settings says comes into view once the page has drawn again", async (t) => {
  // awaits is a read that the page waits for to draw.
  const deliveries = "/orgs/acme/webhooks/w1/deliveries";
  const cases = [
    { name: "an organization's new webhook", at: "/acme/settings/webhooks", acts: addsWebhook, awaits: deliveries, want: /^Webhook added\. Copy its signing secret now/ },
    { name: "a repository's new webhook", at: "/acme/web/settings/webhooks", acts: addsWebhook, awaits: deliveries, want: /^Webhook added\. Copy its signing secret now/ },
    { name: "a webhook's new signing secret", at: "/acme/settings/webhooks", acts: makesSecret, awaits: deliveries, want: /^New signing secret made\. Copy its signing secret now/ },
    { name: "a repository saved", at: "/acme/web/settings", acts: saves, awaits: "/installation", want: /^Saved\.$/ },
  ];
  for (const { name, at, acts, awaits, want } of cases) {
    await t.test(name, async () => {
      await opened(at);
      acts();
      await drawn();
      assert.equal(sent.length, 1);
      assert.equal(revealed.length, 1);
      assert.match(revealed[0], want);
    });
    // Another repository's page has a notice of its own, hidden: that it was saved.
    for (const isRead of [true, false]) {
      await t.test(name + ", but not once its reader left for a page that " + (isRead ? "shows" : "still loads"), async () => {
        await opened(at);
        const release = hold(awaits, 1), releaseNext = hold("/orgs/acme/repos/docs", isRead ? 0 : 1);
        acts();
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
  }
});
