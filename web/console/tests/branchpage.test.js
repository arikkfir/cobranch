// Tests of a branch's page (lib/branch.js and its parts): what each stop's part shows, which address opens it, what each
// viewer may do, and main's own page. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { api, approvals, check, isDrawnAgain, reviewOf, reviewer, settled } from "./support/review.js";
import { archivedFrom, archivedPageOf, branchPageOf, commitOf, dana, environmentOf, head, mainOf, member, merge, noa, readyBranch, runOf, since, stoppedAt, visitor } from "./support/branch.js";

const critic = { id: "a1", displayName: "Critic", username: "critic" };
const submitted = (person, state, fields) => ({ ...reviewOf(person, state), sha: head, reviewerKind: "user", byPerson: true, submittedAt: since, html: "", ...fields });

test("the stop that shows is the one that the address names, or the one the branch stands at", async (t) => {
  const blocked = stoppedAt("checks", { stops: { checks: { state: "failed" } }, checks: [check("ci/test", "failed")] });
  const merged = { status: "merged", ahead: 0, merge: { by: dana, at: since }, stops: { queue: { state: "done" }, live: { state: "running" } } };
  for (const [name, b, search, title, hash] of [["where it stands", blocked, "", "Checks"], ["at its push", stoppedAt("push"), "", "Push"], ["at its preview", stoppedAt("preview"), "", "Preview"], ["at review", stoppedAt("review"), "", "Review"], ["ready", readyBranch(), "", "Queue"],
    ["merged", stoppedAt("live", merged), "", "Live"], ["a stop's own address", blocked, "?tab=review", "Review"], ["the old tab Jobs", stoppedAt("review"), "?tab=jobs", "Checks"], ["the old tab Environment", blocked, "?tab=environment", "Preview"], ["what no stop is called", blocked, "?tab=nothing", "Checks"],
    ["an old link to its reviews", blocked, "", "Review", "#reviews"], ["a message's link", blocked, "", "Checks", "#message-m1"], ["main", mainOf(), "", "Checks"]]) await t.test(name, async () => {
    const page = await branchPageOf(b, { search, hash });
    assert.deepEqual([page.title(), page.failures], [title, []]);
    if (b.base) assert.deepEqual(page.page.querySelectorAll('[aria-current="true"], [aria-current="step"], [aria-current="page"]').map((el) => el.getAttribute("href")), ["/acme/web/branches/feature/x?tab=" + title.toLowerCase()]);
  });
});

test("the page drawn again as the branch moves on stays at the stop that it opened at", async () => {
  assert.equal((await branchPageOf(stoppedAt("review"))).title(), "Review");
  const later = await branchPageOf(readyBranch(), { again: true });
  assert.deepEqual([later.title(), later.says()], ["Review", "Ready to merge. It has everything that main asks for, at 9f3c2e1."]);
  assert.equal((await branchPageOf(readyBranch())).title(), "Queue");
});

test("no part follows more than three reads", async (t) => {
  const inLine = readyBranch({ autoMerge: { holder: dana, since, version: 1, queue: { position: 1, candidate: { number: 17, base: head, since } } }, stops: { queue: { state: "running", position: 1 } } });
  const answers = { "/merge-queue": { branches: [{ name: "feature/x" }], candidate: { number: 17, branch: "queue/17", queued: "feature/x", commit: merge, base: head, since, annotations: [] } }, "/branches/main": mainOf() };
  for (const [name, b, search, count] of [["Push", stoppedAt("push"), "", 1], ["Checks", stoppedAt("checks"), "", 2], ["Preview", stoppedAt("preview"), "", 2], ["Review", stoppedAt("review"), "", 1], ["Queue, tested", inLine, "", 3], ["Live", stoppedAt("review"), "?tab=live", 2], ["main", mainOf(), "", 3]]) await t.test(name, async () => {
    assert.equal((await branchPageOf(b, { search, answers })).followed.length, count);
  });
});

test("what each viewer may do with a branch", async (t) => {
  const itself = { autoMerge: { holder: dana, since, version: 4 } }, merged = { status: "merged", ahead: 0, merge: { by: dana, at: since }, stops: { queue: { state: "done" }, live: { state: "done" } } };
  const reader = { ...member, allowed: [], issuePermissions: [] }, admin = { ...member, allowed: [...member.allowed, "repo.bypass"] };
  const own = ["Edit the description", "Link to an issue", "Its history"], previews = { stops: { preview: { state: "done", environments: [{ name: "preview", url: "https://preview.test/" }] } } };
  for (const [name, b, viewer, tools, rows] of [
    ["a member", stoppedAt("review"), member, ["Merge when ready", "More"], [...own, "Archive it"]], ["one who may skip the queue", stoppedAt("review"), admin, ["Merge when ready", "More"], [...own, "Merge now, skipping the queue", "Archive it"]],
    ["one who only reads", stoppedAt("review"), reader, ["More"], ["Its history"]], ["a visitor", stoppedAt("review"), visitor, [], null], ["it merges by itself", stoppedAt("review", itself), member, ["Don’t merge it", "More"], [...own, "Archive it"]],
    ["nothing to merge", stoppedAt("push", { status: "empty", ahead: 0 }), admin, ["More"], [...own, "Archive it"]], ["merged", stoppedAt("live", merged), member, ["Archive it", "More"], [...own, "Archive it"]], ["one preview", stoppedAt("review", previews), member, ["Preview", "Merge when ready", "More"], [...own, "Archive it"]],
    ["one that main's settings name", stoppedAt("review", { requirements: mainOf().requirements }), member, ["Merge when ready", "More"], own], ["main", mainOf(), admin, ["More"], ["Its history"]]]) await t.test(name, async () => {
    const page = await branchPageOf(b, { viewer });
    assert.deepEqual(page.tools(), tools);
    if (rows) assert.deepEqual(await page.menu(), rows);
  });
});

test("Merge when ready, and Don't merge it", async (t) => {
  await t.test("the first adds it to the queue once it is ready", async () => {
    const page = await branchPageOf(stoppedAt("review"));
    await page.press("Merge when ready");
    assert.deepEqual([api.sent, isDrawnAgain()], [[{ path: "/v1/orgs/acme/repos/web/branches/feature%2Fx/auto-merge", body: {} }], true]);
  });
  await t.test("a refusal is said, and the button can be pressed again", async () => {
    const page = await branchPageOf(stoppedAt("review"), { answers: { "/auto-merge": Object.assign(new Error("Someone turned it on"), { status: 412 }) } });
    await page.press("Merge when ready");
    assert.deepEqual([page.failures, page.button("Merge when ready").getAttribute("aria-busy")], [["Someone turned it on"], null]);
  });
  const waiting = stoppedAt("review", { autoMerge: { holder: dana, since, version: 4 } });
  await t.test("the second turns it off, at the version that shows", async () => {
    const page = await branchPageOf(waiting);
    await page.press("Don’t merge it");
    assert.deepEqual([api.sent, isDrawnAgain()], [[{ path: "/v1/orgs/acme/repos/web/branches/feature%2Fx/auto-merge", body: undefined, method: "DELETE", ifMatch: '"4"' }], true]);
  });
  await t.test("a refusal of the second is said, and the button can be pressed again", async () => {
    const page = await branchPageOf(waiting, { answers: { "/auto-merge": Object.assign(new Error("Someone turned it on again"), { status: 412 }) } });
    await page.press("Don’t merge it");
    assert.deepEqual([page.failures, page.button("Don’t merge it").getAttribute("aria-busy")], [["Someone turned it on again"], null]);
  });
});

test("the top says what the branch is for, who is behind it, and what it works on", async (t) => {
  const issue = { identifier: "ACME-6", number: 6, title: "A box carries a note", verb: "fixes", status: { category: "in_progress" } }, part = { ...issue, identifier: "ACME-9", number: 9, verb: "part-of" };
  const two = { version: 3, description: "One.\n\nTwo.", descriptionHTML: "<p>One.</p><p>Two.</p>" };
  await t.test("its name, its number and its status", async () => assert.deepEqual((await branchPageOf(stoppedAt("review"))).texts("h1, .branch-number, .branch-status"), ["feature/x", "#7", "Blocked"]));
  await t.test("what copies its name after the name, and its reference after the number", async () => {
    const line = (b) => b.page.querySelector(".branch-top").querySelectorAll("h1, .branch-number, button").map((el) => el.getAttribute("aria-label") ?? el.textContent).filter((words) => /^(feature|main|#|Copy)/.test(words));
    assert.deepEqual(line(await branchPageOf(stoppedAt("review"))), ["feature/x", "Copy branch name feature/x", "#7", "Copy branch reference acme/web#7"]);
    assert.deepEqual(line(await archivedPageOf(archivedFrom(stoppedAt("review")))), ["feature/x", "Copy branch name feature/x", "#7", "Copy branch reference acme/web#7"]);
    assert.deepEqual(line(await branchPageOf(mainOf())), ["main", "Copy branch name main"]);
  });
  await t.test("the only issue with its title", async () => assert.deepEqual((await branchPageOf(stoppedAt("review", { issues: [issue] }))).texts(".branch-issue"), ["ACME-6A box carries a note"]));
  await t.test("two by their keys, the one it is part of last", async () => assert.deepEqual((await branchPageOf(stoppedAt("review", { issues: [part, issue] }))).texts(".branch-issue, .branch-part-of"), ["ACME-6", "Part of", "ACME-9"]));
  await t.test("none, for one who may link it", async () => assert.match((await branchPageOf(stoppedAt("review"))).texts(".branch-facts")[0], /^Omer Katz wants to merge 2 commits into main·Link it to an issue$/));
  await t.test("none, for a visitor", async () => assert.deepEqual((await branchPageOf(stoppedAt("review"), { viewer: visitor })).texts(".branch-facts"), ["Omer Katz wants to merge 2 commits into main"]));
  for (const [name, fields, words] of [["merged by a person", {}, /^Dana Paz merged 2 commits into main, /], ["merged through the queue, for someone", { autoMergeEnded: { reason: "merged", by: dana, at: since, candidate: { number: 17 } } }, /^2 commits merged into main through the queue, for Dana Paz, /]])
    await t.test(name, async () => assert.match((await branchPageOf(stoppedAt("live", { status: "merged", ahead: 0, merge: { by: dana, at: since }, ...fields }))).texts(".branch-facts")[0], words));
  await t.test("a description of one paragraph is whole", async () => assert.deepEqual((await branchPageOf(stoppedAt("review"))).texts(".branch-text-lead, .branch-text-foot"), ["It packs a note."]));
  await t.test("a longer one unfolds, and stays so while the page is drawn again", async () => {
    const b = stoppedAt("review", { description: two }), page = await branchPageOf(b);
    assert.deepEqual(page.texts(".branch-text"), ["One.Read all of it"]);
    await page.press("Read all of it");
    assert.ok(page.button("Edit") && page.button("Show less"));
    assert.ok((await branchPageOf(b, { again: true })).button("Show less"));
    assert.ok((await branchPageOf(b)).button("Read all of it"));
  });
  await t.test("one that says nothing asks who may describe it to", async () => {
    const b = stoppedAt("review", { description: { version: 1, description: "", descriptionHTML: "" } });
    assert.match((await branchPageOf(b)).texts(".branch-text-lead")[0], /Describe it$/);
    assert.deepEqual((await branchPageOf(b, { viewer: visitor })).texts(".branch-text-lead"), []);
  });
  await t.test("settings that don't parse", async () => assert.match((await branchPageOf(stoppedAt("review", { settingsError: "line 4: no such key" }))).page.textContent, /\/cobranch\.yaml doesn’t parse at 9f3c2e1.*None of its jobs run until it does\..*line 4: no such key/));
});

test("the part Push", async (t) => {
  const commits = { "/commits": { commits: [commitOf("aaaaaaa", "Pack a note"), commitOf("bbbbbbb", "Print it")] } };
  await t.test("its commits", async () => {
    const page = await branchPageOf(stoppedAt("push"), { answers: commits });
    assert.match(page.note(), /^2 commits ahead of main · 3 files · /);
    assert.equal(page.page.querySelectorAll(".commit-rows > li").length, 2);
  });
  await t.test("more than it lists", async () => assert.ok((await branchPageOf(stoppedAt("push", { ahead: 14 }), { answers: commits })).button("All 14 commits")));
  await t.test("the files it changes the most, and the whole change", async () => {
    const files = [["docs/a.md", 1, 0], ["b.go", 90, 6], ["c.go", 20, 9], ["logo.png", 0, 0], ["d & e.go", 100, 22]].map(([path, additions, deletions]) => ({ path, additions, deletions }));
    const page = await branchPageOf(stoppedAt("push"), { answers: { ...commits, "/diff": { files }, "/diff-counts": { fileCount: 5, additions: 211, deletions: 37 } } });
    assert.deepEqual(page.texts(".branch-file"), ["d & e.go+100−22", "b.go+90−6", "c.go+20−9", "docs/a.md+1"]);
    const [first, ...others] = page.page.querySelectorAll(".branch-files > a").map((el) => el.getAttribute("href"));
    assert.deepEqual([first, others.at(-1)], ["/acme/web/branches/feature/x?tab=changes&path=d%20%26%20e.go", "/acme/web/branches/feature/x?tab=changes"]);
    assert.equal(page.texts(".branch-files > .link")[0], "Read all 5 files as one change");
  });
  await t.test("a change that can't be read", async () => assert.deepEqual((await branchPageOf(stoppedAt("push"), { answers: { ...commits, "/diff-counts": new Error("No Git server"), "/diff": new Error("No Git server") } })).texts(".branch-files > a"), ["Read the change"]));
  await t.test("nothing to merge", async () => assert.equal((await branchPageOf(stoppedAt("push", { status: "empty", ahead: 0 }))).texts(".branch-note")[0], "main has every commit of it already. Push one more, or archive it."));
  await t.test("what it merged", async () => {
    const page = await branchPageOf(stoppedAt("live", { status: "merged", ahead: 0 }), { search: "?tab=push" });
    assert.deepEqual([page.note(), page.texts(".branch-note")[0]], ["2 commits merged into main", "main has every commit of it."]);
    assert.ok(page.texts(".branch-part a").includes("Read the change"));
  });
});

test("the part Checks", async (t) => {
  const b = stoppedAt("checks", { checks: [check("test", "failed"), check("license", undefined)], manualJobs: ["publish"] });
  const runs = [runOf(12, "test", "failed"), runOf(11, "build", "succeeded"), runOf(9, "test", "succeeded", "0f9f56f".padEnd(40, "0"))];
  await t.test("those that main asks for first, then the jobs that start by hand", async () => {
    const page = await branchPageOf(b, { answers: { "/runs": { runs } } });
    assert.deepEqual(page.page.querySelectorAll(".branch-part > .card .list-row").map((el) => /test|license|build|publish/.exec(el.textContent)[0]), ["test", "license", "build", "publish"]);
    assert.ok(page.button("Run all again") && page.button("Run") && page.button("1 earlier push"));
  });
  await t.test("an earlier push is read once it unfolds", async () => {
    const page = await branchPageOf(b, { answers: { "/runs": { runs }, ["/commits/" + runs[2].sha]: commitOf("0f9f56f", "Try it") } });
    api.reads = [];
    await page.press("1 earlier push");
    assert.ok(api.reads.some((path) => path.includes("sha=0f9f56f")));
    assert.deepEqual([page.failures, page.button("1 earlier push").getAttribute("aria-expanded")], [[], "true"]);
  });
  await t.test("a job that starts by hand", async () => {
    const page = await branchPageOf(b, { answers: { "/runs": { runs }, "/jobs/publish/runs": { number: 13 } } });
    await page.press("Run");
    assert.equal(api.sent[0].path, "/v1/orgs/acme/repos/web/branches/feature%2Fx/jobs/publish/runs");
  });
  await t.test("one who only reads starts nothing", async () => {
    const page = await branchPageOf(b, { answers: { "/runs": { runs } }, viewer: visitor });
    assert.deepEqual([page.button("Run all again"), page.button("Run")], [undefined, undefined]);
  });
  await t.test("a run that hasn't ended is not run again", async () => assert.equal((await branchPageOf(b, { answers: { "/runs": { runs: [runOf(12, "test", "running")] } } })).button("Run all again"), undefined));
  await t.test("no check", async () => assert.equal((await branchPageOf(stoppedAt("checks", { stops: { checks: { count: 0, requiredCount: 0 } } }))).texts(".branch-note")[0], "Nothing in its /cobranch.yaml runs on a push to this branch."));
});

test("the parts Preview and Live", async (t) => {
  const failed = { state: "error", latestDelivery: { environmentID: "e-preview", number: 4, state: "failed", sha: head, reason: "a pod never became ready" } };
  const cases = [
    ["a preview", "preview", "preview", [environmentOf("preview")], ["What runs there", "Open"]], ["one whose delivery failed", "preview", "preview", [environmentOf("preview", failed)], ["See the delivery", "What runs there", "Open"]],
    ["main's", "live", "live", [environmentOf("production", { url: undefined })], ["What runs there"]]];
  for (const [name, at, search, environments, buttons] of cases) await t.test(name, async () => {
    const page = await branchPageOf(stoppedAt(at), { search: "?tab=" + search, answers: { "/environments": { environments } } });
    assert.deepEqual(page.page.querySelectorAll(".list-row button, .list-row a.button").map((el) => el.textContent), buttons);
  });
  await t.test("no target matches it", async () => assert.deepEqual((await branchPageOf(stoppedAt("preview"))).texts(".branch-note"), ["No target under delivery in /cobranch.yaml on main matches this branch."]));
  await t.test("nothing delivered it yet", async () => {
    const page = await branchPageOf(stoppedAt("preview", { stops: { preview: { state: "not_started" } } }));
    assert.deepEqual([page.note(), page.texts(".branch-note")], ["Not delivered yet", ["No delivery has made it an environment."]]);
  });
  for (const [name, status, words] of [["as main gives it none any more", "blocked", "Its environments were torn down."], ["once it merged", "merged", "Its environments were torn down once it merged."]]) await t.test("its previews were torn down " + name, async () =>
    assert.deepEqual((await branchPageOf(stoppedAt("preview", { status, stops: { preview: { tornDown: true } } }), { search: "?tab=preview" })).texts(".branch-note"), [words]));
  await t.test("one that a teardown is deleting doesn't open", async () => {
    const going = environmentOf("preview", { latestDelivery: { environmentID: "e-preview", number: 4, kind: "teardown", state: "deleting", sha: head, startedAt: since } });
    const page = await branchPageOf(stoppedAt("preview"), { answers: { "/environments": { environments: [going] } } });
    assert.match(page.rows()[0], /^Preview is being deleted.*What runs there$/);
  });
  await t.test("nothing delivers main", async () => assert.deepEqual((await branchPageOf(stoppedAt("live", { stops: { live: { state: "skipped" } } }))).texts(".branch-note"), ["No target delivers main, so the merge is the end of its way."]));
  await t.test("its environment is gone since", async () => assert.deepEqual((await branchPageOf(stoppedAt("live", { status: "merged", ahead: 0, stops: { live: { state: "done" } } }))).texts(".branch-note"), ["main has no environment now."]));
});

test("the part Review", async (t) => {
  const asked = submitted(critic, "changes_requested", { reviewerKind: "agent", byPerson: false, html: "<p>An empty note prints a card.</p>" });
  const held = stoppedAt("review", { checks: [{ ...reviewer(critic, "changes_requested"), reviewerKind: "agent" }], stops: { review: { state: "failed", by: critic, openThreadCount: 1 } }, reviews: [asked, submitted(dana, "approved")] });
  await t.test("the reviewer whose request holds it first, whose comments left open show in the branch's activity", async () => {
    const page = await branchPageOf(held);
    assert.deepEqual(page.texts(".branch-reviewer-words"), ["CriticRequiredChanges requestedon 9f3c2e1 · 1 open comment", "Dana PazApprovedon 9f3c2e1"]);
    page.page.querySelectorAll(".branch-reviewer a").find((el) => el.textContent === "Show it").click();
    await settled();
    assert.equal(api.reads.at(-2), "/v1/orgs/acme/repos/web/branches/feature%2Fx/timeline?types=review_comment&open=true&counts=true");
  });
  await t.test("comments left open where no request for changes holds it", async () => {
    const page = await branchPageOf(stoppedAt("review", { stops: { review: { openThreadCount: 2 } }, reviews: [submitted(dana, "approved")] }));
    await page.press("Show the 2 open comments");
    assert.match(api.address, /types=review_comment&open=true/);
  });
  for (const [name, status, reads] of [["leads to the change of one that merged", "merged", true], ["and to none of one with nothing to merge", "empty", false]]) await t.test(name, async () =>
    assert.equal((await branchPageOf(stoppedAt("live", { status, ahead: 0 }), { search: "?tab=review" })).texts(".branch-part a").includes("Read the change"), reads));
  await t.test("the viewer's own review, on the page itself", async () => {
    const page = await branchPageOf(held);
    assert.match(page.review().textContent, /Your review/);
    assert.equal((await branchPageOf(held, { viewer: visitor })).review(), null);
  });
  await t.test("a member asks an agent for its review", async () => {
    const page = await branchPageOf(stoppedAt("review", { checks: [{ ...reviewer(critic), reviewerKind: "agent" }] }));
    await page.press("Start review");
    assert.deepEqual([api.sent, isDrawnAgain()], [[{ path: "/v1/orgs/acme/repos/web/branches/feature%2Fx/review", body: { agent: "critic" } }], true]);
  });
  await t.test("nobody", async () => assert.deepEqual((await branchPageOf(stoppedAt("review"), { viewer: visitor })).texts(".branch-note"), ["Nobody has reviewed it."]));
});

test("the part Queue", async (t) => {
  await t.test("to a visitor, who doesn't read the queue", async () => {
    const b = readyBranch(), page = await branchPageOf({ ...b, stops: { ...b.stops, queue: undefined } }, { viewer: visitor });
    assert.deepEqual([page.title(), page.note(), page.texts(".branch-note")], ["Queue", null, ["Only members see whether it is in the merge queue. The queue merges main in, runs the checks again, and then moves main."]]);
  });
  const taken = (ended) => readyBranch({ autoMergeEnded: { reason: "ejected", at: since, by: dana, head, ...ended }, stops: { queue: { state: "failed" } } });
  await t.test("the check that had it taken out, with its run", async () => {
    const page = await branchPageOf(taken({ annotation: "ci/test", candidate: { number: 17, commit: merge } }), { answers: { "/runs": { runs: [runOf(31, "ci/test", "failed", merge)] } } });
    assert.match(page.rows()[0], /ci\/test.*Failed on candidate #17, with main merged in/);
    assert.equal(page.button("See the run").getAttribute("href"), "/acme/web/runs/31");
  });
  await t.test("what the queue says of it, without one", async () => assert.match((await branchPageOf(taken({ message: "It conflicts with main" }))).rows()[0], /^It conflicts with main/));
  await t.test("the checks of the candidate that tests it", async () => {
    const candidate = { number: 17, branch: "queue/17", queued: "feature/x", commit: merge, base: head, since, annotations: [] };
    const page = await branchPageOf(readyBranch({ autoMerge: { holder: dana, since, version: 1, queue: { position: 1, candidate } }, stops: { queue: { state: "running", position: 1 } } }),
      { answers: { "/merge-queue": { branches: [{ name: "feature/x" }], candidate }, "/branches/main": mainOf(), "/runs": { runs: [runOf(32, "build", "running", merge)] } } });
    assert.deepEqual(page.rows().map((words) => /ci\/test|build/.exec(words)[0]), ["ci/test", "build"]);
    assert.match(page.rows()[0], /hasn’t started/);
    assert.match(page.page.querySelector(".branch-part-heading, .branch-part").textContent, /Candidate #17 · 0 of 2 checks passed/);
  });
});

test("main's page", async (t) => {
  const answers = { "/commits": { commits: [commitOf("aaaaaaa", "Pack a note")] }, "/environments": { environments: [environmentOf("production")] } };
  await t.test("its parts, without a number or stops", async () => {
    const page = await branchPageOf(mainOf(), { answers });
    assert.deepEqual([page.texts(".branch-part h2"), page.texts(".branch-number"), page.says()], [["Checks", "Live", "What it asks of a merge", "Latest commits"], [], null]);
    assert.match(page.texts(".branch-facts")[0], /^Omer Katz merged 9f3c2e1 into it /);
    assert.deepEqual([page.page.querySelectorAll(".commit-rows > li").length, page.button("All its commits").getAttribute("href")], [1, "/acme/web/commits/main"]);
  });
  await t.test("what a merge needs isn't told to one it isn't answered to", async () => assert.deepEqual((await branchPageOf(mainOf({ requirements: undefined }))).texts(".branch-part h2"), ["Checks", "Latest commits"]));
});

test("a name that no live branch has", async (t) => {
  await t.test("opens the one archived under it, at the tab that the address names", async () => {
    await branchPageOf(null, { name: "feature/x", search: "?tab=jobs", answers: { "/archived-branches": { branches: [{ id: "old", name: "feature/x-2" }, { id: "b7", name: "feature/x" }] } } });
    assert.equal(api.address, "/acme/web/archived/b7?tab=jobs");
  });
  await t.test("or says that none ever had it", async () => {
    const page = await branchPageOf(null, { name: "feature/none" });
    assert.match(page.page.textContent, /No branch is called feature\/none.*No branch of this repository has had that name, live or archived\./);
    assert.equal(page.button("All branches").getAttribute("href"), "/acme/web/branches");
  });
});

test("the dialogs of a branch's menu", async (t) => {
  const admin = { ...member, allowed: [...member.allowed, "repo.bypass"] }, preview = { preview: { state: "done", environments: [{ name: "preview" }] } }, tasks = { "/tasks": { tasks: [] } };
  const submit = async (dialog) => { dialog.querySelector("form").dispatchEvent({ type: "submit", preventDefault() {}, bubbles: true }); await settled(); };
  await t.test("Merge now, of a branch that isn't ready", async () => {
    const page = await branchPageOf(stoppedAt("review", { behind: 5 }), { viewer: admin }), dialog = await page.dialogOf("Merge now");
    assert.match(dialog.textContent, /Merge #7 now, skipping the queue.*with main’s 5 newer commits first.*It is Blocked\..*main asks for 1 approval, and it has none\. Merging it now goes past what main asks for\..*By a merge commit, since it is 5 commits behind main\..*Archive it once merged/);
    assert.doesNotMatch(dialog.textContent, /preview/);
    await submit(dialog);
    assert.deepEqual(api.sent.at(-1), { path: "/v1/orgs/acme/repos/web/branches/feature%2Fx/merge", body: { head, method: "merge", skipQueue: true } });
  });
  await t.test("Merge now, of a ready one with a preview", async () => {
    const dialog = await (await branchPageOf(readyBranch({ stops: preview }), { viewer: admin })).dialogOf("Merge now");
    assert.match(dialog.textContent, /Its preview is torn down with it\. Otherwise the repository’s policy archives it 1 day after it merges\./);
    assert.doesNotMatch(dialog.textContent, /goes past/);
  });
  for (const [name, stops, words] of [["Archive it, with a preview", preview, "It has 2 commits main lacks, which no live branch will hold any more. Its preview is torn down, and it keeps its conversation, changes, runs and deliveries."],
    ["Archive it, without one", {}, "It has 2 commits main lacks, which no live branch will hold any more. It keeps its conversation, changes, runs and deliveries."]]) await t.test(name, async () => {
    const dialog = await (await branchPageOf(stoppedAt("review", { stops }), { answers: tasks })).dialogOf("Archive it");
    assert.equal(dialog.querySelector("p").textContent, words);
  });
  await t.test("Edit the description, which someone changed meanwhile", async () => {
    const page = await branchPageOf(stoppedAt("review"), { answers: { "/description": Object.assign(new Error("Stale"), { status: 412 }) } }), dialog = await page.dialogOf("Edit the description");
    await submit(dialog);
    assert.match(dialog.textContent, /It changed while you wrote/);
    assert.ok(!isDrawnAgain());
  });
  await t.test("Link to an issue", async () => assert.match((await (await branchPageOf(stoppedAt("review"))).dialogOf("Link to an issue")).textContent, /^Link #7 to an issue/));
});
