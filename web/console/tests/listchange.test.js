// Tests of lib/listchange.js, which waits for the lists a page follows to change and says whether a change shows on
// that page: a branch's files ask past the changes of the repository's other branches. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { changeSettled, followingBranch, listChanged, sameHead, takingTurns, watchLists } from "../public/assets/lib/listchange.js";

globalThis.document = { hidden: false };

const branch = (name, head, status) => ({ name, head, status });

test("sameHead", async (t) => {
  const cases = [
    { name: "nothing changed", branches: [branch("main", "a")], want: true },
    { name: "another branch was pushed", branches: [branch("main", "a"), branch("topic", "b", "processing")], want: true },
    { name: "another branch's status changed", branches: [branch("main", "a"), branch("topic", "b", "ready")], want: true },
    { name: "the branch was pushed", branches: [branch("main", "c"), branch("topic", "b")], want: false },
    { name: "the branch is gone", branches: [branch("topic", "a")], want: false },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(sameHead(c.branches, "main", "a"), c.want));
});

test("listChanged", async (t) => {
  // What a push of a new branch does to the repository's branches: the branch, then each change of its status.
  const push = ["processing", "blocked", "ready"].map((status) => ({ tag: status, data: { branches: [branch("main", "a"), branch("topic", "b", status)] } }));
  const pushed = { tag: "pushed", data: { branches: [branch("main", "c")] } };
  const onMain = (d) => sameHead(d.branches, "main", "a");
  const cases = [
    { name: "a list still the one read changes nothing", answers: [null], same: undefined, wantDrawCount: 0 },
    { name: "a page of the whole list draws again at each change", answers: push, same: undefined, wantDrawCount: 3 },
    { name: "a page of one branch's files draws nothing again for another's push", answers: push, same: onMain, wantDrawCount: 0 },
    { name: "a page of one branch's files draws again once for a push to it", answers: [...push, pushed], same: onMain, wantDrawCount: 1 },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.equal(c.answers.filter((a) => listChanged(a, c.same)).length, c.wantDrawCount));
  }
});

// served answers watchLists' reads from answers in turn, null for a wait that ended without a change, and then waits
// until the read is abandoned; it keeps the ETag of each ask.
function served(answers) {
  const askedTags = [];
  const read = (path, tag, wait, signal) => {
    askedTags.push(tag);
    if (answers.length) return Promise.resolve(answers.shift());
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("abandoned")), { once: true }));
  };
  return { askedTags, read };
}

test("watchLists", async (t) => {
  const list = (tag, ...branches) => ({ tag, data: { branches } });
  const push = () => ["processing", "blocked", "ready"].map((status, i) => list("t" + (i + 1), branch("main", "a"), branch("topic", "b", status)));
  const cases = [
    { name: "a wait that ends without a change asks again with the same ETag", answers: [null], follows: false, want: false, wantAskedTags: ["t0", "t0"], wantNames: ["main"] },
    { name: "a page of the whole list is told of its first change", answers: push(), follows: false, want: true, wantAskedTags: ["t0"], wantNames: ["main"] },
    { name: "a page of one branch's files asks past another's push, each time with the ETag it was answered, and lists the new branch",
      answers: push(), follows: true, want: false, wantAskedTags: ["t0", "t1", "t2", "t3"], wantNames: ["main", "topic"] },
    { name: "a page of one branch's files is told of a push to it", answers: [...push().slice(0, 1), list("t2", branch("main", "c"), branch("topic", "b", "ready"))],
      follows: true, want: true, wantAskedTags: ["t0", "t1"], wantNames: ["main", "topic"] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const branches = [branch("main", "a")];
      const { askedTags, read } = served(c.answers);
      const stop = new AbortController();
      const watching = watchLists(read, [["/branches", "t0", c.follows ? followingBranch(branches, "main") : undefined]], () => true, stop.signal);
      const changed = await Promise.race([watching, new Promise((resolve) => setTimeout(() => resolve(false), 20))]);
      stop.abort();
      await watching;
      assert.equal(changed, c.want);
      assert.deepEqual(askedTags, c.wantAskedTags);
      assert.deepEqual(branches.map((b) => b.name), c.wantNames);
    });
  }
});

// A page that follows its lists anew at once stops the follower it had before that asked (lib/live.js followLists).
test("watchLists stopped before it asks", async () => {
  const { askedTags, read } = served([]);
  const watching = watchLists(read, [["/branches", "t0"]], () => true, AbortSignal.abort());
  const outcome = await Promise.race([watching, new Promise((resolve) => setTimeout(() => resolve("still waiting"), 20))]);
  assert.equal(outcome, false);
  assert.deepEqual(askedTags, []);
});

test("changeSettled", async (t) => {
  const changed = { tag: "t1", data: {} };
  const cases = [
    { name: "a change is told of once its burst is over", answers: [changed], abortAtMillis: null, want: true },
    { name: "a wait that the page abandons during the burst tells nothing", answers: [changed], abortAtMillis: 100, want: false },
    { name: "a list the viewer may no longer read tells nothing, at once", answers: [], denied: true, abortAtMillis: null, want: false, wantMillis: 0 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const stop = new AbortController();
      const read = c.denied ? () => Promise.reject(Object.assign(new Error("forbidden"), { status: 403 })) : served([...c.answers]).read;
      let answer;
      const settled = changeSettled(read, [["/branches", "t0"]], () => true, stop.signal, {}, 250).then((a) => { answer = a; });
      const tick = async (millis) => { for (let i = 0; i < 5; i++) await Promise.resolve(); t.mock.timers.tick(millis); for (let i = 0; i < 5; i++) await Promise.resolve(); };
      await tick(0);
      assert.equal(answer, c.wantMillis === 0 ? c.want : undefined, "nothing is told before the burst is over");
      if (c.abortAtMillis !== null) { await tick(c.abortAtMillis); stop.abort(); }
      await tick(250);
      await settled;
      assert.equal(answer, c.want);
      t.mock.timers.reset();
    });
  }
});

// A page may hold only a few requests open, however many lists it follows (tools/shots/budget.js).
test("takingTurns", async (t) => {
  const cases = [
    { name: "asks about every list for good while there is a place for each", lists: ["a", "b"], wantAskedCount: 2 },
    { name: "asks about each in turn once there are more", lists: ["a", "b", "c", "d"], wantAskedCount: 6 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const held = new Set(), asked = [], stop = new AbortController();
      let changed = null, mostHeldCount = 0;
      const read = (path, tag, wait, signal) => new Promise((resolve, reject) => {
        asked.push(path);
        if (signal.aborted) return reject(new Error("abandoned"));
        if (path === changed) return resolve({ tag: "t1", data: {} });
        held.add(path);
        mostHeldCount = Math.max(mostHeldCount, held.size);
        signal.addEventListener("abort", () => { held.delete(path); reject(new Error("abandoned")); }, { once: true });
      });
      const inTurn = takingTurns(read, 2, 5);
      const watching = c.lists.map((path) => watchLists(inTurn, [[path, "t0"]], () => true, stop.signal));
      await new Promise((resolve) => setTimeout(resolve, 60));
      assert.deepEqual([mostHeldCount, [...new Set(asked)]], [2, c.lists]);
      assert.ok(c.wantAskedCount === 2 ? asked.length === 2 : asked.length >= c.wantAskedCount, asked.length + " asks");
      if (c.lists.length > 2) {
        changed = "d";
        assert.equal(await watching[3], true);
      }
      stop.abort();
      await Promise.all(watching);
      assert.equal(held.size, 0);
    });
  }
  await t.test("tells of a read that failed, and hands on its place", async () => {
    const { signal } = new AbortController();
    const inTurn = takingTurns(async (path) => { if (path === "/gone") throw new Error("gone"); return path; }, 1, 5);
    const [gone, there] = await Promise.allSettled([inTurn("/gone", "t0", 15, signal), inTurn("/there", "t0", 15, signal)]);
    assert.deepEqual([gone.reason?.message, there.value], ["gone", "/there"]);
  });
});
