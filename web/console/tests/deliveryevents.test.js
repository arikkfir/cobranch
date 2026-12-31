// Tests of what happened to a delivery, as a line of its activity (lib/deliveryevents.js) and in the words of
// lib/sentences/deliveryevents.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";

const { eventLine } = await import("../public/assets/lib/deliveryevents.js");
const { eventMark, eventParts } = await import("../public/assets/lib/sentences/deliveryevents.js");

const dana = { id: "u1", displayName: "Dana" }, target = { id: "e1", displayName: "production" };
const sha = "e41b6a2".padEnd(40, "0"), start = Date.parse("2026-12-18T10:00:00Z"), at = (secondCount) => new Date(start + secondCount * 1000).toISOString();
// The delivery was asked for at second 0 and started at second 72.
const delivery = (more) => ({ number: 18, environmentID: "e1", kind: "deliver", trigger: "push", sha, queuedAt: at(0), startedAt: at(72), ...more });
const rootOf = (name, state, ...dependsOn) => ({ name, kind: "kubernetes", state, dependsOn, ...(state === "skipped" ? {} : { startedAt: at(72) }) });
const facts = ({ d, ...more } = {}) => ({ d: delivery(d), environment: "Production", isLatest: true, mergedBranch: null, previousNumber: null, roots: [], ...more });
const entry = (kind, secondCount, more, actor = target) => ({ at: at(secondCount), actor, event: { kind: "delivery." + kind, ...more } });
const queued = (actor) => entry("queued", 0, {}, actor), ended = (state, more) => entry("ended", 232, { delivery: { kind: "deliver", state, ...more } });
const rootEnded = (name, state, more) => entry("root_ended", 160, { root: { name, state, startedAt: at(72), ...more } });
// said is what e says: a root's name between backticks, and what leads it between asterisks.
const said = (e, about) => eventParts(e, about).map((part) => (part.root ? "`" + part.root + "`" : part.strong ? "*" + part.strong + "*" : part.branch ? "#" + part.branch.number : part.delivery ? "delivery " + part.delivery
  : part.principal?.displayName ?? part.sha?.slice(0, 7) ?? part.tag ?? part.environment ?? part)).join("");

test("each event says what happened, in a sentence", async (t) => {
  const by = (trigger, more) => facts({ d: { trigger, startedBy: dana, ...more } });
  const chain = [rootOf("images", "succeeded"), rootOf("infra", "failed", "images"), rootOf("platform", "skipped", "infra"), rootOf("docs", "skipped", "platform"), rootOf("site", "skipped", "images")];
  const cases = [
    { name: "a merge asked for it", e: queued(), about: facts({ mergedBranch: { number: 41 } }), want: "#41 merged as e41b6a2, which asked for it" },
    { name: "a push asked for it", e: queued(), want: "e41b6a2 was pushed, which asked for it" },
    { name: "someone's push asked for it", e: queued(dana), about: by("push"), want: "Dana pushed e41b6a2, which asked for it" },
    { name: "a tag asked for it", e: queued(), about: facts({ d: { tag: "v1.2" } }), want: "Tag v1.2 was pushed, which asked for it" },
    { name: "someone's tag asked for it", e: queued(dana), about: by("push", { tag: "v1.2" }), want: "Dana pushed tag v1.2, which asked for it" },
    { name: "a push whose commit is unknown", e: queued(), about: facts({ d: { sha: undefined } }), want: "A push asked for it" },
    { name: "someone asked for it again", e: queued(dana), about: by("redeliver"), want: "Dana asked to deliver e41b6a2 again" },
    { name: "someone gone since asked for it again", e: queued(null), about: facts({ d: { trigger: "redeliver" } }), want: "Someone since gone asked to deliver e41b6a2 again" },
    { name: "someone resumed its environment", e: queued(dana), about: by("resume"), want: "Dana resumed the environment, which asked for it" },
    { name: "drift asked for it", e: queued(), about: facts({ d: { trigger: "drift" } }), want: "Cobranch saw the environment drift, and asked for it" },
    { name: "a retry", e: queued(), about: facts({ d: { trigger: "retry" } }), want: "Cobranch asked for it, to try e41b6a2 again" },
    { name: "what its environment follows is gone", e: queued(), about: facts({ d: { trigger: "schedule" } }), want: "Cobranch asked for it, since what the environment follows is gone" },
    { name: "a trigger this Console doesn't know", e: queued(), about: facts({ d: { trigger: "moon" } }), want: "It was asked for" },
    { name: "approved", e: entry("approved", 60, {}, dana), want: "Dana let it start" },
    { name: "started at once", e: entry("started", 0), want: "*It started*" },
    { name: "started after a wait", e: entry("started", 72), want: "*It started* after 1 min 12 s" },
    { name: "started behind another", e: entry("started", 72), about: facts({ previousNumber: 17 }), want: "*It started* after 1 min 12 s behind delivery 17" },
    { name: "a root finished", e: rootEnded("images", "succeeded"), want: "`images` was delivered in 1 min 28 s" },
    { name: "a root of a dry run", e: rootEnded("images", "succeeded"), about: facts({ d: { dryRun: true } }), want: "`images` was compared in 1 min 28 s" },
    { name: "a root of a teardown", e: rootEnded("images", "succeeded"), about: facts({ d: { kind: "teardown" } }), want: "`images` was taken down in 1 min 28 s" },
    { name: "a root of a resync", e: rootEnded("images", "succeeded"), about: facts({ d: { kind: "resync" } }), want: "`images` was put back in 1 min 28 s" },
    { name: "a root that the commit dropped", e: rootEnded("old", "succeeded", { startedAt: undefined }), about: facts({ roots: [{ ...rootOf("old", "succeeded"), startedAt: undefined }] }), want: "`old` was dropped by this commit" },
    { name: "all of a target without roots", e: rootEnded("*", "succeeded"), want: "All of it was delivered in 1 min 28 s" },
    { name: "a root failed", e: rootEnded("infra", "failed"), want: "`infra` failed" },
    { name: "a root failed and kept others back", e: rootEnded("infra", "failed"), about: facts({ roots: chain }), want: "`infra` failed, so `platform` and `docs` didn\u2019t run" },
    { name: "a root failed and kept many back", e: rootEnded("a", "failed"), about: facts({ roots: ["b", "c", "d", "e"].map((name) => rootOf(name, "skipped", "a")) }), want: "`a` failed, so `b`, `c` and two more didn\u2019t run" },
    { name: "a root skipped, from before those had no line", e: rootEnded("docs", "skipped"), want: "`docs` didn\u2019t run" },
    { name: "delivered", e: ended("succeeded"), want: "*It put *e41b6a2* live* in 2 min 40 s" },
    { name: "failed", e: ended("failed"), want: "*It failed* after 2 min 40 s" },
    { name: "cancelled", e: ended("cancelled"), want: "*It was cancelled* after 2 min 40 s" },
    { name: "cancelled before it started", e: ended("cancelled"), about: facts({ d: { startedAt: undefined } }), want: "*It was cancelled* before it started" },
    { name: "a dry run ended", e: ended("succeeded", { dryRun: true }), want: "*It changed nothing*, as a dry run in 2 min 40 s" },
    { name: "a teardown ended", e: ended("succeeded", { kind: "teardown" }), want: "*It took its environment down* in 2 min 40 s" },
    { name: "a resync ended", e: ended("succeeded", { kind: "resync" }), want: "*It put back what had drifted* in 2 min 40 s" },
    { name: "a retry that is past", e: entry("retry_due", 240, { retryAt: at(480) }), want: "Production was to try again after 4 minutes" },
    { name: "a kind this Console doesn't know", e: entry("sang", 1), want: "delivery.sang" },
  ];
  for (const { name, e, about = facts(), want } of cases) await t.test(name, () => assert.equal(said(e, about), want));
});

test("a retry to come says in how long, while its environment had no other delivery", () => {
  const e = { ...entry("retry_due", 0), at: new Date().toISOString() };
  e.event.retryAt = new Date(Date.now() + 239000).toISOString();
  assert.equal(said(e, facts()), "Production tries again in 4 minutes");
  assert.equal(said(e, facts({ isLatest: false })), "Production was to try again after 4 minutes");
});

test("each event has its icon, in red where something failed and in green where it was done", async (t) => {
  const asked = (d) => facts({ d });
  const cases = [
    { name: "a merge", e: queued(), about: facts({ mergedBranch: { number: 41 } }), want: { glyph: "git-merge" } },
    { name: "a push", e: queued(), want: { glyph: "git-commit-horizontal" } },
    { name: "a tag", e: queued(), about: asked({ tag: "v1" }), want: { glyph: "tag" } },
    { name: "a drift", e: queued(), about: asked({ trigger: "drift" }), want: { glyph: "activity" } },
    { name: "asked for again", e: queued(), about: asked({ trigger: "redeliver" }), want: { glyph: "refresh-cw" } },
    { name: "approved", e: entry("approved", 1), want: { glyph: "check" } },
    { name: "started", e: entry("started", 1), want: { glyph: "play" } },
    { name: "a root done", e: rootEnded("app", "succeeded"), want: { glyph: "check", tone: "success" } },
    { name: "a root failed", e: rootEnded("app", "failed"), want: { glyph: "circle-x", tone: "danger" } },
    { name: "a root skipped", e: rootEnded("app", "skipped"), want: { glyph: "minus" } },
    { name: "failed", e: ended("failed"), want: { glyph: "circle-x", tone: "danger" } },
    { name: "cancelled", e: ended("cancelled"), want: { glyph: "ban" } },
    { name: "a retry", e: entry("retry_due", 1), want: { glyph: "history" } },
    { name: "a kind this Console doesn't know", e: entry("sang", 1), want: { glyph: "activity" } },
  ];
  for (const { name, e, about = facts(), want } of cases) await t.test(name, () => assert.deepEqual(eventMark(e, about), want));
});

test("a line links what it names to its page, and says when", () => {
  const places = { commit: (id) => "/commit/" + id, branchPage: (name) => "/branches/" + name, archived: (id) => "/archived/" + id, delivery: (id, number) => "/environments/" + id + "/" + number, environment: (id) => "/environments/" + id };
  const linksOf = (e, about, at = places) => [...eventLine(at, e, about).querySelectorAll("a")].map((a) => a.textContent + " " + a.getAttribute("href"));
  assert.deepEqual(linksOf(queued(), facts({ mergedBranch: { id: "b1", number: 41, name: "keys" } })), ["#41 /branches/keys", "e41b6a2 /commit/" + sha]);
  assert.deepEqual(linksOf(queued(), facts({ mergedBranch: { id: "b1", number: 41, name: "keys", archived: true } })), ["#41 /archived/b1", "e41b6a2 /commit/" + sha]);
  assert.deepEqual(linksOf(queued(), facts(), { ...places, commit: undefined }), [], "a commit without a page is no link");
  assert.deepEqual(linksOf(entry("started", 72), facts({ previousNumber: 17 })), ["delivery 17 /environments/e1/17"]);
  assert.deepEqual(linksOf(entry("retry_due", 1, { retryAt: at(60) }), facts()), ["Production /environments/e1"]);
  assert.equal(eventLine(places, entry("started", 72), facts()).querySelector("time").getAttribute("datetime"), at(72));
});
