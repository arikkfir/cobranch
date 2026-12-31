// Tests of the page that reviews a branch's change (lib/change.js) with the list of its files (lib/changedfiles.js): what
// it opens with, the file that it opens at, how marking a file read goes on to the next, how the list shows the files, and
// what stands in the place of a change that can't show. yourreview.test.js has the review itself, filechange.test.js one
// file's change. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { api, branchOf, check, dana, fileOf, isDrawnAgain, reviewOf, reviewPage, settled, threadOn } from "./support/review.js";

const { byCommit, byFolder } = await import("../public/assets/lib/changedfiles.js");
const files = ["README.md", "lib/a.go", "web/b.go", "lib/c.go"].map((path) => fileOf(path));
const unavailable = Object.assign(new Error("It didn’t answer."), { code: "git.unavailable" });

test("what the page opens with", async (t) => {
  const b = branchOf({ reviews: [reviewOf(dana, "approved")], checks: [check("test", "successful"), check("lint", "running")], issues: [{ identifier: "ACME-1", title: "Say why", status: "in_progress" }] });
  const { page, crumbs } = await reviewPage(files, { b, answers: { "/environments": { environments: [{ name: "x", url: "https://x.acme.test", health: "healthy" }] } } });
  assert.equal(page.querySelector("h1").textContent.startsWith("Two commits change 4 files."), true);
  assert.deepEqual(page.querySelectorAll(".change-facts > li").map((el) => el.textContent), ["Omer Katz wrote it", "1 of 2 checks passed, 1 is running", "Preview is up", "Dana Paz approves", "+4"]);
  assert.deepEqual(crumbs.map(({ label, href }) => [label, href]), [["web", "/acme/web"], ["Branches", "/acme/web/branches"], ["#7 x", "/acme/web/branches/x"], ["Review", undefined]]);
  assert.deepEqual(crumbs[2].parts.map(({ label, copyButton }) => [label, copyButton.getAttribute("aria-label")]), [["#7", "Copy branch reference acme/web#7"], ["x", "Copy branch name x"]]);
  assert.equal(crumbs.at(-1).tools.length, 1);
  await t.test("several previews lead to the branch's environment, and one that isn't up says so", async () => {
    const factOf = async (environments) => {
      const { page: drawn } = await reviewPage(files, { answers: { "/environments": { environments } } }), link = drawn.querySelectorAll(".change-facts a").at(-1);
      return [link.textContent, link.getAttribute("href")];
    };
    assert.deepEqual(await factOf([{ url: "https://x.acme.test", health: "degraded" }, { url: null }]), ["Preview", "https://x.acme.test"]);
    assert.deepEqual(await factOf(["x", "y"].map((name) => ({ url: `https://${name}.acme.test`, health: "healthy" }))), ["Two previews are up", "/acme/web/branches/x?tab=environment"]);
  });
});

test("the file that the page opens at", async (t) => {
  const threads = [threadOn("t1", "web/b.go")];
  const cases = [
    { name: "the first of the list, its root's", want: "README.md" },
    { name: "the first that its viewer hasn't read, in the list's order", read: ["README.md", "lib/a.go"], want: "lib/c.go" },
    { name: "the first, for a visitor, who keeps no marks", viewer: null, want: "README.md" },
    { name: "the one that the address names by its path", search: "?tab=changes&path=web/b.go", want: "web/b.go" },
    { name: "by its number in the change", hash: "#file-2", want: "lib/a.go" },
    { name: "by a message on its lines", hash: "#message-t1m1", threads, want: "web/b.go" },
    { name: "a message before a path", hash: "#message-t1m1", search: "?tab=changes&path=lib/a.go", threads, want: "web/b.go" },
    { name: "the first, where the address names none that is there", hash: "#file-9", search: "?tab=changes&path=gone.go", want: "README.md" },
    { name: "none, once they read every one", read: files.map((f) => f.path), want: null },
    { name: "the one that the address names, though they read every one", read: files.map((f) => f.path), hash: "#file-1", want: "README.md" },
  ];
  for (const { name, want, ...options } of cases) {
    await t.test(name, async () => {
      const { page, shown, chosen } = await reviewPage(files, options);
      assert.equal(shown(), want);
      assert.deepEqual(chosen(), want ? [want.split("/").at(-1)] : []);
      assert.equal(page.textContent.includes("You read every file"), want === null);
    });
  }
  await t.test("the page drawn again stays at the one it showed", async () => {
    const { press, rows } = await reviewPage(files);
    rows()[3].dispatchEvent({ type: "click" });
    assert.equal((await reviewPage(files, { again: true })).shown(), "web/b.go");
    assert.equal((await reviewPage(files.slice(0, 2), { again: true })).shown(), "README.md", "but not at one that a push took out of the change");
    assert.equal((await reviewPage(files)).shown(), "README.md", "nor once its reader arrives anew");
    await press("Mark read and go on");
  });
  await t.test("the page drawn again, once they read every one, opens at one that a push changed since", async () => {
    const read = files.map((f) => f.path), changed = files.with(3, fileOf("lib/c.go", { object: "new" })), marks = { answers: { "/viewed": { files: Object.fromEntries(files.map((f) => [f.path, { object: f.object }])) } } };
    assert.equal((await reviewPage(files, { read })).shown(), null);
    assert.equal((await reviewPage(files, { read, again: true })).shown(), null);
    assert.equal((await reviewPage(changed, { ...marks, again: true })).shown(), "lib/c.go");
    assert.equal((await reviewPage(files, { read })).shown(), null);
    assert.equal((await reviewPage([...files, fileOf("new.go")], { read, again: true })).shown(), "new.go", "nor at the end, where a push adds one");
  });
  await t.test("one that was renamed goes by the name it had too", async () => {
    const renamed = fileOf("lib/z.go", { status: "renamed", oldPath: "lib/y.go" });
    assert.equal((await reviewPage([...files, renamed], { search: "?path=lib/y.go" })).shown(), "lib/z.go");
  });
});

test("a file its viewer picks is the page's address from then on", async () => {
  const { page, shown, chosen, rows } = await reviewPage(files), row = rows()[2];
  assert.equal(row.getAttribute("href"), "/acme/web/branches/x?tab=changes&path=lib%2Fc.go");
  row.dispatchEvent({ type: "click", metaKey: true });
  assert.equal(shown(), "README.md", "a click that opens another tab leaves this page as it is");
  row.dispatchEvent({ type: "click" });
  assert.deepEqual([shown(), chosen(), api.address], ["lib/c.go", ["c.go"], row.getAttribute("href")]);
  assert.equal(page.querySelector(".change-foot-words").textContent, "Hover a line, or pick a few, to comment.");
});

test("marking a file read", async (t) => {
  await t.test("goes on to the next that its viewer hasn't read, and says at the end that they read them all", async () => {
    const { page, shown, press, count, button } = await reviewPage(files, { read: ["lib/a.go"], search: "?path=lib/c.go" });
    const seen = [[shown(), count()]];
    for (let i = 0; i < 3; i++) {
      await press("Mark read and go on");
      seen.push([shown(), count()]);
    }
    assert.deepEqual(seen, [["lib/c.go", "1 of 4 read"], ["web/b.go", "2 of 4 read"], ["README.md", "3 of 4 read"], [null, "4 of 4 read"]]);
    assert.deepEqual(api.sent.map(({ body }) => body.files), ["lib/c.go", "web/b.go", "README.md"].map((path) => ({ [path]: { object: "o:" + path } })));
    assert.equal(api.address, "/acme/web/branches/x?tab=changes");
    assert.equal(page.querySelector(".change-foot").hidden, true);
    assert.equal(page.querySelector(".meter-fill, [role=meter]")?.getAttribute("aria-valuetext") ?? "100%", "100%");
    await press("Read them again");
    assert.deepEqual([shown(), count(), !!button("Mark read")], ["README.md", "0 of 4 read", true]);
  });
  await t.test("without going on leaves the file there, whose foot then leads to the next", async () => {
    const { shown, press, count, button } = await reviewPage(files);
    await press("Mark read");
    assert.deepEqual([shown(), count(), !!button("Mark read and go on")], ["README.md", "1 of 4 read", false]);
    await press("Next file");
    assert.equal(shown(), "lib/a.go");
  });
  await t.test("takes the mark off again", async () => {
    const { press, count } = await reviewPage(files, { read: ["README.md"], search: "?path=README.md" });
    await press("Read");
    assert.deepEqual([count(), api.sent[0].body.files], ["0 of 4 read", { "README.md": null }]);
  });
  await t.test("a file that changed since shows as not read", async () => {
    const { count, shown } = await reviewPage([fileOf("a.go", { object: "new" }), fileOf("b.go")], { answers: { "/viewed": { files: { "a.go": { object: "old" }, "b.go": { object: "o:b.go" } } } } });
    assert.deepEqual([count(), shown()], ["1 of 2 read", "a.go"]);
  });
  await t.test("that can't be kept says so, and stays", async () => {
    const { page, shown, press, button } = await reviewPage(files);
    api.answers["/viewed"] = new Error("It didn’t answer.");
    await press("Mark read and go on");
    assert.equal(shown(), "README.md");
    assert.equal(page.querySelector(".change-file .notice").textContent, "What you read couldn’t be kept: It didn’t answer.");
    assert.equal(button("Mark read and go on").disabled, false);
  });
  await t.test("isn't a visitor's to do: the foot leads to the next", async () => {
    const { shown, press, count, button } = await reviewPage(files, { viewer: null, allowed: [] });
    assert.deepEqual([count(), !!button("Mark read")], ["4 files", false]);
    const seen = [];
    while (button("Next file")) {
      await press("Next file");
      seen.push(shown());
    }
    assert.deepEqual(seen, ["lib/a.go", "lib/c.go", "web/b.go"]);
  });
  await t.test("goes on past the files that the list leaves out, and reads them all again", async (tt) => {
    tt.after(() => localStorage.clear());
    localStorage.setItem("cobranch.diff.shown", "with-comments");
    const seenFrom = async (options) => {
      const { shown, press, button } = await reviewPage(files, options), seen = [shown()];
      while (button("Next file")) {
        await press("Next file");
        seen.push(shown());
      }
      return seen;
    };
    assert.deepEqual(await seenFrom({ viewer: null, allowed: [] }), ["README.md", "lib/a.go", "web/b.go", "lib/c.go"], "a list that leaves out every file");
    assert.deepEqual(await seenFrom({ viewer: null, allowed: [], threads: [threadOn("t1", "web/b.go")] }), ["web/b.go", "README.md", "lib/a.go", "lib/c.go"], "or some");
    assert.deepEqual(await seenFrom({ read: files.map((f) => f.path), hash: "#file-3" }), ["web/b.go", "lib/c.go"], "or for a viewer who read them all");
    const { shown, press, count } = await reviewPage(files, { read: files.map((f) => f.path) });
    await press("Read them again");
    assert.deepEqual([shown(), count()], ["README.md", "0 of 4 read"]);
  });
});

test("the files, listed", async (t) => {
  const newer = { sha: "c2", message: "Say it twice", parents: ["c1"], author: { name: "Omer Katz" } }, older = { sha: "c1", message: "Say it", parents: ["b0"], author: { name: "Omer Katz" } }, merge = { sha: "c3", message: "Merge main", parents: ["c2", "m1"], author: { name: "Omer Katz" } };
  const commits = { "/commits": { commits: [merge, newer, older] }, "/commits/c1/diff": { files: [fileOf("web/b.go")] }, "/commits/c2/diff": { files: [fileOf("web/b.go"), fileOf("README.md")] } };
  t.afterEach(async () => { await (await reviewPage(files)).press("By folder"); });

  await t.test("by folder, its root's first", async () => {
    const { listed } = await reviewPage(files);
    assert.deepEqual(listed(), ["[/]", "README.md", "[lib]", "a.go", "c.go", "[web]", "b.go"]);
  });
  await t.test("each by its number in the change, which its address may name", async () => {
    const mixed = ["docs/a.md", "docs/b/c.md", "docs/d.md", "zz.txt"].map((path) => fileOf(path)), { listed, rows } = await reviewPage(mixed);
    assert.deepEqual(listed(), ["[/]", "zz.txt", "[docs]", "a.md", "d.md", "[docs/b]", "c.md"]);
    assert.deepEqual(rows().map((row) => row.querySelector(".changed-file-mark").textContent), ["4", "1", "3", "2"]);
    assert.equal((await reviewPage(mixed, { hash: "#file-4" })).shown(), "zz.txt");
  });
  await t.test("by the commit that changed each first, with what no commit of its own changed last", async () => {
    const { press, listed } = await reviewPage(files, { answers: commits });
    await press("By commit");
    assert.deepEqual(listed(), ["[Say it]", "b.go", "[Say it twice]", "README.md", "[No commit of its own]", "a.go", "c.go"]);
    assert.deepEqual(api.reads.filter((path) => path.includes("/commits?")), ["/v1/orgs/acme/repos/web/commits?branch=x&limit=2"]);
    assert.deepEqual((await reviewPage(files, { answers: commits })).listed().slice(0, 2), ["[Say it]", "b.go"], "another page keeps the order");
  });
  await t.test("by folder still, where the commits can't be read, which it says", async () => {
    const { page, press, listed } = await reviewPage(files, { answers: { ...commits, "/commits/c1/diff": unavailable } });
    await press("By commit");
    assert.equal(listed()[0], "[/]");
    assert.equal(page.querySelector(".change-files-list .notice").textContent, "What each commit changed couldn’t be read: It didn’t answer.");
  });
  await t.test("how many open comments each has", async () => {
    const { rows } = await reviewPage(files, { threads: [threadOn("t1", "lib/a.go"), threadOn("t2", "lib/a.go", { resolvedAt: "2026-12-18T10:00:00Z" })] });
    assert.deepEqual(rows().map((row) => row.querySelector(".thread-count:not([hidden])")?.textContent ?? ""), ["", "1", "", ""]);
  });
});

test("the files, narrowed", async (t) => {
  t.beforeEach(() => localStorage.clear());
  await t.test("to those not read, which leave the list as they are read", async () => {
    const { press, listed, shown } = await reviewPage(files, { read: ["lib/a.go", "web/b.go"] });
    await press("Unread");
    assert.deepEqual(listed(), ["[/]", "README.md", "[lib]", "c.go"]);
    await press("Mark read and go on");
    assert.deepEqual([listed(), shown()], [["[lib]", "c.go"], "lib/c.go"]);
  });
  await t.test("to those not read, where Mark read opens the next of them too", async () => {
    const { press, listed, shown } = await reviewPage(files, { read: ["lib/a.go", "web/b.go"] });
    await press("Unread");
    await press("Mark read");
    assert.deepEqual([listed(), shown()], [["[lib]", "c.go"], "lib/c.go"]);
    await press("Mark read");
    assert.deepEqual([listed(), shown()], [[], null], "none is left");
  });
  await t.test("to those with open comments, on every branch from then on", async () => {
    const threads = [threadOn("t1", "lib/c.go"), threadOn("t2", "lib/a.go", { resolvedAt: "2026-12-18T10:00:00Z" })];
    await (await reviewPage(files, { threads })).press("With comments");
    const { listed, shown } = await reviewPage(files, { threads });
    assert.deepEqual([listed(), shown()], [["[lib]", "c.go"], "lib/c.go"]);
  });
  await t.test("to none, which says why, and the page shows a file still", async () => {
    const wordsOf = async (shown, options) => {
      localStorage.setItem("cobranch.diff.shown", shown);
      const { page, shown: file } = await reviewPage(files, options);
      return [page.querySelector(".change-files-none").textContent, file()];
    };
    assert.deepEqual(await wordsOf("not-viewed", { read: files.map((f) => f.path), hash: "#file-1" }), ["You read every file. All shows them again.", "README.md"]);
    assert.deepEqual(await wordsOf("with-comments"), ["No file has a comment that waits. All shows them again.", "README.md"]);
  });
  await t.test("not to those not read, for a visitor who has no marks", async () => {
    localStorage.setItem("cobranch.diff.shown", "not-viewed");
    const { page, rows } = await reviewPage(files, { viewer: null });
    assert.equal(rows().length, 4);
    assert.deepEqual(page.querySelectorAll(".change-files-shown > button").map((el) => [el.textContent, el.getAttribute("aria-pressed")]), [["All", "true"], ["With comments", "false"]]);
  });
  await t.test("without changes of whitespace alone, on every page from then on", async () => {
    const { page } = await reviewPage(files), box = page.querySelector(".diff-card-tools .option input");
    assert.equal(box.checked, false);
    box.checked = true;
    box.dispatchEvent({ type: "change" });
    await settled();
    assert.equal(isDrawnAgain(), true);
    const { page: drawn } = await reviewPage(files);
    assert.ok(api.reads.includes("/v1/orgs/acme/repos/web/branches/x/diff?whitespace=ignore"));
    assert.equal(drawn.querySelector(".diff-card-tools .option input").checked, true);
  });
});

test("the list folds", async (t) => {
  await t.test("to a button, which this browser keeps, and brings it back", async () => {
    const { page, press } = await reviewPage(files), isHidden = (drawn = page) => drawn.querySelector(".change-files").classList.contains("change-files-hidden");
    await press("Hide the files");
    assert.equal(document.activeElement.getAttribute("aria-label"), "Show the files");
    assert.deepEqual([isHidden(), isHidden((await reviewPage(files)).page)], [true, true]);
    document.body.replaceChildren(page);
    await press("Show the files");
    assert.equal(isHidden(), false);
    assert.equal(document.activeElement.getAttribute("aria-label"), "Hide the files");
  });
  await t.test("and is as wide as its viewer made it, on every branch from then on", async () => {
    const { page } = await reviewPage(files), list = page.querySelector(".change-files"), widthOf = (el) => el.style.getPropertyValue("--change-files-width");
    list.parentElement.clientWidth = 1200;
    list.offsetWidth = 272;
    list.querySelector("[role=separator]").dispatchEvent({ type: "keydown", key: "End" });
    assert.deepEqual([widthOf(list), widthOf((await reviewPage(files)).page.querySelector(".change-files"))], ["480px", "480px"]);
    page.querySelector("[role=separator]").dispatchEvent({ type: "dblclick" });
    assert.equal(widthOf(list), "");
  });
  await t.test("to its first line where one column is all there is room for", async () => {
    const { page } = await reviewPage(files), toggle = page.querySelector(".change-files-toggle"), isOpened = () => [toggle.getAttribute("aria-expanded"), page.querySelector(".change-files").classList.contains("change-files-opened")];
    const seen = [isOpened()];
    toggle.click();
    seen.push(isOpened());
    toggle.click();
    assert.deepEqual([...seen, isOpened()], [["false", false], ["true", true], ["false", false]]);
  });
});

test("what stands in the place of a change that doesn't show", async (t) => {
  t.beforeEach(() => localStorage.clear());
  const cases = [
    { name: "a branch with no commit of its own", options: { b: branchOf({ ahead: 0 }) }, title: "Nothing to review yet", action: "Back to the branch", hasReview: false },
    { name: "a merged one", options: { b: branchOf({ ahead: 0, status: "merged" }) }, title: "Nothing left to review", action: "Back to the branch", hasReview: false },
    { name: "commits that change no file", files: [], title: "No file changed", hasReview: true },
    { name: "only whitespace changed", files: [], hidesWhitespace: true, title: "Only whitespace changed", action: "Show them", hasReview: true },
    { name: "a change that can't be read", options: { answers: { "/diff": new Error("It didn’t answer.") } }, title: "The changes couldn’t be read", action: "Try again", hasReview: true },
    { name: "no Git server", options: { answers: { "/diff": unavailable } }, title: "No Git server", hasReview: true },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      if (c.hidesWhitespace) localStorage.setItem("cobranch.diff.whitespace", "ignore");
      const { page, review } = await reviewPage(c.files ?? files, c.options);
      assert.equal(page.querySelector(".empty-state-title").textContent, c.title);
      assert.equal(page.querySelector(".empty-state-action .button")?.textContent, c.action);
      assert.equal(!!review(), c.hasReview);
    });
  }
  await t.test("what can't be read beside it leaves the change, and says so", async () => {
    const { page, count, shown } = await reviewPage(files, { answers: { "/timeline": new Error("No chat."), "/viewed": new Error("No marks."), "/environments": new Error("No environments.") } });
    assert.deepEqual(page.querySelectorAll(".notice").filter((one) => !one.closest("[hidden]")).map((one) => one.textContent), ["The conversation’s comments on these lines couldn’t be read: No chat.", "Which of the files you read couldn’t be told: No marks."]);
    assert.deepEqual([count(), shown()], ["4 files", "README.md"]);
  });
  await t.test("the files that the diff leaves out are counted", async () => {
    const { page } = await reviewPage(files, { answers: { "/diff": { base: "b0", head: "h1h1h1h1h1", additions: 4, deletions: 0, filesLeftOut: 96, files } } });
    assert.ok(page.querySelector("h1").textContent.startsWith("Two commits change 100 files."));
    assert.ok(page.querySelector(".change-file").textContent.includes("96"));
  });
});

test("a message's link opens its thread under its line", async () => {
  const { page } = await reviewPage(files, { threads: [threadOn("t1", "lib/a.go", { resolvedAt: "2026-12-18T10:00:00Z" })], hash: "#message-t1m1" });
  await settled();
  assert.equal(page.querySelector(".change-file-holder [data-thread]").getAttribute("data-thread"), "t1");
});

test("byFolder and byCommit put each file in one place", () => {
  const moved = { path: "b/new.go", oldPath: "a/old.go" }, list = [{ path: "b/x.go" }, moved, { path: "top" }];
  assert.deepEqual(byFolder(list), [{ folder: "", places: [2] }, { folder: "b", places: [0, 1] }]);
  assert.deepEqual(byFolder([]), []);
  assert.deepEqual(byCommit(list, [{ commit: "c1", paths: ["a/old.go"] }, { commit: "c2", paths: ["b/new.go"] }, { commit: "c3", paths: ["top"] }]),
    [{ commit: "c1", places: [1] }, { commit: "c3", places: [2] }, { commit: null, places: [0] }]);
});
