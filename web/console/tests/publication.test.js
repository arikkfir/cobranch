// Tests of the publication report (lib/publication.js publicationReport), which Settings · Publication of an organization
// and of a repository shows: what it says of the newest check in each state, whether its button leads, what its rows say
// and take, and what a public repository's logs held since. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, asked } from "./support/shell.js";

const { setMe } = await import("../public/assets/lib/state.js");
const { publicationReport } = await import("../public/assets/lib/publication.js");
const { closeMenu } = await import("../public/assets/lib/menu.js");

const org = { slug: "acme", name: "Acme", issueKey: "ACME", visibility: "public" }, website = { slug: "website", visibility: "private" };
const at = { run: (number) => "/runs/" + number, commit: (sha) => "/commit/" + sha, blob: (sha, path) => "/blob/" + sha + "/" + path };
const now = new Date().toISOString();
const checks = { org: "/orgs/acme/publication-checks", repo: "/orgs/acme/repos/website/publication-checks" };
// done is a clean check of the repository, and ofOrg one of the organization's own content.
const done = { id: "c1", repositoryID: "r1", state: "done", createdByID: "me", createdAt: now, startedAt: now, finishedAt: now, sources: ["git", "repository"], fileCount: 1204, commitCount: 312, tagCount: 1, skippedFileCount: 2,
  runCount: 3, issueCount: 1, commentCount: 2, searchedSecretCount: 9, unsearchedSecretCount: 1, findingCount: 0, openFindingCount: 0, clean: true, cleared: true };
const ofOrg = { ...done, repositoryID: undefined, sources: ["organization"] };
const inFile = { id: "f1", kind: "pattern", rule: "npm-token", object: "file", path: ".npmrc", commitSHA: "9f3c2e1aa", line: 3, occurrenceCount: 1, version: 1 };
const inComment = { id: "f2", kind: "secret", secretName: "deploy-key", object: "comment", objectNumber: 38, field: "body", line: 1, occurrenceCount: 1, version: 4 };

setMe({ id: "me" });
beforeEach(() => {
  asked.length = 0;
  Object.assign(answers, { "/installation": { publicAccess: "allowed" }, "/orgs/acme/members": { members: [{ userID: "noa", displayName: "Noa Levi" }] }, "/orgs/acme/repos/website/mirrors": { mirrors: [] }, [checks.org]: { checks: [] }, [checks.repo]: { checks: [] } });
});

// report draws the report of the repository, or of the organization with ofOrganization, over check and findings.
async function report(check, findings = [], { ofOrganization = false, repo = website } = {}) {
  const path = ofOrganization ? checks.org : checks.repo;
  if (check) Object.assign(answers, { [path]: { checks: [check] }, [path + "/c1"]: { check, findings } });
  const { lists, elements } = await publicationReport(ofOrganization ? { org } : { org, repo }, { at, fail: (err) => { throw err; } });
  document.body.replaceChildren(...elements);
  const [card] = elements;
  return { lists: lists.map(([list]) => list), elements, card, says: card.querySelector(".status-sentence").textContent, tone: card.querySelector(".status-sentence").className.split("-").at(-1),
    buttons: card.querySelector(".settings-card-actions").children.map((button) => [button.textContent, button.classList.contains("button-primary")]),
    rows: card.querySelectorAll(".list-row").map((row) => [".list-row-name", ".list-row-meta", ".list-row-ends"].map((part) => row.querySelector(part)?.textContent ?? "")) };
}
const preview = ["Preview as a visitor", false];

test("the report says how the newest check stands, and leads with a new one while none vouches for the repository", async (t) => {
  const cases = [
    { name: "none yet", check: null, tone: "neutral", says: "No check yet. Start one to see what publishing this repository would make public. Adding a public mirror starts one too.", buttons: [["Start check", true]] },
    { name: "waiting", check: { ...done, state: "pending" }, tone: "info", says: "The check waits to start. Asked for just now, by you.", buttons: [] },
    { name: "scanning again after a failed attempt", check: { ...done, state: "scanning", createdByID: "noa", reason: "Git didn't answer." }, tone: "info",
      says: "Cobranch reads it now. Started just now, by Noa Levi. Its findings show once it ends. Its last attempt failed: Git didn't answer. It tries again.", buttons: [] },
    { name: "failed", check: { ...done, state: "failed", reason: "Git didn't answer.", createdByID: undefined }, tone: "danger", says: "The check failed just now. Git didn't answer.", buttons: [["Check again", true]] },
    { name: "too much found", check: { ...done, truncated: true, findingCount: 1000, openFindingCount: 1000, cleared: false }, tone: "danger",
      says: "Too many findings to be clean. Checked just now, by you. It recorded the first 1,000: take them out of what website would publish, then check again.", buttons: [["Check again", true]] },
    { name: "one finding", check: { ...done, findingCount: 1, openFindingCount: 1, cleared: false }, tone: "warning", says: "1 finding to decide. Checked just now, by you. Mark it fixed, or dismiss it.", buttons: [["Check again", false]] },
    { name: "some decided, and changed since", check: { ...done, findingCount: 3, openFindingCount: 2, cleared: false, stale: true }, tone: "warning",
      says: "2 findings to decide. Checked just now, by you. Mark each fixed, or dismiss it. 1 more is decided. What it read changed since.", buttons: [["Check again", false]] },
    { name: "changed since", check: { ...done, stale: true, cleared: false }, tone: "warning",
      says: "It changed since the check. Checked just now, by you. It was clean then, but no longer vouches for making website public: check again to read it as it is now. Public mirrors keep syncing meanwhile.", buttons: [["Check again", true]] },
    { name: "read in part", check: { ...done, cleared: false }, tone: "warning", says: "It was read only in part. Checked just now, by you. That check read less than website would publish: check again.", buttons: [["Check again", true]] },
    { name: "clean", check: done, tone: "success", says: "Clean. Checked just now, by you. It found nothing that looks like a secret.", buttons: [["Check again", false]] },
    { name: "each finding decided", check: { ...done, findingCount: 2 }, tone: "success", says: "Clean. Checked just now, by you. Each of its 2 findings is fixed or dismissed.", buttons: [["Check again", false]] },
  ];
  for (const { name, check, tone, says, buttons } of cases) {
    await t.test(name, async () => {
      const shown = await report(check);
      assert.deepEqual([shown.tone, shown.says, shown.buttons], [tone, says, [preview, ...buttons]]);
      if (!check || check.state !== "done") assert.deepEqual(shown.rows, []);
    });
  }
});

test("the report's rows are what the check found, what it read and what it looked for", async () => {
  const shown = await report({ ...done, findingCount: 2, openFindingCount: 1, cleared: false }, [inFile, { ...inComment, decision: "dismissed", decidedByID: "noa", decidedAt: now }]);
  assert.deepEqual(shown.rows, [["npm token", ".npmrc, line 3, brought in by 9f3c2e1 · Pattern npm-token", "Decide"], ["deploy-key", "\u00a0ACME-38, a comment in its chat, line 1 · A stored secret's value", "Dismissed"],
    ["Its history", "1,204 files, 312 commit messages and 1 annotated tag; 2 files skipped, binary or over 16 MiB", "1 to decide"], ["Everything else a visitor reads", "3 runs, 1 issue and 2 comments", "Clean"],
    ["What it looked for", "What credentials look like, and 9 stored secrets by value, as they are and encoded; 1 too short to search", ""]]);
  assert.deepEqual(shown.lists, [checks.repo + "?limit=1", "/orgs/acme/repos/website/mirrors", checks.repo + "/c1"]);
});

test("a check of the organization reads what it says of itself", async () => {
  const shown = await report(ofOrg, [], { ofOrganization: true });
  assert.deepEqual(shown.rows.map(([title, , ends]) => [title, ends]), [["What it says of itself", "Clean"], ["What it looked for", ""]]);
  assert.match(shown.card.querySelector(".settings-card-foot").textContent, /Each repository checks its own history/);
});

test("a check that found too much calls nothing clean", async () => {
  const shown = await report({ ...done, truncated: true, findingCount: 1000, openFindingCount: 1000, cleared: false }, [inFile]);
  assert.deepEqual(shown.rows.slice(1).map(([title, , ends]) => [title, ends]), [["Its history", "1 to decide"], ["Everything else a visitor reads", ""], ["What it looked for", ""]]);
});

test("a finding takes the decisions that it can, each at the version shown", async (t) => {
  const sent = [], { fetch } = globalThis;
  globalThis.fetch = (url, options) => {
    if (options.method !== "PATCH") return fetch(url, options);
    sent.push([new URL(url, location.href).pathname.replace(/^\/v1/, ""), options.headers["If-Match"], JSON.parse(options.body)]);
    return new Promise(() => {});
  };
  t.after(() => { globalThis.fetch = fetch; closeMenu(); });
  const { card } = await report({ ...done, findingCount: 2, openFindingCount: 1, cleared: false }, [inFile, { ...inComment, decision: "fixed", decidedAt: now }]);
  const [open, decided] = card.querySelectorAll(".list-row");
  const takes = (row) => { row.querySelector(".list-row-ends button").click(); return document.body.querySelectorAll(".menu-item"); };
  assert.deepEqual(takes(open).map((item) => item.textContent), ["Mark fixed", "Dismiss"]);
  document.body.querySelectorAll(".menu-item")[1].click();
  assert.deepEqual(takes(decided).map((item) => item.textContent), ["Reopen"]);
  document.body.querySelector(".menu-item").click();
  assert.deepEqual(sent, [[checks.repo + "/c1/findings/f1", '"1"', { decision: "dismissed" }], [checks.repo + "/c1/findings/f2", '"4"', { decision: null }]]);
});

test("the report names the public mirrors that wait for a clean check", async () => {
  const mirror = { state: "active", visibility: "public", publicationCleared: false, principalID: "m1", url: "https://me@github.com/acme/website" };
  answers["/orgs/acme/repos/website/mirrors"] = { mirrors: [mirror, { ...mirror, visibility: "private" }] };
  const { card } = await report({ ...done, findingCount: 1, openFindingCount: 1, cleared: false }, [inFile]);
  assert.equal(card.querySelector(".notice").textContent, "A public mirror waits for this checkgithub.com/acme/website syncs once every finding is fixed or dismissed.");
});

test("a public repository's report lists what its logs held, where it sits and why it was decided", async (t) => {
  const path = "/orgs/acme/repos/website/log-findings", inLog = { id: "l1", kind: "secret", secretName: "deploy-key", runNumber: 41, container: "test", line: 3, createdAt: now, version: 1 };
  const decided = { decidedByID: "noa", decidedAt: now };
  const place = "Run #41, the log of test, line 3 · just now · A stored secret's value";
  for (const { name, findings, rows, says } of [
    { name: "none", findings: [], rows: [], says: "Nothing found. No run's log has looked like it holds a secret since." },
    { name: "one that nobody decided", findings: [inLog], rows: [[place, "Decide", null]] },
    { name: "one that was fixed", findings: [{ ...inLog, ...decided, decision: "fixed", reason: "rotated on Monday" }], rows: [[place + " · Why: rotated on Monday", "Fixed", "Fixed by Noa Levi, just now"]] },
    { name: "one that was dismissed", findings: [{ ...inLog, ...decided, decision: "dismissed", reason: "a test's own key" }], rows: [[place + " · Why: a test's own key", "Dismissed", "Dismissed by Noa Levi, just now"]] },
  ]) {
    await t.test(name, async () => {
      answers[path] = { findings };
      const { elements: [, card], lists } = await report(done, [], { repo: { ...website, visibility: "public" } });
      assert.deepEqual(card.querySelectorAll(".list-row").map((row) => [row.querySelector(".list-row-meta").textContent, row.querySelector(".list-row-ends").textContent, row.querySelector(".status-word")?.title ?? null]), rows);
      if (rows.length) assert.equal(card.querySelector("a").getAttribute("href"), "/runs/41?step=test");
      assert.equal(card.querySelector(".status-sentence")?.textContent, says);
      assert.ok(lists.includes(path));
    });
  }
});
