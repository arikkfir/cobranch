// Tests of what a reviewer drafts on a branch's change and hasn't sent (lib/drafts.js): the tab keeps it through a load of
// the page, a review takes what is finished, and a push leaves the rest to be kept or dropped. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/review.js";
import { draftCard, draftedNote, draftsOf, earlierDrafts, finished } from "../public/assets/lib/drafts.js";

const repo = "/orgs/acme/repos/web", anchor = { sha: "h1", path: "a.go", startLine: 1, endLine: 1 };
const comment = (body, extra = {}) => ({ anchor, body, ...extra }), reply = (body) => ({ threadID: "t1", body });
const keyOf = (branch, head) => "cobranch.review-drafts\n" + [repo, branch, head].join("\n");
// A page loaded again reads what the tab kept: these are the drafts of a branch that this page didn't open yet.
const kept = (branch, head, value) => sessionStorage.setItem(keyOf(branch, head), typeof value === "string" ? value : JSON.stringify(value));

test("what the tab kept", async (t) => {
  const none = { comments: [], replies: [], body: "" };
  const cases = [
    { name: "everything", kept: { comments: [comment("One")], replies: [reply("Two")], body: "Three" }, want: { comments: [comment("One")], replies: [reply("Two")], body: "Three" } },
    { name: "comments alone, as an older Console did", kept: [comment("One")], want: { ...none, comments: [comment("One")] } },
    { name: "nothing it can read", kept: "{", want: none },
    { name: "nothing at all", kept: "null", want: none },
    { name: "drafts of another shape", kept: { comments: { a: 1 }, replies: "Two", body: 3 }, want: none },
    { name: "comments alone, whose replies it can’t read", kept: { comments: [comment("One")], replies: null }, want: { ...none, comments: [comment("One")] } },
    { name: "nothing", want: none },
  ];
  for (const [i, c] of cases.entries()) {
    await t.test(c.name, () => {
      if (c.kept) kept("kept" + i, "h1", c.kept);
      const { comments, replies, body } = draftsOf(repo, "kept" + i, "h1");
      assert.deepEqual({ comments, replies, body }, c.want);
    });
  }
  await t.test("it keeps each change, and forgets them once there are none", () => {
    const drafting = draftsOf(repo, "x", "h1"), now = () => JSON.parse(sessionStorage.getItem(keyOf("x", "h1")));
    let heardCount = 0;
    drafting.listen("a", () => { throw new Error("taken over"); });
    drafting.listen("a", () => { heardCount++; });
    drafting.body = "So far";
    drafting.changed();
    assert.deepEqual([now().body, heardCount], ["So far", 1]);
    drafting.body = "";
    drafting.changed();
    assert.deepEqual([now(), heardCount], [null, 2]);
  });
});

test("a review takes what is finished, one being written again as it reads now", () => {
  const drafting = draftsOf(repo, "sent", "h1"), being = comment(undefined, { edited: "Not yet" });
  drafting.comments.push(comment("One"), comment("Two", { edited: "Two, again" }), comment("Three", { edited: " " }), being);
  drafting.replies.push(reply("Four"));
  drafting.body = "Five";
  assert.deepEqual(finished(drafting.comments), [comment("One"), comment("Two, again"), comment("Three")]);
  assert.equal(draftedNote(drafting), "With 3 comments and 1 reply on the changes.");
  drafting.sent();
  assert.deepEqual([drafting.comments, drafting.replies, drafting.body, draftedNote(drafting)], [[being], [], "", ""], "what isn't finished stays");
});

test("what was drafted before a push", async (t) => {
  await t.test("none, where there is none, or only on another branch", () => {
    kept("pushed-too", "h0", [comment("One")]);
    draftsOf(repo, "pushed", "h0");
    assert.equal(earlierDrafts(repo, "pushed", "h1"), null);
  });
  await t.test("is kept as one, on the new head", () => {
    kept("pushed", "h00", { comments: [comment("One")], replies: [], body: "First" });
    kept("pushed", "h000", { comments: [], replies: [reply("Two")], body: "Second" });
    draftsOf(repo, "pushed", "h1").comments.push(comment("Three"));
    const earlier = earlierDrafts(repo, "pushed", "h1");
    assert.deepEqual([earlier.commentCount, earlier.replyCount], [1, 1]);
    earlier.keep();
    const now = draftsOf(repo, "pushed", "h1");
    assert.deepEqual([now.comments.map((c) => c.body), now.replies.map((r) => r.body), now.body], [["Three", "One"], ["Two"], "First"]);
    assert.equal(earlierDrafts(repo, "pushed", "h1"), null);
  });
  await t.test("doesn't take the place of what the review says already", () => {
    kept("said", "h0", { body: "Old" });
    draftsOf(repo, "said", "h1").body = "New";
    earlierDrafts(repo, "said", "h1").keep();
    assert.equal(draftsOf(repo, "said", "h1").body, "New");
  });
  await t.test("goes once dropped", () => {
    kept("dropped", "h0", [comment("One")]);
    earlierDrafts(repo, "dropped", "h1").drop();
    assert.deepEqual([earlierDrafts(repo, "dropped", "h1"), sessionStorage.getItem(keyOf("dropped", "h0")), draftsOf(repo, "dropped", "h1").comments], [null, null, []]);
  });
});

test("a draft's card", async (t) => {
  // cardOf is the card of draft d, alone in its list, with what it calls.
  const cardOf = (d) => {
    const list = [d], heard = [], card = draftCard(list, d, () => heard.push("changed"), () => heard.push("removed"));
    document.body.replaceChildren(card);
    return { list, heard, card, button: (words) => card.querySelectorAll("button").find((one) => one.textContent === words), write: (words) => {
      const text = card.querySelector("textarea");
      text.value = words;
      text.dispatchEvent({ type: "input" });
    } };
  };
  await t.test("is written, then waits for the review", () => {
    const { list, card, button, write } = cardOf(comment(undefined, { edited: "" }));
    write("One");
    card.querySelector("form").dispatchEvent({ type: "submit" });
    assert.deepEqual(list, [comment("One")]);
    assert.ok(card.textContent.includes("Sent with your review"));
    assert.ok(button("Edit") && button("Remove"));
  });
  await t.test("isn't kept while it says nothing", () => {
    const { list, card } = cardOf(comment(undefined, { edited: "  " }));
    card.querySelector("form").dispatchEvent({ type: "submit" });
    assert.equal(list[0].body, undefined);
  });
  await t.test("written again, goes back to what it said when cancelled", () => {
    const { list, button, write } = cardOf(comment("One"));
    button("Edit").click();
    write("Two");
    assert.deepEqual(list, [comment("One", { edited: "Two" })]);
    button("Cancel").click();
    assert.deepEqual(list, [comment("One")]);
  });
  await t.test("leaves the list when removed, or when cancelled before it was finished", () => {
    const removed = cardOf(comment("One")), cancelled = cardOf(comment(undefined, { edited: "On" }));
    removed.button("Remove").click();
    cancelled.button("Cancel").click();
    assert.deepEqual([removed.list, removed.heard, cancelled.list, cancelled.heard], [[], ["removed", "changed"], [], ["removed", "changed"]]);
  });
});
