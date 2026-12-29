// Tests of where a sign-in returns (pages/sign-in.js, lib/layout.js): to the whole address the visitor asked for or read,
// its query and its fragment too, so the tab and the message they came for open once they have signed in. Each test opens
// the address through the router, signed out, as a browser does. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

const app = document.createElement("div");
document.body.append(app);
document.getElementById = (id) => id === "app" ? app : null;
globalThis.window = globalThis;
globalThis.location = { href: "https://console.test/", origin: "https://console.test", pathname: "/", search: "", hash: "" };
globalThis.history = { state: null, replaceState() {}, pushState() {} };
globalThis.addEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.MutationObserver = class { observe() {} disconnect() {} };
globalThis.requestAnimationFrame = () => 0;
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;

// answers are what the servers answer a visitor, by path: a body, or a refusal's status. A read of anything else waits
// for good.
const answers = {
  "/auth/providers": { providers: [{ id: "accounts", name: "Accounts" }], seeded: [] },
  "/v1/orgs/private": { status: 404 },
  "/v1/orgs/open": { slug: "open", name: "Open", visibility: "public", viewerPermissions: [] },
  "/v1/orgs/open/repos/web": { id: "r1", slug: "web", name: "Web", description: "", visibility: "public", viewerPermissions: ["repo.read"] },
};
globalThis.fetch = (url) => {
  const answer = answers[new URL(url, "https://console.test").pathname];
  if (!answer) return new Promise(() => {});
  const status = answer.status || 200;
  return Promise.resolve({ status, ok: status < 400, headers: { get: () => null }, json: async () => answer });
};

// The pages opened draw nothing of their own: the shell around them holds Sign in.
const { consolePages, repoPages } = await import("../public/assets/lib/assets.js");
consolePages.set("settings", {});
repoPages.set("branches", { nav: { label: "Branches", order: 1 }, default: () => [] });
const { render } = await import("../public/assets/lib/router.js");
const { setBase, setConfig } = await import("../public/assets/lib/state.js");
setConfig({ restURL: "", authURL: "/auth", gitURL: "", gitSSHURL: "" });

// returnOffered is the return that the page at address carries to a sign-in: in the query of the link which starts with
// href.
async function returnOffered(address, href) {
  const { pathname, search, hash } = new URL(address, "https://console.test");
  Object.assign(location, { pathname, search, hash });
  app.replaceChildren();
  render();
  const link = () => app.querySelectorAll("a[href]").find((a) => a.href.startsWith(href));
  for (let i = 0; i < 50 && !link(); i++) await new Promise((resolve) => setTimeout(resolve, 0));
  return new URL(link().href, "https://console.test").searchParams.get("return");
}

test("a sign-in returns to the whole address a visitor came for", async (t) => {
  const cases = [
    { name: "a private organization's page", at: "/private/web/branches/feature/x?tab=changes#message-m1", want: "/private/web/branches/feature/x?tab=changes#message-m1" },
    { name: "a name with a slash and a space", at: "/private/web/blob/v1%2F2/a%20b.md#L3", want: "/private/web/blob/v1%2F2/a%20b.md#L3" },
    { name: "a page of the viewer's own", at: "/settings/preferences?x=1#y", want: "/settings/preferences?x=1#y" },
    { name: "an invitation", at: "/invitations#i1", want: "/invitations#i1" },
    { name: "what an app asks of the viewer", at: "/authorize/t%2F1", want: "/authorize/t%2F1" },
    { name: "a page of a Console below its host's root", base: "/console/", at: "/console/private/web/4?tab=changes#message-m1", want: "/private/web/4?tab=changes#message-m1" },
    { name: "the sign-in page, whose query names it", at: "/sign-in?return=%2Fopen%2Fweb%3Ftab%3Dchanges%23message-m1", want: "/open/web?tab=changes#message-m1" },
    { name: "the sign-in page, whose query names another site", at: "/sign-in?return=%2F%2Fevil.test", want: "/" },
    { name: "the sign-in page by itself", at: "/sign-in/", want: "/" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      setBase(c.base || "/");
      assert.equal(await returnOffered(c.at, "/auth/sign-in?"), c.want);
    });
  }
});

test("Sign in on a page a visitor reads returns to its whole address", async () => {
  setBase("/");
  assert.equal(await returnOffered("/open/web/branches/feature/x?tab=changes#message-m1", "/sign-in?"), "/open/web/branches/feature/x?tab=changes#message-m1");
});
