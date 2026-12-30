// Tests of an organization's Activity (pages/org/activity.js): what happened, by day, with the icon of what it was and the
// links it holds, what keeps some of it, and what it reads on and follows. Its words are activitysentences.test.js's. Run
// with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, app, asked, change, settled, statuses } from "./support/shell.js";

const { h } = await import("../public/assets/lib/dom.js");
const { setConfig, setMe } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/org/activity.js");

const now = new Date(2026, 11, 30, 15);
mock.timers.enable({ apis: ["Date"], now });
setConfig({ restURL: "" });
setMe({ id: "noa", username: "noa", displayName: "Noa Levi" });
const org = { id: "o1", slug: "acme", name: "Acme" }, noa = { id: "noa", username: "noa", displayName: "Noa Levi", kind: "user" }, reviewer = { id: "reviewer", username: "reviewer", displayName: "Reviewer", kind: "agent" };
const staging = { id: "staging", displayName: "staging", kind: "target" }, mirror = { id: "m1", displayName: "github.com/acme/web", kind: "mirror" }, gone = { id: "gone", displayName: "", kind: "" };
const sha = "4be1c2a" + "0".repeat(33), zeros = "0".repeat(40), path = "/orgs/acme/activity";

// did is what actor did in repository web on a day of December at hours, and moves the refs of a push.
let eventCount = 0;
const did = (kind, actor, day, hours, more) => ({ id: "e" + ++eventCount, at: new Date(2026, 11, day, hours).toISOString(), kind, actor, repository: "web", ...more });
const moves = (name, newSHA = sha) => ({ refs: [{ name, oldSHA: zeros, newSHA }] });
const delivery = (state, more) => ({ sha, delivery: { number: 3, kind: "deliver", state, environmentBranch: "main", ...more } });

// links are the next page that the answer at each path names, by its cursor; the page there is at the path and its cursor.
const links = {}, fetchPath = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const { pathname, searchParams } = new URL(url, location.href), cursor = searchParams.get("cursor");
  const answer = await fetchPath(cursor ? pathname + "/" + cursor : url, options), next = links[pathname.replace(/^\/v1/, "") + (cursor ? "/" + cursor : "")];
  return { ...answer, headers: { get: (name) => (name === "Link" ? next && `<${pathname}?cursor=${next}>; rel="next"` : answer.headers.get(name)) } };
};

let main;
beforeEach(() => {
  for (const kept of [answers, statuses, links]) for (const key of Object.keys(kept)) delete kept[key];
  asked.length = 0;
  answers[path] = { activity: [did("merged", noa, 30, 14, { mergedHeads: [{ branch: "keys", sha }], app: { id: "a1", name: "Claude Code" } }), did("reviewed", reviewer, 30, 13, { reviewState: "approved", branch: "keys", sha }), did("pushed", noa, 29, 18, { commits: 2, ...moves("refs/heads/fix/copy") })] };
  main = h("main", { class: "page" });
  app.replaceChildren(main);
});
const drawActivity = () => show({ org, main });
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
const isShown = (el) => !el || (!el.hidden && isShown(el.parentElement));
const textsOf = (selector) => main.querySelectorAll(selector).filter(isShown).map(wordsOf);
const press = (words) => main.querySelectorAll("button").find((button) => wordsOf(button) === words).click();
const type = (words) => { const field = main.querySelector("input"); field.value = words; field.dispatchEvent(new Event("input", { bubbles: true })); };

test("what happened, by day: who did what, through which app, where, and the ways to it", async () => {
  await drawActivity();
  assert.equal(textsOf("h1")[0], "One branch merged today.");
  assert.deepEqual(textsOf("h2"), ["Today", "Yesterday"]);
  assert.deepEqual(textsOf(".event-words"), ["Noa Levi via Claude Code merged keys", "Reviewer approved keys at 4be1c2a", "Noa Levi pushed 2 commits to fix/copy"]);
  assert.deepEqual(textsOf(".event-aside"), ["web", "web", "web"]);
  assert.deepEqual(main.querySelectorAll(".event a").map((a) => a.getAttribute("href")).filter((href) => !href.startsWith("/@")),
    ["/acme/web/branches/keys", "/acme/web", "/acme/web/branches/keys", "/acme/web/commit/" + sha, "/acme/web", "/acme/web/branches/fix/copy", "/acme/web"]);
  assert.deepEqual(textsOf(".feed-count"), ["3 events"]);
  assert.deepEqual(asked, [path]);
});

const looks = [
  { name: "a merge", event: did("merged", noa, 30, 9, { mergedHeads: [{ branch: "keys", sha }] }), want: ["merged", "git-merge"] },
  { name: "an approval", event: did("reviewed", noa, 30, 9, { reviewState: "approved", sha }), want: ["success", "check"] },
  { name: "a review that asks for changes", event: did("reviewed", noa, 30, 9, { reviewState: "changes_requested", sha }), want: ["warning", "x"] },
  { name: "a review with comments alone", event: did("reviewed", noa, 30, 9, { reviewState: "neutral", sha }), want: ["neutral", "message-square"] },
  { name: "a delivery", event: did("delivered", staging, 30, 9, delivery("succeeded")), want: ["success", "rocket"] },
  { name: "a teardown", event: did("delivered", staging, 30, 9, delivery("succeeded", { kind: "teardown" })), want: ["neutral", "archive"] },
  { name: "a delivery that failed", event: did("delivered", staging, 30, 9, delivery("failed")), want: ["danger", "circle-x"] },
  { name: "a push of commits", event: did("pushed", noa, 30, 9, moves("refs/heads/keys")), want: ["neutral", "git-commit-horizontal"] },
  { name: "a push of a tag", event: did("pushed", noa, 30, 9, moves("refs/tags/v1")), want: ["neutral", "tag"] },
  { name: "a push that archives", event: did("pushed", noa, 30, 9, moves("refs/heads/keys", zeros)), want: ["neutral", "archive"] },
  { name: "a push that restores", event: did("pushed", noa, 30, 9, { restoredBranchID: "b1", ...moves("refs/heads/keys") }), want: ["neutral", "archive-restore"] },
  { name: "what a mirror put back", event: did("mirror_drifted", mirror, 30, 9, { mirror: { driftedRefCount: 1, syncResult: "synced" } }), want: ["neutral", "refresh-cw"] },
  { name: "what a mirror couldn't put back", event: did("mirror_drifted", mirror, 30, 9, { mirror: { driftedRefCount: 1, syncResult: "failed" } }), want: ["warning", "refresh-cw"] },
  { name: "a mirror that stopped", event: did("mirror_failed", mirror, 30, 9, { mirror: { reason: "the remote refused it" } }), want: ["danger", "refresh-cw"] },
  { name: "a branch deleted for good", event: did("branch_deleted", noa, 30, 9, { branch: "keys", sha }), want: ["neutral", "trash-2"] },
  { name: "a new repository", event: did("created", noa, 30, 9), want: ["neutral", "folder-git-2"] },
];
test("each kind of event has an icon and a colour of its own", async (t) => {
  const { statusDisc } = await import("../public/assets/lib/ui/status.js");
  for (const { name, event, want: [tone, glyph] } of looks) {
    await t.test(name, async () => {
      answers[path] = { activity: [event] };
      await drawActivity();
      assert.equal(main.querySelector(".event .status-disc").outerHTML, statusDisc(tone, glyph, { size: 28 }).outerHTML);
    });
  }
});

test("a mirror says why it stopped, and who is gone since has no page", async () => {
  answers[path] = { activity: [did("mirror_failed", mirror, 30, 9, { mirror: { reason: "the remote refused it" } }), did("branch_deleted", gone, 30, 8, { branch: "old", sha })] };
  await drawActivity();
  assert.deepEqual(textsOf(".hero-rest-waits"), ["One mirror stopped."]);
  assert.deepEqual(textsOf(".event-words"), ["github.com/acme/web stopped mirroringThe remote refused it.", "Someone since gone deleted old for good"]);
  assert.deepEqual(main.querySelectorAll(".event a").map(wordsOf), ["web", "web"]);
});

test("the choice and the field keep some of it, and an empty day goes with its events", async () => {
  await drawActivity();
  press("Pushes");
  assert.deepEqual([textsOf("h2"), textsOf(".event-name"), textsOf(".feed-count"), textsOf(".feed-nothing")], [["Yesterday"], ["Noa Levi"], ["1 of 3 events"], []]);
  type("KEYS");
  assert.deepEqual([textsOf("h2"), textsOf(".feed-count"), textsOf(".feed-nothing")], [[], ["0 of 3 events"], ["No event matches."]]);
  press("All");
  assert.deepEqual(textsOf(".event-words"), ["Noa Levi via Claude Code merged keys", "Reviewer approved keys at 4be1c2a"]);
  type("claude code");
  assert.deepEqual(textsOf(".event-words"), ["Noa Levi via Claude Code merged keys"]);
  type("");
  assert.deepEqual(textsOf(".feed-count"), ["3 events"]);
});

test("Show more reads on, and says why it can't", async () => {
  links[path] = "2";
  await drawActivity();
  statuses[path + "/2"] = 500;
  press("Show more");
  await settled();
  await settled();
  assert.deepEqual([textsOf(".event").length, textsOf(".failure, .notice").length], [3, 1]);
  delete statuses[path + "/2"];
  answers[path + "/2"] = { activity: [did("created", noa, 1, 9)] };
  press("Show more");
  await settled();
  await settled();
  assert.deepEqual([textsOf("h2"), textsOf(".feed-count"), textsOf("button").includes("Show more")], [["Today", "Yesterday", "Dec 1"], ["4 events"], false]);
});

test("what happens while it shows arrives by itself, under what the viewer chose", async (t) => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date", "setTimeout"], now });
  t.after(() => { mock.timers.reset(); mock.timers.enable({ apis: ["Date"], now }); });
  const done = async (millis = 0) => { mock.timers.tick(millis); for (let i = 0; i < 200; i++) await Promise.resolve(); };
  drawActivity();
  await done();
  await done();
  press("Merges");
  answers[path] = { activity: [did("merged", noa, 30, 14, { mergedHeads: [{ branch: "late", sha }] }), ...answers[path].activity] };
  assert.ok(change(path));
  await done();
  await done(250);
  assert.deepEqual([textsOf("h1"), textsOf(".event-words")], [["Two branches merged today."], ["Noa Levi merged late", "Noa Levi via Claude Code merged keys"]]);
  assert.deepEqual(textsOf('.segment[aria-pressed="true"]'), ["Merges"]);
});

test("an organization where nothing happened has nothing to filter", async () => {
  answers[path] = { activity: [] };
  await drawActivity();
  assert.deepEqual([textsOf("h1"), main.querySelectorAll("input, button, .event").length], [["Nothing has happened yet. Pushes, reviews, merges and deliveries show here, day by day."], 0]);
});
