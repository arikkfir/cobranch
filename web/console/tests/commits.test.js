// Tests of a repository's commits (pages/repo/commits.js) on the stand-in page: which commits it reads for its address, how
// it lists them, what a stop opens to, its filter, older pages, and why none show. What it says is in
// historysentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { noa, settled } from "./support/review.js";

const { default: commitsPage } = await import("../public/assets/pages/repo/commits.js");
const { h } = await import("../public/assets/lib/dom.js");
const { arrive } = await import("../public/assets/lib/place.js");
const { setMe } = await import("../public/assets/lib/state.js");

const path = "/orgs/acme/repos/web", hoursAgo = (hours) => new Date(Date.now() - hours * 3600_000).toISOString();
const at = { blob: (ref, file) => `/acme/web/blob/${ref}/${file}`, tree: (ref, dir) => `/acme/web/tree/${ref}/${dir}`, commit: (sha) => "/acme/web/commit/" + sha, branchPage: (name) => "/acme/web/branches/" + name, archived: (id) => "/acme/web/archived/" + id,
  history: (ref, first, file) => "/acme/web/commits/" + ref + (file ? "?path=" + file : ""), branchIcon: () => h("span", { class: "icon" }) };
const builder = { id: "a1", kind: "agent", displayName: "Builder" }, wrote = (principal, hours) => ({ name: principal.displayName, email: "x@acme.test", at: hoursAgo(hours), principal });
const keys = { id: "b1", number: 419, name: "keys", archived: true, issues: [{ id: "i1", identifier: "ACME-61", title: "Rotate API keys" }] }, uses = { id: "b2", number: 423, name: "uses", archived: false, issues: [], ahead: 3 };
const commit = (sha, message, hours, extra = {}) => ({ sha: sha.repeat(20), message, parents: [], author: wrote(noa, hours), committer: wrote(noa, hours), annotations: [], ...extra });
const merged = { ...commit("m9", "Merge branch 'keys'", 1), parents: ["m0", "k2".repeat(20)] }, landing = { at: hoursAgo(1), by: builder, commitSHA: merged.sha, branch: keys, commitCount: 2, approvals: [] };
const merge = { ...merged, landing }, first = commit("k1", "docs(keys): design it", 3, { landing }), second = commit("k2", "feat(keys): rotate it", 2, { landing, parents: [first.sha], annotations: [{ name: "ci/test", status: "failed" }] });
const pushed = commit("a1", "Start", 5, { landing: { at: hoursAgo(5), by: noa, commitSHA: "a1".repeat(20), commitCount: 1, approvals: [] } });
const older = commit("b1", "Before it", 6, { landing: { at: hoursAgo(6), by: noa, commitSHA: "b1".repeat(20), commitCount: 1, approvals: [] } });
const goFile = { kind: "blob", name: "a.go", path: "src/a.go", commitSHA: "c0", text: "a\nb\n", size: 4, mode: "100644" };
const refused = (code, status = 404) => ({ refusal: { code, status } });

// answers are what the fake REST API answers a read of commits, by its query, or of anything else, by the end of its path; reads are the
// queries of the commits read. An answer with next has another page, that query's.
let answers = {}, reads = [];
globalThis.fetch = async (url) => {
  const { pathname, searchParams } = new URL(url, "https://console.test"), query = decodeURIComponent(searchParams.toString()), isCommits = pathname.endsWith("/commits");
  if (isCommits) reads.push(query);
  const answer = answers[isCommits ? query : Object.keys(answers).find((end) => pathname.endsWith(end))], { refusal } = answer ?? refused("ref.not_found");
  if (refusal) return { status: refusal.status, ok: false, headers: { get: () => null }, json: async () => ({ code: refusal.code, detail: refusal.code }) };
  return { status: 200, ok: true, headers: { get: (name) => (name === "Link" && answer.next ? `<${url.split("?")[0]}?${answer.next}>; rel="next"` : name === "ETag" ? '"1"' : null) }, json: async () => answer };
};
const listed = (commits, extra = {}) => ({ commits, total: commits.length, ...extra });

// pageOf draws the commits of ref at the address's query, where the API answers commits, by their query.
async function pageOf(commits, { ref = "main", search = "", others = {}, again = false } = {}) {
  setMe(noa);
  arrive();
  reads = [];
  answers = { "/branches": { branches: [{ name: "main", head: merge.sha, number: 1 }, uses] }, "/tags": { tags: [{ name: "v1" }] }, ...others, ...commits };
  Object.assign(location, { search, hash: "", pathname: "/acme/web/commits/" + ref });
  let crumbs = [];
  const followed = [], failures = [];
  const page = h("main", {}, await commitsPage({ org: { slug: "acme" }, repo: { slug: "web", name: "Web" }, root: "/acme/web", path, at, rest: ref.split("/"), can: () => true, again, fail: (err) => failures.push(err), follow: (read) => followed.push(read), recrumb: (steps) => { crumbs = steps; } }));
  document.body.replaceChildren(page);
  await settled();
  const all = (selector) => page.querySelectorAll(selector), words = (selector) => all(selector).map((el) => el.textContent);
  return { page, crumbs, followed, failures, all, words, choice: () => all(".segment").filter((el) => !el.parentElement.hidden).map((el) => (el.getAttribute("aria-pressed") === "true" ? "[" + el.textContent + "]" : el.textContent)) };
}
const main = { "ref=main&parents=first": listed([merge, pushed]), "ref=main&parents=all": listed([merge, second, first, pushed]) };
const pressed = async (el) => { el.onclick?.(); el.dispatchEvent?.({ type: "click" }); await settled(); };

test("how a history is listed, by its address", async (t) => {
  const byDay = ["Rotate API keys", "Rotate it", "Design it", "Start"];
  const cases = [
    { name: "main, as its merges", commits: main, reads: ["ref=main&parents=first"], stops: ["Rotate API keys", "Start"], choice: ["[Merges]", "Every commit"], title: "The line of main" },
    { name: "every commit of main", search: "?parents=all", commits: main, reads: ["ref=main&parents=first", "ref=main&parents=all"], rows: byDay, lanes: 4, choice: ["Merges", "[Every commit]"], title: "Every commit of main" },
    { name: "main, where no branch landed", commits: { "ref=main&parents=first": listed([pushed]), "ref=main&parents=all": listed([pushed]) }, reads: ["ref=main&parents=first", "ref=main&parents=all"], rows: ["Start"], lanes: 1, choice: ["Merges", "[Every commit]"], title: "Every commit of main" },
    { name: "its stops then, as asked", search: "?parents=first", commits: { "ref=main&parents=first": listed([pushed]) }, reads: ["ref=main&parents=first"], stops: ["Start"], choice: ["[Merges]", "Every commit"], title: "The line of main" },
    { name: "another branch", ref: "uses", commits: { "ref=uses&parents=all": listed([merge, second, first, pushed]) }, reads: ["ref=uses&parents=all"], rows: byDay, lanes: 4, choice: ["[Every commit]", "First parents"], title: "Its commits" },
    { name: "a tag along first parents", ref: "v1", search: "?parents=first", commits: { "ref=v1&parents=all": listed([merge, second, first, pushed]), "ref=v1&parents=first": listed([merge, pushed]) }, reads: ["ref=v1&parents=all", "ref=v1&parents=first"], rows: ["Rotate API keys", "Start"], lanes: 2, choice: ["Every commit", "[First parents]"], title: "Its commits" },
    { name: "a path, without the lines", search: "?path=src/a.go", commits: { "ref=main&parents=all&path=src/a.go": listed([second, first]) }, reads: ["ref=main&parents=all&path=src/a.go"], rows: ["Rotate it", "Design it"], lanes: 0, choice: [], title: "Its commits" },
    { name: "a filter, over every parent and without the lines", search: "?q=rotate", commits: { ...main, "ref=main&parents=all&q=rotate": listed([second]) }, reads: ["ref=main&parents=first", "ref=main&parents=all&q=rotate"], rows: ["Rotate it"], lanes: 0, choice: [], title: "Commits that say “rotate”" },
  ];
  for (const { name, commits, ref, search, ...want } of cases) {
    await t.test(name, async () => {
      const { page, words, all, choice, followed } = await pageOf(commits, { ref, search });
      assert.deepEqual(reads, want.reads);
      assert.deepEqual(words(".merge-stop-title"), want.stops ?? []);
      assert.deepEqual(words(".commit-row-title"), want.rows ?? []);
      assert.equal(all(".commit-row .commit-graph").length, want.lanes ?? 0);
      assert.deepEqual(choice(), want.choice);
      assert.equal(page.querySelector(".section-header-title").textContent, want.title);
      assert.deepEqual(followed, [path + "/commits?" + new URLSearchParams(want.reads.at(-1))]);
    });
  }
});

test("the way to the commits, and what they open with", async (t) => {
  const sha = "c0ffee".repeat(7).slice(0, 40), one = listed([second]);
  const cases = [
    { name: "main", commits: main, crumbs: ["web /acme/web", "Commits"], hero: /^The last branch landed 1 hour ago\. Builder merged it\.$/ },
    { name: "a branch", ref: "uses", commits: { "ref=uses&parents=all": one }, crumbs: ["web /acme/web", "Branches /acme/web/branches", "#423 uses /acme/web/branches/uses", "Commits"], hero: /^uses is 3 commits ahead of main\. Noa Levi committed last, 2 hours ago\.$/ },
    { name: "a tag", ref: "v1", commits: { "ref=v1&parents=all": one }, crumbs: ["web /acme/web", "Commits"], hero: /^v1 holds 1 commit\./ },
    { name: "a commit", ref: sha, commits: { [`ref=${sha}&parents=all`]: one }, crumbs: ["web /acme/web", "Commits"], hero: /^1 commit leads to c0ffeec\./ },
    { name: "a file", search: "?path=src/a.go", others: { "/blob": goFile }, commits: { "ref=main&parents=all&path=src/a.go": one }, crumbs: ["web /acme/web", "Files /acme/web/tree/main/", "src /acme/web/tree/main/src", "a.go /acme/web/tree/main/src/a.go"], hero: /^One commit changed a\.go\. Noa Levi made the last change 2 hours ago\.$/,
      tiles: ["File 2 lines of Go /acme/web/blob/main/src/a.go", "Blame Who wrote each line, and why /acme/web/blob/main/src/a.go?blame", "Commits Every change to this file /acme/web/commits/main?path=src/a.go"] },
    { name: "a file without lines", search: "?path=src/a.go", others: { "/blob": { ...goFile, text: undefined, binary: true, size: 2048 } }, commits: { "ref=main&parents=all&path=src/a.go": one }, hero: /a\.go/,
      tiles: ["File 2.0 KiB /acme/web/blob/main/src/a.go", "Commits Every change to this file /acme/web/commits/main?path=src/a.go"] },
    { name: "a directory", search: "?path=src", others: { "/blob": refused("path.directory", 400) }, commits: { "ref=main&parents=all&path=src": one }, crumbs: ["web /acme/web", "Files /acme/web/tree/main/", "src /acme/web/tree/main/src", "Commits"], hero: /^One commit changed src\./ },
  ];
  for (const { name, commits, ref, search, others, tiles = [], ...want } of cases) {
    await t.test(name, async () => {
      const { crumbs, words, all } = await pageOf(commits, { ref, search, others });
      if (want.crumbs) assert.deepEqual(crumbs.map(({ label, href }) => [label, href].filter(Boolean).join(" ")), want.crumbs);
      assert.equal(crumbs.at(-1).tools.length, 1);
      assert.match(words(".hero-title")[0], want.hero);
      assert.deepEqual(all(".tile").map((tile) => [tile.firstChild.textContent, tile.querySelector(".tile-note").textContent, tile.getAttribute("href")].join(" ")), tiles);
    });
  }
});

test("a stop opens to the commits that it brought", async (t) => {
  const branchOf = (count, commits) => ({ ...main, "ref=main&parents=first": listed([{ ...merge, landing: { ...landing, commitCount: count } }, pushed]), [`ref=${second.sha}&parents=first`]: commits });
  const cases = [
    { name: "all of them, in the order they were made", commits: branchOf(2, listed([second, first, pushed])), titles: ["docs(keys): design it", "feat(keys): rotate it"], notes: [] },
    { name: "the last of them, with the way to all", commits: branchOf(212, listed([second, first])), titles: ["docs(keys): design it", "feat(keys): rotate it"], notes: ["The last 2 of its 212 commits.See them all"], href: "/acme/web/commits/" + second.sha },
    { name: "none that can be read", commits: branchOf(2, refused("internal", 500)), titles: [], notes: ["Its commits couldn’t be read.Try again"] },
  ];
  for (const { name, commits, titles, notes, href } of cases) {
    await t.test(name, async () => {
      const { all, words, page } = await pageOf(commits), press = page.querySelector(".merge-stop-name");
      assert.deepEqual([press.getAttribute("aria-expanded"), words(".brought-commit-title")], ["false", []]);
      await pressed(press);
      assert.equal(press.getAttribute("aria-expanded"), "true");
      assert.deepEqual([words(".brought-commit-title"), words(".brought-note")], [titles, notes]);
      if (href) assert.equal(page.querySelector(".brought-note a").getAttribute("href"), href);
      const readCount = reads.length;
      if (notes[0]?.endsWith("Try again")) {
        answers[`ref=${second.sha}&parents=first`] = listed([second, first]);
        await pressed(page.querySelector(".brought-note button"));
        assert.equal(words(".brought-commit-title").length, 2);
        return;
      }
      await pressed(press);
      assert.deepEqual([press.getAttribute("aria-expanded"), all(".merge-stop-brought").length], ["false", 0]);
      await pressed(press);
      assert.deepEqual([words(".brought-commit-title"), reads.length], [titles, readCount]);
      const redrawn = await pageOf(commits, { again: true });
      assert.deepEqual([redrawn.words(".brought-commit-title"), redrawn.all("[aria-expanded]").map((el) => el.getAttribute("aria-expanded"))], [titles, ["true"]]);
    });
  }
  // One push brings all of these to main: its landing names its last commit, and counts them all.
  const by = (sha, commitCount, branch) => ({ landing: { ...landing, commitSHA: sha.repeat(20), commitCount, branch } }), full = (sha) => sha.repeat(20);
  const u1 = commit("u1", "feat: use it", 2), keysHead = commit("k1", "docs(keys): design it", 3);
  const keysMerge = commit("m1", "Merge branch 'keys'", 1, { parents: [full("m0"), full("k1")] }), usesMerge = commit("m2", "Merge branch 'uses'", 1, { parents: [full("m1"), full("u1")] }), above = commit("d1", "Tidy up", 1, { parents: [full("m1")] });
  const caught = commit("k9", "Merge main into keys", 1, { parents: [full("k1"), full("m0")], branch: keys }), whole = Array.from({ length: 30 }, (_, i) => commit("k" + i, "Step " + i, 3, by("m2", 40, keys)));
  const together = [
    { name: "a commit on top of a branch's merge", line: [{ ...above, ...by("d1", 2) }, { ...keysMerge, ...by("d1", 2, keys) }], others: { [full("k1")]: listed([{ ...keysHead, ...by("d1", 2, keys) }, pushed]) }, opened: { "Rotate API keys": [["docs(keys): design it"], []] } },
    { name: "two branches' merges", line: [{ ...usesMerge, ...by("m2", 2, uses) }, { ...keysMerge, ...by("m2", 2, keys) }], others: { [full("u1")]: listed([{ ...u1, ...by("m2", 2, uses) }, { ...keysHead, ...by("m2", 2, keys) }, pushed]), [full("k1")]: listed([{ ...keysHead, ...by("m2", 2, keys) }, pushed]) }, opened: { uses: [["feat: use it"], []], "Rotate API keys": [["docs(keys): design it"], []] } },
    { name: "a branch's merge of more than a page beside another's", line: [{ ...usesMerge, ...by("m2", 41, uses) }, { ...keysMerge, ...by("m2", 41, keys) }], others: { [full("u1")]: listed([{ ...u1, ...by("m2", 41, uses) }, pushed]), [full("k1")]: listed(whole, { next: "cursor=2" }) }, opened: { uses: [["feat: use it"], []], "Rotate API keys": [whole.map(({ message }) => message).toReversed(), ["The last 30 of its commits.See them all"]] } },
    { name: "a branch that merged main, by a fast-forward", line: [{ ...caught, ...by("k9", 2, keys) }, { ...keysHead, ...by("k9", 2, keys) }], others: { [full("m0")]: listed([pushed]), [full("k9")]: listed([{ ...caught, ...by("k9", 2, keys) }, { ...keysHead, ...by("k9", 2, keys) }, pushed]) }, opened: { "Rotate API keys": [["docs(keys): design it", "Merge main into keys"], []] } },
  ];
  for (const { name, line, others, opened } of together) {
    await t.test(name, async () => {
      const { all, words } = await pageOf({ "ref=main&parents=first": listed([...line, pushed]), ...Object.fromEntries(Object.entries(others).map(([sha, answer]) => [`ref=${sha}&parents=first`, answer])) });
      const titles = all("button.merge-stop-name");
      assert.deepEqual(titles.map((el) => el.textContent), Object.keys(opened));
      for (const el of titles) {
        await pressed(el);
        assert.deepEqual([words(".brought-commit-title"), words(".brought-note")], opened[el.textContent]);
        await pressed(el);
      }
    });
  }
  await t.test("a push of one commit leads to it", async () => {
    const { all } = await pageOf(main), [, title] = all(".merge-stop-name");
    assert.deepEqual([title.tagName, title.getAttribute("href")], ["A", "/acme/web/commit/" + pushed.sha]);
  });
});

test("older commits go under those shown, which the page then stops following", async () => {
  const { all, words, page, followed } = await pageOf({ "ref=main&parents=first": listed([merge], { next: "cursor=2" }), "cursor=2": listed([pushed, older]) });
  const [more] = all("button").filter((el) => el.textContent === "Older merges");
  assert.equal(more.hidden, false);
  await pressed(more);
  assert.deepEqual(words(".merge-stop-title"), ["Rotate API keys", "Start", "Before it"]);
  assert.deepEqual([more.hidden, followed.length], [true, 1]);
  assert.equal(page.querySelectorAll(".merge-stops").length, 1);
});

test("older commits that came with the last stop's push correct what it says, open where it was", async (t) => {
  const beside = (c, branch) => ({ ...c, landing: { ...landing, branch, commitCount: 5 } }), other = commit("m8", "Merge branch 'uses'", 1, { parents: ["m0", "u2"] });
  const cases = [
    { name: "of a branch, whose count was its push's", branch: keys, before: /^Builder · 5 commits · merged /, after: /^Builder · merged /, openCount: 1 },
    { name: "of no branch, which can't tell its commits from theirs", before: /^Builder · merged /, after: /^Noa Levi · merged /, openCount: 0 },
  ];
  for (const { name, branch, before, after, openCount } of cases) {
    await t.test(name, async () => {
      const { all, words } = await pageOf({ "ref=main&parents=first": listed([beside(merged, branch)], { next: "cursor=2" }), "cursor=2": listed([beside(other, uses), pushed]), [`ref=${second.sha}&parents=first`]: listed([second, first]) }, { search: "?parents=first" });
      assert.match(words(".merge-stop-by")[0], before);
      await pressed(all(".merge-stop-name")[0]);
      assert.equal(all(".merge-stop-brought").length, 1);
      await pressed(all("button").find((el) => el.textContent === "Older merges"));
      assert.equal(words(".merge-stop-title").length, 3);
      assert.match(words(".merge-stop-by")[0], after);
      assert.equal(all(".merge-stop-brought").length, openCount);
    });
  }
});

test("the line says that it moves only by merges where all of it is read", async () => {
  const noteOf = async (first) => (await pageOf({ "ref=main&parents=first": first })).words(".section-header-description")[0];
  assert.match(await noteOf(listed([merge])), /^It moves only by merges/);
  for (const first of [listed([merge], { next: "cursor=2" }), listed([merge, pushed])]) assert.match(await noteOf(first), /^Every stop is a branch that landed, or a push straight to main\./);
});

test("a filter reads the commits that say it once its writer pauses, keeps it in the address, and goes again", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { page, words, choice, all } = await pageOf({ ...main, "ref=main&parents=all&q=rotatte": listed([]), "ref=main&parents=all&q=rotate": listed([second]) }), input = page.querySelector("input");
    const typed = async (text) => { input.value = text; input.oninput?.(); input.dispatchEvent({ type: "input" }); mock.timers.tick(300); await settled(); };
    await typed("rotate");
    assert.deepEqual([words(".commit-row-title"), words(".section-header-description")[0], choice()], [["Rotate it"], "1 commit matches", []]);
    const { api } = await import("./support/review.js");
    assert.match(api.address, /\?q=rotate$/);
    location.search = "?q=rotate";
    await typed("rotatte");
    assert.deepEqual([words(".empty-state-title"), words(".commit-row-title")], [["No commit matches “rotatte”"], []]);
    location.search = "?q=rotatte";
    input.value = "";
    await pressed(all("button").find((el) => el.textContent === "Clear filter"));
    mock.timers.tick(300);
    await settled();
    assert.deepEqual([words(".merge-stop-title").length, choice()], [2, ["[Merges]", "Every commit"]]);
    assert.doesNotMatch(api.address, /q=/);
  } finally {
    mock.timers.reset();
  }
});

test("why no commit shows", async (t) => {
  const noGit = refused("git.unavailable", 503);
  const cases = [
    { name: "nothing pushed to the repository", others: { "/branches": { branches: [] } }, commits: {}, want: ["No commits yet"] },
    { name: "a branch that no push recorded", ref: "uses", commits: { "ref=uses&parents=all": listed([]) }, want: ["No commits yet"] },
    { name: "a path that no commit changed", search: "?path=web/consol", commits: { "ref=main&parents=all&path=web/consol": listed([]) }, want: ["No commit changed web/consol"] },
    { name: "no such ref", ref: "gone", commits: {}, want: ["No such branch, tag or commit"], button: "See the commits of main" },
    { name: "a tag without a Git server", ref: "v1", commits: { "ref=v1&parents=all": noGit, "ref=v1&parents=first": noGit }, want: ["No Git server"], button: "See the commits of main" },
    { name: "a path without one", search: "?path=src", commits: { "ref=main&parents=all&path=src": noGit }, want: ["No Git server"] },
  ];
  for (const { name, want, button, ...options } of cases) {
    await t.test(name, async () => {
      const { words, all } = await pageOf(options.commits, options);
      assert.deepEqual([words("h1"), words("h2").length], [want, 0]);
      if (button) assert.ok(all("a").some((el) => el.textContent === button));
    });
  }
  await t.test("anything else fails the page", () => assert.rejects(pageOf({ "ref=main&parents=first": refused("internal", 500) }), /internal/));
});

test("without a Git server a history follows first parents alone, and says so", async (t) => {
  const noGit = refused("git.unavailable", 503);
  const cases = [
    { name: "a branch", ref: "uses", commits: { "ref=uses&parents=all": noGit, "ref=uses&parents=first": listed([merge, pushed]) }, rows: 2, stops: 0 },
    { name: "every commit of main", search: "?parents=all", commits: { ...main, "ref=main&parents=all": noGit }, rows: 0, stops: 2 },
    { name: "a filter", search: "?q=start", commits: { ...main, "ref=main&parents=all&q=start": noGit, "ref=main&parents=first&q=start": listed([pushed]) }, rows: 1, stops: 0 },
  ];
  for (const { name, rows, stops, ...options } of cases) {
    await t.test(name, async () => {
      const { all, words, choice } = await pageOf(options.commits, options);
      assert.deepEqual([all(".commit-row").length, all(".merge-stop").length, choice()], [rows, stops, []]);
      if (!options.search?.includes("q=")) assert.match(words(".notice").join(), /no Git server/);
    });
  }
});
