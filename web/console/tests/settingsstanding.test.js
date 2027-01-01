// Tests of what an organization's settings, and a repository's, open with (lib/sentences/settings.js): who or what it is, what
// in its parts waits for the viewer, the most pressing first, and each part's own line. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { organizationSettings, repositorySettings } from "../public/assets/lib/sentences/settings.js";

const acme = { name: "Acme", visibility: "private" };
// quiet is the summary of an organization of one person with nothing in it, as whoever may open every part reads it.
const quiet = { members: { memberCount: 1, invitationCount: 0, joinRequestCount: 0 }, roles: { roleCount: 4, ownRoleCount: 0 }, apiKeys: { apiKeyCount: 0, unusedAPIKeyCount: 0 }, connectedApps: { appCount: 0 },
  secrets: { secretCount: 0 }, webhooks: { webhookCount: 0, failingWebhookCount: 0 }, usage: {}, agents: { agentCount: 0 }, reviewers: { reviewerCount: 0, requiredReviewerCount: 0 }, publication: {},
  models: { providerCount: 0, brokenProviderCount: 0, usedModelCount: 0 } };
const members = (memberCount, invitationCount = 0, joinRequestCount = 0) => ({ members: { memberCount, invitationCount, joinRequestCount } });
const webhooks = (webhookCount, failingWebhookCount) => ({ webhooks: { webhookCount, failingWebhookCount } });
const keys = (apiKeyCount, unusedAPIKeyCount) => ({ apiKeys: { apiKeyCount, unusedAPIKeyCount } });
const near = (resource, amount, limit) => ({ usage: { nearestLimit: { resource, amount, limit } } });
const checked = (check) => ({ publication: { newestCheck: { state: "done", openFindingCount: 0, cleared: true, stale: false, truncated: false, ...check } } });
const models = (providerCount, brokenProviderCount, usedModelCount) => ({ models: { providerCount, brokenProviderCount, usedModelCount } });

test("the sentence says who the organization is, and the two most pressing things that wait", async (t) => {
  const calm = "Nothing here needs you.";
  const cases = [
    { name: "one person", summary: {}, want: ["Acme is 1 person.", calm] },
    { name: "people and an agent", summary: { ...members(6), agents: { agentCount: 1 } }, want: ["Acme is 6 people and 1 agent.", calm] },
    { name: "a webhook fails", summary: webhooks(2, 1), want: ["Acme is 1 person.", "One webhook fails."] },
    { name: "a provider lost its key", summary: models(2, 1, 3), want: ["Acme is 1 person.", "One model provider lost its key."] },
    { name: "near a limit of size", summary: near("gitData", 81, 100), want: ["Acme is 1 person.", "Its Git data is at 81%."] },
    { name: "near a limit of repositories", summary: near("repositories", 9, 10), want: ["Acme is 1 person.", "9 of 10 repositories are taken."] },
    { name: "at a limit of one repository", summary: near("repositories", 1, 1), want: ["Acme is 1 person.", "1 of 1 repository is taken."] },
    { name: "far from a limit", summary: near("repositories", 2, 10), want: ["Acme is 1 person.", calm] },
    { name: "someone asks to join", summary: members(2, 1, 1), want: ["Acme is 2 people.", "One person asks to join."] },
    { name: "a check failed", summary: checked({ state: "failed" }), want: ["Acme is 1 person.", "Its publication check failed."] },
    { name: "findings to decide", summary: checked({ openFindingCount: 2 }), want: ["Acme is 1 person.", "Two findings wait for a decision."] },
    { name: "a check that found too many findings, each it kept decided", summary: checked({ truncated: true, cleared: false }), want: ["Acme is 1 person.", "Its publication check found too many findings."] },
    { name: "a check that still runs, which waits for no one", summary: checked({ state: "running", openFindingCount: 2 }), want: ["Acme is 1 person.", calm] },
    { name: "keys never used", summary: keys(3, 2), want: ["Acme is 1 person.", "Two API keys were never used."] },
    { name: "only an invitation is out, which waits for someone else", summary: members(2, 3), want: ["Acme is 2 people.", calm] },
    { name: "two at most, the most pressing first", summary: { ...members(6, 0, 2), ...keys(3, 1), ...webhooks(3, 2), ...near("artifacts", 95, 100) },
      want: ["Acme is 6 people.", "Two webhooks fail, and its artifact storage is at 95%."] },
  ];
  for (const { name, summary, want } of cases) {
    await t.test(name, () => {
      const { now, rest, waits } = organizationSettings(acme, { ...quiet, ...summary }, () => true);
      assert.deepEqual([now, rest, waits], [...want, want[1] !== calm]);
    });
  }
});

test("each part says how it stands, and whether something in it waits", async (t) => {
  const cases = [
    { name: "General", part: "", want: "Acme · private" },
    { name: "one member", part: "members", want: "1 person" },
    { name: "members, one invited", part: "members", summary: members(6, 1), want: "6 people · 1 invited" },
    { name: "members, some asking to join", part: "members", summary: members(6, 1, 2), want: "6 people · 1 invited · 2 ask to join", waits: true },
    { name: "roles", part: "roles", want: "4 roles" }, { name: "roles, some its own", part: "roles", summary: { roles: { roleCount: 5, ownRoleCount: 1 } }, want: "5 roles, 1 of your own" },
    { name: "no API key", part: "api-keys", want: "None yet" }, { name: "an unused API key, which only the sentence tells", part: "api-keys", summary: keys(3, 1), want: "3 keys, 1 never used" },
    { name: "an app", part: "connected-apps", summary: { connectedApps: { appCount: 1 } }, want: "1 app" }, { name: "secrets", part: "secrets", summary: { secrets: { secretCount: 9 } }, want: "9 secrets" },
    { name: "webhooks, one failing", part: "webhooks", summary: webhooks(2, 1), want: "2 hooks, 1 failing", waits: true },
    { name: "no limit", part: "usage", want: "Without limits" }, { name: "a limit of repositories", part: "usage", summary: near("repositories", 1, 1), want: "1 of 1 repository", waits: true },
    { name: "a limit of size", part: "usage", summary: near("runArtifacts", 1, 3), want: "Storage of run artifacts at 33%" },
    { name: "agents", part: "agents", summary: { agents: { agentCount: 4 } }, want: "4 agents" },
    { name: "a reviewer none requires", part: "reviewers", summary: { reviewers: { reviewerCount: 1, requiredReviewerCount: 0 } }, want: "1 reviewer" },
    { name: "a required reviewer", part: "reviewers", summary: { reviewers: { reviewerCount: 1, requiredReviewerCount: 1 } }, want: "1 reviewer, required" },
    { name: "reviewers, one required", part: "reviewers", summary: { reviewers: { reviewerCount: 2, requiredReviewerCount: 1 } }, want: "2 reviewers, 1 required" },
    { name: "reviewers, all required", part: "reviewers", summary: { reviewers: { reviewerCount: 2, requiredReviewerCount: 2 } }, want: "2 reviewers, all required" },
    { name: "never checked", part: "publication", want: "Private · never checked" }, { name: "a check that runs", part: "publication", summary: checked({ state: "running" }), want: "Private · being checked" },
    { name: "a failed check", part: "publication", summary: checked({ state: "failed" }), want: "Private · its check failed", waits: true },
    { name: "a clean check", part: "publication", summary: checked({}), want: "Private · clean" }, { name: "a finding", part: "publication", summary: checked({ openFindingCount: 1, cleared: false }), want: "Private · 1 finding to decide", waits: true },
    { name: "too many findings", part: "publication", summary: checked({ truncated: true, openFindingCount: 9, cleared: false }), want: "Private · too many findings", waits: true },
    { name: "too many findings, each it kept decided", part: "publication", summary: checked({ truncated: true, cleared: false }), want: "Private · too many findings", waits: true },
    { name: "a stale check", part: "publication", summary: checked({ stale: true, cleared: false }), want: "Private · changed since its check" },
    { name: "a check that couldn't read it all", part: "publication", summary: checked({ cleared: false }), want: "Private · read only in part" },
    { name: "no provider", part: "models", want: "None yet" }, { name: "a provider with its models", part: "models", summary: models(1, 0, 2), want: "1 provider · 2 models in use" },
    { name: "a provider without its key", part: "models", summary: models(2, 1, 1), want: "2 providers, 1 without a key · 1 model in use", waits: true },
  ];
  for (const { name, part, summary, want, waits = false } of cases) {
    await t.test(name, () => {
      const settings = organizationSettings(acme, { ...quiet, ...summary }, () => true);
      assert.deepEqual(settings.lines[part], { note: want, waits });
      assert.ok(settings.waits || !waits, "a part waits, and the sentence says that nothing does");
    });
  }
});

test("what the viewer may not read is left out, never said as none, nor said to wait for them when they can't mend it", () => {
  const { apiKeys, connectedApps, secrets, webhooks: hooks, publication, ...open } = quiet;
  const { now, rest, lines } = organizationSettings(acme, { ...open, members: { memberCount: 2 }, ...models(2, 1, 3) }, () => false);
  assert.deepEqual([now, rest, lines.members.note], ["Acme is 2 people.", "Nothing here needs you.", "2 people"]);
  assert.deepEqual(["api-keys", "connected-apps", "secrets", "webhooks", "publication"].map((part) => lines[part]), Array(5).fill(undefined));
});

test("without a summary, whether it couldn't be read or isn't here yet, the sentence says which, and each part but General has no line", () => {
  for (const [failed, rest] of [[true, "How they stand couldn’t be read."], [false, "How they stand is still being read."]]) {
    assert.deepEqual(organizationSettings(acme, null, () => true, failed), { now: "Acme, its settings.", rest, waits: false, lines: { "": { note: "Acme · private", waits: false } } });
  }
});

const web = { slug: "web", visibility: "private" };
// asks is what main asks for in a repository whose file names a check, and calm the summary of a repository of one person's
// with nothing in it, as whoever may open every part reads it.
const asks = { annotations: ["test"], linkedIssue: false, resolvedThreads: true };
const calm = { access: { memberCount: 1, agentCount: 0, apiKeyCount: 0 }, secrets: { secretCount: 0 }, mirrors: { mirrorCount: 0, failingMirrorCount: 0, waitingMirrorCount: 0 },
  webhooks: { webhookCount: 0, failingWebhookCount: 0 }, reviewers: { reviewerCount: 0, requiredReviewerCount: 0 }, labels: { labelCount: 0 }, publication: {} };
const mirrors = (mirrorCount, failingMirrorCount, waitingMirrorCount) => ({ mirrors: { mirrorCount, failingMirrorCount, waitingMirrorCount } });

test("a repository's sentence says who reads it, what main asks for, and the two most pressing things that wait", async (t) => {
  const cases = [
    { name: "nothing waits", want: "Nothing here needs you." },
    { name: "a mirror fails", summary: mirrors(2, 1, 0), want: "One mirror fails." },
    { name: "a mirror waits for its review", summary: mirrors(1, 0, 1), want: "One mirror waits for its review." },
    { name: "a webhook fails and a check failed", summary: { ...webhooks(2, 1), ...checked({ state: "failed" }) }, want: "One webhook fails, and its publication check failed." },
    { name: "two at most, the most pressing first", summary: { ...mirrors(4, 2, 2), ...webhooks(2, 1) }, want: "Two mirrors fail, and two mirrors wait for their review." },
    { name: "mirrors that only someone else can mend", summary: mirrors(2, 1, 1), permissions: ["repo.read"], want: "Nothing here needs you." },
  ];
  for (const { name, summary, permissions, want } of cases) {
    await t.test(name, () => {
      const { now, rest } = repositorySettings(web, { summary: { ...calm, ...summary }, requirements: asks }, (permission) => !permissions || permissions.includes(permission));
      assert.deepEqual([now, rest], ["web is private, and main asks for green checks.", want]);
    });
  }
  await t.test("a repository nobody pushed to yet, which has no main to say more", () =>
    assert.equal(repositorySettings(web, { summary: calm, requirements: null }, () => true).now, "web is private."));
});

test("each part of a repository's settings says how it stands, and whether something in it waits", async (t) => {
  const access = (memberCount, agentCount, apiKeyCount) => ({ access: { memberCount, agentCount, apiKeyCount } });
  const cases = [
    { name: "General", part: "", want: "Private · merges through the queue" },
    { name: "one person", part: "access", want: "1 person" }, { name: "people, an agent and keys", part: "access", summary: access(6, 1, 2), want: "6 people · 1 agent · 2 API keys" },
    { name: "no secret", part: "secrets", want: "None of its own" }, { name: "secrets", part: "secrets", summary: { secrets: { secretCount: 2 } }, want: "2 of its own" },
    { name: "no mirror", part: "mirrors", want: "None yet" }, { name: "a mirror", part: "mirrors", summary: mirrors(1, 0, 0), want: "1 mirror" },
    { name: "mirrors, one failing", part: "mirrors", summary: mirrors(3, 1, 0), want: "3 mirrors, 1 failing", waits: true }, { name: "a mirror to review", part: "mirrors", summary: mirrors(1, 0, 1), want: "1 mirror, 1 to review", waits: true },
    { name: "webhooks, one failing", part: "webhooks", summary: webhooks(2, 1), want: "2 of its own, 1 failing", waits: true }, { name: "no webhook", part: "webhooks", want: "None of its own" },
    { name: "a required reviewer", part: "reviewers", summary: { reviewers: { reviewerCount: 1, requiredReviewerCount: 1 } }, want: "1 reviewer, required" },
    { name: "no label", part: "labels", want: "None yet" }, { name: "labels", part: "labels", summary: { labels: { labelCount: 8 } }, want: "8 labels" },
    { name: "never checked", part: "publication", want: "Private · never checked" }, { name: "a finding", part: "publication", summary: checked({ openFindingCount: 1, cleared: false }), want: "Private · 1 finding to decide", waits: true },
  ];
  for (const { name, part, summary, want, waits = false } of cases) {
    await t.test(name, () => assert.deepEqual(repositorySettings(web, { summary: { ...calm, ...summary }, requirements: asks }, () => true).lines[part], { note: want, waits }));
  }
  await t.test("mirrors that only someone else can mend wait for no one here", () => {
    const { lines } = repositorySettings(web, { summary: { ...calm, ...mirrors(2, 1, 1) }, requirements: asks }, () => false);
    assert.deepEqual(lines.mirrors, { note: "2 mirrors, 1 failing, 1 to review", waits: false });
  });
  await t.test("what the viewer may not read has no line", () => {
    const { secrets, webhooks: hooks, labels, publication, ...open } = calm;
    const { lines } = repositorySettings(web, { summary: open, requirements: asks }, () => false);
    assert.deepEqual([lines.secrets, lines.webhooks, lines.labels, lines.publication], Array(4).fill(undefined));
  });
  await t.test("without a summary, no part but General has one", () => assert.deepEqual(repositorySettings(web, null, () => true, true),
    { now: "web, its settings.", rest: "How they stand couldn’t be read.", waits: false, lines: { "": { note: "Private · merges through the queue", waits: false } } }));
});
