// Tests of what a repository's commits say (lib/sentences/history.js), a table for each of its sentences. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { broughtWords, dayName, emptyWords, headingOf, liveOf, mainOpening, pathOpening, refOpening, rowOf, stopOf, stopsOf, unreadableWords } from "../public/assets/lib/sentences/history.js";

const now = new Date(), today = (hours, minutes = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes).toISOString();
const daysAgo = (dayCount, hours = 12) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayCount, hours).toISOString();
// past is that many days before now, and an hour, as a sentence counts them.
const past = (dayCount) => new Date(now.getTime() - (dayCount * 24 + 1) * 3600_000).toISOString();
const evening = new Date(today(23, 59)); // the moment that the sentences are read at
const clock = (hours, minutes = 0) => new Date(today(hours, minutes)).toLocaleTimeString(undefined, { timeStyle: "short" });
const dateOf = (at) => new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(new Date(at).getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
const noa = { id: "p1", kind: "user", displayName: "Noa Levi" }, arik = { id: "p2", kind: "user", displayName: "Arik Kfir" }, builder = { id: "a1", kind: "agent", displayName: "Builder" };
const wrote = (principal, at) => ({ name: principal.displayName, email: "x@acme.test", at, principal });
const keys = { id: "b1", number: 419, name: "keys", archived: true, issues: [{ identifier: "ACME-61", title: "Rotate API keys" }] };

// merge is the commit m1 with which builder landed keys at a moment, with extra in place of what its landing has.
const merge = (at, extra = {}, sha = "m1") => ({ sha, parents: ["m0", "k5"], message: "Merge branch 'keys'", author: wrote(builder, at), committer: wrote(builder, at), annotations: [],
  branch: { id: "b0", number: 1, name: "main" }, landing: { at, by: builder, commitSHA: sha, branch: keys, commitCount: 5, approvals: [], ...extra } });
// push is a commit that arik pushed straight to main, one of commitCount.
const push = (at, extra = {}, commit = {}) => ({ sha: "p1p1p1p1p1", parents: ["m1"], message: "chore(ci): turn the canary off\n\nIt waits.", author: wrote(arik, at), committer: wrote(arik, at), annotations: [],
  landing: { at, by: arik, commitSHA: "p1p1p1p1p1", commitCount: 1, approvals: [], ...extra }, ...commit });
const own = (at, extra = {}) => ({ sha: "c1c1c1c1c1", parents: ["c0"], message: "fix(keys): compare hashes", author: wrote(noa, at), committer: wrote(noa, at), annotations: [], ...extra });
const read = (words) => words.map((part) => part.code ?? part).join("");

test("the name of a day", async (t) => {
  const cases = [{ name: "today", at: today(0, 5), want: "Today" }, { name: "yesterday", at: daysAgo(1, 23), want: "Yesterday" }, { name: "this year or another", at: "2020-03-05T12:00:00Z", want: new Date("2020-03-05T12:00:00Z").toLocaleDateString(undefined, { dateStyle: "medium" }) }];
  for (const { name, at, want } of cases) await t.test(name, () => assert.equal(dayName(at, evening), want));
});

test("what a stop of main's line says", async (t) => {
  const approvals = [{ by: noa, at: today(1) }, { by: arik, at: today(2) }], old = "2020-03-05T12:00:00Z";
  const cases = [
    { name: "a branch, by the issue it was for", c: merge(today(3), { approvals }), title: "Rotate API keys", words: "Builder, approved by Noa Levi and Arik Kfir · 5 commits · merged today " + clock(3), canOpen: true },
    { name: "a branch of no issue, that nobody approved", c: merge(daysAgo(1, 18), { branch: { ...keys, issues: [] }, commitCount: 1 }), title: "keys", isCode: true, words: "Builder · 1 commit · merged yesterday " + clock(18), canOpen: true },
    { name: "a branch by someone since gone, that merged by a fast-forward", c: { ...merge(daysAgo(20)), parents: ["m0"], landing: { ...merge(daysAgo(20)).landing, by: undefined } }, title: "Rotate API keys", words: "Someone since gone · 5 commits · merged " + dateOf(daysAgo(20)), canOpen: true },
    { name: "a branch since deleted for good", c: merge(today(3), { branch: undefined }), title: "Merge branch 'keys'", words: "Builder · merged today " + clock(3), canOpen: true },
    { name: "a branch whose commits had all landed before", c: merge(today(3), { commitCount: 0 }), title: "Rotate API keys", words: "Builder · 0 commits · merged today " + clock(3), canOpen: false },
    { name: "a push of one commit", c: push(today(4)), title: "Turn the canary off", words: "Arik Kfir pushed it to main today " + clock(4), canOpen: false },
    { name: "a push of more", c: push(today(4), { commitCount: 3 }), title: "Turn the canary off", words: "Arik Kfir pushed 3 commits to main today " + clock(4), canOpen: true },
    { name: "one that the server doesn't tell the landing of", c: own(today(5)), title: "Compare hashes", words: "Noa Levi committed it today " + clock(5), canOpen: false },
    { name: "a branch that a push merged beside another", c: merge(today(3), { commitSHA: "p2" }), title: "Rotate API keys", words: "Builder · merged today " + clock(3), canOpen: true },
    { name: "a merge that a push of a whole history held", c: { ...merge(old, { branch: undefined, commitSHA: "p2" }), author: wrote(noa, old), landing: { ...push(today(4)).landing, commitSHA: "p2", commitCount: 900 } }, title: "Merge branch 'keys'", words: "Noa Levi · merged " + dateOf(old), canOpen: false },
  ];
  for (const { name, c, title, isCode, ...want } of cases) {
    await t.test(name, () => {
      const said = stopOf(stopsOf([c])[0], evening);
      assert.deepEqual([said.title.words, said.title.isCode, said.words, said.canOpen], [title, isCode, want.words, want.canOpen]);
    });
  }
});

test("which stops the commits of main make, and how many each brought", async (t) => {
  // on is a commit of a line that came with push, as part of branch, first pushed to it unless it is that one's merge.
  const uses = { id: "b2", number: 423, name: "uses", archived: true, issues: [] };
  const on = (sha, push, { branch, isMerge = false, commitCount = 5 } = {}) => ({ sha, parents: isMerge ? ["x1", "x2"] : ["x1"], landing: push && { commitSHA: push, branch, commitCount } });
  const cases = [
    { name: "a branch each push", line: [on("m2", "m2", { branch: uses, isMerge: true, commitCount: 3 }), on("m1", "m1", { branch: keys, isMerge: true, commitCount: 2 })], want: ["m2: 3", "m1: 2"] },
    { name: "commits pushed together", line: [on("p3", "p3", { commitCount: 3 }), on("p2", "p3"), on("p1", "p3"), on("q1", "q1", { commitCount: 1 })], want: ["p3 p2 p1: 3", "q1: 1"] },
    { name: "a branch merged by a fast-forward, whose head merged main into it", line: [on("k4", "k4", { branch: keys, isMerge: true, commitCount: 4 }), on("k3", "k4", { branch: keys }), on("k2", "k4", { branch: keys, isMerge: true }), on("k1", "k4", { branch: keys }), on("m1", "m1", { branch: uses, isMerge: true, commitCount: 1 })], want: ["k4 k3 k2 k1: 4", "m1: 1"] },
    { name: "a commit on top of a branch's merge, pushed with it", line: [on("d1", "d1", { commitCount: 3 }), on("m1", "d1", { branch: keys, isMerge: true })], want: ["d1: 1", "m1: some"] },
    { name: "commits under a branch's merge, pushed with it", line: [on("m1", "m1", { branch: keys, isMerge: true }), on("e2", "m1"), on("e1", "m1"), on("q1", "q1", { commitCount: 1 })], want: ["m1: some", "e2 e1: 2", "q1: 1"] },
    { name: "two branches that one push merged", line: [on("m2", "m2", { branch: uses, isMerge: true }), on("m1", "m2", { branch: keys, isMerge: true })], want: ["m2: some", "m1: some"] },
    { name: "two branches that one push brought by a fast-forward", line: [on("u2", "u2", { branch: uses }), on("u1", "u2", { branch: uses }), on("k1", "u2", { branch: keys })], want: ["u2 u1: 2", "k1: 1"] },
    { name: "a whole history, in one push", line: [on("p9", "p9", { commitCount: 900 }), on("m8", "p9", { isMerge: true }), on("m7", "p9", { isMerge: true }), on("p6", "p9"), on("p5", "p9")], want: ["p9: 1", "m8: some", "m7: some", "p6 p5: 2"] },
    { name: "a merge of no known branch, which the push's count may hold too", line: [on("m1", "m1", { isMerge: true, commitCount: 3 }), on("q1", "q1", { commitCount: 1 })], want: ["m1: some", "q1: 1"] },
    { name: "one that goes on in what isn't read yet", line: [on("p9", "p9", { commitCount: 900 }), on("m8", "p9", { isMerge: true }), on("p6", "p9"), on("p5", "p9")], hasMore: true, want: ["p9: 1", "m8: some", "p6 p5: some"] },
    { name: "a push of which only the first are read", line: [on("p9", "p9", { commitCount: 40 }), on("p8", "p9")], hasMore: true, want: ["p9 p8: 40"] },
    { name: "commits that the server doesn't tell the landing of", line: [on("c2"), on("c1")], want: ["c2: 1", "c1: 1"] },
    { name: "none", line: [], want: [] },
  ];
  for (const { name, line, hasMore, want } of cases) {
    await t.test(name, () => assert.deepEqual(stopsOf(line, hasMore).map(({ lineCommits, commitCount }) => lineCommits.map(({ sha }) => sha).join(" ") + ": " + (commitCount ?? "some")), want));
  }
});

test("since when each stop is live", async (t) => {
  const stops = (...lives) => lives.map((liveSince, i) => (i % 2 && liveSince ? push(today(1), { liveSince }, { sha: "p" + i + "aaaaaaaa" }) : merge(today(1), { liveSince, branch: { ...keys, number: 420 - i } })));
  const cases = [
    { name: "nobody recorded a delivery", stops: stops(undefined, undefined), want: [null, null] },
    { name: "the newest", stops: stops(today(3)), want: ["Live since " + clock(3)] },
    { name: "two of them wait, over one that is live and one that was", stops: stops(undefined, undefined, today(3), today(2)), want: ["Not live yet", "Not live yet", "Live since " + clock(3), "Was live " + clock(2) + " to " + clock(3)] },
    { name: "one went live with the next, a merge or a push", stops: stops(today(3), today(3), today(2), today(1), today(1)), want: ["Live since " + clock(3), "Went live with #420", "Was live " + clock(2) + " to " + clock(3), "Was live " + clock(1) + " to " + clock(2), "Went live with p3aaaaa"] },
    { name: "another day", stops: stops(today(3), daysAgo(4)), want: ["Live since " + clock(3), "Was live"] },
    { name: "a push to main, of which nobody records it, over one that is live", stops: [push(today(4)), ...stops(today(3))], want: [null, "Live since " + clock(3)] },
    { name: "one without a record under one that has it", stops: stops(today(3), undefined), want: ["Live since " + clock(3), null] },
  ];
  for (const { name, stops: listed, want } of cases) {
    await t.test(name, () => {
      const lives = liveOf(listed, evening);
      assert.deepEqual(lives.map((live) => live?.words ?? null), want);
      assert.deepEqual(lives.filter((live) => live?.isLive).length, want.some((words) => words?.startsWith("Live")) ? 1 : 0);
    });
  }
});

test("what main opens with", async (t) => {
  const weekday = (dayCount) => new Date(daysAgo(dayCount)).toLocaleDateString(undefined, { weekday: "long" });
  const landed = (at, by = builder, extra = {}) => merge(at, { by, ...extra });
  const cases = [
    { name: "some landed today, all by agents", stops: [landed(today(0, 2)), landed(today(0, 1))], want: "Two branches landed today. All by agents." },
    { name: "since yesterday, by both", stops: [landed(today(0, 2), noa), push(today(0, 1)), landed(daysAgo(1), arik), landed(daysAgo(1))], want: "Three branches landed since yesterday. One by an agent, two by people." },
    { name: "since a day of the week, all by people, the newest live", stops: [landed(daysAgo(2), noa, { liveSince: daysAgo(1) }), landed(daysAgo(4), arik), landed(daysAgo(9))], want: `Two branches landed since ${weekday(4)}. All by people. The newest is live.` },
    { name: "the newest isn't live yet", stops: [landed(daysAgo(2)), landed(daysAgo(4), builder, { liveSince: daysAgo(1) })], want: `Two branches landed since ${weekday(4)}. All by agents. The newest isn’t live yet.` },
    { name: "more than the page holds", stops: [landed(daysAgo(2)), landed(daysAgo(4))], hasMore: true, want: `The last 2 branches landed since ${weekday(4)}. All by agents.` },
    { name: "someone since gone landed one", stops: [landed(daysAgo(2), null), landed(daysAgo(4))], want: `Two branches landed since ${weekday(4)}.` },
    { name: "one alone", stops: [landed(past(3), noa), landed(daysAgo(12))], want: "The last branch landed 3 days ago. Noa Levi merged it." },
    { name: "one long since, which is live", stops: [landed(past(10), noa, { liveSince: past(9) })], want: "The last branch landed 1 week ago. Noa Levi merged it. It is live." },
    { name: "none", stops: [push(today(0, 1))], want: null },
  ];
  for (const { name, stops, hasMore = false, want } of cases) {
    await t.test(name, () => {
      const said = mainOpening(stops, hasMore, now);
      assert.equal(said && [read(said.lead), said.rest].filter(Boolean).join(" "), want);
    });
  }
});

test("what the commits of another ref, and of a path, open with", async (t) => {
  const said = ({ lead, rest }) => read(lead) + " " + rest;
  const cases = [
    { name: "a branch ahead of main", want: "keys is 3 commits ahead of main. Noa Levi committed last, 2 days ago.", got: () => refOpening("keys", { aheadCount: 3, totalCount: 1207, last: own(past(2)) }) },
    { name: "one with nothing of its own", want: "keys holds nothing beyond main. Builder merged the last one 2 days ago.", got: () => refOpening("keys", { aheadCount: 0, totalCount: 1204, last: merge(past(2)) }) },
    { name: "a tag", want: "v1.4.0 holds 1,142 commits. Builder merged the last one 2 days ago.", got: () => refOpening("v1.4.0", { totalCount: 1142, last: merge(past(2)) }) },
    { name: "a commit", want: "1,142 commits lead to a7c41d0. Noa Levi committed last, 2 days ago.", got: () => refOpening("a7c41d0", { isCommit: true, totalCount: 1142, last: own(past(2)) }) },
    { name: "the first commit of all", want: "1 commit leads to a7c41d0. Noa Levi committed last, 2 days ago.", got: () => refOpening("a7c41d0", { isCommit: true, totalCount: 1, last: own(past(2)) }) },
    { name: "a file", want: "Four commits changed rotate.go. Noa Levi made the last change 2 days ago.", got: () => pathOpening("internal/apikeys/rotate.go", { totalCount: 4, last: own(past(2)) }) },
    { name: "a directory", want: "31 commits changed apikeys. Noa Levi made the last change 2 days ago.", got: () => pathOpening("internal/apikeys", { totalCount: 31, last: own(past(2)) }) },
  ];
  for (const { name, want, got } of cases) await t.test(name, () => assert.equal(said(got()), want));
});

test("what a commit's row says", async (t) => {
  const cases = [
    { name: "a commit of today", c: own(now.toISOString()), title: "Compare hashes", whole: "fix(keys): compare hashes", words: "committed just now" },
    { name: "one of yesterday", c: own(daysAgo(1)), title: "Compare hashes", whole: "fix(keys): compare hashes", words: "committed yesterday " + clock(12) },
    { name: "an older one", c: own(past(2)), title: "Compare hashes", whole: "fix(keys): compare hashes", words: "committed " + dateOf(past(2)) },
    { name: "the merge that landed a branch", c: merge(today(3)), title: "Rotate API keys", whole: "Merge branch 'keys'", words: "merged #419 today " + clock(3) },
    { name: "the merge of a branch that a push brought beside others", c: merge(today(3), { commitSHA: "p2" }), title: "Rotate API keys", whole: "Merge branch 'keys'", words: "merged #419 today " + clock(3) },
    { name: "main merged into a branch whose work another branch landed", c: { ...merge(past(2), { commitSHA: "p2" }), message: "Merge main into uses", branch: { id: "b2", name: "uses" } }, title: "Merge main into uses", whole: "Merge main into uses", words: "merged " + dateOf(past(2)) },
    { name: "main merged into the branch that then merged by a fast-forward", c: { ...merge(past(2)), message: "Merge main into keys", branch: keys }, title: "Merge main into keys", whole: "Merge main into keys", words: "merged " + dateOf(past(2)) },
    { name: "a merge on a branch", c: own(past(2), { parents: ["c0", "m1"], message: "Merge main into keys" }), title: "Merge main into keys", whole: "Merge main into keys", words: "merged " + dateOf(past(2)) },
    { name: "a merge of three", c: own(past(2), { parents: ["c0", "m1", "x1"], message: "Merge both" }), title: "Merge both", whole: "Merge both", words: "merged " + dateOf(past(2)) + " · 3 parents" },
    { name: "the head of a branch that merged by a fast-forward", c: { ...own(past(2)), landing: { ...merge(today(3)).landing, commitSHA: "c1c1c1c1c1" } }, title: "Compare hashes", whole: "fix(keys): compare hashes", words: "committed " + dateOf(past(2)) },
  ];
  for (const { name, c, ...want } of cases) {
    await t.test(name, () => { const { title, words } = rowOf(c, evening); assert.deepEqual({ title: title.words, whole: title.whole, words }, want); });
  }
});

test("what stands over the commits", async (t) => {
  const cases = [
    { name: "main's merges", list: "merges", isOnlyMerges: true, want: ["The line of main", "It moves only by merges, so every stop is a branch that landed. Open one for its commits."] },
    { name: "main's merges and pushes", list: "merges", want: ["The line of main", "Every stop is a branch that landed, or a push straight to main. Open one for its commits."] },
    { name: "every commit of main", list: "every", totalCount: 1204, want: ["Every commit of main", "1,204 commits"] },
    { name: "a branch's", ref: "keys", list: "every", totalCount: 1, want: ["Its commits", "1 commit"] },
    { name: "a branch's along first parents", ref: "keys", list: "first", totalCount: 12, want: ["Its commits", "12 commits, along its first parents"] },
    { name: "of a server that doesn't count them", ref: "keys", list: "first", want: ["Its commits", ""] },
    { name: "a path's", list: "path", totalCount: 4, want: ["Its commits", "From every branch that main took in, the newest first"] },
    { name: "those that a filter leaves", list: "merges", query: "rotate", totalCount: 3, want: ["Commits that say “rotate”", "3 commits match"] },
    { name: "the one it leaves", list: "path", query: "rotate", totalCount: 1, want: ["Commits that say “rotate”", "1 commit matches"] },
    { name: "none", list: "every", query: "rotatte", totalCount: 0, want: ["Commits that say “rotatte”", ""] },
  ];
  for (const { name, list, want, ref = "main", ...options } of cases) await t.test(name, () => { const { title, note } = headingOf(list, { ref, ...options }); assert.deepEqual([read(title), read(note)], want); });
  assert.deepEqual([broughtWords(30, 212), broughtWords(30), broughtWords(0, 5), broughtWords(0, 1)], ["The last 30 of its 212 commits.", "The last 30 of its commits.", "It brought 5 commits.", "It brought 1 commit."]);
});

test("why no commit shows", async (t) => {
  const empty = (options) => { const { title, text } = emptyWords({ ref: "keys", ...options }); return title + ": " + read(text); };
  const unread = (code, options) => { const words = unreadableWords(code, { ref: "keys", ...options }); return words && words.title + ": " + read(words.text); };
  const cases = [
    { name: "nothing pushed", got: empty({}), want: "No commits yet: keys is at no commit a push recorded." },
    { name: "nothing changed the path", got: empty({ file: "web/consol" }), want: "No commit changed web/consol: Nothing on keys touched this path. Pick another branch or tag, or a directory above it." },
    { name: "nothing says it", got: empty({ file: "web", query: "rotatte" }), want: "No commit matches “rotatte”: Nothing on keys says that in its message. Try fewer words, or clear the filter." },
    { name: "a tag without a Git server", got: unread("git.unavailable"), want: "No Git server: This installation runs none, and the commits of a tag can’t be read without one. Pick a branch or a commit." },
    { name: "a path without one", got: unread("git.unavailable", { file: "web" }), want: "No Git server: This installation runs none, and the commits of a path can’t be read without one. Pick a branch or a commit." },
    { name: "no such ref", got: unread("ref.not_found"), want: "No such branch, tag or commit: This repository has nothing named keys. It may have been archived when it merged." },
    { name: "a filter too long", got: unread("q.invalid"), want: "Can’t filter by that: A filter is up to 200 characters on one line." },
    { name: "anything else", got: unread("internal"), want: null },
  ];
  for (const { name, got, want } of cases) await t.test(name, () => assert.equal(got, want));
});
