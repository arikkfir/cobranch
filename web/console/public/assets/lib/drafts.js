// The drafts of a review on a branch's diff (Diff thread, Being written and Draft): a comment on lines, or a reply to a
// thread, that waits in the browser tab to be sent with the viewer's review (lib/reviews.js reviewDrafting). What is still
// being written waits there too, so a page drawn again, or another file shown meanwhile, loses none of it.

import { markCode } from "./codemarks.js";
import { h } from "./dom.js";
import { plural } from "./format.js";
import { mentionMenu } from "./mentionmenu.js";
import { me } from "./state.js";
import { ghostButton, primaryButton } from "./ui/actions.js";
import { threadDraft, threadForm } from "./ui/code.js";
import { textArea } from "./ui/forms.js";
import { personAvatar } from "./ui/people.js";

// reviewDrafts holds what a reviewer drafted on a branch's changes, by repository, branch and head, until they submit
// their review, so that a review arrives whole: a head that moved on starts afresh. The tab's session keeps them too, so
// that loading the page again keeps them.
const reviewDrafts = new Map();

// draftsKey is where the tab's session keeps the drafts on the repository's branch at head; without a head, how the key
// of each of its heads starts.
const draftsKey = (path, branch, head = "") => "cobranch.review-drafts\n" + [path, branch, head].join("\n");

// draftsOf is the drafting on the changes of the repository's branch at head: the comments, each an anchor and a body, the
// replies, each a thread's ID and a body, and body, what the review itself says so far. A comment or a reply whose writer
// is writing it holds what they have so far in edited, and one that they never finished has no body: finished answers a
// list's others, as a review sends them, and sent takes those out once one did. changed keeps the drafts as they are now
// and tells listen's listeners, one for each name, so that a part drawn again takes over from the one before it.
export function draftsOf(path, branch, head) {
  const key = draftsKey(path, branch, head);
  if (!reviewDrafts.has(key)) {
    let kept = null;
    try {
      kept = JSON.parse(sessionStorage.getItem(key));
    } catch {
      // A tab without storage, or drafts it can't read, starts afresh.
    }
    const listeners = new Map();
    // A tab of an older Console kept the comments alone, or no words of the review.
    const { comments, replies, body } = Array.isArray(kept) ? { comments: kept } : kept ?? {}, listOf = (value) => (Array.isArray(value) ? value : []);
    reviewDrafts.set(key, { branch, head, comments: listOf(comments), replies: listOf(replies), body: typeof body === "string" ? body : "", listen: (name, fn) => listeners.set(name, fn),
      changed() {
        try {
          if (isEmpty(this)) sessionStorage.removeItem(key);
          else sessionStorage.setItem(key, JSON.stringify({ comments: this.comments, replies: this.replies, body: this.body }));
        } catch {
          // Without the tab's storage, the drafts last until the page is loaded again.
        }
        listeners.forEach((fn) => fn());
      },
      sent() {
        for (const list of [this.comments, this.replies]) list.splice(0, list.length, ...list.filter((d) => !d.body));
        this.body = "";
        this.changed();
      } });
  }
  return reviewDrafts.get(key);
}

// isEmpty tells whether drafting holds nothing that its writer wrote.
const isEmpty = (drafting) => !drafting.comments.length && !drafting.replies.length && !drafting.body;

// finished are the drafts of list that their writers finished, as a review sends them: one being written again goes as it
// reads now.
export const finished = (list) => list.filter((d) => d.body).map(({ edited = "", ...draft }) => (edited.trim() ? { ...draft, body: edited } : draft));

// earlierDrafts are the drafts that the viewer left on the branch before a push made head its head, which no review sends:
// the head they were written on last, how many comments and replies they are, keep(), which moves them into the drafting
// on head, where a comment stays on the commit it was written on, and drop(). It is null where there are none.
export function earlierDrafts(path, branch, head) {
  const start = draftsKey(path, branch), heads = new Set([...reviewDrafts.keys()].filter((key) => key.startsWith(start)));
  try {
    for (let i = 0; i < sessionStorage.length; i++) if (sessionStorage.key(i).startsWith(start)) heads.add(sessionStorage.key(i));
  } catch {
    // Without the tab's storage, this page's own drafts are all there are.
  }
  const earlier = [...heads].map((key) => key.slice(start.length)).filter((sha) => sha !== head).map((sha) => draftsOf(path, branch, sha)).filter((drafting) => !isEmpty(drafting));
  if (!earlier.length) return null;
  const drop = () => earlier.forEach((drafting) => {
    drafting.comments.length = drafting.replies.length = 0;
    drafting.body = "";
    drafting.changed();
  });
  const count = (list) => earlier.reduce((n, drafting) => n + drafting[list].length, 0);
  return { head: earlier.at(-1).head, commentCount: count("comments"), replyCount: count("replies"), drop, keep() {
    const now = draftsOf(path, branch, head);
    for (const { comments, replies, body } of earlier) {
      now.comments.push(...comments);
      now.replies.push(...replies);
      now.body ||= body;
    }
    drop();
    now.changed();
  } };
}

// draftedNote says what a review sends of what drafting holds: "With 2 comments and 1 reply on the changes.", or
// nothing.
export function draftedNote(drafting) {
  const commentCount = finished(drafting.comments).length, n = finished(drafting.replies).length;
  const parts = [commentCount ? plural(commentCount, "comment") : "", n ? (n === 1 ? "1 reply" : n + " replies") : ""].filter(Boolean);
  return parts.length ? "With " + parts.join(" and ") + " on the changes." : "";
}

// draftForm writes draft d: its text, starting at what its writer has so far, then Cancel, which calls cancel, and the
// button label names, which hands done what was written. typed hears of each change to it.
function draftForm(d, face, label, { typed, done, cancel }) {
  const text = textArea({ value: d.edited, required: true, maxlength: 20000, placeholder: d.body ? "" : "What about this line? In Markdown.", "aria-label": "Draft", oninput: () => {
    d.edited = text.value;
    typed();
  } });
  const submit = (e) => {
    e.preventDefault();
    if (text.value.trim()) done(text.value);
  };
  return threadForm(face, markCode(mentionMenu(text)), [ghostButton("Cancel", { size: "xs", onclick: cancel }), primaryButton(label, { size: "xs", type: "submit" })], submit);
}

// draftCard is draft d of the drafts in list, as it waits for the review, where saying what it is on, or as its writer
// writes it: Edit writes it again in place, and Remove, or Cancel on one never finished, takes it out of list and calls
// removed with the card; changed hears of either.
export function draftCard(list, d, changed, removed, where = "Sent with your review") {
  const card = h("div", {});
  const face = () => personAvatar(me ? me.displayName : "You", { size: 24 });
  const remove = () => {
    list.splice(list.indexOf(d), 1);
    removed(card);
    changed();
  };
  // end ends the writing of d, whose text is body from now on.
  const end = (body) => {
    if (!body) return remove();
    delete d.edited;
    d.body = body;
    paint();
    changed();
  };
  const edit = () => {
    d.edited = d.body;
    paint();
    card.querySelector("textarea").focus();
  };
  const paint = () => card.replaceChildren(d.edited === undefined
    ? threadDraft(face(), where, d.body, [ghostButton("Edit", { size: "xs", onclick: edit }), ghostButton("Remove", { size: "xs", onclick: remove })])
    : draftForm(d, face(), d.body ? "Save" : "Add to review", { typed: changed, done: end, cancel: () => end(d.body) }));
  paint();
  return card;
}
