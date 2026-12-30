// Tests of an organization's Settings · Usage: what its rows say of each limit and of each repository (lib/sentences/usage.js),
// and how the page draws them (pages/org/settings/usage.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, change, settled } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/settings/usage");
const { h } = await import("../public/assets/lib/dom.js");
const { setConfig } = await import("../public/assets/lib/state.js");
const { limitShare, repositoriesLine, storedLine, unreadLine, wholeShare } = await import("../public/assets/lib/sentences/usage.js");
const { default: show } = await import("../public/assets/pages/org/settings/usage.js");

setConfig({ restURL: "" });
const path = "/orgs/acme/usage", [MiB, GiB] = [2 ** 20, 2 ** 30];
const repository = (slug, gitDataBytes) => ({ id: slug, slug, name: slug, gitDataBytes });
const used = { repositories: { amount: 4, limit: 50 }, gitData: { amount: Math.ceil(8.7 * GiB), limit: 10 * GiB }, runArtifacts: { amount: 5 * GiB, limit: 5 * GiB }, artifacts: { amount: 420 * MiB, limit: 0 },
  byRepository: [repository("docs", 30 * MiB), repository("web", 6 * GiB)] };
beforeEach(() => { answers[path] = used; });

async function usage() {
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  await show({ org: { id: "o1", slug: "acme", name: "Acme" }, main });
  const rows = (card) => card.querySelectorAll(".list-row").map((row) => [row.querySelector(".list-row-title").textContent, row.querySelector(".list-row-meta").textContent, row.querySelector(".list-row-ends").textContent.trim(), row.querySelector(".meter-track")?.className]);
  const [limits, byRepository] = main.querySelectorAll(".settings-card");
  return { main, limits: () => rows(limits), byRepository: () => rows(byRepository), words: (part) => byRepository.querySelector(part)?.textContent };
}

test("an amount says what it is of", async (t) => {
  const stored = (amount, limit) => storedLine({ amount, limit }, "what jobs keep");
  const cases = [
    { name: "repositories", said: repositoriesLine({ amount: 12, limit: 50 }), want: "12 of 50" },
    { name: "every repository there may be", said: repositoriesLine({ amount: 50, limit: 50 }), want: "50 of 50. No more can be made" },
    { name: "thousands of them, without a limit", said: repositoriesLine({ amount: 1200, limit: 0 }), want: (1200).toLocaleString() },
    { name: "sizes in one unit", said: stored(6.1 * GiB, 10 * GiB), want: "6.1 of 10 GiB, what jobs keep" },
    { name: "sizes in two", said: stored(420 * MiB, GiB), want: "420 MiB of 1 GiB, what jobs keep" },
    { name: "a size without a limit", said: stored(1.8 * GiB, 0), want: "1.8 GiB, what jobs keep" },
    { name: "nothing yet", said: stored(0, GiB), want: "0 B of 1 GiB, what jobs keep" },
    { name: "a share of a limit, which isn't reached before it is", said: limitShare({ amount: 9.99, limit: 10 }), want: "99%" },
    { name: "a share past the limit", said: limitShare({ amount: 11, limit: 10 }), want: "110%" },
    { name: "a share of the whole", said: wholeShare(18, 100), want: "18%" },
    { name: "a small share of it", said: wholeShare(1, 1000), want: "<1%" },
    { name: "none of it", said: wholeShare(0, 1000), want: "0%" },
    { name: "none of nothing", said: wholeShare(0, 0), want: "0%" },
    { name: "one repository unread", said: unreadLine(1), want: "One repository that you can’t read counts too." },
    { name: "two unread", said: unreadLine(2), want: "Two repositories that you can’t read count too." },
    { name: "none unread", said: unreadLine(0), want: null },
  ];
  for (const { name, said, want } of cases) await t.test(name, () => assert.equal(said, want));
});

test("the page draws what is taken of each limit, in its tone, and each repository's share, largest first", async () => {
  const page = await usage(), tone = (name) => "meter-track tone-" + name;
  assert.deepEqual(page.limits(), [["Repositories", "4 of 50", "8%", tone("inverse")], ["Git data", "8.7 of 10 GiB, the code and its history", "87%", tone("warning")],
    ["Run artifacts", "5 of 5 GiB, what jobs keep", "100%", tone("danger")], ["Artifacts", "420 MiB, pages and files", "No limit", undefined]]);
  assert.deepEqual([page.byRepository(), page.words(".settings-card-foot"), page.main.querySelector("a").getAttribute("href")],
    [[["web", "6 GiB", "69%", tone("inverse")], ["docs", "30 MiB", "<1%", tone("inverse")]], "Two repositories that you can’t read count too.", "/acme/web"]);
});

test("without a repository to list, the page says why", async (t) => {
  const cases = [
    { name: "there is none", repositories: { amount: 0, limit: 50 }, want: "No repositories yet. What each one holds shows here once there is one." },
    { name: "the reader may read none", repositories: { amount: 4, limit: 50 }, want: "None that you can read. The organization’s four repositories hold 8.7 GiB." },
    { name: "the reader may not read the only one", repositories: { amount: 1, limit: 50 }, want: "None that you can read. The organization’s one repository holds 8.7 GiB." },
  ];
  for (const { name, repositories, want } of cases) {
    await t.test(name, async () => {
      answers[path] = { ...used, repositories, byRepository: [] };
      const { words } = await usage();
      assert.deepEqual([words(".status-sentence"), words(".settings-card-foot")], [want, undefined]);
    });
  }
});

test("ten repositories have a filter", async () => {
  answers[path] = { ...used, byRepository: Array.from({ length: 10 }, (_, i) => repository("repo-" + i, i)) };
  const { main } = await usage(), search = main.querySelector("input[type=search]");
  search.value = "O-7";
  search.dispatchEvent({ type: "input" });
  assert.deepEqual(main.querySelectorAll(".list-row[data-filter]").filter((row) => !row.hidden).map((row) => row.querySelector(".list-row-title").textContent), ["repo-7"]);
});

test("a page that shows follows its usage", async () => {
  await usage();
  for (let i = 0; i < 6; i++) await settled();
  assert.ok(change(path), "a read waits for the usage to change");
});
