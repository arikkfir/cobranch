// A task's transcript (Transcript), what its agent did step by step, as the task's page (lib/task.js) and the page of an
// agent's run (lib/run.js) show it.

import { activeTask, dollars } from "./agent.js";
import { ansiLines } from "./ansi.js";
import { callChange } from "./callchange.js";
import { messageNodes } from "./chat.js";
import { h } from "./dom.js";
import { capitalized, commitLink, plural, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { drawInPlace } from "./livetranscript.js";
import { holdsPlace } from "./place.js";
import { principal } from "./principal.js";
import { repoLinks } from "./repository.js";
import { endShows, onScroll, reveal, scrollTop, viewport } from "./scroll.js";
import { toolGlyph } from "./sentences/agent.js";
import { subjectLine } from "./subjectline.js";
import { calledTool, callLine, callText, commandOutput, earlierCount, followsEnd, shell, thoughtsLead } from "./terminal.js";
import { callNote, keepTranscript, stepsOf } from "./transcriptsteps.js";
import { secondaryButton } from "./ui/actions.js";
import { logText, terminal, terminalAnswer, terminalCall, terminalChange, terminalCommand, terminalLine, terminalMore, terminalNote, terminalSaid, terminalSubagent, terminalThought, terminalWords } from "./ui/code.js";
import { card, cardHeader, emptyState } from "./ui/containers.js";
import { messageBody } from "./ui/conversation.js";

// turnsOf is how many turns t's model took, as the page says it: the turn it is on while t runs, how many once it ended.
export const turnsOf = (t, turns) => turns === null ? "" : activeTask(t) ? "turn " + turns : plural(turns, "turn");

// transcriptCard is t's transcript (Transcript), which reads as a terminal: what the model thought, the commands its
// agent ran and what they printed, and every other step as a card between them. Its steps are read a page at a time from the API and then from
// its stream while t works. Its header stays in view, with how many turns t took and what it spent, and Follow while t
// hasn't ended. A task that works opens at its newest step and keeps it in view (Following) until the viewer scrolls
// up or opens a step, unless they come back to a place above its end. Scrolling back to the end, or Follow, takes them
// there again. Its assigner, org.principals.manage
// and its repository's readers read it; anyone else sees a note that says so. A step that names the commit t works at
// links its page in t's repository of org.
export function transcriptCard(t, org) {
  const at = org && t.repositorySlug ? repoLinks(org, { slug: t.repositorySlug }) : null;
  const { entries, isReadable, read, follow: followTask } = keepTranscript();
  const opened = new Set();
  const drawn = new Map();
  let task = t;
  let following = activeTask(t) && !holdsPlace();
  let stopWatching = null; // stops watchScroll, while it watches
  const list = terminal("task-terminal-steps");
  const meta = h("span", {});
  const toggle = secondaryButton([], { size: "s", onclick: () => {
    setFollowing(!following);
    if (following) newest();
  } });
  const setFollowing = (on) => {
    following = on;
    toggle.setAttribute("aria-pressed", String(on));
    toggle.replaceChildren(...(on ? [icon("check"), "Following"] : ["Follow"]));
  };
  setFollowing(following);
  // Whoever opens a step reads it, so the page stays there as more come.
  const body = h("div", { onclick: (e) => {
    if (e.target.closest("summary, button")) setFollowing(false);
  } }, list);
  const el = card({ class: "task-terminal" }, cardHeader({ title: h("span", { class: "task-terminal-title" }, "Transcript"), meta, actions: toggle, class: "task-terminal-header" }), body);
  // newest scrolls down to the card's end. It never scrolls up, so whoever reads what is under the card stays there.
  const newest = () => {
    if (stopWatching && el.getBoundingClientRect().bottom > viewport().bottom) reveal(el, "end");
  };
  // watchScroll follows the end, or stops, as the viewer scrolls the page, from the first draw that finds the card on
  // it. The page outlives the card, so it lets go of a card that left the page.
  const watchScroll = () => {
    if (stopWatching || !el.isConnected) return;
    let lastTop = scrollTop();
    stopWatching = onScroll(() => {
      if (!el.isConnected) {
        stopWatching();
        stopWatching = null;
        return;
      }
      const end = el.getBoundingClientRect().bottom, shown = viewport(), top = scrollTop();
      const now = holdsPlace() ? following : followsEnd(following, { endInView: end > shown.top && end - shown.bottom < 24, atPageEnd: endShows(1), top, lastTop });
      lastTop = top;
      if (now !== following) setFollowing(now);
    });
  };
  const turns = () => isReadable() ? entries.filter((e) => e.kind === "turn").length : null;
  const calls = () => isReadable() ? entries.reduce((n, e) => n + (e.kind === "turn" && Array.isArray(e.body.calls) ? e.body.calls.length : 0), 0) : null;
  // redraw draws the card again for task now. Its steps keep their items, and only those new or changed draw.
  const redraw = (now) => {
    const readable = isReadable();
    task = now;
    const spend = task.cap ? dollars(task.spentUSD) + " of " + dollars(task.cap) : dollars(task.spentUSD);
    meta.textContent = readable ? [turnsOf(task, turns()), spend].join(" · ") : "";
    toggle.hidden = !activeTask(task) || !readable;
    if (readable === false) return body.replaceChildren(emptyState("eye", "Not yours to read", "Its assigner, the organization's admins and whoever reads its repository read its transcript.", null, { centred: true }));
    if (readable && !entries.length) {
      return body.replaceChildren(activeTask(task) ? emptyState("clock", "Nothing yet", "Each step shows here as it works.", null, { centred: true })
        : emptyState("clock", "Nothing recorded", "It ended before " + task.agent.displayName + " recorded a step.", null, { centred: true }));
    }
    drawInPlace(list, drawn, stepsOf(entries, task).map((s) => ({ ...s, look: stepLook(s, task) })), (s) => stepItem(s, task, opened, at));
    if (body.firstChild !== list) body.replaceChildren(list);
    watchScroll();
    if (following) newest();
  };
  // follow follows the task until it ends, and calls onChange with it each time it or its transcript changes: the page then
  // draws again, and the card with it, which adds the new steps in place.
  const follow = (path, onChange, signal) => followTask(path, (now) => onChange(now ?? task), signal);
  const stepCount = () => entries.length;
  return { el, read, redraw, follow, stepCount, turns, calls };
}

// rendered is Markdown's rendered HTML as the page's elements, drawn as a chat message's body is (lib/chat.js messageNodes,
// which options are for).
const rendered = (html, options) => messageBody(messageNodes(html, options));

// stepItem draws a step of the transcript (Terminal step): a command, what the model thought, a subagent's name, what
// someone said and another tool's call. opened holds the IDs of the calls the viewer opened, and the keys of the
// thoughts, which stay open while the page draws again.
function stepItem(s, t, opened, at) {
  const came = { words: s.offset, exactly: whenExactly(s.at), inner: Boolean(s.subagent) };
  if (s.kind === "subagent") return terminalSubagent(came, s.name);
  if (s.kind === "think") return thoughtItem(s, came, opened);
  if (s.kind === "call") return s.call.name === shell ? commandItem(s, came, t, opened) : callItem(s, came, t, opened);
  return saidItem(s, came, t, at);
}

// thoughtItem draws what the model thought before what it said and called in a turn, as it was written. Long thoughts
// show their first part, over a button that shows them all.
function thoughtItem(s, came, opened) {
  const thought = terminalThought(came);
  const draw = () => {
    const { lead, hiddenWordCount } = opened.has(s.key) ? { lead: s.text, hiddenWordCount: 0 } : thoughtsLead(s.text);
    thought.show(lead, hiddenWordCount ? terminalMore("Show " + plural(hiddenWordCount, "more word"), () => { opened.add(s.key); draw(); })
      : s.size ? terminalNote(cutNote(s, grouped(new TextEncoder().encode(s.text).length) + " bytes")) : null);
  };
  draw();
  return thought.el;
}

// commandItem draws a command its agent ran, a cursor while it runs, then what it printed, as its ANSI codes style it,
// and why it failed. A long output shows its last lines, under a button that shows those before them.
function commandItem(s, came, t, opened) {
  const running = !s.result && activeTask(t);
  const command = s.call.arguments && typeof s.call.arguments.command === "string" ? s.call.arguments.command : callLine(s.call.arguments).line;
  const item = terminalCommand(came, command, running);
  if (!s.result) {
    if (!running) item.append(terminalLine(terminalNote("No answer")));
    return item;
  }
  const { text, failure } = commandOutput(s.result);
  // A line draws only once it shows, since an output may hold thousands.
  const lines = text ? ansiLines(text) : [];
  const drawLines = (some) => some.map((runs) => terminalLine(logText(runs)));
  const id = s.call.id || String(s.seq);
  const hiddenCount = opened.has(id) ? 0 : earlierCount(lines.length);
  if (hiddenCount) {
    const more = terminalLine(terminalMore("Show " + plural(hiddenCount, "earlier line"), () => {
      opened.add(id);
      more.replaceWith(...drawLines(lines.slice(0, hiddenCount)));
    }));
    item.append(more);
  }
  item.append(...drawLines(lines.slice(hiddenCount)));
  if (s.result.cut) item.append(terminalLine(terminalNote(cutNote(s.result))));
  if (failure) item.append(terminalLine(terminalNote(capitalized(failure), true)));
  return item;
}

// cutNote says how much of a result, or of what the model thought, its transcript keeps: 64 KiB of a result, and of
// thoughts what the rest of their turn left room for.
const cutNote = (r, keptSize = "64 KiB") => "Cut to its first " + keptSize + ", of " + grouped(r.size) + " bytes.";

// grouped is number n as the page writes it, its thousands apart.
const grouped = (n) => Number(n).toLocaleString("en-US");

// saidItem draws a step that is neither a command nor a call: its icon and what it says, with who said it when that
// isn't the task's agent, its Markdown rendered.
function saidItem(s, came, t, at) {
  const [glyph, tone, name, note, text] = stepParts(s, t, at);
  return terminalSaid(came, { glyph, tone, label: s.kind === "say" ? s.subagent || t.agent.displayName : null }, name ? { name, note } : null, text, s.html ? rendered(s.html, { onCanvas: true }) : null);
}

// callItem draws another tool's call: its name, what it asked in one line and how it went. It opens to all it asked, when
// the line leaves some out, the lines that it changes in a file or the words that it writes, and what it answered.
function callItem(s, came, t, opened) {
  const { name, args } = calledTool(s.call), change = callChange(name, args), id = s.call.id || String(s.seq);
  const { body, ...rest } = args && typeof args === "object" ? args : {}, words = !change && typeof body === "string" ? body.trim() : "";
  const asked = change ? change.asked : words ? rest : args, { line, cut } = callLine(asked);
  const content = [cut ? terminalAnswer(callText(asked)) : null, change?.lines.length ? terminalChange(change.lines) : null, words ? terminalWords(linesOf(words)) : null, s.result ? terminalAnswer(s.result.text || "No output.") : null].filter(Boolean);
  const answer = !content.length ? null : { content, open: opened.has(id), toggle: (open) => { if (open) opened.add(id); else opened.delete(id); }, note: s.result?.cut ? cutNote(s.result) : "" };
  const went = !s.result || s.result.error || !change && !words ? callNote(s, t) : change ? changedCounts(change) : plural(linesOf(words).length, "line");
  return terminalCall(came, { glyph: toolGlyph(name), name: name || "?", asked: line, went, failed: Boolean(s.result?.error) }, answer);
}

// changedCounts says how many lines a change adds and removes, but for none of either: +5 −1, +5 or −1.
const changedCounts = ({ addedCount, removedCount }) =>
  [addedCount || !removedCount ? "+" + addedCount : null, removedCount ? "\u2212" + removedCount : null].filter(Boolean).join(" ");

// linesOf are the lines of an agent's Markdown, but for its empty ones, with what is marked within them drawn: a heading is
// bold, and a list keeps its signs.
const linesOf = (markdown) => markdown.split("\n").filter((line) => line.trim()).map((line) => {
  const heading = /^#+\s+(.*)$/.exec(line);
  return heading ? h("strong", {}, subjectLine(heading[1])) : subjectLine(line);
});

// stateWords are what a state entry says its task did: started, or went on after an answer, waited, finished or failed.
const stateWords = { running: ["clock", "neutral", "Started"], waiting: ["circle-pause", "warning", "Waiting for an answer"],
  succeeded: ["circle-check", "success", "Finished"], failed: ["circle-x", "danger", "Failed"] };

// stepParts are what the box of step s shows (saidItem): its icon and the icon's tone, its name and note, and its text.
// What the agent said and a move of its task have no name, since the page is the task's. There is no text where the step's
// rendered Markdown says it all, and only the move of a state entry whose summary it renders.
// A state entry's commit links its page through at.
function stepParts(s, t, at) {
  const b = s.body;
  const plain = (text) => s.html ? "" : text;
  if (s.kind === "say") return ["sparkles", "ai", "", "", plain(s.text)];
  if (s.kind === "input" && b.by === "harness") return ["info", "neutral", "Cobranch", "told it", plain(b.text)];
  if (s.kind === "input") return s.first ? ["user", "neutral", t.assignedBy ? principal(t.assignedBy) : "Its assigner", "assigned", plain(b.text)]
    : ["message-square", "neutral", "Its thread", "answered", plain(b.text)];
  if (s.kind === "state") {
    const [glyph, tone, word] = stateWords[b.state] || ["info", "neutral", capitalized(String(b.state))];
    const where = b.state === "running" && t.repositorySlug ? [" on ", placeParts(at, t, " · ")] : "";
    const summary = s.html ? "" : b.summary || (b.reason && capitalized(b.reason));
    return [glyph, tone, "", "", [word, where, s.html ? ":" : summary ? ": " + summary : ""]];
  }
  return ["info", "neutral", capitalized(s.kind), "", typeof b.text === "string" ? b.text : JSON.stringify(b)];
}

// placeOf is where t works, as a step that says it started names it: its repository at its commit for a job's run,
// else its repository and branch.
const placeOf = (t) => [placeParts(null, t, " · ")].flat().join("");
// placeParts is where t works, in parts: the commit links its page through at. between joins the repository and the
// branch. placeOf is its text, so the two can't drift apart.
export const placeParts = (at, t, between) => t.kind === "job" && t.sha ? [t.repositorySlug + " at ", commitLink(at, t.sha)]
  : [t.repositorySlug, t.branch].filter(Boolean).join(between);

// stepLook is what step s's item shows that can change once it is drawn, as text: when it came, which moves once its
// task starts; how a tool's call went, which changes once it answers or its task ends; and where its task works, which
// a step that says it started names.
const stepLook = (s, t) => [s.offset, s.kind === "call" ? callNote(s, t) : "", s.kind === "state" ? placeOf(t) : ""].join("\n");
