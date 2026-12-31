// Tests of a commit's page (pages/repo/commit.js) on the stand-in page, and of what it changes (lib/commitchanges.js): what
// it shows of a commit wherever that got to, what its reader may do there, and what they chose of how lines show. What it
// says is in commitsentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { api, dana, fileOf, noa, omer, settled } from "./support/review.js";

const { default: commitPage, crumbs: crumbsOf } = await import("../public/assets/pages/repo/commit.js");
const { h } = await import("../public/assets/lib/dom.js");
const { arrive } = await import("../public/assets/lib/place.js");
const { setMe } = await import("../public/assets/lib/state.js");

const sha = "a7c41d0a7c41d0", path = "/orgs/acme/repos/web", ci = { id: "j1", kind: "job", displayName: "test" }, production = { id: "t1", kind: "target", displayName: "production" };
const at = { blob: (ref, file) => `/acme/web/blob/${ref}/${file}`, tree: (ref) => "/acme/web/tree/" + ref, commit: (of) => "/acme/web/commit/" + of, history: (ref) => "/acme/web/commits/" + ref, branchPage: (name) => "/acme/web/branches/" + name,
  changes: (name) => "/acme/web/branches/" + name + "?tab=changes", archived: (id) => "/acme/web/archived/" + id, run: (number) => "/acme/web/runs/" + number, runs: (of) => "/acme/web/runs?sha=" + of, environment: (id) => "/acme/web/environments/" + id,
  branchIcon: () => h("span", { class: "icon" }) };
const live = { id: "b1", number: 419, name: "keys", archived: false, issues: [{ id: "i1", identifier: "ACME-61", title: "Rotate API keys", status: "in_progress" }] }, archived = { ...live, archived: true };
const when = "2026-12-18T09:00:00Z", wrote = { name: "Omer Katz", email: "omer@acme.test", at: when, principal: omer };
const passed = (name, principal, extra = {}) => ({ name, principal, status: "successful", summary: "Succeeded", link: "", startedAt: when, completedAt: "2026-12-18T09:01:12Z", version: 1, ...extra });
const review = { id: "r1", version: 1, reviewer: dana, state: "approved", body: "", submittedAt: when };
// commitOf is a commit that Omer wrote and pushed to #419, which has it alone, with extra in place of what it has.
const commitOf = (extra = {}) => ({ sha, tree: "t0", parents: ["3f09c12"], message: "fix(keys): compare hashes\n\nIn constant time.", author: wrote, committer: wrote, annotations: [], reviews: [], push: { id: "u1", pusher: omer, transport: "https", at: when, branches: ["keys"] }, branch: live, ...extra });
const landed = { branch: archived, landing: { at: when, by: dana, commitSHA: "m1", branch: archived, commitCount: 1, approvals: [] } };
const refused = (status) => Object.assign(new Error("Not found"), { status });

// pageOf draws the page of commit c, or of a refusal, whose change is files, for viewer, who may do what allowed names.
// answers are what the API answers beside it.
async function pageOf(c = commitOf(), { files = [fileOf("a.go"), fileOf("b.go")], viewer = noa, isVisitor = false, allowed = [], answers = {} } = {}) {
  setMe(viewer);
  arrive();
  Object.assign(location, { hash: "", search: "", pathname: "/acme/web/commit/" + sha });
  Object.assign(api, { sent: [], reads: [], answers: { ["/commits/" + sha]: c, ["/" + sha + "/annotations"]: { annotations: [] }, ["/" + sha + "/reviews"]: { reviews: [] }, "/commits/3f09c12": { message: "Rotate a key\n\nBody" }, "/runs": { runs: [], total: 0 }, "/environments": { environments: [] },
    ["/" + sha + "/diff"]: files instanceof Error ? files : { additions: files.length, deletions: 0, filesLeftOut: 0, files }, ...answers } });
  let crumbs = crumbsOf({ root: "/acme/web", rest: [sha] });
  const followed = [], ctx = { org: { id: "o1", slug: "acme", name: "Acme", viewerPermissions: isVisitor ? [] : ["org.read"] }, repo: { slug: "web", name: "Web" }, root: "/acme/web", path, at, rest: [sha], can: (permission) => allowed.includes(permission),
    fail() {}, follow: (read) => followed.push(read), nameCrumb: (step) => { crumbs = [...crumbs.slice(0, -1), step]; } };
  const page = h("main", {}, await commitPage(ctx));
  document.body.replaceChildren(page);
  await settled();
  const words = (selector) => page.querySelector(selector)?.textContent ?? null, section = (title) => page.querySelectorAll(".side-section").find((one) => one.querySelector("h2").textContent === title);
  const box = (said) => page.querySelectorAll("label").find((label) => label.textContent.includes(said))?.querySelector("input");
  return { page, crumbs, followed, words, section, box, linkOf: (said) => page.querySelectorAll("a").find((a) => a.textContent === said)?.getAttribute("href"),
    async check(said, on) { const input = box(said); input.checked = on; input.onchange?.(); input.dispatchEvent?.({ type: "change" }); await settled(); } };
}

test("where a commit's page says it stands", async (t) => {
  const cases = [
    { name: "on its way to main", c: commitOf(), around: "/acme/web/branches/keys" },
    { name: "in main", c: commitOf(landed), around: "/acme/web/archived/b1" },
    { name: "with no branch", c: commitOf({ branch: undefined }) },
  ];
  for (const { name, c, around } of cases) {
    await t.test(name, async () => {
      const drawn = await pageOf(c);
      assert.deepEqual(drawn.crumbs.map(({ label, href }) => [label, href].filter(Boolean).join(" ")), ["Commits /acme/web/commits", "a7c41d0"]);
      assert.equal(drawn.linkOf("#419"), around, "its branch, which stands around it");
      assert.equal(drawn.words(".commit-changes h2"), "2 files changed");
      assert.deepEqual(drawn.followed, [path + "/commits/" + sha + "/annotations", path + "/commits/" + sha + "/reviews"]);
    });
  }
});

test("what stands around a commit", async (t) => {
  const cases = [
    { name: "its branch, not merged yet", c: commitOf(), want: ["Before it 3f09c12 Rotate a key", "Came with #419 not merged yet", "For ACME-61 Rotate API keys"] },
    { name: "a merge of two", c: commitOf({ parents: ["3f09c12", "9999999"] }), answers: { "/commits/9999999": refused(404) }, want: ["Before it 3f09c12 Rotate a key", "And 9999999", "Came with #419 not merged yet", "For ACME-61 Rotate API keys"] },
    { name: "the first of all, with no branch", c: commitOf({ parents: [], branch: undefined }), want: ["Nothing came before it"] },
    { name: "in main, with a branch the API doesn't tell", c: commitOf({ branch: archived, landing: { ...landed.landing, branch: undefined } }), want: [/^Before it/, "First on #419 archived", /^For ACME-61/] },
    { name: "another branch had it first", c: commitOf({ ...landed, branch: { ...live, id: "b2", number: 420, name: "first" } }), want: [/^Before it/, "First on #420 not merged yet", /^Came with #419 merged on/, /^For ACME-61/] },
  ];
  for (const { name, c, answers, want } of cases) {
    await t.test(name, async () => {
      const { section } = await pageOf(c, { answers }), lines = section("Around it").querySelectorAll(".side-line-words").map((line) => line.textContent.trim());
      assert.equal(lines.length, want.length, lines.join("; "));
      want.forEach((words, i) => (words instanceof RegExp ? assert.match(lines[i], words) : assert.equal(lines[i], words)));
    });
  }
});

test("who is behind a commit, a line each, and whether it is signed", async (t) => {
  const gone = { name: "Rui", email: "rui@x.test", at: when }, pushed = { id: "u1", pusher: noa, transport: "ssh", at: when, branches: ["keys"] };
  const cases = [
    { name: "one who did it all", c: commitOf(), want: ["Omer Katz wrote it and pushed it over HTTPS"], signed: null },
    { name: "each a step, one of whom no account holds, signed", c: commitOf({ ...landed, author: gone, push: pushed, signature: "-----BEGIN SSH SIGNATURE-----" }),
      want: ["Rui wrote it", "Omer Katz committed it", "Noa Levi pushed it over SSH", "Dana Paz merged #419"], signed: "It is signed, which Cobranch doesn’t check yet" },
  ];
  for (const { name, c, want, signed } of cases) {
    await t.test(name, async () => {
      const { section } = await pageOf(c), people = section("Who").querySelectorAll(".commit-person"), line = section("Who").querySelector(".commit-signed");
      assert.deepEqual(people.filter((row) => row !== line).map((row) => row.querySelector(".commit-person-did").textContent), want);
      assert.equal(line?.textContent ?? null, signed);
    });
  }
});

test("a commit's checks lead to their pages, and a viewer who may delete one finds how in its menu", async (t) => {
  const annotations = [passed("test", ci), passed("production", production, { summary: "Healthy" }), passed("scan", noa, { summary: "", link: "https://scan.test/7" })];
  const answers = { "/runs": { runs: [{ number: 12, job: { id: ci.id } }, { number: 9, job: { id: ci.id } }], total: 4 }, "/environments": { environments: [{ id: "e1", target: { id: production.id } }] } };
  const cases = [
    { name: "a reader", allowed: [], menus: 0 },
    { name: "who set one", allowed: ["annotations.write"], menus: 1 },
    { name: "who may delete any", allowed: ["annotations.delete_any"], menus: 3 },
  ];
  for (const { name, allowed, menus } of cases) {
    await t.test(name, async () => {
      const { section, linkOf } = await pageOf(commitOf({ annotations }), { allowed, answers }), rows = section("Its checks").querySelectorAll(".list-row");
      assert.deepEqual(rows.map((row) => [row.querySelector(".list-row-name").getAttribute("href"), row.querySelector(".list-row-meta").textContent, row.querySelector(".list-row-aside").textContent].join(" ")),
        ["/acme/web/runs/12 Succeeded 1m 12s", "/acme/web/environments/e1 Healthy 1m 12s", "https://scan.test/7 Set by Noa Levi 1m 12s"]);
      assert.equal(linkOf("4 jobs"), "/acme/web/runs?sha=" + sha);
      assert.equal(section("Its checks").querySelectorAll("[aria-haspopup]").length, menus);
    });
  }
});

test("a commit nothing checked says so", async (t) => {
  const cases = [
    { name: "no job ran", answers: {}, want: "No job ran on it, and nobody set an annotation." },
    { name: "a job ran, whose annotation is gone", answers: { "/runs": { runs: [], total: 1 } }, want: "Nobody set an annotation on it." },
    { name: "its runs can't be read", answers: { "/runs": refused(503) }, want: "Nobody set an annotation on it." },
  ];
  for (const { name, answers, want } of cases) await t.test(name, async () => assert.equal((await pageOf(commitOf(), { answers })).section("Its checks").querySelector("p").textContent, want));
});

test("a commit's reviews stand under its changes, with the way to review it on its branch", async (t) => {
  const cases = [
    { name: "on its way to main", c: commitOf({ reviews: [review] }), action: "/acme/web/branches/keys?tab=changes", stop: "#reviews" },
    { name: "in main", c: commitOf({ ...landed, reviews: [review] }), action: undefined, stop: "#reviews" },
    { name: "none", c: commitOf(), action: undefined, stop: undefined },
  ];
  for (const { name, c, action, stop } of cases) {
    await t.test(name, async () => {
      const { page, linkOf } = await pageOf(c, { allowed: ["reviews.submit"] });
      assert.equal(page.querySelectorAll(".review").length, c.reviews.length);
      assert.equal(page.querySelector("form"), null, "it is reviewed on its branch");
      assert.equal(linkOf("Review it on #419"), action);
      assert.equal(page.querySelector("a.line-stop")?.getAttribute("href"), stop);
    });
  }
});

test("why no commit shows", async (t) => {
  const cases = [
    { name: "to a member", options: {}, says: "No commit a7c41d0", action: ["See the commits of main", "/acme/web/commits/main"] },
    { name: "to a visitor who isn't signed in", options: { isVisitor: true, viewer: null }, says: "No public commit a7c41d0", action: ["Sign in", "/sign-in?return=%2Facme%2Fweb%2Fcommit%2F" + sha] },
    { name: "to one who is", options: { isVisitor: true }, says: "No public commit a7c41d0" },
  ];
  for (const { name, options, says, action } of cases) {
    await t.test(name, async () => {
      const { page, words, crumbs } = await pageOf(refused(404), options), link = page.querySelector("a");
      assert.equal(words("h1"), says);
      assert.deepEqual(link ? [link.textContent, link.getAttribute("href")] : undefined, action);
      assert.deepEqual(crumbs.map(({ label }) => label), ["Commits", "a7c41d0"]);
    });
  }
  await t.test("a commit that can't be read fails as every page does", () => assert.rejects(pageOf(refused(500)), { status: 500 }));
});

test("a commit whose changes don't show says why", async (t) => {
  const cases = [
    { name: "none", files: [], want: "It changes no file" },
    { name: "whitespace alone, while its reader hides that", files: [], hidden: true, want: /whitespace/ },
    { name: "they can't be read", files: refused(503), want: /couldn’t be read|can’t be read|Not found/ },
  ];
  for (const { name, files, hidden, want } of cases) {
    await t.test(name, async (t) => {
      if (hidden) localStorage.setItem("cobranch.diff.whitespace", "ignore");
      t.after(() => localStorage.clear());
      const { words, page } = await pageOf(commitOf(), { files });
      if (want instanceof RegExp) assert.match(words(".commit-changes"), want);
      else assert.equal(words(".commit-changes .empty-state-title"), want);
      assert.equal(page.querySelector(".commit-changes h2.section-header-title"), null);
    });
  }
});

test("a reader hides changes of whitespace, and sees them again", async (t) => {
  t.after(() => localStorage.clear());
  const { page, check, box } = await pageOf(), asked = () => api.reads.filter((read) => read.includes("/diff"));
  api.answers["/" + sha + "/diff"] = { additions: 0, deletions: 0, filesLeftOut: 0, files: [fileOf("a.go")] };
  await check("Hide whitespace", true);
  assert.equal(asked().length, 2);
  assert.match(asked()[1], /whitespace=/);
  assert.equal(page.querySelector(".commit-changes h2").textContent, "1 file changed");
  assert.equal(box("Hide whitespace").disabled, false);
  api.answers["/" + sha + "/diff"] = refused(503);
  await check("Hide whitespace", false);
  assert.equal(box("Hide whitespace"), undefined, "nothing to choose while no changes show, whitespace among them");
});

test("a reader has the changes inside a line marked, or not, as their browser keeps", async (t) => {
  t.after(() => localStorage.clear());
  const unmarked = (page) => page.querySelector(".diff-cards").classList.contains("diff-inside-unmarked");
  const first = await pageOf();
  assert.deepEqual([unmarked(first.page), first.box("Changes inside a line").checked], [false, true]);
  await first.check("Changes inside a line", false);
  assert.equal(unmarked(first.page), true);
  const second = await pageOf();
  assert.deepEqual([unmarked(second.page), second.box("Changes inside a line").checked], [true, false]);
});

test("a file folded on a commit stays folded there, as its button says", async (t) => {
  t.after(() => localStorage.clear());
  const second = (page) => { const card = page.querySelectorAll(".diff-card")[1], button = card.querySelector("button"); return { folded: card.classList.contains("diff-card-folded"), says: button.getAttribute("aria-label"), expanded: button.getAttribute("aria-expanded") }; };
  const folded = { folded: true, says: "Expand b.go", expanded: "false" };
  const { page } = await pageOf();
  assert.deepEqual(second(page), { folded: false, says: "Collapse b.go", expanded: "true" });
  page.querySelectorAll(".diff-card")[1].querySelector("button").click();
  assert.deepEqual(second(page), folded);
  assert.deepEqual(second((await pageOf()).page), folded, "drawn again");
});
