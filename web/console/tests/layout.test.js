// Tests of the shell's frame as the viewer moves (lib/layout.js): what changes at the click and what with the page, which
// menus close, where the focus goes, what a page drawn again keeps, and what a phone's header leads back to. What the island and its menus hold is in
// island.test.js, and the breadcrumbs in crumbs.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { app, hold, settled } from "./support/shell.js";

const { orgPages } = await import("../public/assets/lib/assets.js");
const { h } = await import("../public/assets/lib/dom.js");
const { frame, nameCrumb, pageHeading, recrumb, showMove, showPanel } = await import("../public/assets/lib/layout.js");
const { closeMenu, openOver } = await import("../public/assets/lib/menu.js");
const { go } = await import("../public/assets/lib/router.js");
const state = await import("../public/assets/lib/state.js");
const { menu, menuButton, menuItem } = await import("../public/assets/lib/ui/overlay.js");
for (const page of ["", "artifacts", "issues", "repos", "settings"]) orgPages.set(page, await import("../public/assets/pages/org/" + (page || "index") + ".js"));

const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read", "issues.read"], viewerIssuePermissions: ["issues.read"] };
const can = (permission) => org.viewerPermissions.includes(permission);
state.setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [] });

// address puts path in the window's address, and moveTo moves there, as a press of a link does.
const address = (path) => { location.href = "https://cobranch.test" + path; };
const moveTo = (path) => { address(path); showMove(); };
// page draws the shell for the page at the address, which crumbs name after its organization, with title as its heading.
function page(title, ...crumbs) {
  const main = frame({ org, can, crumbs: [{ label: "Acme", href: "/acme" }, ...crumbs, { label: title }], subject: null, head: pageHeading({ title }) });
  return { main, draws: (...nodes) => main.append(h("p", {}, "What it holds"), ...nodes) };
}
const currentPlaces = () => app.querySelectorAll("nav [aria-current]").filter((el) => el.matches("a")).map((a) => a.textContent);
const focused = () => (document.activeElement === document.body ? "" : document.activeElement.value || document.activeElement.textContent);
const openMenus = () => document.body.querySelectorAll(".menu").map((el) => el.getAttribute("aria-label"));
const opens = (name, from, options) => openOver(menu(name, menuItem("Rename")), from, options);

beforeEach(() => {
  closeMenu();
  showPanel({ title: "Between two tests" });
  document.body.focus();
  address("/acme");
  page("Today").draws(h("button", {}, "Period"));
});

test("a press of a link says at once where it leads, and the page follows once it draws", async () => {
  const release = hold("/orgs/acme");
  address("/acme/issues/ACME-2");
  go("/acme/issues/ACME-2");
  const titles = () => app.querySelectorAll("h1").filter((el) => !el.closest(".app-pending")).map((el) => el.textContent);
  assert.deepEqual([currentPlaces(), titles()], [["Issues", "Issues"], ["Today"]], "the island and a phone's bar, over the page before");
  const { draws } = page("Issues");
  assert.deepEqual(titles(), ["Today"]);
  draws();
  assert.deepEqual([currentPlaces(), titles()], [["Issues", "Issues"], ["Issues"]]);
  release();
  await settled(); // the API of this test has no organization, which the Console says before the next one draws
});

test("a move wins over a menu of the island whose rows are still read", async () => {
  const { promise, resolve } = Promise.withResolvers();
  const ask = menuButton(h("button", {}, "Ask an agent"), () => promise);
  app.querySelector(".island").append(ask);
  ask.click();
  moveTo("/acme/issues");
  page("Issues").draws();
  resolve([menuItem("Designer")]);
  await settled();
  assert.deepEqual(openMenus(), []);
  ask.remove();
});

test("the island has no Donate where the installation has no way to donate", () => {
  assert.equal(app.querySelector(".island .island-donate"), null);
});

test("the island, and what has it, stay as the page changes", () => {
  const island = app.querySelector(".island"), issues = island.querySelector('[href="/acme/issues"]');
  moveTo("/acme/issues");
  page("Issues").draws();
  assert.deepEqual([app.querySelector(".island") === island, island.querySelector('[href="/acme/issues"]') === issues], [true, true]);
});

test("a phone's bar holds the places it has room for, and the island them all", () => {
  const placesIn = (part) => app.querySelector(part).querySelectorAll("a").map((a) => a.textContent).filter(Boolean);
  assert.deepEqual([placesIn(".island nav"), placesIn(".phone-bar")], [["Today", "Issues", "Repositories", "Artifacts"], ["Today", "Issues", "Repositories"]]);
});

test("the menus open as the viewer moves", async (t) => {
  const ofIsland = () => app.querySelector(".island-organization"), ofPage = () => app.querySelector(".app-content").querySelector("button");
  const cases = [
    { name: "the island's closes at the click", act: () => { opens("Organization", ofIsland()); moveTo("/acme/issues"); }, want: [] },
    { name: "the page's closes at the click", act: () => { opens("Period", ofPage()); moveTo("/acme/issues"); }, want: [] },
    { name: "the island's stays as the page draws, opened since the click", act: () => { moveTo("/acme/issues"); opens("Organization", ofIsland()); page("Issues").draws(); }, want: ["Organization"] },
    { name: "so does one that a hover opened, as the page takes the focus", act: () => { moveTo("/acme/issues"); opens("Agents", ofIsland(), { focusOn: "none" }); page("Issues").draws(); }, want: ["Agents"], focus: "H1" },
    { name: "one that opened from the page before closes with it, opened since the click", act: () => { moveTo("/acme/issues"); opens("Period", ofPage()); page("Issues").draws(); }, want: [] },
    { name: "none stays over a page outside the shell", act: () => { opens("Organization", ofIsland()); showPanel({ title: "No such organization" }); }, want: [] },
  ];
  for (const { name, act, want, focus } of cases) {
    await t.test(name, () => {
      act();
      assert.deepEqual(openMenus(), want);
      if (focus) assert.equal(document.activeElement.tagName, focus);
    });
  }
});

test("the focus after a move", async (t) => {
  const link = () => app.querySelector('.island [href="/acme/issues"]');
  // press is what a press of a place does, from the keyboard too.
  const press = () => { link().focus(); moveTo("/acme/issues"); };
  const cases = [
    { name: "goes to the page's main heading as the page shows", act: () => { press(); page("Issues").draws(); }, want: "Issues" },
    { name: "goes to the page's own heading, under the one its group shares", act: () => { press(); page("Storefront").draws(h("h1", {}, "test #24")); }, want: "test #24" },
    { name: "goes to the group's where the page's only one is in what someone wrote", act: () => { press(); page("Storefront").draws(h("div", { class: "message-body" }, h("h1", {}, "What it changes"))); }, want: "Storefront" },
    { name: "goes to the field that the page says comes first", act: () => { press(); page("New issue").draws(h("input", {}), h("input", { autofocus: true, value: "Subject" })); }, want: "Subject", tagName: "INPUT" },
    { name: "goes to the heading where that field can't be written in", act: () => { press(); page("New issue").draws(h("input", { autofocus: true, disabled: true })); }, want: "New issue" },
    { name: "goes to the title of a page outside the shell", act: () => { press(); showPanel({ title: "Welcome, Noa" }); }, want: "Welcome, Noa" },
    { name: "goes to the field that such a page says comes first", act: () => { press(); showPanel({ title: "Welcome, Noa" }, h("input", { autofocus: true, value: "Name" })); }, want: "Name", tagName: "INPUT" },
    { name: "stays on the link until then", act: () => { press(); page("Issues"); }, want: "Issues", tagName: "A" },
    { name: "goes to the main element of a page without one", act: () => { press(); const main = frame({ org, can, crumbs: [{ label: "Issues" }], subject: null }); main.append(h("p", {}, "No heading")); }, want: "No heading", tagName: "MAIN" },
    { name: "stays where the viewer put it since", act: () => { press(); app.querySelector(".island-organization").focus(); page("Issues").draws(); }, want: "Acme", tagName: "BUTTON" },
    { name: "stays as a page draws itself again", act: () => { const { draws } = page("Today"); draws(); }, want: "", tagName: "BODY" },
  ];
  for (const { name, act, want, tagName = "H1" } of cases) {
    await t.test(name, () => {
      act();
      assert.deepEqual([document.activeElement.tagName ?? "BODY", focused()], [tagName, want]);
    });
  }
  await t.test("stays on the heading that a page draws anew in the place of its own", () => {
    press();
    const main = frame({ org, can, crumbs: [{ label: "ACME-2" }], subject: null });
    main.append(h("h1", {}, "Rotate the keys"));
    main.replaceChildren(h("h1", {}, "Rotate every key"));
    assert.deepEqual([focused(), document.activeElement.tabIndex], ["Rotate every key", -1], "a browser gives a heading the focus only with a tab index");
  });
});

test("a page drawn again whole, without a move, keeps the focus on what had it", async (t) => {
  const word = (words) => h("button", { class: "editable-word" }, words);
  const draws = (title, ...words) => page(title).draws(...words.map(word));
  const cases = [
    { name: "on the word that a rename changed", title: "Acme 2", words: ["Acme 2", "acme"], want: "Acme 2" },
    { name: "on the page's heading", from: "h1", title: "Acme Labs", words: ["Acme 2", "acme"], want: "Acme Labs" },
    { name: "or on nothing, where nothing stands for it", title: "Acme 2", words: ["acme"], want: "" },
    { name: "but not after a move, whose page takes it on its heading", title: "Members", words: ["Acme", "acme"], moves: () => moveTo("/acme/settings/members"), want: "Members" },
    { name: "nor after one whose page is drawn twice before it shows", title: "Members", words: ["Acme", "acme"], moves() { moveTo("/acme/settings/members"); page("Members"); }, want: "Members" },
  ];
  for (const { name, from = ".editable-word", title, words, moves = () => {}, want } of cases) {
    await t.test(name, () => {
      draws("Acme", "Acme", "acme");
      app.querySelector(".app-content " + from).focus();
      moves();
      draws(title, ...words);
      assert.equal(focused(), want);
    });
  }
});

test("a page outside the shell names the window", () => {
  showPanel({ title: "Sign in" });
  assert.equal(document.title, "Sign in · Cobranch");
});

test("Skip to the page, the shell's first link, puts the focus on the page's heading, and leaves the address", () => {
  const skip = app.querySelectorAll("a, button")[0];
  assert.equal(skip.textContent, "Skip to the page");
  let isLeft = true;
  skip.dispatchEvent({ type: "click", bubbles: true, preventDefault: () => { isLeft = false; } });
  assert.deepEqual([document.activeElement.tagName, focused(), isLeft], ["H1", "Today", false]);
});

test("what a phone's header leads back to", async (t) => {
  const issues = { label: "Issues", href: "/acme/issues" }, web = { label: "web", href: "/acme/web", code: true };
  const cases = [
    { name: "nothing, at a place", path: "/acme/issues", title: "Issues", crumbs: [], want: null },
    { name: "the page above", path: "/acme/issues/ACME-2", title: "ACME-2", crumbs: [issues], want: ["Issues", "/acme/issues"] },
    { name: "a page of a repository", path: "/acme/web/branches/main", title: "main", crumbs: [web, { label: "Branches", href: "/acme/web/branches" }], want: ["Branches", "/acme/web/branches"] },
    { name: "the place of a page right under the organization", path: "/acme/web", title: "web", crumbs: [], want: ["Repositories", "/acme/repos"] },
    { name: "nothing, at a visitor's repositories, whose address is the organization's", path: "/acme", title: "Acme", crumbs: [], viewer: [], want: null },
    { name: "nothing, right under the organization and of no place", path: "/acme/settings", title: "Settings", crumbs: [], want: null },
  ];
  const parent = () => { const header = app.querySelector(".phone-header"), words = header.querySelector(".phone-header-parent"); return words && [words.textContent, header.querySelector("a").getAttribute("href")]; };
  const permissions = org.viewerPermissions;
  for (const { name, path, title, crumbs, viewer = permissions, want } of cases) {
    await t.test(name, () => {
      org.viewerPermissions = viewer;
      moveTo(path);
      page(title, ...crumbs).draws();
      org.viewerPermissions = permissions;
      assert.deepEqual(parent(), want);
    });
  }
  await t.test("the same once the page has read its name", () => {
    moveTo("/acme/issues/ACME-2");
    const { main, draws } = page("Issue", issues);
    draws();
    nameCrumb(main, { label: "ACME-2" });
    assert.deepEqual(parent(), ["Issues", "/acme/issues"]);
  });
  await t.test("the page above it, once it has read which that is", () => {
    moveTo("/acme/issues/ACME-2");
    const { main, draws } = page("Issue", issues);
    draws();
    recrumb(main, [{ label: "Acme", href: "/acme" }, issues, { label: "ACME-1", href: "/acme/issues/ACME-1" }, { label: "ACME-2" }]);
    assert.deepEqual(parent(), ["ACME-1", "/acme/issues/ACME-1"]);
  });
});

test("a page whose own title says where the viewer is hides its breadcrumbs, which a phone's header still goes by", () => {
  const trail = () => app.querySelectorAll(".app-crumbs").filter((el) => !el.closest(".app-pending")).map((el) => el.hidden);
  address("/acme/issues");
  page("Issues", { label: "Work", href: "/acme/work" }).draws();
  assert.deepEqual(trail(), [false]);
  frame({ org, can, crumbs: [{ label: "Acme", href: "/acme" }, { label: "Work", href: "/acme/work" }, { label: "Issues", trailHidden: true }], subject: null }).append(h("p", {}, "What it holds"));
  assert.deepEqual([trail(), app.querySelector(".phone-header-parent")?.textContent], [[true], "Work"]);
});
