// The review comments of a branch that are on a file's lines, on its page (lib/file.js): the list of them, and the
// form that starts one on the lines its reader picked.

import { api } from "./api.js";
import { markCode } from "./codemarks.js";
import { h } from "./dom.js";
import { commitLink, fromNow, whenExactly } from "./format.js";
import { mentionMenu } from "./mentionmenu.js";
import { principalFace } from "./principal.js";
import { go } from "./router.js";
import { lineRange } from "./sentences/files.js";
import { base } from "./state.js";
import { primaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, failure, listOf, listRow, rowAside } from "./ui/containers.js";
import { textArea } from "./ui/forms.js";
import { pill, statusWord } from "./ui/status.js";

// typedTexts are what was typed in each file's form and not sent, by the conversation and the file, so that a page drawn
// again, or opened again from another, has it still.
const typedTexts = new Map();

const branchPath = (path, branch) => path + "/branches/" + encodeURIComponent(branch);

// readFileThreads reads the review comments of branch that are on the file at file: { threads }, or { err }, why they can't be
// read.
export const readFileThreads = (path, branch, file) => api("GET", branchPath(path, branch) + "/timeline?types=review_comment&limit=100")
  .then(({ entries }) => ({ threads: entries.map((entry) => entry.thread).filter((t) => t.anchor.path === file) }), (err) => ({ threads: [], err }));

// fileThreads is the card of threads, the review comments of branch on file f: each by its lines, its first words, who
// started it and when. A viewer who may post starts another on the lines that they picked of lines (lib/file.js fileLines),
// at the commit that the page shows; for one who may not, or where the file has no lines, one without threads has no card.
export async function fileThreads({ path, at, can }, branch, f, lines, { threads, err }) {
  const mayStart = Boolean(lines) && can("messages.post"), { el: failed, fail } = failure();
  if (err) fail(err);
  if (!threads.length && !err && !mayStart) return null;
  return card({ title: "Threads on this file", meta: threads.length || !mayStart ? threads.length || null : "Pick a line by its number to start one" }, failed,
    threads.length ? listOf(threads.map((t) => threadRow(at, branch, f, t))) : null, mayStart ? threadStart({ path, at }, branch, f, lines, fail) : null);
}

// threadRow is thread t of branch as the card lists it. One on another commit than the page's says which.
function threadRow(at, branch, f, { id, anchor, messages, resolvedAt, startedBy, createdAt }) {
  const lineNames = "L" + anchor.startLine + (anchor.endLine > anchor.startLine ? "-L" + anchor.endLine : "");
  return listRow({ title: lineNames, href: at.branchPage(branch) + "#thread-" + id, code: true, meta: (messages?.[0]?.body ?? "").split("\n")[0], line: true },
    anchor.sha !== f.commitSHA ? pill(["at ", commitLink(at, anchor.sha)], { glyph: "git-commit-horizontal" }) : null,
    resolvedAt ? statusWord("success", "circle-check", "Resolved") : null, startedBy ? principalFace(startedBy, { size: 20 }) : null, rowAside(fromNow(createdAt), { title: whenExactly(createdAt) }));
}

// threadStart is the form that starts a thread on the lines picked, which shows once some are. It opens the thread that it
// started, and fail says why it couldn't.
function threadStart({ path, at }, branch, f, lines, fail) {
  const key = branchPath(path, branch) + "\n" + f.path, about = h("p", { class: "file-thread-about", id: "file-thread-about" });
  const text = textArea({ name: "body", required: true, maxlength: 20000, rows: 3, placeholder: "Say something, or @mention an agent to bring it in", "aria-labelledby": "file-thread-about", oninput: () => typedTexts.set(key, text.value) });
  const box = markCode(mentionMenu(text));
  text.value = typedTexts.get(key) ?? ""; // once its code is marked, so that this is too
  const button = primaryButton("Start thread", { type: "submit" });
  const start = (e) => {
    e.preventDefault();
    showBusy(button);
    const [startLine, endLine] = lines.picked();
    api("POST", branchPath(path, branch) + "/chat/threads", { body: text.value, anchor: { sha: f.commitSHA, path: f.path, startLine, endLine } }).then((t) => {
      typedTexts.delete(key);
      go(at.branchPage(branch).slice(base.length - 1) + "#thread-" + t.id);
    }).catch((err) => { showReady(button); fail(err); });
  };
  const form = h("form", { class: "file-thread", hidden: true, onsubmit: start }, about, box,
    h("div", { class: "file-thread-foot" }, h("p", { class: "caption" }, "Everyone who can see " + branch + " reads it"), button));
  lines.onPick((range) => {
    about.textContent = "About " + lineRange(range);
    form.hidden = false;
  });
  return form;
}
