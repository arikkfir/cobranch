// Tests of the review beside the change it is of (lib/yourreview.js): what a merge still needs, the verdicts that its viewer
// may give and what goes with one, what stands there once they gave it, or to whoever may not, and what they drafted before
// a push. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { api, approvals, branchOf, dana, fileOf, isDrawnAgain, noa, omer, reviewOf, reviewPage, reviewer, threadOn } from "./support/review.js";

const { draftsOf } = await import("../public/assets/lib/drafts.js");
const files = [fileOf("a.go"), fileOf("b.go")];
const reviewsPath = "/v1/orgs/acme/repos/web/commits/h1h1h1h1h1/reviews";

// draftedOn puts comments and replies, each its words, and body, what the review says, in the viewer's drafts on head.
function draftedOn({ comments = [], replies = [], body = "", head = "h1h1h1h1h1" }) {
  const drafting = draftsOf("/orgs/acme/repos/web", "x", head);
  drafting.comments.splice(0, Infinity, ...comments.map((words) => ({ anchor: { sha: head, path: "a.go", startLine: 1, endLine: 1 }, body: words })));
  drafting.replies.splice(0, Infinity, ...replies.map((words) => ({ threadID: "t1", body: words })));
  drafting.body = body;
  drafting.changed();
  return drafting;
}
const verdictsOf = (review) => review.querySelectorAll(".change-review-verdicts .button").map((el) => el.textContent);
const errorOf = (review) => review.querySelector(".form-field-error")?.textContent;
test.beforeEach(() => draftedOn({}));

test("whom the review is open to", async (t) => {
  const own = { b: branchOf(), pusher: noa }, all = ["Approve", "Ask for changes", "Only comment"];
  const cases = [
    { name: "one who may review it", title: "Your review", verdicts: all },
    { name: "one who pushed its head, whose approval wouldn't count", options: own, title: "Your review", verdicts: ["Comment"], says: "You wrote or pushed its last commit" },
    { name: "a member without the permission", options: { allowed: ["messages.post"] }, title: "Reviews", verdicts: [], says: "reviews.submit, which your roles in Acme don’t have. You can still comment in the conversation." },
    { name: "one who may not post either", options: { allowed: [] }, title: "Reviews", verdicts: [], says: "which your roles in Acme don’t have." },
    { name: "a visitor, who may sign in", options: { viewer: null, allowed: [] }, title: "Reviews", verdicts: [], says: "Sign in to comment on a line" },
    { name: "nobody, before the push of its head is recorded", options: { b: { ...branchOf(), commit: null } }, title: "Reviews", verdicts: [], says: "hasn’t recorded the push of its last commit yet" },
  ];
  for (const { name, options, title, verdicts, says = "" } of cases) {
    await t.test(name, async () => {
      const review = (await reviewPage(files, options)).review();
      assert.deepEqual([review.getAttribute("aria-label"), review.querySelector("h2").textContent, verdictsOf(review)], [title, title, verdicts]);
      assert.ok(review.textContent.includes(says), review.textContent);
      assert.ok(review.querySelectorAll(".change-needs li").length > 0, "what a merge needs shows to anyone");
    });
  }
  await t.test("a visitor signs in and comes back to the change", async () => {
    const { button } = await reviewPage(files, { viewer: null, allowed: [] });
    assert.equal(button("Sign in").getAttribute("href"), "/sign-in?return=" + encodeURIComponent("/acme/web/branches/x?tab=changes"));
  });
  await t.test("one who may review but not post says it all in the review", async () => {
    const { page, review, press } = await reviewPage(files, { allowed: ["reviews.submit"] });
    assert.equal(review().querySelector(".change-review-foot"), null);
    assert.equal(page.querySelector(".change-foot-words").textContent, "");
    await press("Approve");
    assert.deepEqual(api.sent, [{ path: reviewsPath, body: { state: "approved", body: "" } }]);
  });
});

test("a verdict sends the review", async (t) => {
  await t.test("with the comments and the replies drafted, and forgets them", async () => {
    const drafting = draftedOn({ comments: ["One", "Two"], replies: ["Three"], body: "All in all." });
    const { review, press } = await reviewPage(files, { threads: [threadOn("t1", "a.go")] });
    assert.equal(review().querySelector(".change-review-goes").textContent, "2 comments and 1 reply go with it");
    assert.equal(review().querySelector("textarea").value, "All in all.");
    await press("Ask for changes");
    const [{ path, body }] = api.sent;
    assert.deepEqual([path, body.state, body.body, body.branch, body.comments.map((c) => c.body), body.replies], [reviewsPath, "changes_requested", "All in all.", "x", ["One", "Two"], [{ threadID: "t1", body: "Three" }]]);
    assert.deepEqual([drafting.comments, drafting.replies, drafting.body, isDrawnAgain()], [[], [], "", true]);
  });
  await t.test("which says something, unless it approves", async () => {
    const { review, press } = await reviewPage(files);
    const said = [];
    for (const words of ["Ask for changes", "Only comment"]) {
      await press(words);
      said.push(errorOf(review()));
    }
    assert.deepEqual([said, api.sent], [["Say what to change, or comment on a line.", "Say something, or comment on a line."], []]);
    await press("Approve");
    assert.deepEqual(api.sent.map(({ body }) => body), [{ state: "approved", body: "" }]);
  });
  await t.test("that the API refuses stays, with why", async () => {
    draftedOn({ comments: ["One"] });
    const { review, press, button } = await reviewPage(files, { answers: { "/reviews": new Error("The branch moved on.") } });
    await press("Approve");
    assert.equal(review().querySelector(".notice").textContent, "The branch moved on.");
    assert.deepEqual([button("Approve").disabled, isDrawnAgain(), draftsOf("/orgs/acme/repos/web", "x", "h1h1h1h1h1").comments.length], [false, false, 1]);
  });
});

test("once the viewer gave their verdict", async (t) => {
  const given = (state, extra) => ({ b: branchOf({ reviews: [reviewOf(noa, state)], ...extra }) });
  const cases = [
    { name: "an approval", options: given("approved", { checks: [approvals(1)] }), title: "You approved h1h1h1h", text: "It has all that main asks for, and waits to be merged." },
    { name: "changes asked for, by one whose approval it needs", options: given("changes_requested", { checks: [reviewer(noa, "changes_requested")] }), title: "You asked for changes to h1h1h1h", text: "It can’t merge until you approve it." },
    { name: "a comment", options: given("neutral"), title: "You commented on h1h1h1h", text: "It still waits for one more approval, and yours counts." },
  ];
  for (const { name, options, title, text } of cases) {
    await t.test(name, async () => {
      const { review, button } = await reviewPage(files, options);
      assert.deepEqual([review().querySelector("h2").textContent, review().querySelector(".change-review-note").textContent, verdictsOf(review())], [title, text, ["Back to the branch", "Change your review"]]);
      assert.equal(button("Back to the branch").getAttribute("href"), "/acme/web/branches/x");
    });
  }
  await t.test("they may change it, and the page drawn again leaves them at it", async () => {
    const { review, press } = await reviewPage(files, given("approved"));
    await press("Change your review");
    assert.deepEqual(verdictsOf(review()), ["Approve", "Ask for changes", "Only comment"]);
    assert.equal(document.activeElement.tagName, "TEXTAREA");
    const again = await reviewPage(files, { ...given("approved"), again: true });
    assert.equal(again.review().querySelector("h2").textContent, "Your review");
    await again.press("Approve");
    assert.equal((await reviewPage(files, given("approved"))).review().querySelector("h2").textContent, "You approved h1h1h1h");
  });
  await t.test("a comment they draft after it opens the review again, until they take it out", async () => {
    const { review } = await reviewPage(files, given("approved")), titleNow = () => review().querySelector("h2").textContent;
    draftedOn({ comments: ["And this"] });
    assert.deepEqual([titleNow(), review().querySelector(".change-review-goes").textContent], ["Your review", "1 comment goes with it"]);
    draftedOn({});
    assert.equal(titleNow(), "You approved h1h1h1h");
  });
});

test("what they drafted before a push", async (t) => {
  const noticeOf = (review) => review().querySelector(".notice:not([hidden])");
  const cases = [
    { name: "comments", drafts: { comments: ["One", "Two"] }, says: "Two comments you wrote on h0h0h0h haven’t been sent.", buttons: ["Keep them", "Drop them"] },
    { name: "one", drafts: { comments: ["One"] }, says: "One comment you wrote on h0h0h0h hasn’t been sent.", buttons: ["Keep it", "Drop it"] },
    { name: "the review's words alone", drafts: { body: "So far" }, says: "What you wrote on h0h0h0h hasn’t been sent.", buttons: ["Keep it", "Drop it"] },
  ];
  for (const { name, drafts, says, buttons } of cases) {
    await t.test(name, async () => {
      draftedOn({ ...drafts, head: "h0h0h0h0h0" });
      const { review, press } = await reviewPage(files), said = noticeOf(review);
      assert.ok(said.textContent.includes("Omer Katz pushed while you were reading.") && said.textContent.includes(says), said.textContent);
      assert.deepEqual(said.querySelectorAll("button").map((el) => el.textContent), buttons);
      await press(buttons[0]);
      const now = draftsOf("/orgs/acme/repos/web", "x", "h1h1h1h1h1");
      assert.deepEqual([now.comments.map((c) => c.body), now.body, isDrawnAgain()], [drafts.comments ?? [], drafts.body ?? "", true]);
      assert.equal(noticeOf((await reviewPage(files)).review), null, "it is asked once");
    });
  }
  await t.test("goes, if they drop it", async () => {
    draftedOn({ comments: ["One"], head: "h0h0h0h0h0" });
    await (await reviewPage(files)).press("Drop it");
    const { review } = await reviewPage(files);
    assert.deepEqual([noticeOf(review), review().querySelector(".change-review-goes").hidden], [null, true]);
  });
});

test("a draft on a line counts in the review, in its file's row and under its line", async () => {
  draftedOn({ comments: ["One"] });
  const { page, rows, review } = await reviewPage(files);
  assert.deepEqual(rows().map((row) => row.querySelector(".changed-file-drafts:not([hidden])")?.getAttribute("aria-label") ?? ""), ["1 draft", ""]);
  assert.ok(page.querySelector(".change-file-holder").textContent.includes("Sent with your reviewOne"));
  assert.equal(review().querySelector(".change-review-goes").textContent, "1 comment goes with it");
});

test("a draft whose file the change doesn't show waits in the review itself", async (t) => {
  const away = (review) => review().querySelector(".change-review-away:not([hidden])"), wordsOf = (review) => away(review)?.querySelectorAll(".change-review-away-draft").map((el) => el.textContent) ?? [];
  const gone = [fileOf("b.go")], sent = "DraftSent with your review", buttons = "EditRemove";
  const cases = [
    { name: "none, while its file shows", files, drafts: { comments: ["One"] }, want: [], goes: "1 comment goes with it" },
    { name: "a comment", files: gone, drafts: { comments: ["One"] }, says: "One draft is on a file that this change doesn’t show.", want: ["a.go · Line 1" + sent + "One" + buttons], goes: "1 comment goes with it" },
    { name: "a comment and a reply", files: gone, drafts: { comments: ["One"], replies: ["Two"] }, threads: [threadOn("t1", "a.go")], says: "Two drafts are on files that this change doesn’t show.",
      want: ["a.go · Line 1" + sent + "One" + buttons, "a.go · Reply to a comment" + sent + "Two" + buttons], goes: "1 comment and 1 reply go with it" },
    { name: "a reply, where the conversation can't be read", files, drafts: { replies: ["Two"] }, answers: { "/timeline": new Error("No chat.") }, says: "One draft is on a file that this change doesn’t show.", want: ["Reply to a comment" + sent + "Two" + buttons], goes: "1 reply goes with it" },
    { name: "a comment, where the change can't be read", files, drafts: { comments: ["One"] }, answers: { "/diff": new Error("It didn’t answer.") }, says: "One draft is on a file that this change doesn’t show.", want: ["a.go · Line 1" + sent + "One" + buttons], goes: "1 comment goes with it" },
  ];
  for (const { name, files: shown, drafts, threads, answers, says, want, goes } of cases) {
    await t.test(name, async () => {
      draftedOn(drafts);
      const { review } = await reviewPage(shown, { threads, answers });
      assert.deepEqual([wordsOf(review), away(review)?.querySelector("p").textContent, review().querySelector(".change-review-goes").textContent], [want, says, goes]);
    });
  }
  await t.test("which one kept after a push takes out there", async () => {
    draftedOn({ comments: ["One"], head: "h0h0h0h0h0" });
    await (await reviewPage(gone)).press("Keep it");
    const { review, press } = await reviewPage(gone);
    assert.equal(wordsOf(review).length, 1);
    await press("Remove");
    assert.deepEqual([away(review), review().querySelector(".change-review-goes").hidden, draftsOf("/orgs/acme/repos/web", "x", "h1h1h1h1h1").comments], [null, true, []]);
  });
});

test("whose review counts", async () => {
  const { viewerStanding } = await import("../public/assets/lib/yourreview.js"), { setMe } = await import("../public/assets/lib/state.js"), can = () => true;
  setMe(noa);
  const b = branchOf({ reviews: [reviewOf(noa, "approved"), reviewOf(dana, "approved"), reviewOf(noa, "changes_requested")] });
  assert.deepEqual(viewerStanding(b, can, omer), { mayReview: true, isOwn: false, mayApprove: true, viewerID: "p1", verdict: "changes_requested" }, "their latest review is the one that counts");
  assert.equal(viewerStanding({ ...b, commit: { ...b.commit, author: { principal: noa } } }, can, omer).mayApprove, false, "not that of whoever wrote the head");
  assert.equal(viewerStanding({ ...b, checks: [reviewer(noa, "cannot_approve")] }, can, omer).mayApprove, false, "nor that of one whom the API says can't approve it");
  setMe(null);
  assert.deepEqual(viewerStanding(b, can, omer), { mayReview: false, isOwn: false, mayApprove: false, viewerID: undefined, verdict: undefined });
});
