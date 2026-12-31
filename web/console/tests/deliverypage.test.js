// Tests of a delivery's own page (lib/delivery.js, lib/deliveryside.js): what it shows of a delivery in each state to whom, what it
// offers, which root it opens, what stands beside it, and how it follows a delivery that hasn't ended. What it says is in
// tests/deliverypagesentences.test.js, and what the card of a root says in tests/deliveryroots.test.js. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, asked, settled, statuses } from "./support/shell.js";

const { default: page, heading } = await import("../public/assets/pages/repo/environments.js");
const { setConfig } = await import("../public/assets/lib/state.js");
setConfig({ restURL: "https://api.test" });

const path = "/orgs/acme/repos/web", root = "/acme/web", sha = "e41b6a2".padEnd(40, "0"), envPath = path + "/environments/e1", deliveryPath = path + "/deliveries/18";
const at = { runs: () => root + "/runs", run: (number) => root + "/runs/" + number, commit: (id) => root + "/commit/" + id, tree: (ref) => root + "/tree/" + ref, branchPage: (name) => root + "/branches/" + name, branchIcon: () => "git-branch",
  environment: (id) => root + "/environments/" + id, delivery: (id, number) => root + "/environments/" + id + "/" + number };
// The clock stands still, so that however slow the machine is, a time that is said in seconds is the one that a test names.
mock.timers.enable({ apis: ["Date"], now: Date.now() });
const ago = (secondCount) => new Date(Date.now() - secondCount * 1000).toISOString();
const ended = ["succeeded", "failed", "cancelled"];
const delivery = (state, more) => ({ number: 18, environmentID: "e1", target: "production", kind: "deliver", branch: "main", sha, subject: "Rotate the keys", state, reason: "", trigger: "push", startedBy: { displayName: "Noa Levi" }, queuedAt: ago(300),
  startedAt: ["waiting", "queued"].includes(state) ? undefined : ago(290), endedAt: ended.includes(state) ? ago(225) : undefined, performance: [], ...more });
const environment = (more) => ({ id: "e1", target: { displayName: "production" }, branch: "main", state: "synced", namespace: "shop", latestDelivery: { number: 18 }, ...more });
const rootOf = (name, state, more) => ({ name, kind: "kubernetes", state, objects: [], ...(["waiting", "skipped"].includes(state) ? {} : { startedAt: ago(280) }), ...(ended.includes(state) ? { endedAt: ago(240) } : {}), ...more });
const everyone = ["org.read", "repo.read", "delivery.run"];

// stream is what a delivery that hasn't ended sends, and patched every change that the page asks for. The shell's API answers by path
// alone, so these are answered here.
let stream = "", patched = [];
const { fetch } = globalThis;
globalThis.fetch = (url, options) => {
  const { pathname } = new URL(url);
  if (options?.method && options.method !== "GET") patched.push(options.method + " " + pathname);
  if (pathname.endsWith("/log-stream")) return Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, body: stream instanceof ReadableStream ? stream : new Blob([stream]).stream() });
  return fetch(url, options);
};
beforeEach(() => {
  for (const held of [answers, statuses]) for (const key of Object.keys(held)) delete held[key];
  asked.length = 0;
  patched = [];
  stream = "";
  location.search = "";
});

// answer has the API answer d, of environment e, with its roots, their logs, and what their pods reported.
function answer(d, { e = environment(), roots = [], logs = [], reports = {}, objects = [], runs = [], deliveries = [d] } = {}) {
  Object.assign(answers, { [deliveryPath]: d, ...(e ? { [envPath]: e } : {}), [envPath + "/deliveries"]: { deliveries }, [envPath + "/objects"]: { objects }, [path + "/runs"]: { runs },
    [deliveryPath + "/timeline"]: { entries: [], updatesCursor: "1", counts: { types: [], authors: [], keptCount: 0 } }, [deliveryPath + "/roots"]: { roots }, [deliveryPath + "/logs"]: { logs }, ...Object.fromEntries(["image", "bucket", "terraform"].map((kind) => [deliveryPath + "/" + kind + "-roots", { roots: reports[kind] || [] }])) });
}

// shown is the page of delivery number of environment e1, for someone who holds permissions, with what its breadcrumbs say, and the
// lists that it follows: each its path, and same, which hears what it holds now (ctx.follow). kept is what the page holds from one
// draw to the next, and redrawn has the delivery's number for each time that it asked to be drawn again.
async function shown(permissions = everyone, number = 18, kept = {}) {
  const crumbs = [], followed = [], redrawn = [], may = (permission) => permissions.includes(permission);
  const [el, activity] = await page({ main: document.createElement("main"), kept, redraw: () => redrawn.push(number), org: { slug: "acme", name: "Acme", viewerPermissions: permissions }, repo: { slug: "web", visibility: "private" }, path, root, at, rest: ["e1", String(number)], orgCan: may, can: may, fail: assert.fail, recrumb: (now) => crumbs.splice(0, crumbs.length, ...now.map(({ label, href }) => label + (href ? " \u2192 " + href : ""))), follow: (list, _tag, same) => followed.push({ list, same }), nameCrumb() {} });
  document.body.replaceChildren(...[el, activity].filter(Boolean));
  return { el, activity, kept, crumbs, followed, redrawn };
}
const words = (el, selector) => [...el.querySelectorAll(selector)].map((one) => one.textContent);
const titleOf = (el) => el.querySelector("h1").textContent;
const buttons = (el) => words(el, ".run-actions .button");
const picked = (el) => words(el, "[aria-current=true] .line-stop-word");
const event = (name, data) => "event: " + name + "\ndata: " + JSON.stringify(data) + "\n\n";

test("the page of a delivery has a sentence of its own for a title", () => {
  assert.equal(heading(["e1", "18"]), false);
});

test("a delivery that isn't there, or isn't its environment's, says so", async () => {
  answer(delivery("succeeded", { environmentID: "e2" }));
  for (const number of [18, 99, "x"]) {
    const { el } = await shown(undefined, number);
    assert.equal(titleOf(el), "No delivery #" + number);
    assert.equal(el.querySelector("a").getAttribute("href"), "/acme/web/environments/e1");
  }
});

test("a delivery that failed opens the root that did, with why and its log, and offers to deliver again", async () => {
  answer(delivery("failed", { reason: "root app failed" }), { roots: [rootOf("network", "succeeded"), rootOf("app", "failed", { dependsOn: ["network"], reason: "Deployment/api timed out" }), rootOf("smoke", "skipped", { dependsOn: ["app"] })],
    logs: [{ root: "network", container: "deploy", text: "applied\n" }, { root: "app", container: "deploy", text: Array.from({ length: 100 }, (_, i) => "line " + (i + 1)).join("\n") + "\n" }] });
  const { el, crumbs } = await shown();
  assert.equal(titleOf(el), "Delivery 18 failed after 1 min 05 s. app failed, so smoke didn\u2019t run.");
  assert.deepEqual(crumbs, ["web \u2192 /acme/web", "Deliveries \u2192 /acme/web/environments", "Production \u2192 /acme/web/environments/e1", "18"]);
  assert.deepEqual(words(el, ".line-stop-word"), ["network", "app", "smoke"]);
  assert.deepEqual(picked(el), ["app"]);
  assert.equal(el.querySelector(".report-card-title").textContent, "app failed after 40 s.");
  assert.equal(el.querySelector(".report-card-about").textContent, "Deployment/api timed out.");
  assert.deepEqual([words(el, ".log-text").length, words(el, ".log-text")[0]], [40, "line 61"], "its last lines show");
  assert.deepEqual(buttons(el), ["Deliver again"]);
});

test("the root that shows is the one that its address names, or that matters most", async (t) => {
  const changed = { objects: [{ group: "", kind: "Service", namespace: "shop", name: "api", action: "configured" }] };
  const cases = [
    { name: "the one that its address names", search: "?root=network", roots: [rootOf("network", "succeeded"), rootOf("app", "failed")], want: "network" },
    { name: "the one that failed, where its address names none that it has", search: "?root=gone", roots: [rootOf("network", "succeeded"), rootOf("app", "failed")], want: "app" },
    { name: "the first that changed something", roots: [rootOf("network", "succeeded"), rootOf("app", "succeeded", changed), rootOf("web", "succeeded", changed)], want: "app" },
    { name: "one whose pod reported a change", roots: [rootOf("network", "succeeded"), rootOf("storage", "succeeded", { kind: "terraform" })], reports: { terraform: [{ name: "storage", state: "applied", addCount: 1, resources: [] }] }, want: "storage" },
    { name: "the first, where none changed anything", roots: [rootOf("network", "succeeded"), rootOf("app", "succeeded")], want: "network" },
    { name: "one that it ran, before one that it pruned", roots: [rootOf("old", "succeeded", { startedAt: undefined, objects: [{ group: "", kind: "Service", name: "old", action: "pruned" }] }), rootOf("app", "succeeded")], want: "app" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answer(delivery("succeeded"), c);
      location.search = c.search || "";
      const { el } = await shown();
      assert.equal(el.querySelector(".report-card-name").textContent, c.want);
    });
  }
});

test("a root that ran as its delivery was cancelled was stopped, and nothing of it is live", async () => {
  answer(delivery("cancelled", { reason: "superseded by #19" }), { roots: [rootOf("network", "succeeded"), rootOf("app", "running", { dependsOn: ["network"], startedAt: ago(265) }), rootOf("smoke", "waiting", { dependsOn: ["app"] })],
    logs: [{ root: "app", container: "deploy", text: "applying\n", live: true }] });
  const { el } = await shown();
  assert.deepEqual([picked(el), words(el, ".line-stop-note"), words(el, ".log-text")], [["app"], ["Kubernetes \u00b7 40 s", "Kubernetes \u00b7 40 s", "Never started"], ["applying"]]);
  assert.match(el.querySelector(".run-main").textContent, /app was stopped after 40 s\./);
  assert.doesNotMatch(el.textContent, /runs now|Running/);
  assert.deepEqual([...el.querySelectorAll(".log-card .status-word")].filter((word) => word.textContent === "Live").map((word) => word.hidden), [true]);
});

test("a press on a root's stop shows that root and its log, and keeps the focus on the stop", async (t) => {
  const { replaceState } = history;
  t.after(() => { history.replaceState = replaceState; });
  history.replaceState = (state, title, url) => { location.search = new URL(url, location.href).search; };
  answer(delivery("succeeded"), { roots: [rootOf("network", "succeeded"), rootOf("app", "succeeded", { dependsOn: ["network"] })], logs: [{ root: "network", container: "deploy", text: "the network\n" }, { root: "app", container: "deploy", text: "the app\n" }] });
  const { el } = await shown(), stopOf = (name) => [...el.querySelectorAll(".line-stop")].find((stop) => stop.textContent.includes(name));
  assert.deepEqual([picked(el), words(el, ".log-text")], [["network"], ["the network"]]);
  stopOf("app").focus();
  stopOf("app").click();
  assert.deepEqual([picked(el), words(el, ".log-text"), el.querySelector(".report-card-name").textContent], [["app"], ["the app"], "app"]);
  assert.equal(document.activeElement, stopOf("app"));
});

test("roots that start together stand in columns, a step each, and a root alone has no line", async () => {
  answer(delivery("succeeded"), { roots: [rootOf("network", "succeeded"), rootOf("db", "succeeded", { dependsOn: ["network"] }), rootOf("cache", "succeeded", { dependsOn: ["network"] }), rootOf("app", "succeeded", { dependsOn: ["db", "cache"] })] });
  const { el } = await shown();
  assert.deepEqual(words(el, ".stop-column-name"), ["First", "Then", "Last"]);
  assert.deepEqual([...el.querySelectorAll(".stop-column")].map((column) => words(column, ".line-stop-word")), [["network"], ["db", "cache"], ["app"]]);
  answer(delivery("succeeded"), { roots: [rootOf("app", "succeeded")] });
  const alone = await shown();
  assert.deepEqual([words(alone.el, ".line-stop-word"), alone.el.querySelector(".report-card-name").textContent], [[], "app"]);
});

test("a root that ran alone has a stop where the commit dropped another, to come back from that one's card", async (t) => {
  const { replaceState } = history;
  t.after(() => { history.replaceState = replaceState; });
  history.replaceState = (state, title, url) => { location.search = new URL(url, location.href).search; };
  answer(delivery("succeeded"), { roots: [rootOf("app", "succeeded"), rootOf("old", "succeeded", { startedAt: undefined })] });
  const { el } = await shown(), stops = () => [words(el, ".line-stop-word"), el.querySelector(".report-card-name").textContent];
  assert.deepEqual(stops(), [["app"], "app"]);
  [...el.querySelectorAll(".run-side a")].find((link) => link.textContent === "old").click();
  assert.deepEqual(stops(), [["app"], "old"]);
  el.querySelector("a.line-stop").click();
  assert.deepEqual(stops(), [["app"], "app"]);
});

test("beside the roots stands what it delivered, where, what its commit dropped and how its target does", async () => {
  answer(delivery("succeeded", { performance: [{ days: 7, successCount: 11, failureCount: 1 }] }), { e: environment({ url: "https://shop.example" }), roots: [rootOf("app", "succeeded"), rootOf("old", "succeeded", { startedAt: undefined })] });
  const { el } = await shown(), side = el.querySelector(".run-side");
  assert.deepEqual(words(side, "h2").slice(0, 3), ["What it delivered", "Where", "Dropped by this commit"]);
  assert.match(side.textContent, /e41b6a2 Rotate the keys/);
  assert.match(side.textContent, /Noa Levi pushed 5 minutes ago/);
  assert.match(side.textContent, /Waited 10 s, then ran 1 min 05 s/);
  assert.match(side.textContent, /shop in /);
  assert.match(side.textContent, /How deliveries to production go.*92% of 12 deliveries in 7 days\.$/);
  assert.equal([...side.querySelectorAll("a")].find((link) => link.textContent === "old").getAttribute("href"), "?root=old");
});

test("who is offered to deliver again, or to start it", async (t) => {
  const cases = [
    { name: "a member, of its environment's last delivery", d: delivery("succeeded"), want: ["Deliver again"] },
    { name: "a member who may not deliver", d: delivery("succeeded"), may: ["org.read", "repo.read"], want: [] },
    { name: "a member, once another came after it", d: delivery("succeeded"), e: environment({ latestDelivery: { number: 19 } }), want: [] },
    { name: "a member, of a paused environment", d: delivery("succeeded"), e: environment({ paused: true }), want: [] },
    { name: "a member, of an environment that is gone", d: delivery("succeeded", { kind: "teardown" }), e: null, want: [] },
    { name: "a member, of one that waits for them", d: delivery("waiting"), want: ["Start it"] },
    { name: "a member who may not deliver, of one that waits", d: delivery("waiting"), may: ["org.read", "repo.read"], want: [] },
  ];
  for (const { name, d, e, may, want } of cases) {
    await t.test(name, async () => {
      answer(d, { e });
      assert.deepEqual(buttons((await shown(may)).el), want);
    });
  }
});

test("what becomes of its environment shows beside the log, which stays", async (t) => {
  const failed = "Delivery 18 failed after 1 min 05 s. app failed.", retried = failed + " Production tries again in 4 minutes.", retrying = { state: "drift", retryAt: ago(-200) };
  const cases = [
    { name: "it is tried again", now: { state: "progressing", latestDelivery: { number: 19 } }, title: failed, offers: [], where: "shop in this installation\u2019s cluster" },
    { name: "someone paused it", now: { ...retrying, paused: true }, title: retried, offers: [], where: "shop in this installation\u2019s cluster" },
    { name: "it moved to another namespace", now: { ...retrying, namespace: "shop-2" }, title: retried, offers: ["Deliver again"], where: "shop-2 in this installation\u2019s cluster" },
  ];
  for (const { name, now, title, offers, where } of cases) {
    await t.test(name, async () => {
      answer(delivery("failed"), { e: environment(retrying), roots: [rootOf("app", "failed")], logs: [{ root: "app", container: "deploy", text: "a line\n" }] });
      const { el, followed: [{ list, same }] } = await shown(), log = el.querySelector(".log-card");
      assert.deepEqual([list, titleOf(el), buttons(el)], [envPath, retried, ["Deliver again"]]);
      assert.equal(same(environment(now)), true, "the page isn't drawn again");
      assert.deepEqual([titleOf(el), buttons(el)], [title, offers]);
      assert.ok(el.querySelector(".run-side").textContent.includes(where));
      assert.equal(el.querySelector(".log-card"), log, "the log stays, and so does its reader's place in it");
    });
  }
});

test("a delivery that waits names what it waits for, each a link", async () => {
  stream = event("roots", { roots: [] });
  const run = (number, name, state) => ({ number, state, job: { id: name, displayName: name } });
  answer(delivery("queued", { reason: "waits for the jobs of its commit" }), { runs: [run(41, "images", "running"), run(40, "test", "succeeded")] });
  const jobs = (await shown()).el;
  assert.equal(titleOf(jobs), "Delivery 18 waits for images. It starts once it succeeds.");
  assert.equal(jobs.querySelector("h1 a").getAttribute("href"), "/acme/web/runs/41");
  assert.equal(jobs.querySelector(".empty-state-title").textContent, "No roots yet");
  const queued = delivery("queued");
  answer(queued, { deliveries: [queued, delivery("applying", { number: 17 })] });
  const behind = (await shown()).el;
  assert.equal(titleOf(behind), "Delivery 18 waits for delivery 17 to finish. An environment takes one delivery at a time.");
  assert.equal(behind.querySelector("h1 a").getAttribute("href"), "/acme/web/environments/e1/17");
});

test("a visitor sees how it stands, what it delivered and where, and asks for no root", async () => {
  answer(delivery("succeeded"), { roots: [rootOf("app", "succeeded")] });
  const { el } = await shown(["repo.read"]);
  assert.equal(titleOf(el), "Delivery 18 put e41b6a2 live in 1 min 05 s.");
  assert.equal(el.querySelector(".empty-state-title").textContent, "Roots and logs are the members\u2019");
  assert.ok(!el.querySelector(".run-side").textContent.includes("shop in"), "its namespace is the members'");
  assert.deepEqual(asked.filter((asking) => /roots|logs|objects/.test(asking)), []);
});

test("a delivery that hasn't ended is followed in place", async () => {
  const d = delivery("applying"), roots = [rootOf("network", "succeeded"), rootOf("app", "running", { dependsOn: ["network"] }), rootOf("smoke", "waiting", { dependsOn: ["app"] })];
  let sender;
  const send = (...sent) => sender.enqueue(new TextEncoder().encode(sent.join("")));
  answer(d);
  stream = new ReadableStream({ start: (controller) => { sender = controller; } });
  send(event("state", d), event("roots", { roots }), event("lines", { root: "app", container: "deploy", fromLine: 1, lines: ["applying"], times: [ago(9)] }));
  const { el } = await shown();
  await settled();
  assert.equal(titleOf(el), "Delivery 18 has run for 4 min 50 s. app runs now.");
  assert.deepEqual([picked(el), words(el, ".log-text")], [["app"], ["applying"]]);
  const card = el.querySelector(".log-card");
  send(event("lines", { root: "app", container: "deploy", fromLine: 2, lines: ["applied"], times: [ago(1)] }));
  await settled();
  assert.deepEqual(words(el, ".log-text"), ["applying", "applied"]);
  assert.equal(el.querySelector(".log-card"), card, "the log stays as it is while it grows");
  send(event("roots", { roots: [roots[0], rootOf("app", "succeeded", { dependsOn: ["network"] }), rootOf("smoke", "running", { dependsOn: ["app"], startedAt: ago(1) })] }));
  await settled();
  assert.deepEqual([picked(el), words(el, ".log-text")], [["smoke"], []], "the next root shows once it starts");
  assert.match(el.querySelector(".log-card").textContent, /Nothing logged yet\./);
  assert.ok(!asked.includes(deliveryPath + "/roots") && !asked.includes(deliveryPath + "/logs"), "its roots and its logs come from its stream alone");
  sender.close();
});

test("a root of a followed delivery that ended without a line says so", async () => {
  const d = delivery("applying"), roots = [rootOf("network", "succeeded"), rootOf("app", "running", { dependsOn: ["network"] })];
  answer(d);
  location.search = "?root=network";
  stream = event("state", d) + event("roots", { roots });
  const { el } = await shown();
  await settled();
  assert.match(el.querySelector(".log-card").textContent, /It logged nothing\./);
});

test("whoever watched a root's log grow keeps all of it once it fails, and whoever opens it later sees its last lines", async () => {
  const roots = [rootOf("app", "failed")], logs = [{ root: "app", container: "deploy", text: "a line\n".repeat(100) }], otherPath = path + "/deliveries/19";
  answer(delivery("applying"));
  stream = event("roots", { roots: [rootOf("app", "running")] });
  await shown();
  answer(delivery("failed"), { roots, logs });
  assert.equal(words((await shown()).el, ".log-text").length, 100);
  Object.assign(answers, { [otherPath]: { ...delivery("failed"), number: 19 }, [otherPath + "/roots"]: { roots }, [otherPath + "/logs"]: { logs } });
  assert.equal(words((await shown(undefined, 19)).el, ".log-text").length, 40);
});

test("Deliver again has the environment deliver once more", async () => {
  answer(delivery("succeeded"));
  const { el } = await shown();
  answers[envPath + "/redeliver"] = { number: 19 };
  el.querySelector(".run-actions .button").click();
  await settled();
  assert.deepEqual(patched, ["POST /v1" + envPath + "/redeliver"]);
});

// lineOf is an entry of the delivery's activity: what happened to it, secondCount ago.
const lineOf = (kind, secondCount, more) => ({ id: kind + secondCount, type: "action", at: ago(secondCount), actor: { id: "e1", displayName: "production" }, event: { kind: "delivery." + kind, ...more } });
const lines = (el) => words(el, ".activity-line-words");
const timelineOf = (...entries) => ({ entries, updatesCursor: "1", counts: { types: [{ type: "action", entryCount: entries.length }], authors: [], keptCount: entries.length } });

test("beside a delivery stands its activity, which says what its page knows of it", async () => {
  answer(delivery("failed"), { roots: [rootOf("network", "succeeded"), rootOf("app", "failed", { dependsOn: ["network"] }), rootOf("smoke", "skipped", { dependsOn: ["app"] })],
    deliveries: [delivery("failed"), delivery("succeeded", { number: 17, endedAt: ago(292) }), delivery("succeeded", { number: 16, endedAt: ago(400) })] });
  answers[path + "/commits/" + sha] = { landing: { commitSHA: sha, branch: { id: "b1", number: 41, name: "keys" } } };
  answers[deliveryPath + "/timeline"] = timelineOf(lineOf("root_ended", 240, { root: { name: "app", state: "failed" } }), lineOf("started", 290), lineOf("queued", 300));
  const { activity } = await shown();
  await settled();
  assert.deepEqual(lines(activity), ["app failed, so smoke didn\u2019t run", "It started after 10 s behind delivery 17", "#41 merged as e41b6a2, which asked for it"]);
  assert.deepEqual([...activity.querySelectorAll(".activity-line-words a")].map((a) => a.getAttribute("href")), ["/acme/web/environments/e1/17", "/acme/web/branches/keys", "/acme/web/commit/" + sha]);
  assert.ok(words(activity, ".activity-heading-count").includes("3"));
});

test("a delivery drawn again keeps its activity, whose lines then say what became of it", async () => {
  answer(delivery("applying"));
  stream = event("roots", { roots: [rootOf("app", "running"), rootOf("smoke", "waiting", { dependsOn: ["app"] })] });
  answers[deliveryPath + "/timeline"] = timelineOf(lineOf("root_ended", 240, { root: { name: "app", state: "failed" } }));
  const { activity, kept } = await shown();
  await settled();
  assert.deepEqual(lines(activity), ["app failed"]);
  answer(delivery("failed"), { roots: [rootOf("app", "failed"), rootOf("smoke", "skipped", { dependsOn: ["app"] })] });
  const again = await shown(everyone, 18, kept);
  assert.equal(again.activity, activity);
  assert.deepEqual(lines(activity), ["app failed, so smoke didn\u2019t run"]);
  answers[path + "/deliveries/19"] = { ...delivery("failed"), number: 19 };
  assert.notEqual((await shown(everyone, 19, kept)).activity, activity, "another delivery has its own");
});

test("a delivery whose state changes asks once to be drawn again", async () => {
  answer(delivery("applying"));
  stream = event("roots", { roots: [rootOf("app", "running")] }) + event("state", delivery("succeeded")) + event("end", {});
  const { redrawn } = await shown();
  await settled();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(redrawn, [18]);
});

test("a root picked keeps the activity's filter in the address", async (t) => {
  const { replaceState } = history, addresses = [];
  t.after(() => { history.replaceState = replaceState; });
  history.replaceState = (_state, _title, address) => { addresses.push(new URL(address, location.href).search); };
  answer(delivery("succeeded"), { roots: [rootOf("network", "succeeded"), rootOf("app", "succeeded", { dependsOn: ["network"] })] });
  location.search = "?types=message";
  const { el } = await shown();
  [...el.querySelectorAll(".line-stop")].find((stop) => stop.textContent.includes("app")).click();
  assert.equal(addresses.at(-1), "?types=message&root=app");
});
