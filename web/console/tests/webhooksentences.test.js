// Tests of what the settings say of a webhook (lib/sentences/webhooks.js): what it hears, how its calls go, and what it was
// sent. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import "./support/shell.js";
import { answered, callStanding, deliveryLine, deliveryStanding, deliveryTitle, hearsWords, kinds, webhookLine } from "../public/assets/lib/sentences/webhooks.js";
import { clock } from "../public/assets/lib/format.js";

// It is noon on December 30, 2026, wherever the test runs, and at answers a moment so many minutes from it.
mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 30, 12) });
const at = (minutes) => new Date(Date.now() + minutes * 60000).toISOString(), day = 24 * 60;
const every = kinds.map(({ kind }) => kind);
const webhook = (more) => ({ events: ["push"], branches: [], issues: [], headerNames: [], bodyFormat: "event", ...more });

test("a webhook says what it hears", async (t) => {
  const cases = [
    { name: "everything", events: every, want: "Everything" },
    { name: "everything, about a branch", events: every, branches: ["live-3"], want: "Everything, about live-3 alone" },
    { name: "one kind", events: ["push"], want: "Pushes" },
    { name: "some, in the order of the form", events: ["delivery.ended", "branch.merged", "issue.changed"], want: "Merges, issues and deliveries" },
    { name: "a branch's status", events: ["branch.status_changed", "auto_merge.changed"], want: "Branches’ status and auto-merge" },
    { name: "what can't start alone", events: ["run.stalled", "delivery.stalled", "task.stalled"], want: "Jobs, deliveries and tasks that can’t start" },
    { name: "what ends, and what can't start", events: ["run.ended", "delivery.ended", "delivery.stalled"], want: "Jobs and deliveries, plus deliveries that can’t start" },
    { name: "a kind that the Console doesn't know yet", events: ["branch.renamed", "push"], want: "Pushes and branch.renamed" },
    { name: "everything, and a kind that the Console doesn't know yet", events: [...every, "branch.renamed"], want: "Everything, plus branch.renamed" },
    { name: "branches and issues that it is about", events: ["review.submitted", "message.posted"], branches: ["live-3", "release/2.4"], issues: [12], want: "Reviews and messages, about live-3, release/2.4 and ACME-12 alone" },
    { name: "issues of an organization without a key", events: ["issue.changed"], issues: [12, 31], issueKey: "", want: "Issues, about #12 and #31 alone" },
  ];
  for (const { name, want, issueKey = "ACME", ...more } of cases) await t.test(name, () => assert.equal(hearsWords(webhook(more), issueKey), want));
});

test("a webhook says how its last call went, and how it is told", async (t) => {
  const refused = { statusCode: 503, reason: "the receiver answered 503 Service Unavailable" };
  const [delivering, failing, trying] = [["success", "circle-check", "Delivering"], ["danger", "circle-x", "Failing"], ["warning", "refresh-cw", "Trying again"]];
  const cases = [
    { name: "never called", webhook: {}, want: "Pushes", standing: null },
    { name: "answered today", webhook: { lastDelivery: { state: "delivered", attemptedAt: at(-10), statusCode: 200 } }, want: "Pushes · last called at " + clock(at(-10)), standing: delivering },
    { name: "answered yesterday", webhook: { lastDelivery: { state: "delivered", attemptedAt: at(-day), statusCode: 200 } }, want: "Pushes · last called yesterday", standing: delivering },
    { name: "answered before", webhook: { lastDelivery: { state: "delivered", attemptedAt: at(-18 * day), statusCode: 200 } }, want: "Pushes · last called on Dec 12", standing: delivering },
    { name: "failed, since an earlier event", webhook: { lastDelivery: { state: "failed", attemptedAt: at(-5), ...refused }, failingSince: at(-day) }, want: "Pushes · failing since yesterday, with 503 Service Unavailable", standing: failing },
    { name: "failed, with no answer", webhook: { lastDelivery: { state: "failed", attemptedAt: at(-5), reason: "dial tcp: i/o timeout" } }, want: "Pushes · failing since " + clock(at(-5)) + ", with no answer", standing: failing },
    { name: "tried again later today", webhook: { lastDelivery: { state: "pending", attemptedAt: at(-20), dueAt: at(10) } }, want: "Pushes · no answer at " + clock(at(-20)) + ", tries again at " + clock(at(10)), standing: trying },
    { name: "tried again tomorrow", webhook: { lastDelivery: { state: "pending", attemptedAt: at(-20), dueAt: at(13 * 60), ...refused } },
      want: "Pushes · 503 Service Unavailable at " + clock(at(-20)) + ", tries again at " + clock(at(13 * 60)) + " tomorrow", standing: trying },
    { name: "tried again any moment", webhook: { lastDelivery: { state: "pending", attemptedAt: at(-20), dueAt: at(-1) } }, want: "Pushes · no answer at " + clock(at(-20)) + ", tries again now", standing: trying },
    { name: "as text, with a header", webhook: { bodyFormat: "text", headerNames: ["Authorization"] }, want: "Pushes · as text · with the header Authorization", standing: null },
    { name: "with two headers", webhook: { headerNames: ["Authorization", "X-Team"] }, want: "Pushes · with the headers Authorization and X-Team", standing: null },
  ];
  for (const { name, webhook: more, want, standing } of cases) await t.test(name, () => assert.deepEqual([webhookLine(webhook(more), "ACME"), callStanding(webhook(more))], [want, standing]));
});

test("a delivery says what it is of, and how its tries went", async (t) => {
  const reason = "the receiver answered 503 Service Unavailable";
  const cases = [
    { name: "delivered at once", delivery: { state: "delivered", attemptCount: 1, statusCode: 200 }, want: "200 OK on the first try", standing: "Delivered" },
    { name: "delivered on a later try", delivery: { state: "delivered", attemptCount: 12, statusCode: 204 }, want: "204 No Content on try 12", standing: "Delivered" },
    { name: "given up after a day", delivery: { state: "failed", attemptCount: 9, statusCode: 503, reason }, want: "Gave up after a day: the ninth try got 503 Service Unavailable", standing: "Failed" },
    { name: "given up after one try", delivery: { state: "failed", attemptCount: 1, statusCode: 503, reason }, want: "Gave up: the first try got 503 Service Unavailable", standing: "Failed" },
    { name: "failed for a reason of its own", delivery: { state: "failed", attemptCount: 1, reason: "the receiver's address is not allowed" }, want: "The receiver's address is not allowed", standing: "Failed" },
    { name: "failed without a reason", delivery: { state: "failed", attemptCount: 0 }, want: "Gave up", standing: "Failed" },
    { name: "not tried yet", delivery: { state: "pending", attemptCount: 0, dueAt: at(0) }, want: "Not tried yet", standing: "Waiting" },
    { name: "tried again", delivery: { state: "pending", attemptCount: 3, statusCode: 503, reason, dueAt: at(30) }, want: "The third try got 503 Service Unavailable. Tries again at " + clock(at(30)), standing: "Trying again" },
    { name: "tried again after no answer", delivery: { state: "pending", attemptCount: 1, reason: "dial tcp: i/o timeout", dueAt: at(1) }, want: "The first try got no answer (dial tcp: i/o timeout). Tries again at " + clock(at(1)), standing: "Trying again" },
  ];
  for (const { name, delivery, want, standing } of cases) await t.test(name, () => assert.deepEqual([deliveryLine(delivery), deliveryStanding(delivery)[2]], [want, standing]));
  const titles = [["delivery.ended", at(-2), "A delivery ended, 2 minutes ago"], ["task.stalled", at(-day), "A task couldn’t start, yesterday"], ["branch.renamed", at(0), "branch.renamed, just now"]];
  for (const [eventKind, queuedAt, want] of titles) await t.test(want, () => assert.equal(deliveryTitle({ eventKind, queuedAt }), want));
});

test("what a receiver answered is its status line, or that nothing answered", async (t) => {
  const cases = [
    { name: "a status line that the reason holds", delivery: { statusCode: 503, reason: "the receiver answered 503 Service Unavailable" }, want: "503 Service Unavailable" },
    { name: "a known code alone gets its words", delivery: { statusCode: 200 }, want: "200 OK" },
    { name: "an unknown code alone stays a code", delivery: { statusCode: 418 }, want: "418" },
    { name: "nothing answered, with why", delivery: { reason: "dial tcp: i/o timeout" }, want: "no answer (dial tcp: i/o timeout)" },
    { name: "nothing answered", delivery: {}, want: "no answer" },
  ];
  for (const { name, delivery, want } of cases) await t.test(name, () => assert.equal(answered(delivery), want));
});
