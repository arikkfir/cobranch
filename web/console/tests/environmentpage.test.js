// Tests of an environment's own page (lib/environmentpage.js): what it shows a member and a visitor, which other
// environments stand beside it, what a member may do there, and what more it shows on request. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, asked, sent, settled, statuses } from "./support/shell.js";

const { default: page, heading } = await import("../public/assets/pages/repo/environments.js");
const { environmentsOf } = await import("../public/assets/lib/environment.js");
const { follows, setConfig } = await import("../public/assets/lib/state.js");
setConfig({ restURL: "https://api.test" });

const path = "/orgs/acme/repos/web", root = "/acme/web";
const links = { environment: (id) => root + "/environments/" + id, delivery: (id, number) => root + "/environments/" + id + "/" + number, commit: (sha) => root + "/commit/" + sha, branchPage: (name) => root + "/branches/" + name, history: (ref) => root + "/commits/" + ref };
const sha = "e41b6a2".padEnd(40, "0"), next = "0d4e7b1".padEnd(40, "0");
const ago = (minuteCount) => new Date(Date.now() - minuteCount * 60000 - 1000).toISOString();
const delivery = (number, more) => ({ number, environmentID: "production", kind: "deliver", trigger: "push", state: "succeeded", sha, subject: "Change " + number, reason: "", dryRun: false, queuedAt: ago(30), startedAt: ago(30), endedAt: ago(29), ...more });
const environment = (id, branch, more) => ({ id, target: { id: "t-" + id, displayName: branch === "main" ? id : "preview" }, branch, branchNumber: branch === "main" ? 1 : 7, revision: sha, state: "sync", sync: "synced", health: "healthy", paused: false, dryRun: false,
  namespace: "acme-" + id, renders: [{ kind: "helm", path: "charts/web" }], latestDelivery: delivery(8, { environmentID: id }), ...more });
const object = (kind, name, more) => ({ kind, name, namespace: "acme-production", health: "healthy", message: "", ...more });

// answer has the API answer environments, with what the first of them holds.
function answer(environments, { objects = [], releases = [], deliveries = [environments[0].latestDelivery], roots = [{ name: "chart", kind: "helm", state: "succeeded" }] } = {}) {
  const base = path + "/environments/" + environments[0].id;
  Object.assign(answers, { [path + "/environments"]: { environments }, [base + "/objects"]: { objects }, [base + "/releases"]: { releases }, [base + "/deliveries"]: { deliveries } });
  for (const d of deliveries) Object.assign(answers, { [path + "/deliveries/" + d.number]: { ...d, performance: [{ days: 7, successCount: 3, waitSeconds: 2, runSeconds: 58 }] }, [path + "/deliveries/" + d.number + "/roots"]: { roots } });
}
// refuse has the API fail to answer at one path of the repository, or at none.
function refuse(refused) {
  for (const key of Object.keys(statuses)) delete statuses[key];
  if (refused) statuses[path + refused] = 500;
}
beforeEach(() => {
  for (const held of [answers, asked, sent]) for (const key of Object.keys(held)) delete held[key];
  asked.length = sent.length = 0;
  refuse();
});

// shown is the page of environment id, for a member who may deliver, unless permissions says otherwise, with what it follows
// and how it names itself. fail hears of what its viewer asks for and it can't do.
async function shown(id, permissions = ["org.read", "delivery.run"], at = links, fail = assert.fail) {
  const followed = [], named = [], may = (permission) => permissions.includes(permission);
  const [el] = await page({ path, root, at, rest: [id], orgCan: may, can: may, fail, follow: (followedPath) => followed.push(followedPath.replace(path, "")), nameCrumb: ({ label }) => named.push(label) });
  document.body.replaceChildren(el);
  return { el, followed, named };
}
const words = (el, selector) => [...el.querySelectorAll(selector)].map((one) => one.textContent);
const button = (el, name) => [...el.querySelectorAll("button")].find((one) => one.textContent === name);
const production = environment("production", "main", { url: "https://shop.example.com/" });

test("an environment's page and a delivery's have a title of their own, and the list of them has not", () => {
  assert.deepEqual([[], ["production"], ["production", "8"]].map(heading), [true, false, false]);
});

test("an environment's page says what it runs, how, and since when", async (t) => {
  const environments = [production, environment("a", "feature/a"), environment("b", "feature/b", { state: "drift", latestDelivery: delivery(9, { state: "applying", sha: next, endedAt: undefined }) })];
  const objects = [object("ConfigMap", "settings"), object("Deployment", "api", { readiness: "2/2" }), object("Deployment", "worker", { readiness: "0/1", health: "degraded", message: "It ran out of memory." })];
  const releases = [{ name: "web", namespace: "acme-production", status: "deployed", chart: "web", chartVersion: "1.4.0", revision: 3, notes: "Read me." }];
  const roots = [{ name: "images", kind: "image", state: "succeeded" }, { name: "chart", kind: "helm", state: "succeeded" }];
  const cases = [
    { name: "a member", permissions: ["org.read", "delivery.run"], actions: ["Pause", "Deliver again"], stops: 3, parts: ["worker", "api", "web", "images", "settings"], facts: ["Branch", "Cluster", "Namespace", "Renders", "Torn down"], reads: ["releases", "roots"] },
    { name: "a member who may not deliver", permissions: ["org.read"], actions: [], stops: 3, parts: ["worker", "api", "web", "images", "settings"], facts: ["Branch", "Cluster", "Namespace", "Renders", "Torn down"], reads: ["releases", "roots"] },
    { name: "a visitor", permissions: [], actions: [], stops: 0, parts: ["worker", "api", "settings"], facts: ["Branch", "Namespace", "Renders", "Torn down"], reads: [] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answer(environments, { objects, releases, roots });
      answers[path + "/deliveries/9/roots"] = { roots };
      const { el, followed, named } = await shown("production", c.permissions);
      assert.match(el.querySelector("h1").textContent, /^Production runs e41b6a2 since .+, and it is healthy\.$/);
      assert.deepEqual(named, ["Production"]);
      assert.deepEqual(words(el, ".hero-under"), ["Two previews are up."]);
      assert.deepEqual(words(el, ".stop-row-name"), ["Production", "Preview of #7", "Preview of #7"]);
      assert.deepEqual([...el.querySelectorAll(".stop-row")].map((row) => row.getAttribute("aria-current")), ["true", null, null]);
      assert.equal(el.querySelectorAll(".line-of-stops").length, c.stops);
      assert.deepEqual(words(el, ".part-name"), c.parts);
      assert.deepEqual(words(el, ".part-why"), ["It ran out of memory."]);
      assert.deepEqual(words(el, ".fact-label"), c.facts);
      assert.deepEqual(["Pause", "Deliver again", "Resume"].filter((name) => button(el, name)), c.actions);
      assert.equal(el.querySelector(".environment-about").textContent.replace(/\s+/g, " ").includes("Every push to main is delivered here, 1 minute after it on average."), true);
      assert.deepEqual(followed, ["/environments", "/environments/production/objects", "/environments/production/deliveries?kind=deliver&kind=teardown"]);
      assert.deepEqual(["releases", "roots"].filter((name) => asked.some((one) => one.endsWith("/" + name))), c.reads);
    });
  }
});

test("an environment with nothing in a cluster says what it delivers, and no cluster or namespace", async (t) => {
  const roots = [{ name: "api", kind: "image", state: "succeeded" }, { name: "web", kind: "image", state: "succeeded" }, { name: "pages", kind: "bucket", state: "succeeded" }];
  const cases = [
    { name: "a member", parts: ["api", "web", "pages"], facts: ["Branch", "Delivers", "Torn down"], delivers: "Two images and the files of one bucket" },
    { name: "a visitor, who may not read what it delivered", permissions: [], note: "The organization\u2019s members read what a delivery brought." },
    { name: "a member, while that can't be read", refused: "/deliveries/8/roots", note: "What it delivered couldn\u2019t be read just now." },
    { name: "a member, before its first delivery", more: { revision: undefined, latestDelivery: null }, deliveries: [], note: "Nothing yet." },
    { name: "a member, while its first delivery runs", more: { revision: undefined, latestDelivery: delivery(8, { state: "applying", endedAt: undefined }) }, note: "Nothing yet. Delivery #8 is applying." },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answer([environment("production", "main", { namespace: "", renders: [], health: "unknown", ...c.more })], { roots, ...(c.deliveries && { deliveries: c.deliveries }) });
      refuse(c.refused);
      const { el } = await shown("production", c.permissions || ["org.read"]);
      assert.deepEqual(words(el, ".card-part-title"), ["What it delivered", "What it ran before", "How it is delivered"]);
      assert.deepEqual([words(el, ".part-name"), words(el, ".card-note")[0]], [c.parts || [], c.note]);
      assert.deepEqual(words(el, ".fact-label"), c.facts || ["Branch", "Torn down"]);
      if (c.delivers) assert.equal(words(el, ".fact-value")[1], c.delivers);
    });
  }
});

test("the card on a branch's tab names a cluster and a namespace where the environment has one", async (t) => {
  const cases = [
    { name: "with a namespace", more: {}, facts: ["Cluster", "Namespace", "Renders", "Torn down"] },
    { name: "without one", more: { namespace: "", renders: [] }, facts: ["Renders", "Torn down"] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const e = environment("a", "feature/a", c.more), may = () => true;
      answer([e]);
      const [card] = await environmentsOf({ path, root, at: links, orgCan: may, can: may, fail: assert.fail, follow() {} }, { name: "feature/a", head: sha }, [e]);
      assert.deepEqual(words(card, ".fact-label"), c.facts);
    });
  }
});

test("its row stands among those of at most five others, main's first", async (t) => {
  const previews = "abcdefgh".split("").map((name) => environment(name, "feature/" + name));
  const cases = [
    { name: "alone", environments: [production], id: "production", rows: ["production"] },
    { name: "among few", environments: [previews[0], production], id: "a", rows: ["production", "a"], all: "All 2 environments", onPhone: true },
    { name: "among the first", environments: [...previews, production], id: "b", rows: ["production", "a", "b", "c", "d", "e"], all: "All 9 environments" },
    { name: "after the first", environments: [...previews, production], id: "h", rows: ["production", "a", "b", "c", "d", "h"], all: "All 9 environments" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answer([c.environments.find(({ id }) => id === c.id), ...c.environments.filter(({ id }) => id !== c.id)]);
      answers[path + "/environments"] = { environments: c.environments };
      const { el } = await shown(c.id);
      assert.deepEqual([...el.querySelectorAll(".stop-row-name")].map((row) => row.href.split("/").pop()), c.rows);
      const all = [...el.querySelectorAll("a")].find((one) => one.textContent.startsWith("All "));
      assert.equal(all?.textContent, c.all);
      if (all) assert.equal(all.classList.contains("environment-all-on-phone"), Boolean(c.onPhone));
    });
  }
});

test("what can't be read is left out, and the rest stands", async (t) => {
  const objects = [object("Deployment", "api", { readiness: "2/2" })], releases = [{ name: "web", namespace: "acme-production", status: "deployed", chart: "web", chartVersion: "1.4.0", revision: 3 }];
  const roots = [{ name: "images", kind: "image", state: "succeeded" }], looked = delivery(9, { kind: "resync", trigger: "schedule" });
  const cases = [
    { name: "everything can be", parts: ["api", "web", "images"], stops: 1, average: true },
    { name: "its releases", refused: "/environments/production/releases", parts: ["api", "images"], stops: 1, average: true },
    { name: "how its target's deliveries went", refused: "/deliveries/8", parts: ["api", "web", "images"], stops: 1, average: false },
    { name: "its delivery's roots", refused: "/deliveries/8/roots", parts: ["api", "web"], stops: 0, average: true },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answer([production], { objects, releases, roots });
      refuse(c.refused);
      const { el } = await shown("production");
      assert.deepEqual(words(el, ".part-name"), c.parts);
      assert.equal(el.querySelectorAll(".line-of-stops").length, c.stops);
      assert.equal(el.querySelectorAll(".history-step").length, 1);
      assert.equal(el.querySelector(".environment-about").textContent.includes("on average"), c.average);
    });
  }
  await t.test("the delivery that a look came after", async () => {
    answer([production, environment("a", "feature/a", { latestDelivery: looked })], { objects });
    refuse("/environments/a/deliveries");
    const { el } = await shown("production");
    assert.deepEqual([...el.querySelectorAll(".stop-row")].map((row) => row.querySelectorAll(".line-of-stops").length), [1, 0]);
  });
});

test("no such environment leads back to all of them", async () => {
  answers[path + "/environments"] = { environments: [production] };
  const { el, followed } = await shown("gone");
  assert.equal(el.querySelector("h1").textContent, "No such environment");
  assert.equal(el.querySelector("a").href, root + "/environments");
  assert.deepEqual(followed, ["/environments"]);
});

test("a member acts on the environment from its page", async (t) => {
  const waiting = delivery(9, { state: "waiting", sha: next, startedAt: undefined, endedAt: undefined });
  const cases = [
    { name: "pauses it", e: {}, press: "Pause", asks: "/environments/production/pause" },
    { name: "delivers its commit again", e: {}, press: "Deliver again", asks: "/environments/production/redeliver" },
    { name: "resumes it", e: { paused: true, state: "paused" }, press: "Resume", asks: "/environments/production/resume" },
    { name: "starts a delivery that waits for a member", e: { state: "drift", latestDelivery: waiting }, deliveries: [waiting, delivery(8)], press: "Start it", asks: "/deliveries/9/start" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      sent.length = 0;
      answer([{ ...production, ...c.e }], { deliveries: c.deliveries });
      answers[path + c.asks] = {};
      const { el } = await shown("production");
      // The press draws the page again, which is the Console's to do.
      button(el, c.press).dispatchEvent({ type: "click" });
      await settled();
      assert.deepEqual(sent.map(([method, where]) => method + " " + where), ["POST " + path + c.asks]);
    });
  }
  await t.test("but not while it is deleted", async () => {
    answer([{ ...production, latestDelivery: delivery(9, { kind: "teardown", state: "deleting", sha: undefined, endedAt: undefined }) }]);
    answers[path + "/branches/main"] = { name: "main" };
    const { el } = await shown("production");
    assert.deepEqual(["Pause", "Deliver again", "Resume"].filter((name) => button(el, name)), []);
  });
});

test("an environment that is deleted asks whether its branch still is, and one of tags asks nothing", async (t) => {
  const cases = [
    { name: "a live branch's", e: { branch: "fix/x" }, found: true, says: /^Main stopped matching its branch/, asks: true },
    { name: "a deleted branch's", e: { branch: "fix/x" }, says: /^Its branch was archived/, asks: true },
    { name: "one of tags", e: { branch: undefined, tag: "v1.2.0" }, says: /^Main dropped it or its tags/, asks: false },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      asked.length = 0;
      answer([environment("x", "fix/x", { latestDelivery: delivery(9, { kind: "teardown", state: "deleting", sha: undefined, endedAt: undefined }), ...c.e })]);
      const branch = path + "/branches/" + encodeURIComponent("fix/x");
      if (c.found) answers[branch] = { name: "fix/x" };
      else delete answers[branch];
      const { el } = await shown("x");
      assert.match(el.querySelector(".notice").querySelector("p").textContent, c.says);
      assert.equal(asked.includes(branch), c.asks);
    });
  }
});

test("its parts and its deliveries are short until its viewer asks for more", async () => {
  const deliveries = Array.from({ length: 7 }, (_, i) => delivery(20 - i));
  answer([environment("many", "main", { latestDelivery: deliveries[0] })], { objects: Array.from({ length: 12 }, (_, i) => object("Service", "s" + i)), deliveries });
  const { el } = await shown("many");
  const [parts, steps] = [".part", ".history-step"].map((selector) => () => el.querySelectorAll(selector).length);
  assert.deepEqual([parts(), steps()], [7, 5]);
  button(el, "Show 5 more").dispatchEvent({ type: "click" });
  button(el, "Older deliveries").dispatchEvent({ type: "click" });
  await settled();
  assert.deepEqual([parts(), steps()], [12, 7]);
  assert.equal(button(el, "Older deliveries").hidden, true);
  // Drawn again, as a change that the page follows does, it keeps what was asked for.
  const again = await shown("many");
  assert.deepEqual([again.el.querySelectorAll(".part").length, again.el.querySelectorAll(".history-step").length], [12, 7]);
});

test("its viewer reads on past the first page of its deliveries", async (t) => {
  const older = path + "/older-deliveries", read = globalThis.fetch;
  t.after(() => { globalThis.fetch = read; });
  const cases = [
    { name: "to the last of them", steps: 4, offers: false, failed: [] },
    { name: "with more before those", before: true, steps: 4, offers: true, failed: [] },
    { name: "and may try again when they can't be read", refused: true, steps: 2, offers: true, failed: ["Refused"] },
  ];
  for (const [i, c] of cases.entries()) {
    await t.test(c.name, async () => {
      const id = "paged-" + i, failed = [], pagesBefore = { [path + "/environments/" + id + "/deliveries"]: older, ...(c.before ? { [older]: older } : {}) };
      globalThis.fetch = (url, options) => read(url, options).then((answered) => {
        const before = pagesBefore[new URL(url).pathname.replace("/v1", "")];
        return { ...answered, headers: { get: (name) => (name === "Link" && before ? `<https://api.test/v1${before}>; rel="next"` : answered.headers.get(name)) } };
      });
      answer([environment(id, "main", { latestDelivery: delivery(4) })], { deliveries: [delivery(4), delivery(3)] });
      answers[older] = { deliveries: [delivery(2), delivery(1)] };
      refuse(c.refused && "/older-deliveries");
      const { el } = await shown(id, undefined, links, (err) => failed.push(err.message));
      let following = true;
      follows({ abort: () => { following = false; } });
      const steps = () => el.querySelectorAll(".history-step").length;
      assert.equal(steps(), 2);
      button(el, "Older deliveries").dispatchEvent({ type: "click" });
      await settled();
      await settled();
      assert.deepEqual([steps(), !button(el, "Older deliveries").hidden, failed, following], [c.steps, c.offers, c.failed, false]);
      assert.equal(button(el, "Older deliveries").getAttribute("aria-busy"), null);
    });
  }
});

test("its deliveries link their commits for those who may read them", async (t) => {
  for (const c of [{ name: "a reader of the code", at: links, href: root + "/commit/" + sha }, { name: "anyone else", at: { ...links, commit: null }, href: undefined }]) {
    await t.test(c.name, async () => {
      answer([production]);
      const { el } = await shown("production", ["org.read"], c.at);
      const line = el.querySelector(".history-step-line");
      assert.ok(line.textContent.startsWith("e41b6a2"));
      assert.equal(line.querySelector("a")?.href, c.href);
    });
  }
});
