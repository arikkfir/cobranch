// Tests of New repository (pages/org/new.js): its form over the organization's repositories, whom it offers to show the
// repository to, what it makes and where it leads, and that it stays as the list draws again. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, app, change, problemCodes, sent, settled, statuses } from "./support/shell.js";

await import("../public/assets/lib/island.js"); // the shell loads before a page of it
const { h } = await import("../public/assets/lib/dom.js");
const state = await import("../public/assets/lib/state.js");
const { default: show, allowed } = await import("../public/assets/pages/org/new.js");

state.setConfig({ restURL: "" });
state.setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [] });
const repos = "/orgs/acme/repos";
const acme = { id: "o1", slug: "acme", name: "Acme", visibility: "private", viewerPermissions: ["org.read", "repos.create"] };
// listed are the answers for the repositories of slugs. The API answers their path's POST with the one it made, whose slug it holds.
const listed = (...slugs) => ({ [repos]: { slug: "billing", repositories: slugs.map((slug) => ({ id: slug, slug, name: slug, description: "", visibility: "private", createdAt: "2026-12-01T09:00:00Z" })) }, "/orgs/acme/standings": { repositories: [] } });

let main, opened;
const drawn = async () => { for (let i = 0; i < 12; i++) await settled(); };
const draw = async (org = acme) => { await show({ org, main, can: (p) => org.viewerPermissions.includes(p) }); };
const field = (name) => main.querySelector(`[name="${name}"]`);
const segments = () => main.querySelector(".new-repository").querySelectorAll(".segment");
// create fills the form in and sends it.
async function create(slug, description = "") {
  Object.assign(field("slug"), { value: slug });
  Object.assign(field("description"), { value: description });
  main.querySelector("form").requestSubmit();
  await drawn();
}

beforeEach((t) => {
  sent.length = 0;
  opened = [];
  for (const path of Object.keys(statuses)) delete statuses[path];
  t.mock.method(history, "pushState", (kept, title, address) => { opened.push(address); });
  Object.assign(answers, listed("api"), { "/installation": { publicAccess: "allowed" } });
  main = h("main");
  app.replaceChildren(main);
});

test("the form stands over the list, in place of what leads to it", async (t) => {
  const cases = [{ name: "over some", slugs: ["api", "web"], title: "Two repositories. None is moving.", rows: 2 }, { name: "over none", slugs: [], title: "No repositories yet.", rows: 0 }];
  for (const { name, slugs, title, rows } of cases) {
    await t.test(name, async () => {
      Object.assign(answers, listed(...slugs));
      await draw();
      assert.equal(main.querySelector(".hero-title").textContent.startsWith(title.slice(0, 15)), true, main.querySelector(".hero-title").textContent);
      assert.deepEqual([main.querySelectorAll(".rail-row").length, main.querySelectorAll(".button-primary").map((el) => el.textContent), main.querySelector(".field-led").textContent], [rows, ["Create repository"], "acme/"]);
      assert.equal(main.querySelector(".icon-button").getAttribute("href"), "/acme/repos");
    });
  }
  assert.deepEqual([allowed(() => true), allowed(() => false)], [true, false]);
});

test("a repository is made private and opens, under the dialog that makes public one to be so", async (t) => {
  await t.test("private", async () => {
    await draw();
    await create("billing", " Invoices ");
    assert.deepEqual([sent, opened], [[["POST", repos, { slug: "billing", description: "Invoices" }]], ["/acme/billing"]]);
  });
  await t.test("public", async () => {
    await draw({ ...acme, visibility: "public" });
    segments()[1].click();
    assert.match(main.querySelector(".new-repository").textContent, /It starts private, and you confirm this next\./);
    opened = [];
    await create("billing");
    const dialog = document.querySelectorAll("dialog").at(-1);
    assert.deepEqual([dialog.querySelector("h2").textContent, opened], ["Make billing public?", ["/acme/billing"]]);
    dialog.close();
    assert.deepEqual(opened, ["/acme/billing"], "the dialog closes over the repository, and moves nobody");
  });
});

test("a name that is taken is refused in its place, and any other refusal over the form", async (t) => {
  const cases = [{ code: "slug.taken", help: "Acme has a repository called api. Choose another name.", notice: true }, { code: "limits.exceeded", help: "Lower case letters, digits, dots, underscores and hyphens.", notice: false }];
  for (const { code, help, notice } of cases) {
    await t.test(code, async () => {
      await draw();
      Object.assign(statuses, { [repos]: 409 });
      problemCodes[repos] = code;
      await create("api");
      assert.deepEqual([main.querySelector(".form-field-help").textContent, main.querySelector(".notice").hidden, opened], [help, notice, []]);
      delete statuses[repos];
    });
  }
});

test("public is offered in a public organization where the installation allows it", async (t) => {
  const cases = [{ name: "a private organization", visibility: "private", want: [] }, { name: "a public one", visibility: "public", want: ["Private", "Public"] }, { name: "where nothing may be public", visibility: "public", publicAccess: "forbidden", want: [] }];
  for (const { name, visibility, publicAccess = "allowed", want } of cases) {
    await t.test(name, async () => {
      answers["/installation"] = { publicAccess };
      await draw({ ...acme, visibility });
      assert.deepEqual(segments().map((el) => el.textContent), want);
    });
  }
});

test("the form stays as the list draws again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const done = async (millis = 0) => { t.mock.timers.tick(millis); for (let i = 0; i < 40; i++) await Promise.resolve(); };
  await draw({ ...acme, visibility: "public" });
  await done();
  // The page waits to draw again while a name is typed (lib/live.js drawAgain), so what it may lose is a choice and the focus.
  const form = main.querySelector("form"), open = segments()[1];
  open.click();
  open.focus();
  Object.assign(answers, listed("api", "web"));
  assert.ok(change(repos), "a read waits for the list to change");
  await done();
  await done(250);
  assert.deepEqual([main.querySelectorAll(".rail-row").length, segments().map((el) => el.getAttribute("aria-pressed"))], [2, ["false", "true"]]);
  assert.ok(main.querySelector("form") === form, "the form is the one that was there");
  assert.ok(document.activeElement === open, "the choice keeps the focus");
});
