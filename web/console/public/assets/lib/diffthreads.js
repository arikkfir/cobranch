// A branch's review comments on the lines of its diff, as Branch · Files changed draws them: each thread about a line
// shows under that line (Diff thread), drawn as the conversation draws it (lib/chat.js threadBoard): its messages
// oldest first, then Reply, Resolve and Open in conversation. A resolved thread folds to a row. A thread is drawn where
// the API says its lines are in the branch's diff now (its position), which follows them from the commit it names
// through every push. One whose lines were rewritten since shows under the lines that took their place, folded as
// outdated, with the line and commit it was written on. One whose lines the branch no longer shows has no position,
// and shows folded at the top of its file as outdated, with the line and commit it names; so does one whose line is
// outside the change. The diff follows the activity's updates itself, so what anyone posts, edits, resolves or
// reopens shows without a reload, whether the activity shows or not. A reviewer may also draft a reply to a thread
// (Add to review), which shows under its messages until their review sends it.

import { apiPage } from "./api.js";
import { followUpdates, linkedMessage, threadBoard } from "./chat.js";
import { openThread } from "./conversationhost.js";
import { h } from "./dom.js";
import { draftCard, finished } from "./drafts.js";
import { commitLink } from "./format.js";
import { ghostButton } from "./ui/actions.js";
import { diffThread, diffThreads, threadDrafts } from "./ui/code.js";
import { failure } from "./ui/containers.js";

// pages bounds how many pages of a branch's review comments a diff reads: 1,000 threads.
const pages = 10;

// linesOf says which lines an anchor is on, for a thread that shows away from them.
export const linesOf = (a) => a.endLine > a.startLine ? "Lines " + a.startLine + "–" + a.endLine : "Line " + a.startLine;

// lineKey names the line an anchor or a position ends on, which its thread shows under.
export const lineKey = (a) => a.sha + "\n" + a.path + "\n" + a.endLine;

// fileOf is the path of the file a thread shows in: where its lines are now, or, once they are gone, where they were.
const fileOf = (t) => (t.position || t.anchor).path;

// looseLabel says where the lines of thread t are, for one that shows away from them: where they are now, or, once
// the branch shows them no longer, that it is outdated, with the lines and commit it names, which links its page
// through at.commit.
export const looseLabel = (at, t) => t.position ? [linesOf(t.position)] : ["Outdated · " + linesOf(t.anchor) + " at ", h("code", {}, commitLink(at, t.anchor.sha))];

// changedLabel says of thread t, which shows under the lines that took its own's place, that it is outdated, with
// the lines and commit it was written on, which links its page through at.commit; null for any other thread.
export const changedLabel = (at, t) => t.position?.changed
  ? ["Outdated · written on " + linesOf(t.anchor).toLowerCase() + " at ", h("code", {}, commitLink(at, t.anchor.sha))] : null;

// lineThreads reads the review comments of c (a branch's subject) from its activity. It answers what a
// diff draws them with:
//   - top(paths) is the element that heads a file's card: it takes every thread on the files at paths, folded, and
//     the lines drawn after it take theirs back;
//   - under(anchor, row) is the views of the threads whose lines are now on the line anchor names, which row shows,
//     each drawn once and kept, so a view moves with its line as the diff's layout changes;
//   - countAt(sha, path) is how many are now on lines of the file at path in the commit sha names, and
//     draftsAt(sha, path) how many replies to them drafting holds;
//   - tally(paths) is how many on the files at paths are open and how many resolved (threadCount), draftCount(paths)
//     how many replies to them the viewer's review sends, and listen(key, fn) calls fn after each change of a thread;
//     key names what fn paints, so the same part drawn again replaces its fn;
//   - pathOf(id) is the path of the file that thread id shows in, null for one that isn't here;
//   - follow(el) applies the activity's updates as they come, until el, which shows the diff, has left the page, or
//     never joined it;
//   - linked() is the element of the message the page's address names (#message-), whose thread opens as it
//     draws, and linkedPath() the path of the file that thread shows in, each null when no thread here holds it.
// With drafting, a viewer reviewing the branch's head drafts replies to the threads into drafting's.
export async function lineThreads(c, drafting) {
  const stop = new AbortController();
  const held = new Map(), byLine = new Map(), rows = new Map(), tops = new Map(), listeners = new Map();
  const on = (paths) => [...held.values()].filter((w) => paths.includes(fileOf(w.v.t)));
  // loose folds thread view w, or opens it, as it leaves its line or takes it.
  const loose = (w, is) => { w.loose = is; board.fold(w.v); };
  // drafted draws the replies drafting holds to thread view v's thread under its messages, where they stay as it folds.
  const drafted = (v) => {
    if (!v.drafts) v.status.after(v.drafts = threadDrafts());
    const replies = drafting.replies.filter((r) => r.threadID === v.t.id);
    v.drafts.replaceChildren(...replies.map((r) => draftCard(drafting.replies, r, () => drafting.changed(), (card) => {
      card.remove();
      v.drafts.hidden = !v.drafts.children.length;
    })));
    v.drafts.hidden = !replies.length;
  };
  const draftReply = (v, body) => {
    drafting.replies.push({ threadID: v.t.id, body });
    drafted(v);
    drafting.changed();
  };
  const board = threadBoard(c, { post: c.post, moderate: c.moderate, signal: stop.signal, inline: true, draftReply: drafting ? draftReply : null,
    fail: (err, v) => {
      const w = v && held.get(v.t.id);
      if (w) w.error.fail(err);
    },
    folded: (t) => held.get(t.id)?.loose ? looseLabel(c.at, t) : changedLabel(c.at, t),
    actions: (v) => ghostButton("Open in conversation", { size: "xs", onclick: () => openThread(v.t.id) }),
    // A thread that starts while the diff shows goes under its line, or to the top of its file.
    attach: (v) => {
      if (!v.t.anchor) return;
      const error = failure();
      const w = { v, error, loose: true, el: diffThread(v.t.id, v.el, error.el) };
      held.set(v.t.id, w);
      // A thread without a position is on no line the diff shows.
      const key = v.t.position ? lineKey(v.t.position) : "";
      if (key) byLine.set(key, [...(byLine.get(key) || []), w].sort((a, b) => a.v.t.createdAt < b.v.t.createdAt ? -1 : 1));
      let row = rows.get(key);
      if (row && row.isConnected) {
        while (row.nextElementSibling?.hasAttribute("data-thread")) row = row.nextElementSibling;
        row.after(w.el);
        w.loose = false;
      } else tops.get(fileOf(v.t))?.append(w.el);
    },
    drawn: (v) => {
      const w = held.get(v.t.id);
      if (w) w.error.el.hidden = true;
      if (drafting && !v.drafts) drafted(v);
      listeners.forEach((fn) => fn());
    } });
  const pathOf = (id) => (held.has(id) ? fileOf(held.get(id).v.t) : null);
  const linkedView = () => [...held.values()].find((w) => w.v.messages.has(linkedMessage()));
  const at = (sha, path) => [...held.values()].filter((w) => w.v.t.position?.sha === sha && w.v.t.position.path === path);
  const placeAll = (entries) => entries.forEach(({ type, thread }) => { if (type === "review_comment") board.place(thread); });
  let page = await apiPage(c.timeline + "?types=review_comment&limit=100");
  const after = page.data.updatesCursor;
  for (let n = 1; ; n++) {
    placeAll(page.data.entries);
    if (!page.next || n === pages) break;
    page = await apiPage(page.next);
  }
  return {
    top: (paths) => {
      const el = tops.get(paths[0]) || diffThreads();
      paths.forEach((p) => tops.set(p, el));
      on(paths).forEach((w) => { el.append(w.el); loose(w, true); });
      return el;
    },
    under: (anchor, row) => {
      const key = lineKey(anchor);
      rows.set(key, row);
      return (byLine.get(key) || []).map((w) => { loose(w, false); return w.el; });
    },
    countAt: (sha, path) => at(sha, path).length,
    draftsAt: (sha, path) => drafting ? at(sha, path).reduce((n, w) => n + drafting.replies.filter((r) => r.threadID === w.v.t.id).length, 0) : 0,
    tally: (paths) => on(paths).reduce((counts, w) => { counts[w.v.t.resolvedAt ? "resolved" : "open"]++; return counts; }, { open: 0, resolved: 0 }),
    draftCount: (paths) => finished(drafting.replies).filter((r) => paths.includes(pathOf(r.threadID))).length,
    pathOf,
    listen: (key, fn) => listeners.set(key, fn),
    follow: (el) => {
      followUpdates(c.timeline + "/updates", after, ({ entries }) => placeAll(entries), h("div", {}, h("p", {})), stop.signal);
      let shown = false, waited = 0;
      const timer = setInterval(() => {
        shown ||= el.isConnected;
        if (shown ? el.isConnected : ++waited < 12) return;
        stop.abort();
        clearInterval(timer);
      }, 5000);
    },
    linked: () => linkedView()?.v.messages.get(linkedMessage()).el || null,
    linkedPath: () => { const w = linkedView(); return w ? fileOf(w.v.t) : null; },
  };
}
