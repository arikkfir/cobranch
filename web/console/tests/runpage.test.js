// Tests of a run's own page (lib/run.js, lib/runside.js): what it shows of a run in each state to whom, what it offers,
// which step's log it opens, what stands beside it, and how it follows a run that hasn't ended. What it says is in
// tests/runpagesentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, asked, settled, statuses } from "./support/shell.js";

const { default: page, heading, crumbs: crumbsOf } = await import("../public/assets/pages/repo/runs.js");
const { expiry } = await import("../public/assets/lib/runside.js");
const { setConfig, unfollow } = await import("../public/assets/lib/state.js");
setConfig({ restURL: "https://api.test" });

const path = "/orgs/acme/repos/web", root = "/acme/web", sha = "e41b6a2".padEnd(40, "0");
const at = { runs: () => root + "/runs", run: (number) => root + "/runs/" + number, commit: (id) => root + "/commit/" + id, tree: (ref) => root + "/tree/" + ref, branchPage: (name) => root + "/branches/" + name, branchIcon: () => "git-branch" };
// The clock stands still, so that however slow the machine is, a time that is said in seconds is the one that a test names.
mock.timers.enable({ apis: ["Date"], now: Date.now() });
const ago = (secondCount) => new Date(Date.now() - secondCount * 1000).toISOString();
const ended = ["succeeded", "failed", "cancelled"];
const pod = { name: "ci/test", kind: "pod", on: { push: {} }, permissions: ["repo.read"], checkout: true, pod: { containers: [{ name: "test", image: "golang:1.27", resources: { requests: { cpu: "2" } } }] } };
const run = (state, more) => ({ number: 40, ref: "refs/heads/feature/a", sha, state, reason: "", trigger: { kind: "push" }, causedBy: { displayName: "Noa Levi" }, attempt: 1, job: { displayName: "ci/test" }, definition: pod, queuedAt: ago(300), startedAt: state === "waiting" || state === "queued" ? undefined : ago(290),
  stepsStartedAt: ended.includes(state) ? ago(290) : undefined, endedAt: ended.includes(state) ? ago(225) : undefined, ...more });
const step = (name, state, more) => ({ name, state, exitCode: 0, reason: "", ...(state === "waiting" ? {} : { startedAt: ago(290) }), ...(state === "succeeded" || state === "failed" ? { endedAt: ago(225) } : {}), ...more });

// passes are the runs of the job that passed on main and later its newest on the run's branch, which the page asks for beside
// the job's last ones, and streams are what a run, or its task's transcript, that hasn't ended sends, by the end of its path.
// The shell's API answers by path alone, so these are answered here.
let passes = [], later = [], streams = {};
const { fetch } = globalThis;
globalThis.fetch = (url, options) => {
  const { pathname, searchParams } = new URL(url);
  if (pathname.endsWith("/runs") && searchParams.get("state") === "succeeded") return Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, json: async () => ({ runs: passes }) });
  if (pathname.endsWith("/runs") && searchParams.get("branch") === "feature/a") return Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, json: async () => ({ runs: later }) });
  const stream = streams[pathname.split("/").at(-1)];
  if (stream) return Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, body: stream instanceof ReadableStream ? stream : new Blob([stream]).stream() });
  return fetch(url, options);
};

beforeEach(() => {
  for (const held of [answers, statuses]) for (const key of Object.keys(held)) delete held[key];
  asked.length = 0;
  passes = [];
  later = [];
  streams = {};
  location.search = "";
});

// answer has the API answer r, with its steps, the logs that it kept, its artifacts and its job's last runs.
function answer(r, { steps = [], logs = [], artifacts = [], runs = [r], branch = { name: "feature/a", number: 7 } } = {}) {
  const runPath = path + "/runs/" + r.number;
  Object.assign(answers, { [runPath]: r, [runPath + "/steps"]: { steps }, [runPath + "/logs"]: { logs }, [runPath + "/artifacts"]: { artifacts }, [path + "/runs"]: { runs },
    [path + "/commits/" + sha]: { sha, message: "Rotate the keys\n\nThey are old." }, ...(branch ? { [path + "/branches/" + encodeURIComponent("feature/a")]: branch } : {}) });
}

// shown is the page of a run, for someone who holds permissions, with what its breadcrumbs say, and the lists that it follows:
// each its path, and same, which hears what the list holds now (ctx.follow).
async function shown(permissions = ["org.read", "repo.read", "jobs.run", "agents.assign"], number = 40) {
  const crumbs = [], followed = [], may = (permission) => permissions.includes(permission);
  const [el] = await page({ org: { slug: "acme" }, repo: { slug: "web", visibility: "private" }, path, root, at, rest: [String(number)], orgCan: may, can: may, fail: assert.fail, follow: (list, _tag, same) => followed.push({ list, same }), nameCrumb: (step) => crumbs.push(...[...crumbsOf({ root, rest: [String(number)] }).slice(0, -1), step].map(({ label, href }) => label + (href ? " \u2192 " + href : ""))) });
  document.body.replaceChildren(el);
  return { el, crumbs, followed };
}
const words = (el, selector) => [...el.querySelectorAll(selector)].map((one) => one.textContent);
const buttons = (el, selector) => words(el, selector + " .button");
const go = (search) => { location.search = search; };
// event is an event of a stream, as the API sends it.
const event = (name, data) => "event: " + name + "\ndata: " + JSON.stringify(data) + "\n\n";

test("the page of a run has a sentence of its own for a title, and the list of them has not", () => {
  assert.deepEqual([[], ["40"]].map(heading), [true, false]);
});

test("a run that isn't there says so", async () => {
  const { el } = await shown(undefined, 99);
  assert.equal(el.querySelector("h1").textContent, "No run #99");
  assert.equal(el.querySelector("a").getAttribute("href"), "/acme/web/runs");
});

test("a run that failed says why, opens the log that says so, and offers what helps", async () => {
  const lines = Array.from({ length: 100 }, (_, i) => "line " + (i + 1)).join("\n") + "\n";
  answer(run("failed", { reason: "container test exited 1: Error" }), {
    steps: [step("cobranch-checkout", "succeeded"), step("cobranch-artifacts", "waiting"), step("test", "failed", { exitCode: 1, reason: "Error" })],
    logs: [{ container: "cobranch-checkout", text: "cloned\n", times: [] }, { container: "test", text: lines, times: [] }], artifacts: [{ name: "report", sizeBytes: 3 << 20, held: true }],
    runs: [run("failed"), run("succeeded", { number: 39, ref: "refs/heads/main" })],
  });
  passes = [run("succeeded", { number: 39, ref: "refs/heads/main", endedAt: ago(7200) })];
  const { el, crumbs } = await shown();
  assert.deepEqual(crumbs, ["Runs \u2192 /acme/web/runs", "ci/test #40"]);
  assert.ok([...el.querySelectorAll(".run-side a")].some((a) => a.getAttribute("href") === "/acme/web/branches/feature/a"), "What ran leads to its branch");
  assert.equal(el.querySelector("h1").textContent, "ci/test failed after 1 min 05 s. Container test exited 1. The same job passed on main 2 hours ago.");
  assert.deepEqual(words(el, ".hero-lead-toned.tone-danger"), ["ci/test failed after 1 min 05 s."]);
  assert.deepEqual(buttons(el, ".run-actions"), ["Run it again"]);
  assert.ok(el.querySelector(".run-actions .button").className.includes("button-primary"), "what helps leads");
  assert.deepEqual(words(el, ".line-stop-word"), ["Queued", "test", "cobranch-artifacts"]);
  assert.deepEqual(words(el, "[aria-current=true] .line-stop-word"), ["test"]);
  assert.equal(el.querySelector(".log-card-name").textContent + ": " + el.querySelector(".log-card-words").textContent, "test: Failed after 1 min 05 s \u00b7 exited 1");
  assert.deepEqual([words(el, ".log-fold"), words(el, ".log-text").length, words(el, ".log-text").at(-1)], [["Show the 60 lines before these"], 40, "line 100"]);
  assert.match(el.querySelector(".notice").textContent, /An agent can fix it.*It reads this log, and works on feature\/a until ci\/test passes\./);
  assert.deepEqual(words(el, ".run-side h2"), ["What ran", "This step\u2019s container", "This job\u2019s last 2 runs", "What it left"]);
  assert.match(el.querySelector(".run-side").textContent, /Rotate the keys/);
  assert.deepEqual([...el.querySelectorAll(".outcome")].map((one) => one.getAttribute("href") + (one.getAttribute("aria-current") ? ", this one" : "")), ["/acme/web/runs/39", "/acme/web/runs/40, this one"]);
  const [report, logs] = el.querySelectorAll(".run-side a.list-row");
  assert.deepEqual([report.getAttribute("href"), report.getAttribute("download")], ["https://api.test/v1" + path + "/runs/40/artifacts/report/content", "report.tar"]);
  assert.match(report.textContent, /report.*3\.0 MiB \u00b7 kept while delivered/);
  assert.match(logs.textContent, /ci-test-40\.log.*Every step\u2019s log, in one file/);
});

test("who is offered an agent, and to run it again", async (t) => {
  const steps = [step("test", "failed", { exitCode: 1 })], again = run("succeeded", { number: 41 });
  const cases = [
    { name: "a member", notice: true, actions: ["Run it again"] },
    { name: "a member who gives no work to agents", permissions: ["org.read", "repo.read", "jobs.run"], notice: false, actions: ["Run it again"] },
    { name: "a visitor", permissions: [], notice: false, actions: [] },
    { name: "a member, once the job ran again, however many runs of other branches came since", newest: again, notice: false, actions: ["Run it again"] },
    { name: "a member, once the branch is gone", branch: null, notice: false, actions: ["Run it again"] },
    { name: "a member, of a run that passed", state: "succeeded", notice: false, actions: ["Run it again"] },
  ];
  for (const { name, permissions, state = "failed", newest = run(state), branch, notice, actions } of cases) {
    await t.test(name, async () => {
      answer(run(state), { steps, branch });
      later = [newest];
      const { el } = await shown(permissions);
      assert.equal(words(el, ".notice").some((text) => text.includes("An agent can fix it")), notice);
      assert.deepEqual(buttons(el, ".run-actions"), actions);
    });
  }
});

test("the log that shows is that of the step that matters, or of the one its address names", async (t) => {
  const restore = "cobranch-artifacts-restore", steps = [step(restore, "succeeded"), step("cobranch-artifacts", "succeeded"), step("test", "succeeded")];
  const cases = [
    { name: "one that passed opens at its job's own last step", state: "succeeded", steps, want: "test" },
    { name: "one that failed opens at what failed", state: "failed", steps: [step("cobranch-checkout", "failed"), step("test", "waiting")], want: "cobranch-checkout" },
    { name: "its address names a step", state: "succeeded", steps, search: "?step=" + restore, want: restore },
    { name: "its address names none of its steps", state: "succeeded", steps, search: "?step=lint", want: "test" },
    { name: "its address names a step of Cobranch's that isn't shown", state: "succeeded", steps: [step("cobranch-checkout", "succeeded"), ...steps], search: "?step=cobranch-checkout", want: "test" },
    { name: "one older than steps shows its logs' containers", state: "succeeded", steps: [], logs: [{ container: "cobranch-checkout", text: "a" }, { container: "test", text: "b" }], want: "test" },
  ];
  for (const { name, state, search = "", want, ...read } of cases) {
    await t.test(name, async () => {
      answer(run(state), read);
      go(search);
      const { el } = await shown();
      assert.deepEqual([words(el, ".log-card-name"), words(el, "[aria-current=true] .line-stop-word")], [[want], [want]]);
    });
  }
  await t.test("a press on a step shows its log", async () => {
    answer(run("succeeded"), { steps });
    const { el } = await shown();
    globalThis.history.replaceState = (_state, _title, address) => go(new URL(address, "https://cobranch.test").search);
    [...el.querySelectorAll(".line-stop")].find((stop) => stop.textContent.includes(restore)).dispatchEvent({ type: "click", preventDefault() {} });
    assert.deepEqual(words(el, ".log-card-name"), [restore]);
    [...el.querySelectorAll(".run-side a")].find((link) => link.textContent.includes("declares it")).dispatchEvent({ type: "click", preventDefault() {} });
    assert.match(el.querySelector(".run-main").textContent, /ci\/test.*As cobranch\.yaml declared it for this run/);
  });
});

test("a run shows its job's own steps, those for its artifacts, and one of Cobranch's others only when it failed the run", async (t) => {
  const kept = (name, state, from, to) => step(name, state, { startedAt: state === "waiting" ? undefined : ago(from), endedAt: to === undefined ? undefined : ago(to) });
  const checkout = kept("cobranch-checkout", "succeeded", 290, 281), signIn = kept("cobranch-cloud-sign-in", "succeeded", 280, 280), check = kept("cobranch-artifacts-check", "succeeded", 279, 278), restore = kept("cobranch-artifacts-restore", "succeeded", 277, 247);
  const cases = [
    { name: "one that runs, whose artifacts wait for its job's own steps", state: "running", steps: [checkout, signIn, kept("cobranch-cloud", "running", 279), check, restore, kept("cobranch-artifacts", "running", 246), kept("test", "running", 245)],
      want: ["cobranch-artifacts-restore: 30 s", "test: 4 min 05 s", "cobranch-artifacts: Not started"], picked: "test" },
    { name: "one that saves its artifacts, timed from its job's own steps' end", state: "running", steps: [checkout, kept("cobranch-artifacts", "running", 280), kept("test", "succeeded", 279, 20)],
      want: ["test: 4 min 19 s", "cobranch-artifacts: 20 s"], picked: "cobranch-artifacts" },
    { name: "one that saves its artifacts while its job's own sidecar still runs", state: "running", definition: { ...pod, pod: { initContainers: [{ name: "postgres", restartPolicy: "Always" }], ...pod.pod } },
      steps: [kept("postgres", "running", 285), kept("cobranch-artifacts", "running", 280), kept("test", "succeeded", 279, 20)], search: "?step=cobranch-artifacts",
      want: ["postgres: 4 min 45 s", "test: 4 min 19 s", "cobranch-artifacts: 20 s"], picked: "cobranch-artifacts" },
    { name: "one whose sign-in failed", state: "failed", steps: [checkout, kept("cobranch-cloud-sign-in", "failed", 280, 250), kept("cobranch-cloud", "waiting"), kept("test", "waiting")],
      want: ["cobranch-cloud-sign-in: 30 s", "test: Skipped"], picked: "cobranch-cloud-sign-in" },
    { name: "one that ran out of time, which stops all that runs", state: "failed", steps: [checkout, signIn, kept("cobranch-cloud", "failed", 279, 225), kept("test", "failed", 278, 225)], want: ["test: 53 s"], picked: "test" },
    { name: "one that was cancelled in its checkout", state: "cancelled", steps: [kept("cobranch-checkout", "failed", 290, 225), kept("test", "waiting")], want: ["test: Skipped"], picked: "test" },
    { name: "one whose artifacts' container failed before its job's own steps", state: "failed", steps: [checkout, kept("cobranch-artifacts", "failed", 280, 279), kept("test", "waiting")], want: ["test: Skipped", "cobranch-artifacts: 1 s"], picked: "cobranch-artifacts" },
  ];
  for (const { name, state, definition = pod, steps, search = "", want, picked } of cases) {
    await t.test(name, async () => {
      const r = run(state, { definition });
      answer(r, { steps });
      go(search);
      streams["log-stream"] = event("state", r) + event("steps", { steps });
      const { el } = await shown();
      await settled();
      assert.deepEqual([...el.querySelectorAll(".line-stop")].slice(1).map((stop) => stop.querySelector(".line-stop-word").textContent + ": " + stop.querySelector(".line-stop-note").textContent), want);
      assert.deepEqual(words(el, "[aria-current=true] .line-stop-word"), [picked]);
    });
  }
});

test("a run that has no log here says where it is", async (t) => {
  const webhook = { definition: { name: "ci/deploy", kind: "webhook", on: { push: {} }, permissions: [], webhook: { url: "https://ci.example.com/hook" } } };
  const cases = [
    { name: "one that waits", r: run("queued"), title: "Nothing to read yet", stops: ["Queued", "test"] },
    { name: "one that a cancel ended before it started", r: run("cancelled", { startedAt: undefined, stepsStartedAt: undefined }), title: "No log", stops: ["Queued", "test"] },
    { name: "a webhook's", r: run("succeeded", webhook), title: "Its log is not here", stops: ["Queued", "ci.example.com"] },
  ];
  for (const { name, r, title, stops } of cases) {
    await t.test(name, async () => {
      answer(r);
      const { el } = await shown();
      assert.deepEqual([words(el, ".run-main h2"), words(el, ".line-stop-word")], [[title], stops]);
    });
  }
});

test("a run that hasn't ended is followed in place", async () => {
  const r = run("running");
  answer(r);
  streams["log-stream"] = event("state", r) + event("steps", { steps: [step("cobranch-checkout", "succeeded"), step("test", "running")] }) + event("lines", { container: "test", fromLine: 1, lines: ["ok a", "ok b"], times: [ago(200), ago(100)] });
  const { el } = await shown();
  await settled();
  assert.match(el.querySelector("h1").textContent, /^ci\/test has run for 4 min 50 s\./);
  assert.deepEqual(words(el, "[aria-current=true] .line-stop-word"), ["test"]);
  assert.deepEqual(words(el, ".log-text"), ["ok a", "ok b"]);
  assert.equal(el.querySelector(".log-card-words").textContent, "Running for 4 min 50 s");
  assert.deepEqual(buttons(el, ".run-actions"), ["Cancel"]);
  assert.ok(!asked.includes(path + "/runs/40/steps") && !asked.includes(path + "/runs/40/logs"), "its steps and its logs come from its stream alone");
});

test("the step that shows of a run that is followed is in view, the next one too once it starts", async (t) => {
  const { requestAnimationFrame } = globalThis, frames = [];
  t.after(() => { globalThis.requestAnimationFrame = requestAnimationFrame; });
  globalThis.requestAnimationFrame = (frame) => frames.push(frame);
  const names = ["modules", "lint", "vet", "unit", "race"], r = run("running", { definition: { ...pod, pod: { containers: names.map((name) => ({ name, image: "golang:1.27" })) } } });
  let sender;
  const send = (runningIndex) => sender.enqueue(new TextEncoder().encode(event("steps", { steps: names.map((name, i) => step(name, i < runningIndex ? "succeeded" : i === runningIndex ? "running" : "waiting")) })));
  answer(r);
  streams["log-stream"] = new ReadableStream({ start: (controller) => { sender = controller; } });
  send(3);
  const { el } = await shown();
  // scrolledTo is how far the line of steps, which has room for two of them, is scrolled once the page has drawn, from where its viewer left it.
  const scrolledTo = (left) => {
    const steps = Object.assign(el.querySelector(".run-steps ol"), { scrollWidth: 1000, clientWidth: 200, scrollLeft: left });
    steps.children.forEach((stop, i) => Object.assign(stop, { left: 100 * i - left, offsetWidth: 100 }));
    frames.splice(0).forEach((frame) => frame());
    return steps.scrollLeft;
  };
  const wordsOf = () => words(el, ".line-stop-word"), middleOf = (name) => 100 * wordsOf().indexOf(name) - 50;
  assert.equal(scrolledTo(0), middleOf("unit"));
  send(3);
  await settled();
  assert.equal(scrolledTo(0), 0, "its viewer scrolled back to the first steps");
  send(4);
  await settled();
  assert.equal(scrolledTo(0), middleOf("race"));
  sender.close();
});

test("a step without output of a run that is followed says so", async () => {
  const restore = "cobranch-artifacts-restore", cases = [{ picked: step(restore, "succeeded"), want: "It logged nothing." }, { picked: step(restore, "running"), want: "Nothing logged yet." }];
  for (const { picked, want } of cases) {
    const r = run("running");
    answer(r);
    streams["log-stream"] = event("state", r) + event("steps", { steps: [picked, step("test", "waiting")] });
    const { el } = await shown();
    await settled();
    assert.deepEqual(words(el, ".log-card-name"), [restore]);
    assert.ok(el.querySelector(".run-main").textContent.includes(want), el.querySelector(".run-main").textContent);
  }
});

test("the job's other runs show beside the log as they come, and the log stays", async (t) => {
  const steps = [step("test", "failed", { exitCode: 1 })], logs = [{ container: "test", text: "a line\n", times: [] }], r = run("failed");
  const cases = [
    { name: "it runs again on the branch", newer: run("running", { number: 41 }), offered: false, says: "This job\u2019s last 2 runs" },
    { name: "it runs on another branch", newer: run("failed", { number: 41, ref: "refs/heads/feature/b" }), offered: true, says: "This job\u2019s last 2 runs" },
  ];
  for (const { name, newer, offered, says } of cases) {
    await t.test(name, async () => {
      answer(r, { steps, logs });
      const { el, followed: [{ list, same }] } = await shown(), log = el.querySelector(".log-card");
      const isOffered = () => el.querySelector(".run-main").textContent.includes("An agent can fix it");
      assert.deepEqual([list, isOffered()], [path + "/runs?job=ci%2Ftest&limit=14", true]);
      assert.equal(same({ runs: [newer, r] }), true, "the page isn't drawn again");
      assert.deepEqual([words(el, ".run-side h2").includes(says), el.querySelectorAll(".outcome").length, isOffered()], [true, 2, offered]);
      assert.equal(el.querySelector(".log-card"), log, "the log stays, and so does its reader's place in it");
    });
  }
});

test("the page of a run that was cancelled looks for its steps until they are kept, then draws again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const after = async (secondCount) => {
    asked.length = 0;
    t.mock.timers.tick(secondCount * 1000);
    await new Promise((resolve) => setImmediate(resolve));
    return [...asked];
  };
  const stepsPath = path + "/runs/40/steps";
  const cases = [
    // The page that draws again reads its organization first.
    { name: "one that just ended", r: run("cancelled"), asks: [[stepsPath], [stepsPath]], once: [[stepsPath, "/orgs/acme"], []] },
    { name: "one that ended long ago", r: run("cancelled", { endedAt: ago(7200) }), asks: [[], []], once: [[], []] },
    { name: "one that never started", r: run("cancelled", { startedAt: undefined, stepsStartedAt: undefined }), asks: [[], []], once: [[], []] },
    { name: "a webhook's", r: run("cancelled", { definition: { name: "ci/deploy", kind: "webhook", on: { push: {} }, permissions: [], webhook: { url: "https://ci.example.com/hook" } } }), asks: [[], []], once: [[], []] },
  ];
  for (const { name, r, asks, once } of cases) {
    await t.test(name, async () => {
      answer(r);
      await shown();
      assert.deepEqual([await after(5), await after(10)], asks);
      answers[stepsPath] = { steps: [step("test", "failed")] };
      assert.deepEqual([await after(20), await after(40)], once);
      unfollow();
    });
  }
});

const agentRun = (state, more) => run(state, { definition: { name: "ci/test", kind: "agent", on: { push: {} }, permissions: [], agent: { name: "builder" } }, taskNumber: 12, stepsStartedAt: undefined, ...more });
// answerTask has the API answer r, an agent's run, with its task in state and the transcript's one entry, which says text.
function answerTask(r, state, text) {
  const t = { number: 12, agent: { id: "a1", displayName: "Builder" }, state, spentUSD: "0.10", createdAt: ago(290), startedAt: state === "queued" ? undefined : ago(280), endedAt: ended.includes(state) ? ago(220) : undefined };
  answer(r);
  Object.assign(answers, { "/orgs/acme/tasks/12": t, "/orgs/acme/tasks/12/transcript": { entries: text ? [turn(1, text)] : [] } });
  return t;
}
const turn = (seq, text) => ({ seq, kind: "turn", createdAt: ago(250), body: { text } });
const said = (el) => el.querySelector(".run-main").textContent;

test("an agent's run shows how its task stands, and the task's transcript in place of a log", async (t) => {
  const cases = [
    { name: "a task that waits for its agent", state: "queued", run: "running", look: "next", says: "Not started", note: "Not started" },
    { name: "one that its agent works on", state: "running", run: "running", look: "agent", says: "Running", note: "4 min 40 s" },
    { name: "one that waits for an answer", state: "waiting", run: "running", look: "agent", says: "Running", note: "4 min 40 s" },
    { name: "one that succeeded", state: "succeeded", run: "succeeded", look: "live", says: "Succeeded", note: "1 min 00 s" },
    { name: "one that failed", state: "failed", run: "failed", look: "failed", says: "Failed", note: "1 min 00 s" },
    { name: "one that was cancelled", state: "cancelled", run: "failed", look: "failed", says: "Failed", note: "1 min 00 s" },
  ];
  for (const { name, state, run: runState, look, says, note } of cases) {
    await t.test(name, async () => {
      answerTask(agentRun(runState), state, "I read the change.");
      const { el } = await shown(), stop = el.querySelectorAll(".line-stop").at(-1);
      assert.deepEqual({ look: stop.className, says: stop.querySelector(".icon").getAttribute("aria-label"), word: stop.querySelector(".line-stop-word").textContent, note: stop.querySelector(".line-stop-note")?.textContent, href: stop.getAttribute("href"), selected: stop.getAttribute("aria-current") },
        { look: "line-stop line-stop-medium line-stop-" + look, says, word: "Builder #12", note, href: "?", selected: "true" });
      assert.match(said(el), /Transcript.*I read the change\./);
      assert.deepEqual([...el.querySelectorAll(".run-main .card-actions a")].map((open) => open.textContent + " \u2192 " + open.getAttribute("href")), ["Open task \u2192 /acme/agents/a1/tasks/12"]);
    });
  }
  await t.test("its stop leads back from the job's definition", async () => {
    answerTask(agentRun("succeeded"), "succeeded", "I read the change.");
    go("?definition");
    const { el } = await shown(), stop = el.querySelectorAll(".line-stop").at(-1);
    assert.deepEqual([stop.getAttribute("aria-current"), said(el).includes("I read the change.")], [null, false]);
    globalThis.history.replaceState = (_state, _title, address) => go(new URL(address, "https://cobranch.test").search);
    stop.dispatchEvent({ type: "click", preventDefault() {} });
    assert.match(said(el), /I read the change\./);
  });
  await t.test("one whose task its viewer may not see says so", async () => {
    answer(agentRun("succeeded"));
    const { el } = await shown();
    assert.deepEqual([words(el, ".line-stop-word"), words(el, ".run-main h2")], [["Queued", "Its agent"], ["Not yours to read"]]);
  });
});

test("an agent's run that hasn't ended follows its task in place", async () => {
  const t = answerTask(agentRun("running"), "queued"), ran = { ...t, state: "running", startedAt: ago(60) };
  streams["transcript-stream"] = event("state", ran) + event("entries", { entries: [turn(1, "I read the change."), turn(2, "It has a bug.")] });
  const { el } = await shown(), transcript = el.querySelector(".task-terminal");
  await settled();
  assert.deepEqual([el.querySelectorAll(".line-stop").at(-1).className, words(el, ".line-stop-note").at(-1)], ["line-stop line-stop-medium line-stop-agent", "1 min 00 s"]);
  assert.match(said(el), /I read the change\..*It has a bug\./);
  assert.equal(el.querySelector(".task-terminal"), transcript, "the transcript stays, and so does its reader's place in it");
});

test("whoever watched a run's log grow keeps all of it once it fails, and whoever opens it later sees its last lines", async () => {
  const failed = run("failed"), kept = { steps: [step("test", "failed", { exitCode: 1 })], logs: [{ container: "test", text: "a line\n".repeat(100), times: [] }] };
  answer(run("running"));
  streams["log-stream"] = event("steps", { steps: [step("test", "running")] });
  await shown();
  answer(failed, kept);
  assert.equal(words((await shown()).el, ".log-text").length, 100);
  answer({ ...failed, number: 41 }, kept);
  assert.equal(words((await shown(undefined, 41)).el, ".log-text").length, 40);
});

test("expiry says when an artifact goes", () => {
  const now = Date.parse("2026-12-21T09:00:00Z");
  const cases = [
    { name: "minutes away", artifact: { expiresAt: "2026-12-21T09:40:30Z" }, want: "expires in 40 min" },
    { name: "hours away", artifact: { expiresAt: "2026-12-22T08:59:00Z" }, want: "expires in 23 h" },
    { name: "days away", artifact: { expiresAt: "2026-12-24T10:00:00Z" }, want: "expires in 3 days" },
    { name: "past, before maintenance ran", artifact: { expiresAt: "2026-12-21T08:00:00Z" }, want: "expires soon" },
    { name: "held by a delivery", artifact: { held: true }, want: "kept while delivered" },
    { name: "kept for ever", artifact: { held: false }, want: "" },
  ];
  for (const c of cases) assert.equal(expiry(c.artifact, now), c.want, c.name);
});
