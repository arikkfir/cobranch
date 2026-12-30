// Tests of an organization's Settings · General (pages/org/settings/index.js): what its sentences say of who finds it, who
// joins and how members sign in, to someone who may change them and to someone who may not; what a change sends; and what
// draws again after it. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, app, hold, settled } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/settings");
const { h } = await import("../public/assets/lib/dom.js");
const { orgPages, tabPages } = await import("../public/assets/lib/assets.js");
const { render, show: showPage } = await import("../public/assets/lib/router.js");
const { setConfig, setMe, setRoles } = await import("../public/assets/lib/state.js");
const settingsPage = await import("../public/assets/pages/org/settings/index.js"), { default: show } = settingsPage;
for (const page of ["", "settings"]) orgPages.set(page, await import("../public/assets/pages/org/" + (page || "index") + ".js"));
tabPages.set("org/settings", new Map([["", settingsPage]]));
setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [] });

setConfig({ restURL: "", authURL: "https://cobranch.test/auth" });
setRoles([{ id: "r1", name: "Owner" }, { id: "r2", name: "Member" }]);
const acme = { id: "o1", slug: "acme", name: "Acme", issueKey: "ACME", visibility: "private", membershipRoleID: "r2", acceptsJoinRequests: true, version: 7 };
const google = { id: "google", name: "Google" }, github = { id: "github", name: "GitHub" }, okta = { id: "okta" };
beforeEach(() => Object.assign(answers, { "/installation": { publicAccess: "allowed" }, "/auth/providers": { providers: [google, github, okta] }, "/orgs/acme/repos": { repositories: [{ visibility: "public" }, { visibility: "private" }] } }));

// general draws the page of org, whose viewer may change it unless they only read.
async function general(org, { reads = false } = {}) {
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  await show({ org: { ...acme, ...org }, main, can: (permission) => !reads && permission === "org.manage" });
  const said = main.querySelectorAll(".sentence-words").map((el) => el.textContent);
  return { main, said, word: (name) => main.querySelectorAll("button.editable-word").find((el) => el.getAttribute("aria-label").startsWith(name + ": ")) };
}

test("General says what the organization is set to", async (t) => {
  const isPrivate = "It is private: only its members see that it exists.";
  const cases = [
    { name: "with nothing out of the way", org: {}, visibility: isPrivate, join: "New members are invited, and anyone signed in may ask to join. Whoever manages members answers, under Members.", signIn: "Members sign in with Google, GitHub or okta." },
    { name: "with some providers off, and nobody asking to join", org: { providers: ["github"], acceptsJoinRequests: false }, visibility: isPrivate, join: "New members are invited, and nobody may ask to join.", signIn: "Members sign in with GitHub. Google and okta are off." },
    { name: "public", org: { visibility: "public", providers: ["google", "github"] }, visibility: "It is public: anyone, signed in or not, reads its name and its public repository. Members, agents, spend and Settings stay private.", signIn: "Members sign in with Google or GitHub. okta is off." },
    { name: "public, with no public repository", org: { visibility: "public" }, answered: { "/orgs/acme/repos": { repositories: [] } }, visibility: "It is public: anyone, signed in or not, reads its name; none of its repositories is public yet. Members, agents, spend and Settings stay private." },
    { name: "public, paused by the installation", org: { visibility: "public" }, answered: { "/installation": { publicAccess: "forbidden" }, "/orgs/acme/repos": { repositories: Array(2).fill({ visibility: "public" }) } },
      visibility: "It is public Paused: this installation doesn’t allow public organizations now, so visitors find nothing; its administrator decides. It and its 2 public repositories open again once it does." },
    { name: "private where nothing may be public", org: {}, answered: { "/installation": { publicAccess: "forbidden" } }, visibility: isPrivate + " This installation doesn’t allow public organizations; its administrator decides." },
    { name: "with one provider to sign in with", org: {}, answered: { "/auth/providers": { providers: [google] } }, signIn: "Members sign in with Google." },
    { name: "with only providers that the installation no longer has", org: { providers: ["gone"] }, signIn: "Members sign in with none of this installation’s providers. Google, GitHub and okta are off." },
  ];
  for (const { name, org, answered = {}, visibility, join, signIn } of cases) {
    await t.test(name, async () => {
      Object.assign(answers, answered);
      const { said } = await general(org);
      assert.deepEqual(said.slice(0, 2), ["It is called Acme, and its address is cobranch.test/acme.", "Its issues are numbered ACME-1, ACME-2 and so on."]);
      assert.equal(said[4], "Whoever joins starts with the role Member.");
      for (const [at, want] of [[2, visibility], [3, join], [5, signIn]]) if (want) assert.equal(said[at], want);
    });
  }
});

test("General says nothing of signing in where the installation names no provider", async () => {
  answers["/auth/providers"] = { providers: [] };
  assert.equal((await general({})).said.length, 5);
});

test("General has its words change, and its foot delete it, only for who manages the organization", async () => {
  const names = (main) => main.querySelectorAll("button").map((el) => el.getAttribute("aria-label") ?? el.textContent);
  const manages = await general({}), reads = await general({}, { reads: true });
  assert.deepEqual(names(manages.main), ["Name: Acme", "Address: cobranch.test/acme", "Issue key: ACME-1, ACME-2", "Visibility: private", "Who may ask to join: anyone signed in", "Default role: Member", "How members sign in: Google, GitHub or okta", "Delete organization"]);
  assert.deepEqual([names(reads.main), reads.said, reads.main.querySelector(".settings-card-foot")], [[], manages.said, null]);
});

test("nobody picks the only provider, or makes public what the installation keeps private", async () => {
  Object.assign(answers, { "/auth/providers": { providers: [google] }, "/installation": { publicAccess: "forbidden" } });
  const { word } = await general({});
  assert.deepEqual([word("How members sign in"), word("Visibility")], [undefined, undefined]);
});

test("a change sends its field alone, all providers as none, and draws the card again once its check ends", async (t) => {
  const sent = [], { fetch } = globalThis;
  let now = { ...acme, providers: ["google"] };
  globalThis.fetch = (url, options) => {
    if (options?.method !== "PATCH") return fetch(url, options);
    sent.push([options.headers["If-Match"], JSON.parse(options.body)]);
    now = { ...now, ...sent.at(-1)[1], version: now.version + 1 };
    return Promise.resolve(Response.json(now));
  };
  t.after(() => { globalThis.fetch = fetch; });
  const { main, word } = await general(now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const passes = async (millis) => { for (let left = millis; left > 0; left -= 250) { await new Promise(setImmediate); t.mock.timers.tick(250); } await new Promise(setImmediate); };
  const pick = (words) => document.body.querySelectorAll(".menu-item").find((item) => item.textContent === words).click();
  word("How members sign in").click();
  ["GitHub", "okta"].forEach(pick);
  word("How members sign in").click();
  await passes(250);
  word("Who may ask to join").click();
  pick("nobody");
  assert.equal(word("Who may ask to join").textContent, "nobody");
  await passes(250);
  assert.deepEqual(sent, [['"7"', { providers: [] }], ['"8"', { acceptsJoinRequests: false }]]);
  const card = main.firstElementChild;
  await passes(1500);
  assert.equal(main.firstElementChild, card, "it stays while it says that they are saved");
  await passes(2500);
  assert.notEqual(main.firstElementChild, card);
  assert.deepEqual(main.querySelectorAll(".sentence-words").slice(3).map((el) => el.textContent), ["New members are invited, and nobody may ask to join.", "Whoever joins starts with the role Member.", "Members sign in with Google, GitHub or okta."]);
});

test("the visibility's dialog names the version that its organization is at once it is confirmed", async (t) => {
  const cases = [
    { name: "to private", org: { visibility: "public" }, sends: "private" },
    { name: "to public", org: {}, sends: "public" },
  ];
  const { fetch } = globalThis;
  t.after(() => { globalThis.fetch = fetch; });
  Object.assign(answers, { "/orgs/acme/publication-checks": { checks: [{ id: "c1" }] }, "/orgs/acme/publication-checks/c1": { check: { id: "c1", state: "done", cleared: true, findingCount: 0 } } });
  for (const { name, org, sends } of cases) {
    await t.test(name, async (t) => {
      const sent = [];
      let now = { ...acme, ...org };
      globalThis.fetch = (url, options) => {
        if (!["PATCH", "PUT"].includes(options?.method)) return fetch(url, options);
        sent.push([options.method, new URL(url, location.href).pathname, options.headers["If-Match"], JSON.parse(options.body)]);
        if (options.method === "PUT") return Promise.resolve(Response.json({ title: "Refused" }, { status: 403 }));
        now = { ...now, ...sent.at(-1)[3], version: now.version + 1 };
        return Promise.resolve(Response.json(now));
      };
      const { word } = await general(org);
      word("Visibility").click();
      const dialog = document.querySelector("dialog");
      t.after(() => dialog.close());
      word("Default role").click();
      document.body.querySelectorAll(".menu-item").find((item) => item.textContent === "Owner").click();
      await settled();
      dialog.querySelector("form").dispatchEvent({ type: "submit" });
      await settled();
      assert.deepEqual(sent, [["PATCH", "/v1/orgs/acme", '"7"', { membershipRoleID: "r1" }], ["PUT", "/v1/orgs/acme/visibility", '"8"', { visibility: sends }]]);
    });
  }
});

// renaming draws General of acme through the router at from, as a browser does, and answers what renames it: word is the
// word name there, and rename types typed into its panel and saves it. now is the organization as the API has it.
const { fetch } = globalThis, { replaceState } = history;
let organizationsRead = null; // what the read of the viewer's organizations waits for
async function renaming(t, name, from = "/acme/settings/general") {
  history.replaceState = (state, title, to) => { location.href = new URL(to, location.href).href; };
  let now = { ...acme, viewerPermissions: ["org.read", "org.manage"] };
  globalThis.fetch = (url, options) => {
    if (url.endsWith("/me/organizations")) return Promise.resolve(organizationsRead).then(() => Response.json({ organizations: [] }));
    if (options?.method === "PATCH") now = { ...now, ...JSON.parse(options.body), version: now.version + 1 };
    for (const slug of ["acme", now.slug]) Object.assign(answers, { ["/orgs/" + slug]: now, ["/orgs/" + slug + "/roles"]: { roles: [] }, ["/orgs/" + slug + "/agents"]: { agents: [] } });
    return fetch(url, options);
  };
  t.after(() => {
    organizationsRead = null;
    Object.assign(globalThis, { fetch });
    Object.assign(history, { replaceState });
  });
  location.href = "https://cobranch.test" + from;
  document.body.replaceChildren(app);
  render();
  for (let i = 0; i < 8; i++) await settled();
  const word = app.querySelectorAll("button.editable-word").find((el) => el.getAttribute("aria-label").startsWith(name + ": "));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  return { word, rename(typed) {
    word.focus();
    word.click();
    document.body.querySelector(".word-panel input").value = typed;
    document.body.querySelector(".word-panel").dispatchEvent({ type: "submit" });
  }, async drawn() {
    for (let i = 0; i < 24; i++) { await new Promise(setImmediate); t.mock.timers.tick(250); }
    await new Promise(setImmediate);
  } };
}

test("a new name or address draws the whole page again at its address, and the focus stays on what changed", async (t) => {
  const cases = [
    { name: "Name", typed: "Acme Labs", want: { focused: "Name: Acme Labs", crumb: "Acme Labs", at: "/acme/settings/general" } },
    { name: "Address", typed: "acme-labs", want: { focused: "Address: cobranch.test/acme-labs", crumb: "Acme", at: "/acme-labs/settings/general" } },
    { name: "Address", from: "/acme/settings?tab=1#sentences", typed: "acme-labs", want: { focused: "Address: cobranch.test/acme-labs", crumb: "Acme", at: "/acme-labs/settings?tab=1#sentences" } },
  ];
  for (const { name, from, typed, want } of cases) {
    await t.test(name + (from ? " at " + from : ""), async (t) => {
      const { word, rename, drawn } = await renaming(t, name, from);
      rename(typed);
      await drawn();
      assert.equal(word.isConnected, false, "the page is drawn again");
      assert.deepEqual({ focused: document.activeElement.getAttribute("aria-label"), crumb: app.querySelector(".app-crumbs a").textContent, at: location.pathname + location.search + location.hash }, want);
    });
  }
});

test("whoever opens another page before their new name or address is drawn stays there", async (t) => {
  const cases = [{ name: "Name", typed: "Acme Labs" }, { name: "Address", typed: "acme-labs" }];
  for (const { name, typed } of cases) {
    for (const isReading of [false, true]) {
      await t.test(name + (isReading ? ", while the organizations are read again" : ", while its check shows"), async (t) => {
        const { word, rename, drawn } = await renaming(t, name), read = Promise.withResolvers();
        organizationsRead = isReading ? read.promise : null;
        t.after(hold("/orgs/beta"));
        rename(typed);
        if (isReading) await drawn();
        location.href = "https://cobranch.test/beta/settings/members";
        showPage("route");
        read.resolve();
        await drawn();
        assert.equal(word.isConnected, true, "the page they left still shows");
        assert.equal(location.pathname, "/beta/settings/members");
      });
    }
  }
});
