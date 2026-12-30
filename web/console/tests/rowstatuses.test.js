// Tests of how the Console's rows and cards say how a thing stands and who is behind it, through the builders of
// lib/ui/status.js and lib/ui/people.js: a task (lib/agent.js, lib/agentpage.js, lib/chat.js), a run (lib/runs.js), a review
// (lib/reviews.js) and an issue on the board (lib/issueboard.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { ScrolledPage } from "./support/scrolledpage.js";

new ScrolledPage();
document.createTextNode = (text) => text;
globalThis.window = globalThis;
globalThis.location = new URL("https://console.test/acme");
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.addEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;

const answers = {}; // what the fake REST API answers, by the end of a path; any other isn't found
globalThis.fetch = async (url) => {
  const { pathname } = new URL(url), found = Object.keys(answers).find((path) => pathname.endsWith(path));
  return { status: found ? 200 : 404, ok: !!found, headers: { get: () => null }, json: async () => answers[found] ?? { title: "Not Found" } };
};
const { setConfig } = await import("../public/assets/lib/state.js");
setConfig({ restURL: "https://api.test" });
const { taskWord } = await import("../public/assets/lib/agent.js");
const { showAgent } = await import("../public/assets/lib/agentpage.js");
const { threadBoard } = await import("../public/assets/lib/chat.js");
const { h } = await import("../public/assets/lib/dom.js");
const { cardOf } = await import("../public/assets/lib/issueboard.js");
const { commitReviews } = await import("../public/assets/lib/reviews.js");
const { branchJobs, runsTable, runStatus } = await import("../public/assets/lib/runs.js");

const settled = async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate); };
const org = { slug: "acme", name: "Acme" };
const at = { run: (number) => "/acme/web/runs/" + number, commit: (sha) => "/acme/web/commit/" + sha, branchPage: (name) => "/acme/web/branches/" + name, branchIcon: () => h("span") };
const noa = { id: "u1", displayName: "Noa Levi", username: "noa" };
const moment = "2026-12-27T10:00:00Z";
// standingOf is how a Status word or a Status icon stands: its tone and its word, which an icon alone says as its name.
const standingOf = (el) => [/status-(?:word|icon)-(neutral|info|success|warning|danger|ai|merged)\b/.exec(el.className)[1], el.textContent || el.children[0].getAttribute("aria-label")];
// faceOf is an avatar's kind and the name it, or the link that holds it, says to assistive technology.
const faceOf = (el) => [/avatar-(person|agent|machine|unclaimed)/.exec(el.className)[1], el.getAttribute("aria-label") ?? el.parentElement.getAttribute("aria-label")];

test("a task says how it stands, in violet while it works, on its agent's page and where a message asked for it", async (t) => {
  const cases = [
    { state: "queued", want: ["neutral", "Queued"] },
    { state: "running", want: ["ai", "Working"] },
    { state: "waiting", want: ["warning", "Waiting"], wantInChat: ["warning", "Waiting for an answer"] },
    { state: "succeeded", want: ["success", "Done"] },
    { state: "failed", want: ["danger", "Failed"] },
    { state: "cancelled", want: ["neutral", "Cancelled"] },
  ];
  for (const { state, want, wantInChat = want } of cases) {
    await t.test(state, async (t) => {
      assert.deepEqual(standingOf(taskWord(state)), want);
      t.mock.timers.enable({ apis: ["setTimeout"] }); // the conversation reads its tasks again every few seconds
      answers["/tasks/7"] = { number: 7, version: 1, state, startedAt: moment, inputTokens: 1 };
      const thread = h("div");
      threadBoard({ chat: "/orgs/acme/agents/a1/conversation" }, { signal: new AbortController().signal, fail: assert.fail, attach: (view) => thread.append(view.el) })
        .place({ id: "t1", version: 1, messages: [{ id: "m1", version: 1, body: "Go", author: noa, createdAt: moment, askedTaskNumber: 7 }] });
      await settled();
      assert.deepEqual(standingOf(thread.querySelector(".message-asked").querySelector(".status-word")), wantInChat);
    });
  }
});

test("an agent's page draws it at work while a task of its works", async (t) => {
  const cases = [
    { name: "at work", tasks: [{ number: 7, state: "running", startedAt: moment, inputTokens: 1 }], avatar: "avatar-agent-working", says: "Builder is working." },
    { name: "with a task that waits for a person", tasks: [{ number: 7, state: "waiting", startedAt: moment }], avatar: "avatar-agent-free", says: "Builder asked a question, and waits for the answer." },
    { name: "free", tasks: [{ number: 7, state: "succeeded", startedAt: moment, endedAt: moment }], avatar: "avatar-agent-free", says: "Builder is free." },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      Object.assign(answers, { "/agents/a1": { id: "a1", name: "Builder", username: "builder", builtIn: true, model: "m", secrets: {}, roles: [] }, "/tasks": { tasks: c.tasks.map((task) => ({ title: "Plan", agent: { id: "a1" }, createdAt: moment, ...task })) } });
      const main = h("main");
      await showAgent(org, main, () => false, "a1", "tasks");
      const hero = main.querySelector(".hero");
      assert.ok(hero.querySelector(".avatar").className.split(" ").includes(c.avatar), hero.querySelector(".avatar").className);
      assert.equal(hero.querySelector("h1").textContent, c.says);
    });
  }
});

const runOf = (state, more) => ({ number: 9, state, ref: "refs/heads/fix", sha: "9f3c2e1", job: { id: "j1", displayName: "test" }, definition: { kind: "pod" }, trigger: { kind: "push" }, queuedAt: moment, ...more });

test("a run says how it stands, and why under the pointer", async (t) => {
  const startProblem = { reason: "No node has room", stalled: true };
  const cases = [
    { name: "waiting", run: runOf("waiting"), want: ["neutral", "Pending"], title: "Waiting" },
    { name: "running", run: runOf("running", { startedAt: moment }), want: ["info", "In progress"], title: "Running" },
    { name: "succeeded", run: runOf("succeeded", { endedAt: moment }), want: ["success", "Successful"], title: "Succeeded" },
    { name: "failed", run: runOf("failed", { endedAt: moment, reason: "step lint exited 1" }), want: ["danger", "Failed"], title: "Failed: Step lint exited 1" },
    { name: "one that can't start", run: runOf("queued", { startProblem }), want: ["warning", "Can't start"], wantInCard: ["neutral", "Queued"], title: "Queued: No node has room" },
  ];
  for (const { name, run, want, title, wantInCard = [want[0], title] } of cases) {
    await t.test(name, async (t) => {
      const drawn = runStatus(run);
      assert.deepEqual([standingOf(drawn), drawn.getAttribute("title")], [want, title]);
      t.mock.timers.enable({ apis: ["setTimeout"] }); // a run's times are kept current every second
      Object.assign(answers, { "/runs": { runs: [run] }, "/commits/9f3c2e1": { annotations: [] } });
      const [card] = await branchJobs("/orgs/acme/repos/web", at, { name: "fix", head: "9f3c2e1" }, () => false, assert.fail, () => {});
      const row = card.querySelector(".list-row");
      assert.deepEqual([standingOf(row.querySelector(".status-icon")), faceOf(row.querySelector(".avatar"))], [wantInCard, ["machine", null]]);
    });
  }
});

test("a run's row names whoever caused it", async (t) => {
  const cases = [
    { name: "a person", more: { causedBy: noa }, want: ["person", "Noa Levi"] },
    { name: "an agent", more: { causedBy: { id: "a1", displayName: "Builder", kind: "agent" } }, want: ["agent", "Builder"] },
    { name: "its job's schedule", more: { trigger: { kind: "schedule" } }, want: ["machine", "test, on its schedule"] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answers["/runs"] = { runs: [runOf("succeeded", { endedAt: moment, ...c.more })] };
      const { table, load } = runsTable("/orgs/acme/repos/web", at, assert.fail);
      await load("/orgs/acme/repos/web/runs", false);
      assert.deepEqual(faceOf(table.querySelector(".avatar")), c.want);
    });
  }
});

test("a review draws its reviewer by what they are", async (t) => {
  const cases = [
    { name: "a person", kind: "user", byPerson: true, want: "person", isMarked: false },
    { name: "an agent the page doesn't list", kind: "agent", byPerson: false, want: "agent", isMarked: true },
    { name: "an API key", kind: "api_key", byPerson: false, want: "machine", isMarked: true },
    { name: "a job", kind: "job", byPerson: false, want: "machine", isMarked: true },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const review = { reviewer: { id: "p9", displayName: "Rey", username: "rey" }, reviewerKind: c.kind, byPerson: c.byPerson, state: "approved", submittedAt: moment };
      const header = commitReviews("/orgs/acme/repos/web", { sha: "9f3c2e1", reviews: [review] }, () => false, assert.fail, { at }).querySelector(".review-header");
      assert.equal(faceOf(header.querySelector(".avatar"))[0], c.want);
      assert.equal(header.querySelectorAll(".pill").some((el) => el.textContent === "Not a person"), c.isMarked);
    });
  }
});

test("a card on the board names whom its issue is assigned to", () => {
  const shown = { properties: ["identifier", "assignee"], groupBy: ["status"], sort: [] };
  const card = cardOf({ org, shown, can: () => false }, { number: 42, identifier: "ACME-42", title: "Say why", status: "todo", assignee: noa, labels: [], branches: [] });
  assert.deepEqual(faceOf(card.querySelector(".avatar")), ["person", "Noa Levi"]);
});
