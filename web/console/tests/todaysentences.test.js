// Tests of what Today says (lib/sentences/today.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";
import { setMe } from "../public/assets/lib/state.js";
import { answeredToday, besidesWords, branchNeed, broughtWords, chipWords, greeting, issueNeed, landedWords, mainStanding, mentionWords, moreAgents, movingWords, spentWords, todayNow, welcome } from "../public/assets/lib/sentences/today.js";

setMe({ id: "noa" });

// each runs a test per case of cases: what says answers of it is its want.
const each = (name, cases, says) => test(name, async (t) => {
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(says(c), c.want));
});

each("greeting", [
  { name: "at night", hour: 4, want: "Good evening, Noa" }, { name: "from five", hour: 5, want: "Good morning, Noa" }, { name: "from noon", hour: 12, want: "Good afternoon, Noa" },
  { name: "from six", hour: 18, want: "Good evening, Noa" }, { name: "by one name", displayName: "noa ", hour: 9, want: "Good morning, noa" },
], ({ displayName = "Noa Levi", hour }) => greeting(displayName, new Date(2026, 11, 29, hour, 30)));

const mains = (...states) => states.map((state, i) => ({ repository: ["web", "docs", "cli", "infra"][i], main: { state } }));
each("mainStanding", [
  { name: "live everywhere", mains: mains("live", "live"), want: { state: "live", words: "main is live", repositories: ["web", "docs"] } },
  { name: "live, but where nothing follows it", mains: mains("undelivered", "live"), want: { state: "live", words: "main is live", repositories: ["docs"] } },
  { name: "failed in one", mains: mains("live", "failed", "delivering"), want: { state: "failed", words: "main’s delivery failed in docs", repositories: ["docs"] } },
  { name: "unwell in two", mains: mains("unhealthy", "live", "unhealthy"), want: { state: "unhealthy", words: "main is unwell in web and cli", repositories: ["web", "cli"] } },
  { name: "on its way in three", mains: mains("delivering", "delivering", "delivering", "live"), want: { state: "delivering", words: "main is on its way live in three repositories", repositories: ["web", "docs", "cli"] } },
  { name: "followed nowhere", mains: mains("undelivered", "empty"), want: null },
  { name: "without a repository", mains: [], want: null },
], (c) => mainStanding(c.mains));

const inWhole = ([now, rest]) => [now, rest.join("")];
each("todayNow", [
  { name: "one thing, agents at work", counts: { needCount: 1, workingCount: 2, movingCount: 3 }, standing: "main is live", want: ["One thing needs you.", "Two agents are at work, and main is live."] },
  { name: "several, no agent at work", counts: { needCount: 12, workingCount: 0, movingCount: 1 }, standing: "main is live", want: ["12 things need you.", "One branch moves without you, and main is live."] },
  { name: "several, and nothing else", counts: { needCount: 2, workingCount: 0, movingCount: 0 }, want: ["Two things need you.", "Nothing else moves."] },
  { name: "nothing, and branches move", counts: { needCount: 0, workingCount: 1, movingCount: 3 }, want: ["Nothing needs you.", "Three branches move without you."] },
  { name: "nothing, and an agent is at work", counts: { needCount: 0, workingCount: 1, movingCount: 0 }, standing: "main is unwell", want: ["Nothing needs you.", "One agent is at work, and main is unwell."] },
  { name: "nothing at all", counts: { needCount: 0, workingCount: 0, movingCount: 0 }, standing: "main is live", want: ["Nothing needs you.", "Nothing moves, and main is live."] },
], ({ counts, standing = null }) => inWhole(todayNow(counts, standing)));

// stopped is a branch at a stop, with what stops says of it over a branch that has gone nowhere yet, and more of its own.
const stopped = (at, stops = {}, more = {}) => ({ checks: [], commit: { reviews: [] }, status: "blocked", ...more, stops: { at, push: { state: "done", commitCount: 2 }, checks: { state: "done", count: 3, passedCount: 3, requiredCount: 2, requiredPassedCount: 2, failedNames: [] },
  preview: { state: "skipped" }, review: { state: "done", approvalCount: 1, requiredCount: 1 }, queue: { state: "waiting" }, live: { state: "not_started", environments: [] }, ...stops } });
const reviewed = (state, displayName) => ({ state, reviewer: { id: displayName, displayName } });
const approved = (...names) => ({ commit: { reviews: [...names.map((name) => reviewed("approved", name)), reviewed("commented", "Rosa"), { state: "approved" }] } });
const passing = { state: "done", count: 3, passedCount: 2 }, one = { state: "done", count: 1, passedCount: 1 }, none = { state: "skipped", count: 0, passedCount: 0 };
each("branchNeed of one to merge", [
  { name: "approved by two", b: stopped("queue", {}, approved("Reviewer", "Noa Levi", "Noa Levi")), want: "Every check passed, and Reviewer and Noa Levi approve." },
  { name: "approved by one, past a check that isn't required", b: stopped("queue", { checks: passing }, approved("Reviewer")), want: "Every required check passed, and Reviewer approves." },
  { name: "approved by one who took it back", b: stopped("queue", {}, { commit: { reviews: [reviewed("approved", "Noa Levi"), reviewed("approved", "Reviewer"), reviewed("commented", "Noa Levi")] } }), want: "Every check passed, and Reviewer approves." },
  { name: "approved by who is gone", b: stopped("queue", { checks: one }), want: "Its check passed, and one approval is in." },
  { name: "approved twice by who is gone", b: stopped("queue", { checks: none, review: { approvalCount: 2 } }), want: "Two approvals are in." },
  { name: "with nothing to meet", b: stopped("queue", { checks: none, review: { approvalCount: 0 } }), want: "" },
], ({ b }) => { const { more, ...need } = branchNeed(b, "merge"); assert.deepEqual(need, { needs: "Ready, and yours to merge.", tone: "success", act: "Merge" }); return more; });

each("branchNeed of one that the queue took out", [
  { name: "for a job", more: { autoMergeEnded: { reason: "ejected", annotation: "test" } }, message: "test failed on candidate #17", want: "Its check test failed with main merged in." },
  { name: "for the timeout", message: "candidate #17 ran past the queue's timeout, 1h", want: "Candidate #17 ran past the queue's timeout, 1h." },
  { name: "for a conflict", more: { name: "feature/login" }, message: "feature/login and main both change go.mod: merge main into feature/login, resolve them, and push it again", want: "feature/login and main both change go.mod: merge main into feature/login, resolve them, and push it again." },
], ({ message, more: own }) => { const { more, ...need } = branchNeed(stopped("queue", { queue: { state: "failed", message } }, own), "merge"); assert.deepEqual(need, { needs: "Taken out of the merge queue.", tone: "danger", act: "See why" }); return more; });

each("branchNeed of one to review", [
  { name: "before its diff is read", want: "2 commits." },
  { name: "once it is", counts: { additions: 74, deletions: 12, fileCount: 5 }, want: "2 commits, 86 lines changed in 5 files." },
  { name: "whose files hold no lines", counts: { additions: 0, deletions: 0, fileCount: 1 }, want: "2 commits, 1 file changed." },
], ({ counts }) => { const { more, ...need } = branchNeed(stopped("review"), "review", counts); assert.deepEqual(need, { needs: "It waits for your review.", tone: "warning", act: "Review" }); return more; });
test("broughtWords of a push whose commits aren't counted yet", () => assert.equal(broughtWords({ push: {} }), ""));

const waits = (count) => ({ checks: [{ kind: "threads", met: false, count }] });
const conflicted = (paths) => stopped("push", { push: { state: "failed", conflicting: true } }, { checks: [{ kind: "conflict", met: false, paths }] });
each("branchNeed of one to fix", [
  { name: "without an issue", b: stopped("push", { push: { state: "waiting", issueMissing: true } }), want: ["It has no linked issue.", "Main takes no branch without one.", "Open"] },
  { name: "a conflict with main in a file", b: conflicted(["go.mod"]), want: ["It conflicts with main.", "Merge main into it, resolve go.mod, and push.", "Open"] },
  { name: "a conflict with main in files", b: conflicted(["go.mod", "go.sum"]), want: ["It conflicts with main.", "Merge main into it, resolve two files, and push.", "Open"] },
  { name: "a check that failed", b: stopped("checks", { checks: { state: "failed", failedNames: ["test"] } }), want: ["Its check test failed.", "The fix is yours.", "See the check"] },
  { name: "checks that failed", b: stopped("checks", { checks: { state: "failed", failedNames: ["test", "lint"] } }), want: ["Two checks failed.", "The fix is yours.", "See the check"] },
  { name: "a check that never came", b: stopped("checks", { checks: { state: "not_started" } }), want: ["A check that main asks for has not reported.", "", "See the check"] },
  { name: "changes requested, with comments", b: stopped("review", { review: { state: "failed", by: { displayName: "Reviewer" } } }, waits(2)), want: ["Reviewer asked for changes.", "Two comments are open.", "See the review"] },
  { name: "changes requested by who is gone", b: stopped("review", { review: { state: "failed" } }), want: ["A reviewer asked for changes.", "", "See the review"] },
  { name: "nobody's approval", b: stopped("review", { review: { state: "waiting", approvalCount: 0, requiredCount: 1 } }), want: ["It needs an approval.", "Yours doesn’t count on what you wrote.", "See the review"] },
  { name: "one approval of three", b: stopped("review", { review: { state: "waiting", approvalCount: 1, requiredCount: 3 } }), want: ["It needs two approvals more.", "Yours doesn’t count on what you wrote.", "See the review"] },
  { name: "a comment", b: stopped("review", { review: { state: "waiting", approvalCount: 1, requiredCount: 1 } }, waits(1)), want: ["One comment waits for an answer.", "", "See the review"] },
  { name: "taken out of the queue", b: stopped("queue", { queue: { state: "failed" } }), want: ["Taken out of the merge queue.", "", "See why"] },
], ({ b }) => { const { needs, more, act, tone } = branchNeed(b, "fix"); assert.equal(tone, "danger"); return [needs, more, act]; });

const issue = (needs, assignee = { displayName: "Builder" }) => ({ assignee, drive: { state: "needs_you", needs } });
each("issueNeed", [
  { name: "a plan", waiting: { issue: issue("approval") }, want: { needs: "Builder’s plan waits for your yes.", tone: "ai", more: "Nothing starts before it.", act: "Read the plan" } },
  { name: "a question", waiting: { issue: issue("answer"), question: "> Should a key keep working for **an hour**?\n\nMore." }, want: { needs: "Builder asks you:", tone: "ai", more: "“Should a key keep working for an hour?”", act: "Answer it" } },
  { name: "a question that can't be read", waiting: { issue: issue("answer", null) }, want: { needs: "Its agent asked you a question.", tone: "ai", more: "It waits for the answer.", act: "Answer it" } },
  { name: "a stop", waiting: { issue: issue("resume") }, want: { needs: "Builder stopped before the work was done.", tone: "warning", more: "It goes on once you say so.", act: "See why" } },
], ({ waiting }) => issueNeed(waiting));

each("movingWords", [
  { name: "checks that run", b: stopped("checks", { checks: { state: "running", requiredPassedCount: 1, requiredCount: 3 } }, { status: "processing" }), want: ["Processing", "info", "Checks running, 1 of 3"] },
  { name: "in the queue", b: stopped("queue", { queue: { state: "running", position: 2 } }, { status: "ready", autoMerge: { queue: { position: 2 } } }), want: ["In queue", "info", "Second in line"] },
  { name: "blocked", b: stopped("review", { review: { state: "failed" } }), want: ["Blocked", "danger", "Changes requested"] },
], ({ b }) => { const { word, tone, says } = movingWords(b); return [word, tone, says]; });

const at = new Date(2026, 11, 29, 14, 20).toISOString(), clock = new Date(at).toLocaleTimeString(undefined, { timeStyle: "short" }), production = [{ name: "production" }];
each("landedWords", [
  { name: "live", live: { state: "done", since: at, environments: production }, want: ["merged", "Live in production since " + clock] },
  { name: "live in two, since nobody knows when", live: { state: "done", environments: [...production, { name: "docs" }] }, want: ["merged", "Live in production and docs"] },
  { name: "live where nothing follows main any more", live: { state: "done", since: at, environments: [] }, want: ["merged", "Live since " + clock] },
  { name: "on its way", live: { state: "running", environments: production }, want: ["merged", "On its way to production"] },
  { name: "on its way, nobody knows where", live: { state: "running" }, want: ["merged", "On its way live"] },
  { name: "paused", live: { state: "waiting", environments: production }, want: ["merged", "Its delivery is paused"] },
  { name: "failed", live: { state: "failed", environments: production }, want: ["danger", "Its delivery failed"] },
  { name: "followed by nothing", live: { state: "skipped", environments: [] }, want: ["merged", "Nothing follows main here"] },
], ({ live }) => { const { word, tone, says } = landedWords({ live }); assert.equal(word, "Merged"); return [tone, says]; });

const kf65 = { identifier: "KF-65", title: "Show what a run cost" }, task = (more) => ({ kind: "assigned", title: "Look into the queue", assignedBy: { id: "noa" }, ...more });
each("chipWords", [
  { name: "works on an issue", standing: { state: "working", task: task({ issue: kf65 }) }, want: "on KF-65" },
  { name: "plans one", standing: { state: "working", task: task({ issue: kf65, title: "Plan KF-65 Show what a run cost" }) }, want: "plans KF-65" },
  { name: "reviews a push", standing: { state: "working", task: task({ sha: "8d10c4e", branchNumber: 423 }) }, want: "reads #423" },
  { name: "answers in a branch's chat", standing: { state: "working", task: task({ kind: "chat", branchNumber: 423, sha: "8d10c4e" }) }, want: "answers on #423" },
  { name: "answers in an issue's chat", standing: { state: "working", task: task({ kind: "issue_chat", issue: kf65 }) }, want: "answers on KF-65" },
  { name: "answers the viewer in private", standing: { state: "working", task: task({ kind: "chat", private: true }) }, want: "answers you" },
  { name: "answers somebody in private", standing: { state: "working", task: task({ kind: "chat", private: true, title: "", assignedBy: undefined }) }, want: "on a private task" },
  { name: "runs a job", standing: { state: "working", task: task({ kind: "job", sha: "8d10c4e" }) }, want: "runs a job" },
  { name: "works on a branch", standing: { state: "working", task: task({ branchNumber: 7 }) }, want: "on #7" },
  { name: "works on neither", standing: { state: "working", task: task() }, want: "Look into the queue" },
  { name: "asked a question", standing: { state: "needs_you", issue: kf65 }, want: "waits on KF-65" },
  { name: "asked one in a task of its own", standing: { state: "needs_you", task: task() }, want: "waits on an answer" },
  { name: "starts next", standing: { state: "queued", task: task({ issue: kf65 }) }, want: "starts KF-65 next" },
  { name: "starts something", standing: { state: "queued", task: task() }, want: "starts soon" },
  { name: "is paused", standing: { state: "paused", issue: kf65 }, want: "paused on KF-65" },
  { name: "leads an epic, asleep", standing: { state: "asleep", issue: { ...kf65, kind: "epic" } }, want: "asleep, leads KF-65" },
  { name: "holds an issue, asleep", standing: { state: "asleep", issue: kf65 }, want: "asleep on KF-65" },
  { name: "is free", standing: { state: "free" }, want: "free" },
  { name: "is free until the next push", standing: { state: "free" }, reviews: true, want: "reads new pushes" },
], ({ standing, reviews }) => chipWords(standing, reviews));

each("spentWords", [{ name: "with a cap", spentUSD: "6.9", cap: "50", want: "$6.90 of the $50.00 it may spend" }, { name: "without one", spentUSD: "0", want: "$0.00 spent, with no cap" }], spentWords);

each("mentionWords", [
  { name: "on an issue", mention: { issue: { identifier: "KF-57", title: "Move the `export`" }, text: "@Noa can **this** wait?" }, want: { on: "KF-57", about: "Move the export", isCode: true, says: "@Noa can this wait?" } },
  { name: "on a branch", mention: { branch: { repository: "web", number: 412, name: "feature/search" }, text: "Look" }, want: { on: "#412", about: "feature/search", isCode: true, says: "Look" } },
  { name: "on a delivery", mention: { delivery: { repository: "web", number: 214, target: "production" }, text: "Look" }, want: { on: "delivery 214", about: "to production", isCode: false, says: "Look" } },
], ({ mention }) => mentionWords(mention));

const plan = { identifier: "KF-61", drive: { needs: "approval" } };
each("besidesWords", [
  { name: "nothing", standing: { state: "free", heldCount: 0, queuedCount: 0 }, want: "" },
  { name: "issues, tasks and a plan", standing: { state: "working", heldCount: 4, queuedCount: 1, waiting: plan }, want: "It holds four issues. One task waits for it. Its plan waits for a yes, on KF-61." },
  { name: "the issue it waits on, which its title says", standing: { state: "needs_you", heldCount: 1, queuedCount: 2, waiting: plan, issue: plan }, want: "It holds one issue. Two tasks wait for it." },
  { name: "the task it starts next, which its title says", standing: { state: "queued", heldCount: 0, queuedCount: 1 }, want: "" },
], ({ standing }) => besidesWords(standing));

test("moreAgents", () => assert.equal(moreAgents(3), "3 more"));

each("answeredToday", [
  { name: "of each kind", counts: { reviewCount: 2, planCount: 1, questionCount: 1, mergedBranchCount: 3 }, want: "You answered everything since this morning: two reviews, one plan, one question and three merges." },
  { name: "one", counts: { reviewCount: 1, planCount: 0, questionCount: 0, mergedBranchCount: 0 }, want: "You answered everything since this morning: one review." },
  { name: "nothing", counts: { reviewCount: 0, planCount: 0, questionCount: 0, mergedBranchCount: 0 }, want: "" },
], ({ counts }) => answeredToday(counts));

each("welcome", [
  { name: "who may bring code", brings: true, want: ["Welcome to Acme, Noa.", "Nothing moves yet. Bring some code, and its first push draws the line everything here follows."] },
  { name: "who may not", brings: false, want: ["Welcome to Acme, Noa.", "Nothing moves here yet. What you may read shows once somebody gives you a role in a repository."] },
], ({ brings }) => welcome("Acme", "Noa Levi", brings));
