// Tests of a repository's Settings: what they open with (pages/repo/settings.js), and General (pages/repo/settings/index.js):
// what its sentences say of what the repository is called, who reads it and what a merge into main needs, to someone who
// manages it and to someone who doesn't; what a change sends; and what draws again after it. The words of main's rules are in
// mergingsentences.test.js, and its deletion in deleterepository.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, app, asked, change, hold, sent, settled, statuses } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/web/settings");
const { h } = await import("../public/assets/lib/dom.js");
const { orgPages, repoPages, tabPages } = await import("../public/assets/lib/assets.js");
const { render, show: showPage } = await import("../public/assets/lib/router.js");
const { setConfig, setMe } = await import("../public/assets/lib/state.js");
const settings = await import("../public/assets/pages/repo/settings.js"), general = await import("../public/assets/pages/repo/settings/index.js");
orgPages.set("", await import("../public/assets/pages/org/index.js"));
for (const page of ["", "settings"]) repoPages.set(page, await import("../public/assets/pages/repo/" + (page || "index") + ".js"));
const part = (label, order, more) => ({ tab: { label, order, glyph: "lock" }, default: () => [h("p", {}, label + " shows")], ...more });
tabPages.set("repo/settings", new Map([["secrets", part("Secrets", 20, { allowed: (can) => can("secrets.manage") })], ["access", part("Access", 10)], ["", general]]));
setConfig({ restURL: "", authURL: "https://cobranch.test/auth" });
setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [] });

const path = "/orgs/acme/repos/web";
const acme = { id: "o1", slug: "acme", name: "Acme", visibility: "public", viewerPermissions: ["org.read", "org.manage"] };
const web = { id: "r1", slug: "web", name: "Website", description: "The shop’s front", visibility: "private", viewerPermissions: ["org.read", "repo.read", "repo.manage", "issues.read"] };
const summary = { archivePolicy: { mergedAfterSeconds: 0 }, access: { memberCount: 2, agentCount: 1, apiKeyCount: 0 }, mirrors: { mirrorCount: 0, failingMirrorCount: 0, waitingMirrorCount: 0 }, reviewers: { reviewerCount: 0, requiredReviewerCount: 0 }, webhooks: { webhookCount: 1, failingWebhookCount: 1 } };
const requirements = { annotations: ["test"], linkedIssue: false, linearHistory: false, resolvedThreads: true, reviews: { approvals: 1, reviewers: [], requiresAIReview: false } };
beforeEach(() => {
  sent.length = asked.length = 0;
  for (const refused of Object.keys(statuses)) delete statuses[refused];
  Object.assign(answers, { "/installation": { publicAccess: "allowed" }, "/orgs/acme/agents": { agents: [] }, "/orgs/acme/roles": { roles: [] }, "/orgs/acme": acme, [path]: web, [path + "/settings-summary"]: summary, [path + "/branches/main"]: { name: "main", requirements },
    [path + "/standing"]: { main: { state: "none", environments: [] }, branches: {}, issues: {} }, [path + "/mirrors"]: { mirrors: [] } });
});
const drawn = async () => { for (let i = 0; i < 12; i++) await settled(); };

// contextOf is what the shell hands Settings of repo, whose viewer holds every permission, or none but to read where they
// only read.
const contextOf = (repo, { reads = false, org = acme, rest = [] } = {}) => ({ org, repo, path, root: "/acme/" + repo.slug, rest, can: (permission) => !reads || permission === "repo.read", orgCan: () => true, follow() {}, fail: assert.fail,
  at: { blob: (ref, file) => "/acme/web/blob/" + ref + "/" + file } });

// openGeneral draws General's card for a repository that reads as repo does.
async function openGeneral(repo = {}, options) {
  answers[path] = { ...web, ...repo };
  const context = contextOf(answers[path], options);
  document.body.replaceChildren(...await general.default({ ...context, rules: Promise.resolve({ summary: answers[path + "/settings-summary"], requirements }) }));
  const said = document.body.querySelectorAll(".sentence-words").map((el) => el.textContent);
  return { said, names: document.body.querySelectorAll("button").map((el) => el.getAttribute("aria-label") ?? el.textContent) };
}

test("Settings open on what the repository is, over the part that shows, with a tile for each part the viewer may open", async () => {
  const cases = [
    { name: "their own address, which shows General", rest: [], crumbs: ["Settings"], shows: "General", heading: "settings-parts" },
    { name: "General's own", rest: ["general"], crumbs: ["Settings", "General"], shows: "General", heading: "settings-part" },
    { name: "another part's", rest: ["access"], crumbs: ["Settings", "Access"], shows: "Access", heading: "settings-part" },
  ];
  for (const { name, rest, crumbs, shows, heading } of cases) {
    const context = contextOf(web, { rest }), [opening, card] = await settings.default({ ...context, can: (permission) => permission !== "secrets.manage" });
    assert.equal(opening.querySelector("h1").textContent, "web is private, and main asks for green checks and one approval. One webhook fails.", name);
    assert.deepEqual(opening.querySelectorAll(".settings-tile").map((el) => [el.querySelector(".settings-tile-words").textContent, el.querySelector(".settings-tile-note")?.textContent, el.getAttribute("href"), el.getAttribute("aria-current") === "page"]),
      [["General", "Private · merges through the queue", "/acme/web/settings/general", shows === "General"], ["Access", "2 people · 1 agent", "/acme/web/settings/access", shows === "Access"]], name);
    assert.deepEqual([settings.accepts(rest), settings.crumbs(context).map(({ label }) => label), opening.classList.contains(heading), card.textContent.startsWith(shows)], [true, crumbs, true, true], name);
  }
  assert.deepEqual([["nothing"], ["access", "more"]].map(settings.accepts), [false, false]);
});

test("Settings whose rules can't be read still open, and a main that isn't there asks for nothing", async () => {
  // What was read before a failure stays, as on any page drawn again.
  const before = "web is private, and main asks for green checks and one approval. One webhook fails.";
  await settings.default(contextOf(web));
  for (const { failing, status, said } of [{ failing: "/settings-summary", status: 500, said: before }, { failing: "/branches/main", status: 500, said: before }, { failing: "/branches/main", status: 404, said: "web is private. One webhook fails." }]) {
    statuses[path + failing] = status;
    const [opening, card] = await settings.default(contextOf(web));
    assert.deepEqual([opening.querySelector("h1").textContent, card.querySelectorAll(".sentence-words").length], [said, 3], failing + " answers " + status + ", and General says nothing of a merge");
    delete statuses[path + failing];
  }
});

test("General says what the repository is called, who reads it and what main asks for", async (t) => {
  const isPrivate = "It is private: only those with a role here read it, and Acme’s Owners.";
  const cases = [
    { name: "with a description", description: "It is described as The shop’s front.", visibility: isPrivate },
    { name: "with one that ends its own sentence", repo: { description: "Where people buy." }, description: "It is described as Where people buy.", visibility: isPrivate },
    { name: "without one", repo: { description: "" }, description: "It has no description.", visibility: isPrivate },
    { name: "internal", repo: { visibility: "internal" }, visibility: "It is internal: others of Acme read it too, as Access says." },
    { name: "public", repo: { visibility: "public" }, visibility: "It is public: anyone, signed in or not, reads its code and history, jobs and their logs, deliveries, issues, chats, reviews and the artifacts marked public." },
    { name: "public, paused by the installation", repo: { visibility: "public" }, answered: { "/installation": { publicAccess: "forbidden" } },
      visibility: "It is public Paused: this installation doesn’t allow public access now, so visitors find nothing of it; its administrator decides. It opens again once it does." },
    { name: "private in a private organization", options: { org: { ...acme, visibility: "private" } }, visibility: isPrivate + " Acme is private, and once an Owner makes it public, this repository can be too." },
    { name: "private in a private organization, to someone who can't change it", options: { org: { ...acme, visibility: "private" }, reads: true }, visibility: isPrivate },
    { name: "private where nothing may be public", answered: { "/installation": { publicAccess: "forbidden" } }, visibility: isPrivate + " This installation doesn’t allow public access now; its administrator decides." },
  ];
  for (const { name, repo, options, answered = {}, description, visibility } of cases) {
    await t.test(name, async () => {
      Object.assign(answers, answered);
      const { said } = await openGeneral(repo, options);
      assert.deepEqual([said[0], said[2], said.length], ["It is called Website, and its address is cobranch.test/acme/web.", visibility, 5]);
      if (description) assert.equal(said[1], description);
      assert.deepEqual(said.slice(3), ["A merge into main needs test to pass, one approval and its review comments resolved, and goes through the merge queue.", "A branch that merged is archived at once. cobranch.yaml on main decides both."]);
    });
  }
});

test("General has its words change, and its foot delete it, only for who manages the repository", async () => {
  const manages = await openGeneral(), reads = await openGeneral({}, { reads: true });
  assert.deepEqual(manages.names, ["Name: Website", "Address: cobranch.test/acme/web", "Description: The shop’s front", "Visibility: private", "Delete repository"]);
  assert.deepEqual([reads.names, reads.said], [[], manages.said]);
  assert.deepEqual((await openGeneral({}, { org: { ...acme, visibility: "private" } })).names.filter((name) => name.startsWith("Visibility")), [], "nobody makes it public in a private organization");
});

const drawnAgain = async () => { for (let i = 0; i < 40; i++) await new Promise(setImmediate); };

// opened draws the Settings at from through the router, as a browser does, over an API that takes changes of the repository,
// and answers what changes it: word is the word name there, and type types text into its panel and saves it.
const { fetch } = globalThis, { replaceState } = history;
async function opened(t, name, from = "/acme/web/settings/general") {
  history.replaceState = (state, title, to) => { location.href = new URL(to, location.href).href; };
  let now = web;
  globalThis.fetch = async (url, options) => {
    if (options?.method === "PATCH" && !statuses[path]) {
      now = { ...now, ...JSON.parse(options.body) };
      for (const slug of ["web", now.slug]) {
        const at = "/orgs/acme/repos/" + slug;
        Object.assign(answers, { [at]: now, [at + "/settings-summary"]: summary, [at + "/branches/main"]: { name: "main", requirements }, [at + "/standing"]: answers[path + "/standing"], [at + "/mirrors"]: { mirrors: [] } });
      }
    }
    const answer = await fetch(url, options);
    return { ...answer, json: async () => structuredClone(await answer.json()) };
  };
  t.after(() => {
    globalThis.fetch = fetch;
    history.replaceState = replaceState;
  });
  location.href = "https://cobranch.test" + from;
  document.body.replaceChildren(app);
  render();
  await drawn();
  const word = app.querySelectorAll("button.editable-word").find((el) => el.getAttribute("aria-label").startsWith(name + ": "));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const passes = async () => {
    for (let i = 0; i < 24; i++) { await new Promise(setImmediate); t.mock.timers.tick(250); }
    await new Promise(setImmediate);
  };
  return { word, passes, async type(text, typedIn = word) {
    typedIn.focus();
    typedIn.click();
    document.body.querySelector(".word-panel :is(input, textarea)").value = text;
    document.body.querySelector(".word-panel").dispatchEvent({ type: "submit" });
    for (let i = 0; i < 12; i++) await new Promise(setImmediate);
  } };
}

test("a change sends its field alone, and once the repository changes, the page draws again with the focus where it was", async (t) => {
  const cases = [
    { name: "Name", typed: "Shop", sends: { name: "Shop" }, focused: "Name: Shop" },
    { name: "Description", typed: "Where people buy.", sends: { description: "Where people buy." }, focused: "Description: Where people buy" },
    { name: "Description", typed: "", sends: { description: "" }, focused: "Description: no description" },
    { name: "Address", typed: "shop", sends: { slug: "shop" }, focused: "Address: cobranch.test/acme/shop", at: "/acme/shop/settings/general" },
    { name: "Address", from: "/acme/web/settings?x=1#sentences", typed: "shop", sends: { slug: "shop" }, focused: "Address: cobranch.test/acme/shop", at: "/acme/shop/settings?x=1#sentences" },
  ];
  for (const { name, from, typed, sends, focused, at = "/acme/web/settings/general" } of cases) {
    await t.test(name + (from ? " at " + from : "") + " to “" + typed + "”", async (t) => {
      const { word, passes, type } = await opened(t, name, from);
      await type(typed);
      assert.deepEqual(sent, [["PATCH", path, sends]]);
      change(path);
      await passes();
      assert.equal(word.isConnected, false, "the page is drawn again");
      assert.deepEqual([document.activeElement.getAttribute("aria-label"), location.pathname + location.search + location.hash], [focused, at]);
    });
  }
});

test("a new address is what everything on the page names at once, and draws it again without waiting to be told of the change", async (t) => {
  const { word, type } = await opened(t, "Address"), release = hold("/orgs/acme/repos/shop/settings-summary");
  const deletes = () => app.querySelectorAll("button").find((el) => el.textContent === "Delete repository").click();
  await type("shop");
  assert.ok(word.isConnected, "the page it draws is still being read");
  deletes();
  for (let i = 0; i < 12; i++) await new Promise(setImmediate);
  assert.equal(document.querySelector("dialog .dialog-title").textContent, "Delete shop?");
  document.querySelector("dialog").close();
  await type("Shop", app.querySelectorAll("button.editable-word").find((el) => el.getAttribute("aria-label").startsWith("Name: ")));
  assert.deepEqual([sent, location.pathname], [[["PATCH", path, { slug: "shop" }], ["PATCH", "/orgs/acme/repos/shop", { name: "Shop" }]], "/acme/shop/settings/general"]);
  release();
  await drawnAgain();
  assert.equal(word.isConnected, false);
  assert.ok(document.activeElement?.getAttribute("aria-label")?.startsWith("Name: "), "the focus stays in the word changed last");
  const links = app.querySelectorAll("a").map((a) => a.getAttribute("href")).filter((href) => /settings/.test(href) && href.startsWith("/acme/") && !href.startsWith("/acme/settings"));
  assert.deepEqual([links.length > 0, links.filter((href) => !href.startsWith("/acme/shop/"))], [true, []]);
});

test("the sentence follows a description as it is saved, and a refused one takes its words back", async (t) => {
  const { word, type } = await opened(t, "Description"), says = () => word.closest(".sentence-words").textContent;
  statuses[path] = 403;
  await type("Where people buy.");
  assert.equal(says(), "It is described as The shop’s front.");
  delete statuses[path];
  document.querySelector(".word-panel").querySelector("button").click();
  await type("Where people buy.");
  assert.equal(says(), "It is described as Where people buy.");
  await type("");
  assert.equal(says(), "It has no description.");
  statuses[path] = 403;
  await type("The till.");
  assert.equal(says(), "It has no description.");
});

test("whoever opens another page while a new address is saved stays there", async (t) => {
  const { type } = await opened(t, "Address"), release = hold(path, 2);
  t.after(hold("/orgs/acme/overview"));
  await type("shop");
  location.href = "https://cobranch.test/acme";
  showPage("route");
  release();
  for (let i = 0; i < 12; i++) await new Promise(setImmediate);
  assert.deepEqual([sent.length, location.pathname], [1, "/acme"]);
});
