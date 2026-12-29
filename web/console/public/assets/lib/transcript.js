// A task's transcript (Transcript), what its agent did step by step, as the task's page (lib/task.js) and the page of an
// agent's run (lib/run.js) show it.

import { activeTask, dollars } from "./agent.js";
import { ansiLines } from "./ansi.js";
import { api } from "./api.js";
import { messageNodes } from "./chat.js";
import { h } from "./dom.js";
import { capitalized, commitLink, plural, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { drawInPlace, newEntries } from "./livetranscript.js";
import { holdsPlace } from "./place.js";
import { principal } from "./principal.js";
import { repoLinks } from "./repository.js";
import { endShows, onScroll, reveal, scrollTop, viewport } from "./scroll.js";
import { followStream } from "./stream.js";
import { callLine, callText, commandOutput, earlierCount, followsEnd, shell, thoughtsLead } from "./terminal.js";
import { ghostButton } from "./ui/actions.js";
import { logText, terminal, terminalCall, terminalCommand, terminalLine, terminalMore, terminalNote, terminalSaid, terminalSubagent, terminalThought } from "./ui/code.js";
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
  const entries = [];
  const opened = new Set();
  const drawn = new Map();
  let task = t;
  let readable = null;
  let following = activeTask(t) && !holdsPlace();
  let stopWatching = null; // stops watchScroll, while it watches
  const list = terminal();
  const meta = h("span", {});
  const toggle = ghostButton([], { size: "xs", onclick: () => {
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
  const el = card({ class: "task-terminal" }, cardHeader({ title: "Transcript", meta, actions: toggle, class: "task-terminal-header" }), body);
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
  const turns = () => readable ? entries.filter((e) => e.kind === "turn").length : null;
  const calls = () => readable ? entries.reduce((n, e) => n + (e.kind === "turn" && Array.isArray(e.body.calls) ? e.body.calls.length : 0), 0) : null;
  // redraw draws the card again for task now. Its steps keep their items, and only those new or changed draw.
  const redraw = (now) => {
    task = now;
    const spend = task.cap ? dollars(task.spentUSD) + " of " + dollars(task.cap) : dollars(task.spentUSD);
    meta.textContent = readable ? [turnsOf(task, turns()), spend].join(" · ") : "";
    toggle.hidden = !activeTask(task) || !readable;
    if (readable === false) return body.replaceChildren(emptyState("eye", "Not yours to read", "Its assigner, the organization's admins and whoever reads its repository read its transcript."));
    if (readable && !entries.length) {
      return body.replaceChildren(activeTask(task) ? emptyState("clock", "Nothing yet", "The agent records each step here as it works.")
        : emptyState("clock", "Nothing recorded", "It ended before " + task.agent.displayName + " recorded a step."));
    }
    drawInPlace(list, drawn, steps(entries, task).map((s) => ({ ...s, look: stepLook(s, task) })), (s) => stepItem(s, task, opened, at));
    if (body.firstChild !== list) body.replaceChildren(list);
    watchScroll();
    if (following) newest();
  };
  // readEntries appends the entries after the last one read, a page at a time, and answers whether there were any; once the
  // API refuses the viewer them, it reads no more.
  const readEntries = async (path) => {
    if (readable === false) return false;
    let more = false;
    for (;;) {
      let page;
      try {
        page = await api("GET", path + "/transcript?" + new URLSearchParams({ after: entries.length ? entries[entries.length - 1].seq : 0, limit: 500 }));
      } catch (err) {
        if (err.status !== 403) throw err;
        readable = false;
        return false;
      }
      readable = true;
      entries.push(...page.entries);
      more = more || page.entries.length > 0;
      if (page.entries.length < 500) return more;
    }
  };
  // follow follows the task through its transcript's stream (lib/stream.js) until the task ends. The stream starts
  // after the last entry read, and each time it opens again, after the last entry it sent. follow keeps each entries
  // event's new entries. It calls onChange with the task each time the task or its transcript changes: the page then
  // draws again, and the card with it, which adds the new steps in place. It answers once the task ended or signal
  // aborts, and rejects when the API refuses the stream for good.
  const follow = (path, onChange, signal) => followStream(path + "/transcript-stream", (kind, data) => {
    if (kind !== "entries") {
      onChange(data);
      return kind === "end";
    }
    // Only a viewer who reads the transcript gets its entries.
    readable = true;
    const added = newEntries(entries, data.entries);
    entries.push(...added);
    if (added.length) onChange(task);
    return false;
  }, signal, entries.length ? String(entries[entries.length - 1].seq) : null);
  const stepCount = () => entries.length;
  return { el, read: readEntries, redraw, follow, stepCount, turns, calls };
}

// steps are a transcript's entries as its page shows them: what the task was given, each move of its state, what the
// model thought and said, and each tool it called, with what the call answered once it did. Each step's key names it
// among them by its entry's number: a turn's thoughts, its text, and each of its calls by its place in the turn. The
// steps of a subagent come under one that names it.
function steps(entries, t) {
  const out = [];
  const calls = new Map();
  let inputs = 0;
  for (const e of entries) {
    const b = e.body || {};
    if (e.kind === "result" && calls.has(b.callId)) {
      calls.get(b.callId).result = b;
    } else if (e.kind === "turn") {
      const { subagent } = b;
      if (typeof b.thoughts === "string" && b.thoughts) out.push({ key: e.seq + " think", at: e.createdAt, kind: "think", text: b.thoughts, size: b.thoughtsSize, subagent });
      if (typeof b.text === "string" && b.text.trim()) out.push({ key: e.seq + " say", at: e.createdAt, kind: "say", text: b.text, html: e.html, subagent });
      (Array.isArray(b.calls) ? b.calls : []).forEach((c, place) => {
        const s = { key: e.seq + " call " + place, at: e.createdAt, kind: "call", call: c, seq: e.seq, subagent };
        calls.set(c.id, s);
        out.push(s);
      });
    } else {
      out.push({ key: String(e.seq), at: e.createdAt, kind: e.kind, body: b, html: e.html, first: e.kind === "input" && b.by !== "harness" && inputs++ === 0, seq: e.seq });
    }
  }
  return out.flatMap((s, i) => s.subagent && s.subagent !== out[i - 1]?.subagent ? [{ key: s.key + " subagent", at: s.at, kind: "subagent", name: s.subagent }, s] : [s])
    .map((s) => ({ ...s, offset: offset(s.at, t.startedAt || t.createdAt) }));
}

// offset is how long after its task started a step came, in minutes and seconds: 0:02, 12:40, 75:10.
function offset(at, from) {
  const s = Math.max(0, Math.floor((new Date(at) - new Date(from)) / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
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
// the line leaves some out, and what it answered.
function callItem(s, came, t, opened) {
  const { line, cut } = callLine(s.call.arguments);
  const id = s.call.id || String(s.seq);
  const answer = !s.result && !cut ? null : { open: opened.has(id), toggle: (open) => { if (open) opened.add(id); else opened.delete(id); }, note: s.result?.cut ? cutNote(s.result) : "",
    texts: [cut ? callText(s.call.arguments) : "", s.result ? s.result.text || "No output." : ""].filter(Boolean) };
  return terminalCall(came, { name: String(s.call.name || "?"), asked: line, went: callNote(s, t), failed: Boolean(s.result?.error) }, answer);
}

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

// callNote says how a tool's call went: running while its task waits on it, failed, how many lines it answered, or
// that its output was cut.
function callNote(s, t) {
  const r = s.result;
  if (!r) return activeTask(t) ? "running" : "no answer";
  if (r.error) return "failed";
  const lines = r.text ? r.text.split("\n").length : 0;
  return (lines ? plural(lines, "line") : "no output") + (r.cut ? " · cut" : "");
}
