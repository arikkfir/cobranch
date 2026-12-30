// Tests of the Webhooks card of an organization's settings and of a repository's (lib/webhooks.js, drawn by
// pages/org/settings/webhooks.js and pages/repo/settings/webhooks.js): what each row offers, what adding, changing and
// deleting one send, its signing secret, and what it was sent. What its words say is in webhooksentences.test.js. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, change, sent, settled, statuses } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/settings/webhooks");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { h } = await import("../public/assets/lib/dom.js");
const { setConfig } = await import("../public/assets/lib/state.js");
const { default: showOrg } = await import("../public/assets/pages/org/settings/webhooks.js");
const { default: showRepo } = await import("../public/assets/pages/repo/settings/webhooks.js");

setConfig({ restURL: "" });
const acme = { id: "o1", slug: "acme", name: "Acme", issueKey: "ACME" }, path = "/orgs/acme/webhooks", repoPath = "/orgs/acme/repos/web";
const webhook = (id, url, more) => ({ id, url, events: ["push"], branches: [], issues: [], headerNames: [], bodyFormat: "event", version: 3, ...more });
const refused = { statusCode: 503, reason: "the receiver answered 503 Service Unavailable" };
const failing = webhook("w1", "https://status.example.com/in", { events: ["delivery.ended"], lastDelivery: { state: "failed", attemptedAt: "2020-02-03T12:00:00Z", ...refused } });
const routine = webhook("w2", "https://claude.ai/api/routines/7f3a/trigger", { events: ["review.submitted", "message.posted", "branch.renamed"], branches: ["live-3", "a,b"], issues: [12], bodyFormat: "text", headerNames: ["Authorization", "X-Team"] });
beforeEach(() => {
  closeMenu();
  document.querySelector("dialog")?.remove();
  sent.length = 0;
  for (const p of Object.keys(statuses)) delete statuses[p];
  for (const list of [path, repoPath + "/webhooks"]) answers[list] = { webhooks: [failing, routine], signingSecret: "whsec_1" };
  Object.assign(answers, { [path + "/w1"]: {}, [path + "/w2"]: {}, [path + "/w1/signing-secret"]: { signingSecret: "whsec_2" }, [path + "/w1/deliveries"]: { deliveries: [] } });
});

const all = ["webhooks.manage", "repo.read", "issues.read"], drawnAgain = async () => { for (let i = 0; i < 6; i++) await settled(); };
const reader = (main) => ({ main, rows: () => main.querySelectorAll(".list-row").map(says), button: (name) => main.querySelectorAll("button").find((el) => (el.getAttribute("aria-label") ?? el.textContent).startsWith(name)) });
const says = (row) => [".list-row-title", ".list-row-meta", ".list-row-ends"].map((part) => row.querySelector(part).textContent);
const canOf = (permissions) => (permission) => permissions.includes(permission);

// ofOrg draws the organization's page for a viewer who holds permissions there, and ofRepo the repository's.
async function ofOrg(permissions = all) {
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  await showOrg({ org: acme, main, can: canOf(permissions) });
  return reader(main);
}
async function ofRepo(permissions = all) {
  const main = h("main", { class: "page" }), followed = [];
  document.body.replaceChildren(main);
  main.replaceChildren(...await showRepo({ org: acme, path: repoPath, can: canOf(permissions), fail: assert.fail, follow: (p) => followed.push(p) }));
  return { ...reader(main), followed };
}
const items = (button) => { closeMenu(); button.click(); return document.body.querySelectorAll(".menu-item"); };
const pick = (button, words) => items(button).find((item) => item.querySelector(".menu-item-words").textContent === words).click();
const dialog = () => document.querySelector("dialog"), title = () => dialog().querySelector(".dialog-title").textContent;
const field = (name) => dialog().querySelector("[name=" + name + "]");
const box = (kind) => dialog().querySelectorAll("input[type=checkbox]").find((el) => el.getAttribute("value") === kind);
const inDialog = (words) => dialog().querySelectorAll("button").find((el) => el.textContent === words);
const headers = () => dialog().querySelectorAll(".webhook-header").map((row) => ({ name: row.querySelectorAll("input")[0], value: row.querySelectorAll("input")[1], from: row.querySelector("select"), remove: row.querySelector("button") }));
const confirm = () => { dialog().querySelector("form").dispatchEvent({ type: "submit" }); return drawnAgain(); };

test("the card says what each webhook hears and how its last call went, and where the others are", async (t) => {
  const rows = [["https://status.example.com/in", "Deliveries · failing since Feb 3, 2020, with 503 Service Unavailable", "Failing"],
    ["https://claude.ai/api/routines/7f3a/trigger", "Reviews, messages and branch.renamed, about live-3, a,b and ACME-12 alone · as text · with the headers Authorization and X-Team", "Nothing sent yet"]];
  await t.test("an organization's", async () => {
    const page = await ofOrg();
    assert.deepEqual([page.rows(), page.main.textContent.includes("A repository’s own webhooks are in its settings.")], [rows, true]);
  });
  await t.test("a repository's, which its page follows", async () => {
    const page = await ofRepo();
    assert.deepEqual([page.rows(), page.main.textContent.includes("The organization’s webhooks hear this repository too."), page.followed], [rows, true, [repoPath + "/webhooks"]]);
  });
  await t.test("neither has any", async () => {
    answers[path] = answers[repoPath + "/webhooks"] = { webhooks: [] };
    const words = [await ofOrg(), await ofRepo()].map(({ main }) => main.querySelector(".status-sentence").textContent);
    assert.deepEqual(words, ["", " here"].map((here) => "No webhooks yet. Add an address, and Cobranch posts it what happens" + here + ", such as a merge or a review."));
  });
});

test("ten webhooks have a filter, by address and by what they hear", async () => {
  answers[path] = { webhooks: [failing, routine, ...Array.from({ length: 8 }, (_, i) => webhook("x" + i, "https://ci" + i + ".example.com"))] };
  const { main } = await ofOrg(), search = main.querySelector("input[type=search]");
  const shown = (words) => {
    search.value = words;
    search.dispatchEvent({ type: "input" });
    return main.querySelectorAll(".list-row").filter((row) => !row.hidden).map((row) => row.querySelector(".list-row-title").textContent);
  };
  assert.deepEqual([shown("STATUS"), shown("reviews"), shown("nothing such")], [[failing.url], [routine.url], []]);
});

test("a new webhook sends what its form holds, and shows its signing secret once", async (t) => {
  for (const [name, open, list] of [["an organization's", ofOrg, path], ["a repository's", ofRepo, repoPath + "/webhooks"]]) {
    await t.test(name, async () => {
      sent.length = 0;
      const { button } = await open();
      button("New webhook").click();
      assert.equal(title(), "New webhook");
      field("url").value = " https://hooks.example.com/cobranch ";
      for (const kind of ["branch.merged", "run.stalled"]) box(kind).checked = true;
      Object.assign(field("branches"), { value: "live-3, release/2.4" });
      Object.assign(field("issues"), { value: "#12, 31" });
      inDialog("Add a header").click();
      Object.assign(headers()[0].name, { value: "Authorization" });
      Object.assign(headers()[0].value, { value: "Bearer 1" });
      await confirm();
      assert.deepEqual(sent, [["POST", list, { url: "https://hooks.example.com/cobranch", events: ["branch.merged", "run.stalled"], bodyFormat: "event", branches: ["live-3", "release/2.4"], issues: [12, 31], headers: [{ name: "Authorization", value: "Bearer 1" }] }]]);
      assert.deepEqual([title(), dialog().querySelector(".copy-field code").textContent], ["Its signing secret", "whsec_1"]);
      inDialog("I copied it").click();
      assert.equal(dialog(), null);
    });
  }
  await t.test("one that hears nothing is refused unsent, and its dialog says so", async () => {
    sent.length = 0;
    const { button } = await ofOrg();
    button("New webhook").click();
    field("url").value = "https://hooks.example.com";
    await confirm();
    assert.deepEqual([sent, title(), dialog().textContent.includes("Choose at least one event.")], [[], "New webhook", true]);
  });
});

test("a changed webhook starts from what it is, and keeps what isn't typed over", async () => {
  const { button } = await ofOrg();
  pick(button("More for " + routine.url), "Change it");
  assert.deepEqual([title(), field("url").value, field("branches").value, field("issues").value, headers().map((row) => row.name.value)], ["Change this webhook", routine.url, 'live-3, "a,b"', "12", ["Authorization", "X-Team"]]);
  assert.deepEqual(dialog().querySelectorAll("input[type=checkbox], input[type=radio]").filter((el) => el.checked).map((el) => el.getAttribute("value")), ["review.submitted", "message.posted", "text"]);
  box("message.posted").checked = false;
  headers()[1].remove.click();
  await confirm();
  assert.deepEqual(sent, [["PUT", path + "/w2", { url: routine.url, events: ["review.submitted", "branch.renamed"], bodyFormat: "text", branches: ["live-3", "a,b"], issues: [12], headers: [{ name: "Authorization" }] }]]);
});

test("a header takes its value from another webhook's, where one has any", async (t) => {
  await t.test("it follows the webhook that is picked", async () => {
    const other = webhook("w3", "https://hooks.example.com", { headerNames: ["X-Token"] });
    answers[path] = { webhooks: [failing, routine, other] };
    const { button } = await ofOrg();
    pick(button("More for " + failing.url), "Change it");
    inDialog("Copy one from another webhook").click();
    const [{ name, from }] = headers();
    assert.deepEqual([name.value, from.querySelectorAll("option").map((el) => el.textContent)], ["Authorization", ["claude.ai/…/7f3a/trigger", "hooks.example.com"]]);
    from.value = "w3";
    from.dispatchEvent({ type: "change" });
    assert.equal(name.value, "X-Token");
    await confirm();
    assert.deepEqual(sent[0][2].headers, [{ name: "X-Token", fromWebhookID: "w3" }]);
  });
  await t.test("no other has one", async () => {
    const { button } = await ofOrg();
    pick(button("More for " + routine.url), "Change it");
    assert.equal(inDialog("Copy one from another webhook"), undefined);
  });
  await t.test("four are the most", async () => {
    const { button } = await ofOrg();
    button("New webhook").click();
    for (let i = 0; i < 4; i++) inDialog("Add a header").click();
    const isFull = () => ["Add a header", "Copy one from another webhook"].map((words) => !!inDialog(words).disabled);
    assert.deepEqual([headers().length, isFull()], [4, [true, true]]);
    headers()[0].remove.click();
    assert.deepEqual([headers().length, isFull()], [3, [false, false]]);
  });
});

test("a webhook's signing secret is replaced once that is confirmed, and shown", async () => {
  const { button } = await ofOrg();
  pick(button("More for " + failing.url), "Make a new signing secret");
  assert.deepEqual([title(), dialog().querySelector(".dialog-body p").textContent, sent], ["Make a new signing secret?", "The one it has stops signing at once. status.example.com must take the new one before it can check the next call.", []]);
  await confirm();
  assert.deepEqual([sent, title(), dialog().querySelector(".copy-field code").textContent], [[["POST", path + "/w1/signing-secret", undefined]], "Its signing secret", "whsec_2"]);
});

test("deleting a webhook says what stops, and takes it off the page", async () => {
  const { rows, button } = await ofOrg();
  pick(button("More for " + failing.url), "Delete it");
  assert.deepEqual([title(), dialog().querySelector(".dialog-body p").textContent], ["Delete this webhook?", "Cobranch stops calling status.example.com, and what it was sent is deleted with it."]);
  answers[path] = { webhooks: [routine] };
  await confirm();
  assert.deepEqual([sent, rows().map(([url]) => url)], [[["DELETE", path + "/w1", undefined]], [routine.url]]);
});

test("what a webhook was sent", async (t) => {
  const seen = async () => {
    const page = await ofOrg();
    pick(page.button("More for " + failing.url), "See what it was sent");
    await drawnAgain();
    return page;
  };
  const delivery = (i) => ({ id: "d" + i, eventKind: "delivery.ended", queuedAt: new Date(Date.now() - 125000).toISOString(), state: "delivered", attemptCount: 1, statusCode: 200 });
  await t.test("nothing yet", async () => {
    await seen();
    assert.deepEqual([title(), dialog().querySelector(".status-sentence").textContent], ["What status.example.com was sent", "Nothing yet. It is called once something it hears happens."]);
  });
  for (const [count, note] of [[1, "Each is kept for 30 days."], [25, "The newest 25. Each is kept for 30 days."]]) {
    await t.test(count + " deliveries", async () => {
      answers[path + "/w1/deliveries"] = { deliveries: Array.from({ length: count }, (_, i) => delivery(i)) };
      await seen();
      const rows = dialog().querySelectorAll(".list-row").map(says);
      assert.deepEqual([rows.length, rows[0], dialog().querySelector(".dialog-note").textContent], [count, ["A delivery ended, 2 minutes ago", "200 OK on the first try", "Delivered"], note]);
    });
  }
  await t.test("a read that fails says why on the page", async () => {
    statuses[path + "/w1/deliveries"] = 500;
    const { main } = await seen();
    assert.deepEqual([dialog(), main.querySelector(".notice").hidden], [null, false]);
  });
  // The API refuses a webhook's deliveries to whoever may not read what they are about.
  const cases = [
    { name: "an organization's, without its repositories", open: ofOrg, permissions: ["webhooks.manage", "issues.read"], why: ["You can’t read every repository, and it hears them all.", "You can’t read every repository, and it hears them all."] },
    { name: "a repository's, without it", open: ofRepo, permissions: ["webhooks.manage"], why: ["You can’t read this repository.", "You can’t read this repository."] },
    { name: "without issues, for one that hears about them", open: ofOrg, permissions: ["webhooks.manage", "repo.read"], why: [undefined, "You can’t read the issues that it hears about."] },
  ];
  for (const { name, open, permissions, why } of cases) {
    await t.test("is locked for " + name, async () => {
      const { button } = await open(permissions);
      assert.deepEqual([failing, routine].map(({ url }) => items(button("More for " + url))[0].querySelector(".menu-item-why")?.textContent), why);
    });
  }
});

test("a page that shows follows its webhooks, whose last calls change them", async () => {
  await ofOrg();
  await drawnAgain();
  assert.ok(change(path), "a read waits for the webhooks to change");
});
