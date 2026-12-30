// Tests of a person's page (pages/person.js): what it says of them to each viewer, what of theirs moves and in which order,
// what it reads on and follows, and that a name nobody holds reads as one that the viewer may not see. An agent's address
// is redirects.test.js's. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, app, change, hold, settled, statuses } from "./support/shell.js";

const { h } = await import("../public/assets/lib/dom.js");
const { setConfig, setMe } = await import("../public/assets/lib/state.js");
const { draw } = await import("../public/assets/pages/person.js");

setConfig({ restURL: "" });
const dana = { id: "dana", username: "dana", displayName: "Dana Mor" };
const acme = { id: "o1", slug: "acme", name: "Acme", roles: [{ name: "Developer" }] }, orchard = { id: "o2", slug: "orchard", name: "Orchard", roles: [{ name: "Owner" }] }, lumen = { id: "o3", slug: "lumen", name: "Lumen", roles: [] };
const noa = { id: "noa", kind: "user", username: "noa", displayName: "Noa Levi", organizations: [acme] };

// moving is a branch of Noa's as GET /today answers it: number's, pushed to at minutes past nine, which waits for the viewer
// if need says so, and stands in the queue otherwise.
const moving = (number, minute, need) => ({ repository: "web", need, issues: [], branch: { name: "feature/" + number, number, updatedAt: `2026-12-29T09:${minute}:00Z`, checks: [],
  stops: { at: need === "review" ? "review" : "queue", push: { state: "done", commitCount: 2 }, checks: { state: "done", count: 1, passedCount: 1 }, preview: { state: "skipped" },
    review: { state: need === "review" ? "waiting" : "done", approvalCount: 0, requiredCount: 1 }, queue: { state: need === "review" ? "not_started" : need ? "waiting" : "running", position: 1 }, live: { state: "not_started" } } } });
const today = (...branches) => ({ moving: { count: branches.length, needsViewerCount: branches.filter((b) => b.need).length, branches } });
const webhook = { number: 63, identifier: "ACME-63", title: "Retry a `webhook`", status: "in_progress" };

// links are the next page that the answer at each path names, by its cursor; the page there is at the path and its cursor.
const links = {};
const fetchPath = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const { pathname, searchParams } = new URL(url, location.href), cursor = searchParams.get("cursor");
  const answer = await fetchPath(cursor ? pathname + "/" + cursor : url, options), next = links[pathname.replace(/^\/v1/, "") + (cursor ? "/" + cursor : "")];
  return { ...answer, headers: { get: (name) => (name === "Link" ? next && `<${pathname}?cursor=${next}>; rel="next"` : answer.headers.get(name)) } };
};

let main;
beforeEach(() => {
  setMe(dana);
  for (const kept of [answers, statuses, links]) for (const path of Object.keys(kept)) delete kept[path];
  Object.assign(answers, { "/principals/noa": noa, "/orgs/acme/today": today(), "/orgs/acme/issues": { issues: [] } });
  main = h("main", { class: "page" });
  app.replaceChildren(main);
});

const textOf = (selector, el = main) => el.querySelector(selector)?.textContent;
const rows = () => main.querySelectorAll(".person-list .list-row").map((row) => [textOf(".list-row-name", row), textOf(".list-row-meta", row), textOf(".list-row-aside", row)]);
const drawNoa = () => draw({ main, rest: ["noa"] });

test("somebody else's page says who they are, what waits for the viewer, and what moves", async () => {
  Object.assign(answers, { "/orgs/acme/today": today(moving(421, 10, "review"), moving(417, 40)), "/orgs/acme/issues": { issues: [webhook] } });
  await drawNoa();
  assert.equal(textOf(".hero-title"), "Noa Levi @noa");
  assert.equal(textOf(".hero-under"), "A Developer in Acme. One branch of Noa’s waits for your review.");
  assert.equal(textOf(".hero-under-waits"), "One branch of Noa’s waits for your review.");
  assert.equal(textOf(".section-header"), "What Noa has moving");
  assert.deepEqual(rows(), [["feature/421 #421", "web · asks for your review · 2 commits", "Review"], ["feature/417 #417", "web · first in the merge queue", "In queue"], ["Retry a webhook ACME-63", "An issue of Noa’s, in progress", "In progress"]]);
  assert.deepEqual(main.querySelectorAll(".person-list .list-row-name").map((a) => a.getAttribute("href")), ["/acme/web/branches/feature/421", "/acme/web/branches/feature/417", "/acme/issues/ACME-63"]);
  assert.deepEqual([textOf(".side-section-title"), textOf(".side-section .list-row")], ["Organizations you share", "AAcmeDeveloper"]);
  assert.deepEqual([main.querySelector(".hero a"), textOf(".side-note")], [null, "You see only what your own roles let you read. A private repository you cannot read does not show here."]);
});

test("the viewer's own page says you, and leads to what they may change", async () => {
  setMe(noa);
  Object.assign(answers, { "/orgs/acme/today": today(moving(421, 10, "merge")), "/orgs/acme/issues": { issues: [webhook] } });
  await drawNoa();
  assert.equal(textOf(".hero-under"), "A Developer in Acme. This is your page: others open it from your name.");
  assert.equal(main.querySelector(".hero a").getAttribute("href"), "/settings/profile");
  assert.deepEqual([textOf(".section-header"), rows()[1][1], textOf(".side-section-title")], ["What you have moving", "An issue of yours, in progress", "Your organizations"]);
});

test("the viewer's own page, in no organization", async () => {
  setMe(noa);
  answers["/principals/noa"] = { ...noa, organizations: [] };
  await drawNoa();
  assert.deepEqual([textOf(".hero-under"), textOf(".empty-state-title"), main.querySelector("aside")], ["This is your page: others open it from your name.", "Nothing of yours is moving", null]);
});

test("several organizations: what waits for the viewer first, then the latest pushed", async () => {
  Object.assign(answers, { "/principals/noa": { ...noa, organizations: [acme, orchard] }, "/orgs/acme/today": today(moving(1, 10, "merge"), moving(2, 40)), "/orgs/orchard/today": today(moving(3, 5, "review"), moving(4, 50)), "/orgs/orchard/issues": { issues: [] } });
  await drawNoa();
  assert.equal(textOf(".hero-under"), "A Developer in Acme and an Owner in Orchard. Two of Noa’s branches wait for you.");
  assert.deepEqual(rows().map(([name, meta]) => [name, meta.split(" · ")[0]]), [["feature/3 #3", "orchard/web"], ["feature/1 #1", "acme/web"], ["feature/4 #4", "orchard/web"], ["feature/2 #2", "acme/web"]]);
});

test("nothing that moves, for who reads issues and for who doesn't", async (t) => {
  await t.test("reads them", async () => {
    await drawNoa();
    assert.equal(textOf(".empty-state-description"), "No branch of Noa’s was pushed to in the last 7 days, and no open issue is assigned to Noa.");
  });
  await t.test("doesn't", async () => {
    statuses["/orgs/acme/issues"] = 403;
    await drawNoa();
    assert.equal(textOf(".empty-state-description"), "No branch of Noa’s was pushed to in the last 7 days.");
  });
  await t.test("can't be told while a read fails", async () => {
    statuses["/orgs/acme/issues"] = 500;
    await assert.rejects(drawNoa());
  });
});

test("Show more reads on in each list, keeps them as the page draws again, and says why it can't", async () => {
  Object.assign(answers, { "/orgs/acme/today": today(moving(9, 40)), "/orgs/acme/today/2": today(moving(8, 30)), "/orgs/acme/today/3": today(moving(7, 20)), "/orgs/acme/issues": { issues: [webhook] } });
  Object.assign(links, { "/orgs/acme/today": "2", "/orgs/acme/today/2": "3" });
  await drawNoa();
  const more = () => main.querySelector(".person-moving > div > button");
  statuses["/orgs/acme/today/2"] = 500;
  more().click();
  await settled();
  assert.deepEqual([rows().length, textOf(".notice")], [2, "Refused"]);
  delete statuses["/orgs/acme/today/2"];
  more().click();
  await settled();
  assert.deepEqual(rows().map(([name]) => name), ["feature/9 #9", "feature/8 #8", "Retry a webhook ACME-63"]);
  more().click();
  await settled();
  assert.deepEqual([rows().length, more()], [4, null]);
});

test("it draws again once what it shows changed, and asks about three lists at a time", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const organizations = [acme, orchard, lumen];
    answers["/principals/noa"] = { ...noa, organizations };
    for (const { slug } of organizations) Object.assign(answers, { [`/orgs/${slug}/today`]: today(), [`/orgs/${slug}/issues`]: { issues: [] } });
    const done = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
    const drawn = drawNoa();
    await done();
    await drawn;
    mock.timers.tick(0);
    await done();
    const lists = organizations.flatMap(({ slug }) => [`/orgs/${slug}/today`, `/orgs/${slug}/issues`]);
    answers["/orgs/acme/today"] = today(moving(421, 10));
    assert.deepEqual(lists.filter(change), lists.slice(0, 3), "asked about at once");
    await done();
    mock.timers.tick(250);
    await done();
    assert.deepEqual(rows().map(([name]) => name), ["feature/421 #421"]);
  } finally {
    mock.timers.reset();
  }
});

test("a change that arrived before Show more doesn't take away what it brought", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    Object.assign(answers, { "/orgs/acme/today": today(moving(9, 40)), "/orgs/acme/today/2": today(moving(8, 30)) });
    links["/orgs/acme/today"] = "2";
    const done = async (millis = 0) => { mock.timers.tick(millis); for (let i = 0; i < 40; i++) await Promise.resolve(); };
    const drawn = drawNoa();
    await done();
    await drawn;
    await done();
    assert.ok(change("/orgs/acme/today"));
    await done();
    const release = hold("/orgs/acme/today", 1);
    await done(250);
    main.querySelector(".person-moving > div > button").click();
    await done();
    assert.equal(rows().length, 2, "what Show more brought");
    release();
    await done();
    assert.deepEqual(rows().map(([name]) => name), ["feature/9 #9", "feature/8 #8"]);
  } finally {
    mock.timers.reset();
  }
});

test("a name that nobody holds, or that the viewer may not see", async () => {
  await draw({ main, rest: ["nobody"] });
  assert.deepEqual([textOf("h1"), textOf(".empty-state-description")], ["No one goes by @nobody here.", "Either the name is free, or it belongs to someone you share no organization with. Cobranch says the same for both."]);
});
