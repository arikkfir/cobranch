// Tests of deleting a repository from its Settings (pages/repo/settings/index.js, lib/danger.js): who is offered it,
// and what its dialog does as the REST API answers. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

let moves = []; // the addresses the Console moved to, and how
let deletions = []; // the deletions the REST API was asked for: their paths and their If-Match
let deletionAnswer = null; // what it answers them
let countAnswer = [200, { count: 3 }]; // what it answers how many issues the repository has
let countedFilters = []; // the repositories and the filters it was asked to count issues by
Object.assign(document, { createTextNode: (text) => text });
globalThis.window = globalThis;
globalThis.location = { href: "http://console.test/acme/web/settings", pathname: "/acme/web/settings", search: "", hash: "" };
globalThis.history = { state: null, replaceState: (state, title, url) => moves.push(["replace", url]), pushState: (state, title, url) => moves.push(["push", url]) };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;

const org = { id: "o1", slug: "acme", name: "Acme", visibility: "private" };
const repo = { id: "r1", slug: "web", name: "Website", description: "", visibility: "private" };
const path = "/orgs/acme/repos/web";
const respond = (status, body) => Promise.resolve({ status, ok: status < 300, headers: { get: (k) => k === "ETag" ? '"e1"' : null }, json: async () => body });
globalThis.fetch = (url, { method = "GET", headers = {} } = {}) => {
  const { pathname, searchParams } = new URL(url, "http://console.test");
  if (method === "DELETE") {
    deletions.push([pathname, headers["If-Match"]]);
    return respond(...deletionAnswer);
  }
  if (pathname === "/v1/installation") return respond(200, { publicAccess: "allowed" });
  if (pathname === "/v1/orgs/acme/issues/groups") {
    countedFilters.push([searchParams.get("repository"), JSON.parse(searchParams.get("filter")).conditions]);
    return respond(...countAnswer);
  }
  // What the next page reads never arrives.
  if (pathname === "/v1" + path) return respond(200, repo);
  return new Promise(() => {});
};
const { default: showGeneral } = await import("../public/assets/pages/repo/settings/index.js");

// shown is General's sections for a viewer with permissions, in an organization whose visibility the API sends or not.
const shown = async (permissions, organization = org) => {
  document.body.replaceChildren(...await showGeneral({ org: organization, path, root: "/acme/web", at: { blob: () => "" }, rules: Promise.resolve({}), can: (p) => permissions.includes(p), follow() {} }));
  return document.body;
};
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test("only who manages a repository is offered its deletion", async (t) => {
  const { visibility, ...older } = org;
  const cases = [
    { name: "a Maintainer", permissions: ["repo.read", "repo.push", "repo.manage"], want: true },
    { name: "a Maintainer, from an API without public access", permissions: ["repo.read", "repo.manage"], organization: older, want: true },
    { name: "a Developer", permissions: ["repo.read", "repo.push"], want: false },
    { name: "a reader", permissions: ["repo.read"], want: false },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const main = await shown(c.permissions, c.organization);
      assert.equal(main.textContent.includes("Deleting the repository removes"), c.want);
      assert.equal(!!main.querySelector(".button-destructive"), c.want);
    });
  }
});

test("the dialog says how many issues go with the repository", async (t) => {
  const cases = [
    { name: "several", answer: [200, { count: 12 }], want: "webhooks. Its 12 issues and epics go too, finished ones included: to keep one, move it to another repository first. Its environments" },
    { name: "one", answer: [200, { count: 1 }], want: "webhooks. Its one issue goes too: to keep it, move it to another repository first. Its environments" },
    { name: "none", answer: [200, { count: 0 }], want: "webhooks. Its environments" },
    { name: "a count the API fails to answer", answer: [500, { code: "internal", detail: "Something broke." }],
      want: "webhooks. Its issues and epics go too, finished ones included: to keep one, move it to another repository first. Its environments" },
    { name: "a viewer who doesn't read them", permissions: ["repo.manage"], answer: [200, { count: 0 }], wantFilters: [],
      want: "webhooks. Its issues and epics go too, finished ones included: to keep one, move it to another repository first. Its environments" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      [countedFilters, countAnswer] = [[], c.answer];
      const button = (await shown(c.permissions ?? ["repo.manage", "issues.read"])).querySelector(".button-destructive");
      button.click();
      assert.equal(button.disabled, true, "a second click opens no second dialog");
      await settled();
      assert.equal(button.disabled, false);
      assert.ok(document.querySelector("dialog").textContent.includes(c.want));
      assert.deepEqual(countedFilters, c.wantFilters ?? [["r1", [{ property: "kind", operator: "any_of", values: ["issue", "epic"] }]]]);
    });
  }
});

test("the dialog deletes the repository once its URL name is typed, or says why not", async (t) => {
  const cases = [
    { name: "nothing typed", typed: "", wantDisabled: true },
    { name: "its name rather than its URL name", typed: "Website", wantDisabled: true },
    { name: "deleted", typed: " web ", answer: [204], wantDeleted: true },
    { name: "Terraform roots left", typed: "web", answer: [409, { code: "repository.terraform_environments", detail: "the repository's environments hold Terraform roots" }],
      wantError: "the repository's environments hold Terraform roots" },
    { name: "changed meanwhile", typed: "web", answer: [412, { code: "precondition.failed", detail: "The repository changed since you read it: read it again." }],
      wantError: "The repository changed since you read it: read it again." },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      [moves, deletions, deletionAnswer] = [[], [], c.answer];
      (await shown(["repo.manage"])).querySelector(".button-destructive").click();
      await settled();
      const dialog = document.querySelector("dialog"), button = dialog.querySelector(".button-destructive"), typed = dialog.querySelector("input"), notice = dialog.querySelector(".notice");
      assert.match(dialog.textContent, /Delete web\?.*other mirrors keep what they hold\. This can’t be undone\..*Type web to confirm/);
      assert.equal(document.activeElement === typed, true, "it goes to the field");
      assert.equal(button.disabled, true);
      typed.value = c.typed;
      typed.dispatchEvent({ type: "input" });
      assert.equal(button.disabled, !!c.wantDisabled);
      if (c.wantDisabled) return;

      dialog.querySelector("form").dispatchEvent({ type: "submit" });
      await settled();
      assert.deepEqual(deletions, [["/v1" + path, '"e1"']]);
      assert.deepEqual(moves, c.wantDeleted ? [["replace", "/acme"]] : []);
      assert.equal(dialog.open, !c.wantDeleted);
      assert.equal(notice.hidden, !c.wantError);
      if (c.wantError) assert.equal(notice.textContent, c.wantError);
      assert.equal(button.disabled, !!c.wantDeleted, "the action may be tried again only once refused");
    });
  }
});
