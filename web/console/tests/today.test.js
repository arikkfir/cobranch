// Tests of Today, an organization's home (pages/org/index.js): what it says needs the viewer and what moves without them,
// what a press on a card settles, how the agents stand, a day with nothing to do and the first one, and what it reads on and
// follows. Its words are todaysentences.test.js's. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, app, asked, change, hold, sent, settled, statuses } from "./support/shell.js";

const { h } = await import("../public/assets/lib/dom.js");
const { turnMillis } = await import("../public/assets/lib/listchange.js");
const { greeting } = await import("../public/assets/lib/sentences/today.js");
const { setConfig, setMe } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/org/index.js");

setConfig({ restURL: "" });
setMe({ id: "noa", username: "noa", displayName: "Noa Levi" });
const org = { id: "o1", slug: "acme", name: "Acme", viewerIssuePermissions: ["issues.read", "issues.write"] }, builder = { id: "builder", name: "Builder" }, reviewer = { id: "reviewer", name: "Reviewer" };
const stopsAt = (at, queue, live = { state: "not_started" }) => ({ at, push: { state: "done", commitCount: 2 }, checks: { state: "done", count: 1, passedCount: 1, failedNames: [] }, preview: { state: "skipped" },
  review: { state: at === "review" ? "waiting" : "done", approvalCount: at === "review" ? 0 : 1, requiredCount: 1 }, queue, live });

// moving is a branch as GET /today answers it: number's, which waits for the viewer if need says so and stands in the queue
// otherwise; landing is one that merged; waiting an issue whose agent needs the viewer, for what needs says.
const moving = (number, need) => ({ repository: "web", need, issues: [], branch: { name: "feature/" + number, number, head: "head" + number, status: need === "merge" ? "ready" : "blocked", checks: [], updatedAt: "2026-12-29T09:00:00Z",
  commit: { author: { name: "Dana Mor" }, reviews: [] }, stops: need === "review" ? stopsAt("review", { state: "not_started" }) : stopsAt("queue", need ? { state: "waiting" } : { state: "running", position: 1 }) } });
const landing = (number) => ({ repository: "web", name: "feature/" + number, number, updatedAt: "2026-12-29T09:00:00Z", author: { id: "dana", username: "dana", displayName: "Dana Mor", kind: "user" }, stops: stopsAt("live", { state: "done" }, { state: "running", environments: [{ name: "production" }] }) });
const waiting = (number, needs, more = {}) => ({ issue: { number, identifier: "ACME-" + number, title: "Retry a `webhook`", kind: "issue", status: "in_progress", updatedAt: "2026-12-29T09:00:00Z", assignee: { ...builder, displayName: "Builder", kind: "agent" }, drive: { state: "needs_you", needs, ...more.drive } }, question: more.question });
const none = { reviewCount: 0, planCount: 0, questionCount: 0, mergedBranchCount: 0 };
const today = ({ branches = [], issues = [], landed = [], mains = [{ repository: "web", main: { state: "live" } }], answered = none } = {}) => ({ mains, answered, moving: { count: branches.length, needsViewerCount: branches.filter(({ need }) => need).length, branches }, issues: { count: issues.length, issues }, landed: { count: landed.length, branches: landed } });

// links are the next page that the answer at each path names, by its cursor; the page there is at the path and its cursor.
const links = {};
const fetchPath = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const { pathname, searchParams } = new URL(url, location.href), cursor = searchParams.get("cursor");
  const answer = await fetchPath(cursor ? pathname + "/" + cursor : url, options), next = links[pathname.replace(/^\/v1/, "") + (cursor ? "/" + cursor : "")];
  return { ...answer, headers: { get: (name) => (name === "Link" ? next && `<${pathname}?cursor=${next}>; rel="next"` : answer.headers.get(name)) } };
};

const everything = ["org.read", "issues.read", "issues.write", "agents.assign", "repos.create", "org.members.manage", "agents.create"];
let main;
beforeEach(() => {
  for (const kept of [answers, statuses, links]) for (const path of Object.keys(kept)) delete kept[path];
  asked.length = sent.length = 0;
  Object.assign(answers, { "/orgs/acme/today": today(), "/orgs/acme/agents": { agents: [] }, "/orgs/acme/tasks": { tasks: [] }, "/orgs/acme/issues": { issues: [] }, "/orgs/acme/reviewers": { reviewers: [] } });
  location.search = "";
  main = h("main", { class: "page" });
  app.replaceChildren(main);
});
const drawToday = (holds = everything) => show({ org, main, can: (permission) => holds.includes(permission) });
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
const textOf = (selector, el = main) => { const found = el.querySelector(selector); return found && wordsOf(found); };
const textsOf = (selector, el = main) => el.querySelectorAll(selector).map(wordsOf);
const cards = () => main.querySelectorAll(".waiting-card").map((card) => [textOf(".waiting-card-name", card), textsOf(".waiting-card-actions .button", card)]);
const linksIn = (selector) => main.querySelectorAll(selector + " a").map((a) => [wordsOf(a), a.getAttribute("href")]);
const press = (words) => main.querySelectorAll("button").find((button) => wordsOf(button) === words).click();
const queue = "/orgs/acme/repos/web/branches/feature%2F423/auto-merge";

test("a day in full: what needs the viewer, what moves, what landed, and who works", async () => {
  Object.assign(answers, { "/orgs/acme/agents": { agents: [reviewer, builder] }, "/orgs/acme/reviewers": { reviewers: [{ agent: { id: "reviewer" }, takes: ["web"] }] }, "/orgs/acme/tasks": { tasks: [{ number: 7, kind: "assigned", title: "Retry", state: "running", agent: { id: "builder" },
    issue: { number: 63, identifier: "ACME-63", title: "Retry" }, createdAt: "2026-12-29T09:00:00Z", startedAt: "2026-12-29T09:00:00Z", inputTokens: 1, outputTokens: 1, spentUSD: "1" }] },
  "/orgs/acme/today": today({ branches: [moving(421, "review"), moving(423, "merge"), moving(417)], issues: [waiting(61, "approval", { drive: { waitingPlan: 2 } }), waiting(62, "answer", { question: "For an hour?" })], landed: [landing(410)] }) });
  await drawToday();
  assert.deepEqual([textOf(".hero-over"), textOf("h1")], [greeting("Noa Levi"), "Four things need you. One agent is at work, and main is live."]);
  assert.deepEqual(textsOf(".agent-chip-name"), ["Builder", "Reviewer"]);
  assert.deepEqual(textsOf(".agent-chip-words"), ["on ACME-63", "reads new pushes"]);
  assert.deepEqual(textsOf("h2"), ["Needs you 4", "In flight 1", "Landed today 1"]);
  assert.deepEqual(cards(), [["feature/421", ["Review"]], ["feature/423", ["Merge"]], ["ACME-61", ["Approve", "Read the plan"]], ["ACME-62", ["Answer it"]]]);
  assert.deepEqual(linksIn(".waiting-card-actions").map(([, href]) => href), ["/acme/web/branches/feature/421?tab=changes", "/acme/issues/ACME-61", "/acme/issues/ACME-62"]);
  assert.deepEqual(textsOf(".button-primary"), ["Merge"], "the page's one primary button");
  assert.deepEqual(textsOf(".list-row-name"), ["feature/417 #417", "feature/410 #410"]);
  assert.equal(textOf(".today-main"), "Main is live");
});

test("the messages that mention the viewer show who, where and their words, and lead to each", async () => {
  const at = "2026-12-29T09:00:00Z", dana = { id: "dana", username: "dana", displayName: "Dana Mor", kind: "user" };
  answers["/orgs/acme/today"] = { ...today(), mentions: { count: 3, mentions: [
    { messageID: "m1", url: "https://console.test/acme/issues/ACME-57#message-m1", author: dana, text: "@Noa can this wait?", mentionedAt: at, issue: { identifier: "ACME-57", title: "Move the export" } },
    { messageID: "m2", url: "https://console.test/acme/web/branches/feature%2F412#message-m2", author: dana, text: "@Noa look", mentionedAt: at, branch: { repository: "web", number: 412, name: "feature/412" } },
    { messageID: "m3", url: "https://console.test/acme/web/deliveries/214#message-m3", text: "@Noa it is live", mentionedAt: at, delivery: { repository: "web", number: 214, target: "production" } }] } };
  await drawToday();
  assert.deepEqual(textsOf("h2"), ["Mentioned you 3"]);
  assert.deepEqual(textsOf(".event-words"), ["Dana Mor mentioned you on ACME-57 Move the export@Noa can this wait?", "Dana Mor mentioned you on #412 feature/412@Noa look", "Someone since gone mentioned you on delivery 214 to production@Noa it is live"]);
  assert.deepEqual(main.querySelectorAll("a.event-subject").map((a) => a.getAttribute("href")), ["/acme/issues/ACME-57#message-m1", "/acme/web/branches/feature%2F412#message-m2", "/acme/web/deliveries/214#message-m3"]);
});

test("things beyond the cards that fit are rows, those of every page read", async () => {
  Object.assign(answers, { "/orgs/acme/today": today({ branches: [1, 2, 3, 4].map((number) => moving(number, "review")), issues: [waiting(61, "resume"), waiting(62, "answer", { question: "For `how` long?" })] }) });
  await drawToday();
  assert.deepEqual(cards().map(([name]) => name), ["feature/1", "feature/2", "feature/3", "feature/4", "ACME-61"]);
  assert.deepEqual([textOf(".list-row-name"), textOf(".list-row-meta")], ["ACME-62", "Builder asks you · “For how long?”"]);
});

test("a review says how much it brings once its diff is counted, and asks once", async () => {
  Object.assign(answers, { "/orgs/acme/today": today({ branches: [moving(426, "review")] }), "/orgs/acme/repos/web/branches/feature%2F426/diff-counts": { additions: 74, deletions: 12, fileCount: 5 } });
  await drawToday();
  assert.equal(textOf(".waiting-card-more"), "2 commits.");
  await settled();
  assert.equal(textOf(".waiting-card-more"), "2 commits, 86 lines changed in 5 files.");
  await drawToday();
  assert.equal(textOf(".waiting-card-more"), "2 commits, 86 lines changed in 5 files.");
  assert.equal(asked.filter((path) => path.endsWith("/diff-counts")).length, 1);
});

test("a review counts the diff of its own repository, where two hold the same head", async () => {
  const branches = [moving(424, "review"), { ...moving(424, "review"), repository: "api" }], counts = (repository) => "/orgs/acme/repos/" + repository + "/branches/feature%2F424/diff-counts";
  Object.assign(answers, { "/orgs/acme/today": today({ branches }), [counts("web")]: { additions: 74, deletions: 12, fileCount: 5 }, [counts("api")]: { additions: 1, deletions: 0, fileCount: 1 } });
  await drawToday();
  await settled();
  assert.deepEqual(textsOf(".waiting-card-more"), ["2 commits, 86 lines changed in 5 files.", "2 commits, 1 line changed in 1 file."]);
});

test("a review whose diff can't be counted says its commits alone, and doesn't ask again", async () => {
  const path = "/orgs/acme/repos/web/branches/feature%2F425/diff-counts";
  answers["/orgs/acme/today"] = today({ branches: [moving(425, "review")] });
  statuses[path] = 503;
  for (let drawCount = 0; drawCount < 2; drawCount++) {
    await drawToday();
    await settled();
    assert.equal(textOf(".waiting-card-more"), "2 commits.");
  }
  assert.equal(asked.filter((read) => read === path).length, 1);
});

test("a day shows without the reviewers where they can't be read", async () => {
  Object.assign(answers, { "/orgs/acme/agents": { agents: [reviewer] } });
  statuses["/orgs/acme/reviewers"] = 500;
  await drawToday();
  assert.deepEqual(textsOf(".agent-chip-words"), ["free"]);
});

test("a branch that the queue took out says why, and leads to its page rather than merging again", async () => {
  const takenOut = moving(423, "merge");
  Object.assign(takenOut.branch, { autoMergeEnded: { reason: "ejected", annotation: "test" }, stops: stopsAt("queue", { state: "failed", message: "test failed on candidate #17" }) });
  answers["/orgs/acme/today"] = today({ branches: [takenOut] });
  await drawToday();
  assert.deepEqual(cards(), [["feature/423", ["See why"]]]);
  assert.equal(textOf(".waiting-card-more"), "Its check test failed with main merged in.");
  assert.deepEqual(linksIn(".waiting-card-actions"), [["See why", "/acme/web/branches/feature/423"]]);
});

test("a press settles what waits: Cobranch does it, and the day draws again without it", async (t) => {
  const drives = "/orgs/acme/issues/61/drive", cases = [
    { name: "a merge", words: "Merge", day: { branches: [moving(423, "merge")] }, want: ["PUT", queue, {}] },
    { name: "a plan's yes", words: "Approve", day: { issues: [waiting(61, "approval", { drive: { waitingPlan: 2 } })] }, want: ["POST", drives + "/plans/2/approve", undefined] },
    { name: "going on", words: "Resume", day: { issues: [waiting(61, "resume")] }, want: ["POST", drives + "/resume", undefined] },
  ];
  for (const { name, words, day, want } of cases) {
    await t.test(name, async () => {
      sent.length = 0;
      answers["/orgs/acme/today"] = today(day);
      statuses[want[1]] = 409;
      await drawToday();
      press(words);
      await settled();
      assert.deepEqual([textOf(".notice"), cards().length], ["Refused", 1], "said why it couldn't");
      delete statuses[want[1]];
      Object.assign(answers, { [want[1]]: {}, "/orgs/acme/today": today() });
      press(words);
      await settled();
      assert.deepEqual(sent, [want, want]);
      assert.deepEqual([cards(), textOf(".hero-title").slice(0, 18)], [[], "Nothing needs you."]);
    });
  }
});

test("who works on the issues of one repository alone answers their agents, and reads what those are on", async () => {
  const day = today({ issues: [waiting(61, "approval", { drive: { waitingPlan: 2 } })] });
  Object.assign(answers, { "/orgs/acme/today": day, "/orgs/acme/agents": { agents: [builder] }, "/orgs/acme/issues": { issues: [{ ...day.issues.issues[0].issue, viewerPermissions: ["issues.read", "issues.write"] }] } });
  await drawToday(["org.read", "agents.assign"]);
  assert.deepEqual([cards(), textsOf(".agent-chip-words")], [[["ACME-61", ["Approve", "Read the plan"]]], ["waits on ACME-61"]]);
});

test("a branch to fix leads to what is wrong with it: the review, or the runs", async (t) => {
  const cases = [{ name: "a review that asked for changes", at: "review", want: "?tab=changes" }, { name: "a check that failed", at: "checks", want: "?tab=jobs" }, { name: "a conflict in the queue", at: "queue", want: "" }];
  for (const { name, at, want } of cases) {
    await t.test(name, async () => {
      const fix = moving(424, "fix");
      Object.assign(fix.branch.stops, { at, [at]: { ...fix.branch.stops[at], state: "failed" } });
      answers["/orgs/acme/today"] = today({ branches: [fix] });
      await drawToday();
      assert.equal(main.querySelector(".waiting-card-actions a").getAttribute("href"), "/acme/web/branches/feature/424" + want);
    });
  }
});

test("a chip opens what its agent is on", async () => {
  const issue = { number: 63, identifier: "ACME-63", title: "Retry a `webhook`", kind: "issue", assignee: { id: "builder" }, drive: { state: "needs_you", needs: "answer" } };
  Object.assign(answers, { "/orgs/acme/agents": { agents: [builder, reviewer] }, "/orgs/acme/issues": { issues: [issue] } });
  await drawToday();
  assert.deepEqual(textsOf(".agent-chip-words"), ["waits on ACME-63", "free"]);
  main.querySelector(".agent-chip").click();
  const glance = document.body.querySelector(".agent-glance");
  assert.deepEqual([textOf(".agent-glance-title", glance), textOf(".agent-glance-besides", glance)], ["ACME-63 Retry a webhook", "It holds one issue."]);
  assert.deepEqual(glance.querySelectorAll("a").map((a) => [wordsOf(a), a.getAttribute("href")]), [["Open ACME-63", "/acme/issues/ACME-63"], ["Its page", "/acme/agents/builder"]]);
  main.querySelector(".agent-chip").click(); // a Popover that stays open holds back the page's next draw
});

test("a chip for six agents, and the way to the others; none without an agent", async () => {
  answers["/orgs/acme/agents"] = { agents: Array.from({ length: 8 }, (_, i) => ({ id: "a" + i, name: "Agent " + i })) };
  await drawToday();
  assert.equal(textsOf(".agent-chip").length, 6);
  assert.deepEqual(linksIn(".agent-chips"), [["2 more", "/acme/agents"]]);
  answers["/orgs/acme/agents"] = { agents: [{ id: "a1", name: "Old", retiredAt: "2026-12-01T09:00:00Z" }] };
  await drawToday();
  assert.equal(main.querySelector(".agent-chips"), null);
});

test("nothing needs the viewer: what they answered since the morning, and what moves", async () => {
  answers["/orgs/acme/today"] = today({ branches: [moving(417)], mains: [{ repository: "web", main: { state: "failed" } }, { repository: "docs", main: { state: "live" } }], answered: { ...none, reviewCount: 2, mergedBranchCount: 1 } });
  await drawToday();
  assert.equal(textOf("h1"), "Nothing needs you. One branch moves without you, and main’s delivery failed in web.");
  assert.deepEqual(linksIn("h1"), [["main’s delivery failed in web", "/acme/web/environments"]]);
  assert.deepEqual([main.querySelector(".waiting-cards"), textOf(".hint")], [null, "You answered everything since this morning: two reviews and one merge."]);
});

test("main unwell in several repositories leads to those", async () => {
  answers["/orgs/acme/today"] = today({ mains: ["web", "docs"].map((repository) => ({ repository, main: { state: "unhealthy" } })) });
  await drawToday();
  assert.deepEqual(linksIn("h1"), [["main is unwell", "/acme/repos"]]);
});

test("the first day offers the ways forward that the viewer may take", async (t) => {
  const code = ["Bring code", "New repository", "/acme/new"], people = ["Bring people", "Invite someone", "/acme/settings/members"], agents = ["Bring agents", "New agent", "/acme/agents"];
  const cases = [
    { name: "all of them, for an owner", holds: everything, want: [code, people, agents] }, { name: "one, for whoever may only make repositories", holds: ["org.read", "repos.create"], want: [code] },
    { name: "none, for a reader, who learns why there is nothing", holds: ["org.read"], want: [] },
  ];
  for (const { name, holds, want } of cases) {
    await t.test(name, async () => {
      answers["/orgs/acme/today"] = { ...today({ mains: [] }), issues: undefined };
      await drawToday(holds);
      assert.equal(textOf(".hero-title").slice(0, 21), "Welcome to Acme, Noa.");
      assert.deepEqual(main.querySelectorAll(".empty-state").map((state) => [textOf(".empty-state-title", state), ...state.querySelectorAll("a").flatMap((a) => [wordsOf(a), a.getAttribute("href")])]), want);
      assert.equal(main.querySelectorAll(".line-stop").length, 6, "the line of a branch's stops");
    });
  }
});

test("Show more reads on, keeps what it brought as the page draws again, and says why it can't", async () => {
  Object.assign(answers, { "/orgs/acme/today": today({ branches: [moving(9)] }), "/orgs/acme/today/2": today({ branches: [moving(8)] }) });
  links["/orgs/acme/today"] = "2";
  await drawToday();
  statuses["/orgs/acme/today/2"] = 500;
  press("Show more");
  await settled();
  assert.deepEqual([textsOf(".list-row-name"), textOf(".notice")], [["feature/9 #9"], "Refused"]);
  delete statuses["/orgs/acme/today/2"];
  press("Show more");
  await settled();
  assert.deepEqual([textsOf(".list-row-name"), textsOf("button")], [["feature/9 #9", "feature/8 #8"], []]);
});

// followed runs what in a page whose clock stands still for apis, which done lets go on by millis. While an interval waits, a
// mocked setTimeout without a delay never fires.
async function followed(what, apis = ["setTimeout"]) {
  mock.timers.enable({ apis });
  try {
    const done = async (millis = 0) => { mock.timers.tick(millis); for (let i = 0; i < 200; i++) await Promise.resolve(); };
    const drawn = drawToday();
    await done();
    await drawn;
    await done();
    await what(done);
  } finally {
    mock.timers.reset();
  }
}

test("it draws again once the day, an agent or a task changed, and asks about no more than three lists", async () => {
  answers["/orgs/acme/today/2"] = today({ branches: [moving(8)] });
  links["/orgs/acme/today"] = "2";
  await followed(async (done) => {
    press("Show more");
    await done();
    await done();
    const lists = ["/orgs/acme/today", "/orgs/acme/agents", "/orgs/acme/tasks"];
    answers["/orgs/acme/today"] = today({ branches: [moving(421)] });
    assert.equal(lists.filter(change).length, 2, "two of them, beside the second page, asked about at once");
    await done();
    await done(250);
    assert.deepEqual(textsOf(".list-row-name"), ["feature/421 #421", "feature/8 #8"]);
  });
});

test("an agent's words change once it reviews pushes", async () => {
  answers["/orgs/acme/agents"] = { agents: [reviewer] };
  await followed(async (done) => {
    assert.deepEqual(textsOf(".agent-chip-words"), ["free"]);
    answers["/orgs/acme/reviewers"] = { reviewers: [{ agent: { id: "reviewer" }, takes: ["web"] }] };
    await done(turnMillis);
    assert.ok(change("/orgs/acme/reviewers"), "its turn to be asked about");
    await done();
    await done(250);
    assert.deepEqual(textsOf(".agent-chip-words"), ["reads new pushes"]);
  }, ["setTimeout", "setInterval"]);
});

test("a change that arrived before Show more doesn't take away what it brought", async () => {
  Object.assign(answers, { "/orgs/acme/today": today({ branches: [moving(9)] }), "/orgs/acme/today/2": today({ branches: [moving(8)] }) });
  links["/orgs/acme/today"] = "2";
  await followed(async (done) => {
    assert.ok(change("/orgs/acme/today"));
    await done();
    const release = hold("/orgs/acme/today", 1);
    await done(250);
    press("Show more");
    await done();
    assert.equal(textsOf(".list-row-name").length, 2, "what Show more brought");
    release();
    await done();
    assert.deepEqual(textsOf(".list-row-name"), ["feature/9 #9", "feature/8 #8"]);
  });
});

test("an address that names a period leads to the month, which was here once", async () => {
  const replaced = mock.method(history, "replaceState", () => {});
  location.search = "?period=2026-11";
  await drawToday();
  assert.equal(replaced.mock.calls[0]?.arguments.at(-1), "/acme/activity/month?period=2026-11");
  assert.ok(!asked.includes("/orgs/acme/today"));
});
