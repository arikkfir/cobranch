// Tests of what a list of reviewers says of each (lib/sentences/reviewers.js): the pushes it reviews, where, what it is told,
// and what stops once it goes. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";
import { goneWords, reviewerHereLine, reviewerLine } from "../public/assets/lib/sentences/reviewers.js";

const every = ["**"];
const reviewer = (more) => ({ agent: { displayName: "Critic" }, repositories: every, branches: every, paths: every, takes: ["web"], include: [], maxDiffLines: 5000, required: false, instructions: "Look for races.", ...more });
const told = " · “Look for races.”";

test("a reviewer says which pushes it reviews, where, and what it is told", async (t) => {
  const many = ["api", "docs", "infra", "mobile", "tools", "web"];
  const cases = [
    { name: "everything", reviewer: reviewer(), want: "Every push, in every repository" + told },
    { name: "repositories by name", reviewer: reviewer({ repositories: ["web", "api"], takes: ["api", "web"] }), want: "Every push, in web and api" + told },
    { name: "a repository by a name that none has", reviewer: reviewer({ repositories: ["old"], takes: [] }), want: "Every push, in old, which is no repository today" + told },
    { name: "repositories by a pattern, but some", reviewer: reviewer({ repositories: ["team-*", "!team-old"], takes: ["team-a", "team-b"] }), want: "Every push, in team-*, but not team-old, which is team-a and team-b today" + told },
    { name: "repositories by a pattern, to a viewer who may not see them all", reviewer: reviewer({ repositories: ["team-*"], takes: ["team-a"] }), seesAll: false, want: "Every push, in team-*" + told },
    { name: "every repository but one", reviewer: reviewer({ repositories: ["**", "!docs"], takes: ["web"] }), want: "Every push, in every repository but docs" + told },
    { name: "five repositories, each named", reviewer: reviewer({ repositories: ["*"], takes: many.slice(1) }), want: "Every push, in *, which is docs, infra, mobile, tools and web today" + told },
    { name: "six repositories, the last counted", reviewer: reviewer({ repositories: ["*"], takes: many }), want: "Every push, in *, which is api, docs, infra, mobile and 2 more today" + told },
    { name: "branches", reviewer: reviewer({ repositories: ["web"], branches: ["release/*", "hotfix/*"] }), want: "Pushes to release/* or hotfix/*, in web" + told },
    { name: "branches but some, and paths", reviewer: reviewer({ repositories: ["web"], branches: ["feature/*", "!feature/old"], paths: ["*.go"] }), want: "Pushes to feature/*, but not feature/old, that touch *.go, in web" + told },
    { name: "every branch but one, and every path but some", reviewer: reviewer({ repositories: ["web"], branches: ["!main"], paths: ["!docs/**", "!*.md"] }), want: "Pushes to any branch but main that touch anything but docs/** or *.md, in web" + told },
    { name: "a heading first in what it is told, and nothing else usual", reviewer: reviewer({ repositories: ["web"], instructions: "\n## Races\nLook for them.", include: ["docs/review.md", "docs/style.md"], maxDiffLines: 12000 }),
      want: "Every push, in web · “Races” · also reads docs/review.md and docs/style.md of main · a change of up to 12,000 lines" },
    { name: "a change of one line at most", reviewer: reviewer({ repositories: ["web"], maxDiffLines: 1 }), want: "Every push, in web" + told + " · a change of up to 1 line" },
    { name: "a long line, cut", reviewer: reviewer({ repositories: ["web"], instructions: "a".repeat(139) + " and more" }), want: "Every push, in web · “" + "a".repeat(139) + "…”" },
    { name: "nothing", reviewer: reviewer({ repositories: ["web"], instructions: undefined }), want: "Every push, in web · no instructions beyond its own" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(reviewerLine(c.reviewer, c.seesAll ?? true), c.want));
});

test("in one repository's list, a reviewer says no repository", () => {
  assert.equal(reviewerHereLine(reviewer({ repositories: ["team-*"], paths: ["docs/**"], include: ["docs/review.md"] })), "Pushes that touch docs/**" + told + " · also reads docs/review.md of main");
  assert.equal(reviewerHereLine(reviewer({ repositories: undefined, takes: undefined })), "Every push" + told);
});

test("a reviewer to delete says what stops, and what stays", async (t) => {
  const stays = " Its reviews so far stay, and so does the agent.";
  const cases = [
    { name: "optional, everywhere", reviewer: reviewer(), want: "Critic stops reviewing the pushes of every repository." + stays },
    { name: "required, in some", reviewer: reviewer({ repositories: ["web", "api"], takes: ["api", "web"], required: true }), want: "Critic stops reviewing the pushes of api and web, and no merge there waits for it." + stays },
    { name: "nowhere", reviewer: reviewer({ repositories: ["old"], takes: [] }), want: "Critic reviews nothing today, as its patterns take no repository." + stays },
    { name: "everywhere, to a viewer who may not see every repository", reviewer: reviewer({ takes: [], required: true }), seesAll: false, want: "Critic stops reviewing the pushes of every repository, and no merge there waits for it." + stays },
    { name: "in some, to a viewer who may not see them all", reviewer: reviewer({ repositories: ["team-*"], takes: ["team-a"] }), seesAll: false, want: "Critic stops reviewing the pushes of the repositories that its patterns take." + stays },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(goneWords(c.reviewer, c.seesAll ?? true), c.want));
});
