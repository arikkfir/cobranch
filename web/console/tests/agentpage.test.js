// Tests of an agent's page (lib/agentpage.js) as it draws what the API answers: how it stands over its parts' Tiles, then
// what it is on now, its issues, its tasks and its setup, for viewers who may do more and less. What the page says is in
// agentpagesentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, asked, settled, statuses } from "./support/shell.js";

const { setMe } = await import("../public/assets/lib/state.js");
const { h } = await import("../public/assets/lib/dom.js");
const { agentPartOf, showAgent } = await import("../public/assets/lib/agentpage.js");
setMe({ id: "u9", displayName: "Rosa" });
globalThis.DOMParser = class { parseFromString() { return { body: { childNodes: [] } }; } }; // reads the agent's notes, whose words no test asks for

const org = { slug: "acme", name: "Acme" }, prefix = "/orgs/acme";
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
const builder = { id: "a1", name: "Builder", username: "builder", description: "Works issues", instructions: "Be brief", model: "large", provider: "anthropic", cap: "8.00", secrets: { NPM: "npm" }, version: 1 };
const nameOf = { id: "a1", kind: "agent", displayName: "Builder", username: "builder" }, noa = { id: "u1", kind: "user", displayName: "Noa", username: "noa" };
const issue = { number: 61, identifier: "KF-61", title: "Rotate `keys`" };
const running = { number: 3, version: 5, agent: nameOf, kind: "assigned", title: "KF-61 Rotate `keys`", state: "running", createdAt: ago(8), startedAt: ago(6), inputTokens: 9, spentUSD: "1.12", cap: "8.00", assignedBy: noa, issue: { ...issue, taskIndex: 2 }, repositorySlug: "web", branch: "kf-61", branchNumber: 7 };
const ended = { number: 2, version: 2, agent: nameOf, kind: "assigned", title: "Plan KF-61 Rotate `keys`", state: "succeeded", createdAt: ago(99), startedAt: ago(90), endedAt: ago(60), spentUSD: "0.42", summary: "Two parts.\n\nMore.", assignedBy: noa, issue: { ...issue, taskIndex: 1 } };
const capped = { ...ended, number: 1, title: "Sort the week", state: "failed", capReached: true, summary: "", reason: "It reached its cap.", spentUSD: "8", issue: undefined };
const heldOf = (drive, more) => ({ ...issue, id: "i61", kind: "issue", version: 12, assignee: nameOf, drive: { paused: false, ...drive }, ...more });
const drive = { state: "working", createdAt: ago(200), assignedBy: noa, plans: [{ number: 2, state: "approved" }], spentUSD: "4.02", notes: { artifactID: "f1", version: 3 } };
const entries = [{ seq: 1, kind: "input", createdAt: ago(6), body: { text: "Rotate them" } }, { seq: 2, kind: "turn", createdAt: ago(5), body: { thoughts: "The clock differs.\nBy a second.", calls: [{ id: "c1", name: "read", arguments: { filePath: "rotate.go" } }, { id: "c2", name: "shell", arguments: { command: "go test ./..." } }] } },
  { seq: 3, kind: "result", createdAt: ago(4), body: { callId: "c1", text: "a\nb\nc" } }];
const everything = ["org.read", "issues.read", "issues.write", "agents.assign", "org.manage", "org.principals.manage"];

// sent are the changes that the page sends, each its method, its path, its body and the version it changes, and olderPaths
// is where the list at each path goes on.
const sent = [], olderPaths = {}, read = globalThis.fetch;
globalThis.fetch = (url, options = {}) => {
  const path = new URL(url, location.href).pathname.replace(/^\/v1/, "");
  if (!options.method || options.method === "GET") return read(url, options).then((r) => ({ ...r, headers: { get: (name) => (name === "Link" && olderPaths[path] ? `</v1${olderPaths[path]}>; rel="next"` : r.headers.get(name)) } }));
  sent.push([options.method, new URL(url, location.href).pathname.replace(/^\/v1\/orgs\/acme/, ""), options.body ? JSON.parse(options.body) : undefined, options.headers?.["If-Match"]]);
  return Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, json: async () => ({}) });
};

beforeEach(() => {
  asked.length = sent.length = 0;
  Object.assign(answers, { [prefix + "/agents/a1"]: builder, [prefix + "/tasks"]: { tasks: [running, ended, capped] }, [prefix + "/issues"]: { issues: [heldOf({ state: "working" })] }, [prefix + "/issues/61/drive"]: drive,
    [prefix + "/spend"]: { agents: [{ agent: nameOf, tasks: 3, spentUSD: "9.54", outcomes: { succeededCount: 1, failedCount: 1, cappedCount: 1, cancelledCount: 0, activeCount: 1 } }], models: [] },
    [prefix + "/tasks/3/transcript"]: { entries }, [prefix + "/artifacts/f1"]: { id: "f1", title: "Notes", head: 3 }, [prefix + "/artifacts/f1/versions/3"]: { number: 3, createdAt: ago(4), html: "<p>Compare it.</p>" },
    [prefix + "/model-providers"]: { modelProviders: [{ name: "anthropic", secretName: "KEY" }] }, [prefix + "/models"]: { models: [{ provider: "anthropic", name: "large" }] } });
});

// drawn is the part of the page as it draws for a viewer who holds permissions at the organization, and held on the repository of
// its issues, which say so.
async function drawn(part = "", permissions = everything, held = permissions) {
  const main = h("main"), viewerPermissions = held.filter((p) => p.startsWith("issues."));
  org.viewerIssuePermissions = viewerPermissions;
  answers[prefix + "/issues"] = { issues: answers[prefix + "/issues"].issues.map((of) => ({ ...of, viewerPermissions })) };
  document.body.append(main);
  await showAgent(org, main, (p) => permissions.includes(p), "a1", part);
  for (let i = 0; i < 4; i++) await settled();
  return main;
}
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
const textsOf = (el, selector) => el.querySelectorAll(selector).map(wordsOf);
const buttonOf = (el, words) => el.querySelectorAll("button").find((button) => wordsOf(button) === words);

test("agentPartOf", () => assert.deepEqual([[], ["issues"], ["tasks"], ["setup"], ["tasks", "x"], ["toString"], ["nothing"]].map(agentPartOf), ["", "issues", "tasks", "setup", null, null, null]));

test("what an agent is on now: its task on an issue, step by step, with its notes and its last tasks", async () => {
  const main = await drawn();
  assert.deepEqual([wordsOf(main.querySelector("h1")), wordsOf(main.querySelector(".hero-under"))], ["Builder is working on KF-61.", "Works issues. It holds one issue."]);
  assert.deepEqual(textsOf(main, ".tile"), ["NowOn KF-61", "Issues1 that it holds", "Tasks3 this month, 1 succeeded", "Setuplarge \u00b7 $8.00 a task"]);
  assert.deepEqual(main.querySelectorAll(".tile").map((tile) => tile.getAttribute("href")), ["", "/issues", "/tasks", "/setup"].map((part) => "/acme/agents/a1" + part));
  const work = main.querySelector(".agent-work-words");
  assert.deepEqual([wordsOf(work.querySelector("h2")), work.querySelector("h2 a").getAttribute("href"), wordsOf(work.querySelector("p"))],
    ["Rotate keys web #7", "/acme/agents/a1/tasks/3", "Its second task on KF-61, which Noa assigned it. It may do no more than Noa may."]);
  assert.deepEqual(textsOf(main, ".line-stop-word"), ["Assigned", "Plans", "Works", "Done"]);
  assert.deepEqual(textsOf(main, ".agent-work-facts > span"), ["This task $1.12 of $8.00", "The issue $4.02", "Turn 1", "On large"]);
  assert.deepEqual(textsOf(main, ".deed-line"), ["Thought The clock differs.", "Read rotate.go3 lines", "Running go test ./...running"]);
  assert.equal(main.querySelector(".agent-deeds header a").getAttribute("href"), "/acme/agents/a1/tasks/3");
  assert.deepEqual(textsOf(main, ".agent-listed h2"), ["Lately"]);
  assert.deepEqual(textsOf(main, ".agent-listed .list-row-title"), ["Plan KF-61 Rotate keys", "Sort the week"]);
  assert.equal(wordsOf(main.querySelectorAll(".card-title").at(-1)), "Its notes on KF-61");
  assert.equal(main.querySelector(".notice a").getAttribute("href"), "/acme/issues/KF-61");
});

test("a step stays open while the page draws again", async () => {
  const main = h("main"), kept = {};
  document.body.append(main);
  const draw = async () => { await showAgent(org, main, () => true, "a1", "", kept); for (let i = 0; i < 4; i++) await settled(); };
  await draw();
  const step = main.querySelector(".deeds details");
  step.open = true;
  step.dispatchEvent({ type: "toggle", currentTarget: step });
  await draw();
  assert.ok(main.querySelector(".deeds details").open);
  assert.equal(asked.filter((path) => path.endsWith("/transcript")).length, 1);
});

test("who directs agents pauses its work, lets it go on, or takes the issue, and whoever manages it ends its task", async (t) => {
  await t.test("pause", async () => {
    buttonOf(await drawn(), "Pause").click();
    await settled();
    assert.deepEqual(sent, [["POST", "/issues/61/drive/pause", undefined, undefined]]);
  });
  await t.test("let it go on", async () => {
    answers[prefix + "/tasks"] = { tasks: [ended] };
    Object.assign(answers, { [prefix + "/issues"]: { issues: [heldOf({ state: "working", paused: true })] }, [prefix + "/issues/61/drive"]: { ...drive, pausedAt: ago(1), pausedBy: noa } });
    const main = await drawn();
    assert.equal(wordsOf(main.querySelector("h1")), "Builder is paused on KF-61.");
    buttonOf(main, "Let it go on").click();
    await settled();
    assert.deepEqual(sent.at(-1), ["POST", "/issues/61/drive/resume", undefined, undefined]);
  });
  await t.test("take the issue", async () => {
    buttonOf(await drawn(), "Assign to me").click();
    const dialog = document.querySelector("dialog");
    assert.equal(wordsOf(dialog.querySelector("h2")), "Take KF-61 from Builder?");
    dialog.querySelector("form").dispatchEvent({ type: "submit", preventDefault() {} });
    await settled();
    assert.deepEqual(sent.at(-1).filter((_, i) => i !== 2), ["PATCH", "/issues/61", '"12"']);
    dialog.remove();
  });
  await t.test("end the task", async () => {
    buttonOf(await drawn(), "End this task").click();
    const dialog = document.querySelector("dialog");
    dialog.querySelector("form").dispatchEvent({ type: "submit", preventDefault() {} });
    await settled();
    assert.deepEqual(sent.at(-1), ["POST", "/tasks/3/cancel", undefined, '"5"']);
    dialog.remove();
  });
  await t.test("one who only reads", async () => assert.deepEqual(textsOf(await drawn("", ["org.read", "issues.read"]), "button"), []));
});

test("an agent that stands still on an issue leads to what it waits for", async () => {
  answers[prefix + "/tasks"] = { tasks: [ended] };
  Object.assign(answers, { [prefix + "/issues"]: { issues: [heldOf({ state: "needs_you", needs: "approval" })] }, [prefix + "/issues/61/drive"]: { ...drive, state: "needs_you", needs: "approval", plans: [{ number: 1, state: "waiting" }], notes: undefined } });
  const main = await drawn(), reading = await drawn("", ["org.read", "issues.read"]);
  assert.equal(wordsOf(main.querySelector(".hero-under")), "Works issues. It holds one issue.");
  assert.deepEqual(main.querySelector(".agent-work-actions").children.map(wordsOf), ["Read its plan for KF-61", "Pause", "Assign to me"]);
  assert.deepEqual([main.querySelectorAll(".agent-deeds").length, asked.some((path) => path.endsWith("/transcript"))], [0, false]);
  assert.deepEqual([wordsOf(reading.querySelector(".hero-under")), reading.querySelectorAll(".agent-work-actions").length], ["Works issues. It holds one issue.", 0]);
});

test("an agent's page follows the viewer's role on its issues' repository", async (t) => {
  const cases = [{ name: "who writes on them", held: ["issues.read", "issues.write"], tiles: ["Now", "Waits for you", "Issues"], actions: ["Read its plan for KF-61", "Pause", "Assign to me"] },
    { name: "who only reads them", held: ["issues.read"], tiles: ["Now", "Waits for an answer", "Issues"], actions: [] }];
  for (const { name, held, tiles, actions } of cases) {
    await t.test(name, async () => {
      answers[prefix + "/tasks"] = { tasks: [ended] };
      Object.assign(answers, { [prefix + "/issues"]: { issues: [heldOf({ state: "needs_you", needs: "approval" })] }, [prefix + "/issues/61/drive"]: { ...drive, state: "needs_you", needs: "approval", plans: [{ number: 1, state: "waiting" }], notes: undefined } });
      const main = await drawn("", ["org.read", "agents.assign"], held);
      assert.deepEqual([tiles.every((words) => textsOf(main, ".tile").some((tile) => tile.includes(words))), main.querySelector(".agent-work-actions")?.children.map(wordsOf) ?? []], [true, actions]);
    });
  }
});

test("a task that somebody asked in private says no more than that, and isn't read", async () => {
  answers[prefix + "/tasks"] = { tasks: [{ number: 4, agent: nameOf, state: "running", private: true, startedAt: ago(2), createdAt: ago(2) }] };
  const main = await drawn("", ["org.read"]);
  assert.deepEqual([wordsOf(main.querySelector("h1")), wordsOf(main.querySelector(".agent-work-words"))], ["Builder is answering somebody in private.", "Asked for in privateSomebody asked it in a private conversation, which nobody else reads."]);
  assert.deepEqual([main.querySelectorAll(".agent-work-words a").length, asked.filter((path) => path.includes("/tasks/")).length], [0, 0]);
});

test("an agent on nothing", async (t) => {
  const cases = [
    { name: "free", agent: builder, h1: "Builder is free.", title: "Nothing right now", gives: false }, { name: "free, with no word on what it is for", agent: { ...builder, description: "" }, h1: "Builder is free.", title: "Nothing right now", gives: false, saidCount: 0 },
    { name: "without a model", agent: { ...builder, model: undefined }, h1: "Builder has no model yet.", title: "It needs a model first", gives: true },
    { name: "retired", agent: { ...builder, retiredAt: ago(9), repositoryID: "r1", repositorySlug: "docs" }, h1: "Builder is retired.", title: "It takes no task" },
  ];
  for (const { name, agent, h1, title, gives, saidCount = 1 } of cases) {
    await t.test(name, async () => {
      Object.assign(answers, { [prefix + "/agents/a1"]: agent, [prefix + "/tasks"]: { tasks: [] }, [prefix + "/issues"]: { issues: [] } });
      const main = await drawn();
      assert.deepEqual([wordsOf(main.querySelector("h1")), wordsOf(main.querySelector(".empty-state h2, .empty-state h3")), buttonOf(main, "Give it work")?.disabled, main.querySelectorAll(".hero-under").length], [h1, title, gives, saidCount]);
    });
  }
});

test("an agent that works in one repository alone has no chat here", async () => {
  assert.ok(buttonOf(await drawn(), "Chat with Builder"));
  answers[prefix + "/agents/a1"] = { ...builder, repositoryID: "r1", repositorySlug: "docs" };
  const main = await drawn();
  assert.deepEqual([buttonOf(main, "Chat with Builder"), !!buttonOf(main, "Give it work")], [undefined, true]);
});

test("the issues it holds, each with how it stands on it, why it holds it and what that came to", async () => {
  const planned = heldOf({ state: "needs_you", needs: "approval" }, { number: 62, identifier: "KF-62", title: "Say why", epic: { number: 60, identifier: "KF-60" } });
  answers[prefix + "/issues"] = { issues: [heldOf({ state: "working" }), planned] };
  const main = await drawn("issues");
  assert.deepEqual(main.querySelectorAll(".list-row").map((row) => [wordsOf(row.querySelector("code")), row.querySelector(".list-row-name").getAttribute("href"), wordsOf(row.querySelector(".list-row-meta")), ...row.querySelector(".list-row-ends").children.map(wordsOf)]), [
    ["KF-61", "/acme/issues/KF-61", "At work, for 6 min", "Working", "Assigned by Noa", "$4.02"], ["KF-62", "/acme/issues/KF-62", "Its plan waits for a yes", "Needs you", "In epic KF-60", "\u2013"]]);
});

test("no issue, and no Tile of them for one who reads none", async () => {
  answers[prefix + "/issues"] = { issues: [] };
  assert.equal(wordsOf((await drawn("issues")).querySelector(".empty-state h2, .empty-state h3")), "It holds no issue");
  const main = await drawn("", ["org.read"]);
  assert.deepEqual([textsOf(main, ".tile").length, asked.filter((path) => path.endsWith("/issues")).length], [3, 1]);
});

test("its tasks, the newest first, and more of them on asking", async () => {
  const many = Array.from({ length: 30 }, (_, n) => ({ ...ended, number: 40 - n, title: "Task " + (40 - n), issue: undefined }));
  answers[prefix + "/tasks"] = { tasks: [{ ...running, number: 41 }, capped, ...many].sort((a, b) => b.number - a.number) };
  const main = await drawn("tasks"), rows = () => main.querySelectorAll(".list-row");
  assert.deepEqual([wordsOf(rows()[0].querySelector(".list-row-title")), rows()[0].querySelector(".list-row-name").getAttribute("href"), ...rows()[0].querySelector(".list-row-ends").children.map(wordsOf)], ["KF-61 Rotate keys", "/acme/agents/a1/tasks/41", "Working", "From Noa", "for 6 min", "$1.12"]);
  assert.deepEqual([wordsOf(rows()[1].querySelector(".list-row-meta")), rows().length], ["Two parts.", 25]);
  buttonOf(main, "Show more").click();
  await settled();
  assert.deepEqual([rows().length, buttonOf(main, "Show more")], [32, undefined]);
  assert.deepEqual([wordsOf(rows().at(-1).querySelector(".list-row-meta")), wordsOf(rows().at(-1).querySelector(".list-row-ends").children[0])], ["It reached its cap.", "Ended at its cap"]);
  assert.equal(wordsOf(main.querySelector(".agent-foot")), "3 tasks this month: 1 succeeded, 1 failed at the cap and 1 goes on.");
});

test("tasks older than the first page, which show on asking again after a read that failed", async () => {
  const older = prefix + "/older-tasks";
  olderPaths[prefix + "/tasks"] = older;
  answers[prefix + "/tasks"] = { tasks: [running, ended] };
  answers[older] = { tasks: [capped] };
  statuses[older] = 500;
  const main = await drawn("tasks"), more = () => buttonOf(main, "Show more"), shown = () => [main.querySelectorAll(".list-row").length, more()?.disabled, textsOf(main, ".notice").filter(Boolean)];
  more().click();
  await settled();
  assert.deepEqual(shown(), [2, false, ["Refused"]]);
  delete statuses[older];
  more().click();
  await settled();
  delete olderPaths[prefix + "/tasks"];
  assert.deepEqual(shown(), [3, undefined, []]);
});

// numbered are an agent's tasks from number from down to number to.
const numbered = (from, to) => Array.from({ length: from - to + 1 }, (_, i) => ({ ...capped, number: from - i }));
for (const { name, first, older, then, olderThen, want } of [
  { name: "a task that left the newest page, which more are read after", first: numbered(31, 2), older: numbered(1, 1), then: numbered(32, 3), olderThen: numbered(2, 1), want: numbered(32, 1) },
  { name: "a task that left the newest page, which held them all", first: numbered(30, 1), then: numbered(31, 2), olderThen: numbered(1, 1), want: numbered(31, 1) },
  { name: "those since the newest page that it read, where so many were given that it starts over", first: numbered(30, 1), then: numbered(99, 70), olderThen: numbered(69, 65), want: numbered(99, 65) },
]) {
  test("tasks given while the page shows: it lists " + name, async () => {
    const main = h("main"), kept = {}, tasksPath = prefix + "/tasks";
    document.body.append(main);
    for (const [newest, rest] of [[first, older], [then, olderThen]]) {
      Object.assign(answers, { [tasksPath]: { tasks: newest }, [prefix + "/tasks-" + newest.at(-1).number]: { tasks: rest } });
      olderPaths[tasksPath] = rest && prefix + "/tasks-" + newest.at(-1).number;
      await showAgent(org, main, (p) => everything.includes(p), "a1", "tasks", kept);
      await settled();
    }
    buttonOf(main, "Show more").click();
    await settled();
    delete olderPaths[tasksPath];
    assert.deepEqual(main.querySelectorAll(".list-row-name").map((row) => Number(row.getAttribute("href").split("/").at(-1))), want.map(({ number }) => number));
    assert.equal(buttonOf(main, "Show more"), undefined);
  });
}

test("its setup, whose words change for one who may", async () => {
  Object.assign(answers, { [prefix + "/agents/a1"]: { ...builder, grants: [] } });
  const main = await drawn("setup"), reads = await drawn("setup", ["org.read"]);
  assert.deepEqual([main, reads].map((el) => [textsOf(el, ".settings-card h2, .settings-card h3"), wordsOf(el.querySelector(".sentence-words")), el.querySelectorAll("button.editable-word").length > 0]),
    [true, false].map((changes) => [["How Builder is set up", "Its instructions"], "It is called Builder, and answers to @builder.", changes]));
});

test("no such agent", async () => {
  delete answers[prefix + "/agents/a1"];
  assert.equal(wordsOf((await drawn()).querySelector(".empty-state h2, .empty-state h3")), "No such agent");
});
