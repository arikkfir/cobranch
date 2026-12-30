// Tests of what an organization's Settings open with (pages/org/settings.js, lib/settings.js): the switch between whose
// settings show, the sentence, and a tile for each part that the viewer may open; what a part's own redraw reads again; and
// what shows when the summary can't be read. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, asked, hold, settled, statuses } from "./support/shell.js";

// drawn tells the page that the element it observes was given other children.
let drawn = () => {};
globalThis.MutationObserver = class {
  constructor(tell) { drawn = tell; }
  observe() {}
};
const { h } = await import("../public/assets/lib/dom.js");
const { tabPages } = await import("../public/assets/lib/assets.js");
const { setMe } = await import("../public/assets/lib/state.js");
const { forgetRepository, rememberRepository, scopeSwitch } = await import("../public/assets/lib/settings.js");
const settings = await import("../public/assets/pages/org/settings.js");

const read = "/orgs/acme/settings-summary";
const acme = { id: "o1", slug: "acme", name: "Acme", visibility: "private" };
const summary = { members: { memberCount: 6 }, roles: { roleCount: 5, ownRoleCount: 1 }, webhooks: { webhookCount: 2, failingWebhookCount: 1 }, usage: {}, agents: { agentCount: 4 }, reviewers: { reviewerCount: 0, requiredReviewerCount: 0 }, models: { providerCount: 1, brokenProviderCount: 0, usedModelCount: 2 } };
const part = (label, order, glyph, more) => ({ tab: { label, order, glyph }, default: ({ main }) => main.replaceChildren(label + " shows"), ...more });
tabPages.set("org/settings", new Map([["webhooks", part("Webhooks", 45, "webhook", { allowed: (can) => can("org.webhooks.manage") })], ["members", part("Members", 10, "users", { view: "organization.members" })], ["", part("General", 0, "settings")]]));
beforeEach(() => {
  setMe({ id: "u1", displayName: "Olivia Owner" });
  answers[read] = summary;
});

// open draws the settings at sub for a viewer who may do everything, unless permissions says what.
function open(sub, permissions = ["org.webhooks.manage"], org = acme) {
  const head = settings.heading({ org, sub }), main = h("main", { class: "page" });
  document.body.replaceChildren(head, main);
  const shows = settings.default({ org, main, can: (permission) => permissions.includes(permission), sub, rest: [], head });
  const tiles = () => head.querySelectorAll(".settings-tile").map((el) => [el.querySelector(".settings-tile-words").textContent, el.querySelector(".settings-tile-note")?.textContent, el.getAttribute("href"), el.getAttribute("aria-current")]);
  return { head, main, shows, tiles };
}

test("Settings open on how the organization stands, over the part that shows", async () => {
  const { head, main, shows, tiles } = open("members");
  await shows;
  assert.equal(head.querySelector("h1").textContent, "Acme is 6 people and 4 agents. One webhook fails.");
  assert.deepEqual(tiles(), [["General", "Acme · private", "/acme/settings/general", null], ["Members", "6 people", "/acme/settings/members", "page"], ["Webhooks", "2 hooks, 1 failing", "/acme/settings/webhooks", null]]);
  assert.equal(head.querySelectorAll(".settings-tile-dot").length, 1);
  assert.equal(main.textContent, "Members shows");
});

test("General shows at Settings' own address and at its own, and only the second names it in the trail", async () => {
  for (const [sub, words] of [[undefined, ["Settings"]], ["general", ["Settings", "General"]]]) {
    const { head, main, shows, tiles } = open(sub);
    await shows;
    assert.deepEqual([main.textContent, tiles()[0][3], settings.crumbs({ root: "/acme", sub }).map(({ label }) => label)], ["General shows", "page", words]);
    // A phone shows the parts at the first, and the part at the second (settings.css).
    assert.ok(head.classList.contains(sub ? "settings-part" : "settings-parts"));
  }
});

test("a part has a tile only for whoever may open it", async () => {
  const { shows, tiles } = open("members", []);
  await shows;
  assert.deepEqual(tiles().map(([words]) => words), ["General", "Members"]);
});

test("what Settings open with shows once it is read, never the tiles without their lines", async () => {
  answers["/orgs/held/settings-summary"] = summary;
  const release = hold("/orgs/held/settings-summary");
  const { head, main, shows } = open("members", undefined, { ...acme, id: "o2", slug: "held" });
  const states = () => [head.getAttribute("aria-busy"), main.textContent, head.querySelector(".hero-rest").textContent];
  await settled();
  const waiting = states();
  release();
  await shows;
  // What is hidden shows after 5 s anyway (lib/reads.js), and must not say then that the read failed.
  assert.deepEqual([waiting, states()], [["true", "", "How they stand is still being read."], [null, "Members shows", "One webhook fails."]]);
});

test("a part that draws itself again has how it stands read again", async () => {
  const { head, shows, tiles } = open("members");
  await shows;
  answers[read] = { ...summary, members: { memberCount: 7 }, webhooks: { webhookCount: 2, failingWebhookCount: 0 } };
  const [tile] = head.querySelectorAll(".settings-tile").slice(1);
  tile.focus();
  drawn();
  await settled();
  await settled();
  assert.deepEqual([tiles()[1][1], head.querySelector("h1").textContent, document.activeElement?.textContent], ["7 people", "Acme is 7 people and 4 agents. Nothing here needs you.", "Members7 people"]);
});

test("a part that is drawn after the viewer has left has nothing read again", async () => {
  const { main, shows } = open("members");
  await shows;
  main.remove();
  asked.length = 0;
  drawn();
  await settled();
  assert.deepEqual(asked, []);
});

test("a summary that can't be read leaves the parts their tiles", async () => {
  statuses["/orgs/refused/settings-summary"] = 500;
  const { head, main, shows, tiles } = open("members", undefined, { ...acme, id: "o4", slug: "refused" });
  await shows;
  assert.equal(head.querySelector("h1").textContent, "Acme, its settings. How they stand couldn’t be read.");
  assert.deepEqual([tiles().map(([words, note]) => [words, note]), main.textContent], [[["General", "Acme · private"], ["Members", undefined], ["Webhooks", undefined]], "Members shows"]);
});

test("the organization's, a repository's and the viewer's own settings each open under the switch, which names whose show", async (t) => {
  const { default: repositorySettings } = await import("../public/assets/pages/repo/settings.js"), { default: ownSettings } = await import("../public/assets/pages/settings.js");
  tabPages.set("repo/settings", new Map([["", { tab: { label: "General", order: 0, glyph: "settings" }, default: () => [] }]]));
  tabPages.set("settings", new Map([["preferences", { tab: { label: "Preferences", order: 10, glyph: "sun" }, default: () => [] }]]));
  const preferences = h("main");
  await ownSettings({ main: preferences, org: acme, rest: ["preferences"] });
  const cases = [
    { name: "the organization's", under: settings.heading({ org: acme }), want: "OrganizationAcme" },
    { name: "a repository's", under: h("div", {}, await repositorySettings({ org: acme, repo: { slug: "web", visibility: "private" }, path: "/orgs/acme/repos/web", root: "/acme/web", rest: [], can: () => true })), want: "Repositoryweb" },
    { name: "the viewer's own", under: preferences, want: "YouOlivia Owner" },
  ];
  for (const { name, under, want } of cases) {
    await t.test(name, () => assert.deepEqual(under.querySelectorAll("a").filter((place) => place.classList.contains("segment") && place.getAttribute("aria-current") === "page").map((place) => place.textContent), [want]));
  }
});

// places are the places that a switch leads to, each its words, its address and whether it is the one that shows.
const places = (el) => el.querySelectorAll("a").map((place) => [place.children.slice(1).map((said) => said.textContent).join(" "), place.getAttribute("href"), place.getAttribute("aria-current")]);

test("the switch leads to the organization's settings, a repository's and the viewer's own", async (t) => {
  const organization = ["Organization Acme", "/acme/settings", null], you = ["You Olivia Owner", "/settings", null];
  const shown = ([words, href]) => [words, href, "page"];
  await t.test("with no repository opened yet", () => assert.deepEqual(places(scopeSwitch({ org: acme, scope: "organization" })), [shown(organization), you]));
  await t.test("with the repository that shows", () => assert.deepEqual(places(scopeSwitch({ org: acme, repositorySlug: "web", scope: "repository" })), [organization, shown(["Repository web", "/acme/web/settings"]), you]));
  await t.test("with the one opened last, in its organization alone", () => {
    rememberRepository(acme, "website");
    assert.deepEqual(places(scopeSwitch({ org: acme, scope: "you" })), [organization, ["Repository website", "/acme/website/settings", null], shown(you)]);
    assert.equal(scopeSwitch({ org: { ...acme, id: "o9" }, scope: "you" }).querySelectorAll("a").length, 2);
  });
  await t.test("without one that is gone", () => {
    forgetRepository(acme, "other");
    assert.equal(scopeSwitch({ org: acme, scope: "you" }).querySelectorAll("a").length, 3);
    forgetRepository(acme, "website");
    assert.equal(scopeSwitch({ org: acme, scope: "you" }).querySelectorAll("a").length, 2);
  });
  await t.test("with none forgotten where the browser keeps nothing", () => {
    rememberRepository(acme, "website");
    const { removeItem } = localStorage;
    localStorage.removeItem = () => { throw new Error("denied"); };
    assert.doesNotThrow(() => forgetRepository(acme, "website"));
    localStorage.removeItem = removeItem;
  });
  await t.test("not for a visitor, nor for whoever is in no organization", () => {
    assert.equal(scopeSwitch({ org: null, scope: "you" }), null);
    setMe(null);
    assert.equal(scopeSwitch({ org: acme, repositorySlug: "web", scope: "repository" }), null);
  });
});
